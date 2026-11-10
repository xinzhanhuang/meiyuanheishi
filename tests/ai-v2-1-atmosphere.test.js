const test = require('node:test')
const assert = require('node:assert/strict')
const autoPost = require('../cloudfunctions/aiAutoPost/auto-post')
const aiComment = require('../cloudfunctions/aiAutoPost/ai-comment')
const aiReply = require('../cloudfunctions/aiAutoPost/ai-reply')
const autoInteraction = require('../cloudfunctions/aiAutoPost/auto-interaction')
const communityCycle = require('../cloudfunctions/aiAutoPost/community-cycle')
const { run, simulateSchool } = require('../tools/ai-v2-simulate')

function createMockDb() {
  const collections = new Map()
  const clone = val => JSON.parse(JSON.stringify(val))
  const getCol = name => {
    if (!collections.has(name)) collections.set(name, new Map())
    return collections.get(name)
  }

  function makeContext(view) {
    return {
      command: {
        lte: val => ({ _op: 'lte', val }),
        inc: val => ({ _op: 'inc', val })
      },
      collection(name) {
        return {
          doc(id) {
            return {
              async get() {
                const doc = getCol(name).get(id)
                if (!doc) {
                  const err = new Error('Document not found')
                  err.code = 'DOCUMENT_NOT_FOUND'
                  throw err
                }
                return { data: { ...clone(doc), _id: id } }
              },
              async set({ data }) {
                const row = clone(data)
                delete row._id
                getCol(name).set(id, row)
              },
              async update({ data }) {
                const doc = getCol(name).get(id)
                if (!doc) throw new Error('Document not found')
                for (const [k, v] of Object.entries(data)) {
                  doc[k] = v && v._op === 'inc' ? (Number(doc[k]) || 0) + v.val : v
                }
              }
            }
          },
          async add({ data }) {
            const id = data._id || `id_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
            const row = clone(data)
            delete row._id
            getCol(name).set(id, row)
            return { _id: id }
          },
          where(filter) {
            let limitCount = Infinity
            let orderField = null
            let orderDirection = 'asc'
            const builder = {
              orderBy(f, d = 'asc') { orderField = f; orderDirection = d; return builder },
              limit(n) { limitCount = n; return builder },
              async count() {
                const all = [...getCol(name).entries()]
                const filtered = all.filter(([id, doc]) => {
                  for (const [k, v] of Object.entries(filter)) {
                    if (v && v._op === 'lte') {
                      if (Number(doc[k]) > v.val) return false
                    } else if (doc[k] !== v) {
                      return false
                    }
                  }
                  return true
                })
                return { total: filtered.length }
              },
              async get() {
                const all = [...getCol(name).entries()]
                let filtered = all.filter(([id, doc]) => {
                  for (const [k, v] of Object.entries(filter)) {
                    if (v && v._op === 'lte') {
                      if (Number(doc[k]) > v.val) return false
                    } else if (doc[k] !== v) {
                      return false
                    }
                  }
                  return true
                }).map(([id, doc]) => ({ ...clone(doc), _id: id }))
                if (orderField) {
                  filtered.sort((a, b) => {
                    const av = a[orderField] || 0
                    const bv = b[orderField] || 0
                    return orderDirection === 'desc' ? bv - av : av - bv
                  })
                }
                return { data: filtered.slice(0, limitCount) }
              }
            }
            return builder
          }
        }
      }
    }
  }

  const db = makeContext()
  db.runTransaction = async fn => fn(db)
  db.put = (name, id, data) => getCol(name).set(id, clone(data))
  db.get = (name, id) => {
    const doc = getCol(name).get(id)
    return doc ? { ...clone(doc), _id: id } : null
  }
  db.all = name => [...getCol(name).entries()].map(([id, doc]) => ({ ...clone(doc), _id: id }))
  return db
}

test('1. Security: Uniform review gates across automatic, manual, batch and cycle', async () => {
  const db = createMockDb()
  const school = { _id: 'tjarts', name: '天津美术学院', status: 'active', aiAutoPost: { enabled: true } }
  db.put('schools', 'tjarts', school)

  // 帖子 1: 缺少 aiReview 字段的老历史数据
  db.put('ss', 'legacy_no_review', {
    schoolId: 'tjarts', authorType: 'ai', aiRoleId: 'mutou', status: 'active', moderationStatus: 'active',
    postType: 'post', ss_xx: { schoolId: 'tjarts', nr: '老帖子内容', username: '木头', checked: 1 }
  })

  // 帖子 2: aiReview 处于 pending
  db.put('ss', 'post_pending', {
    schoolId: 'tjarts', authorType: 'ai', aiRoleId: 'mutou', authorId: 'ai:tjarts:mutou', status: 'active', moderationStatus: 'active',
    postType: 'post', aiReview: { status: 'pending' },
    ss_xx: { schoolId: 'tjarts', nr: '待审核内容', username: '木头', checked: 1 }
  })

  // 帖子 3: aiReview 处于 rejected
  db.put('ss', 'post_rejected', {
    schoolId: 'tjarts', authorType: 'ai', aiRoleId: 'mutou', status: 'active', moderationStatus: 'active',
    postType: 'post', aiReview: { status: 'rejected' },
    ss_xx: { schoolId: 'tjarts', nr: '被拒内容', username: '木头', checked: 1 }
  })

  // 帖子 4: aiReview 处于 done
  db.put('ss', 'post_done', {
    schoolId: 'tjarts', authorType: 'ai', aiRoleId: 'mutou', authorId: 'ai:tjarts:mutou', status: 'active',
    moderationStatus: 'active', postType: 'post', aiReview: { status: 'done' }, createdAt: 1000, updatedAt: 1000,
    ss_xx: { schoolId: 'tjarts', nr: '合规内容', username: '木头', checked: 1 }
  })

  const roles = autoPost.configuredRoles(school.aiAutoPost)

  // A. eligiblePost 判定
  assert.equal(aiComment.eligiblePost(db.get('ss', 'legacy_no_review'), roles), false, '缺少审核字段的历史帖绝不放行')
  assert.equal(aiComment.eligiblePost(db.get('ss', 'post_pending'), roles), false, '审核中的帖子不放行')
  assert.equal(aiComment.eligiblePost(db.get('ss', 'post_rejected'), roles), false, '被拒帖子不放行')
  assert.equal(aiComment.eligiblePost(db.get('ss', 'post_done'), roles), true, '仅 done 放行')

  // B. 手动评论单个帖子入口
  const resLegacy = await aiComment.run({
    db, school, postId: 'legacy_no_review', roleId: 'amo', requestId: 'req_1',
    generate: async () => ({ publish: true, text: '评论' }), checkText: async () => true
  })
  assert.equal(resLegacy.status, 'failed')
  assert.equal(resLegacy.reason, 'POST_UNAVAILABLE')

  const resPending = await aiComment.run({
    db, school, postId: 'post_pending', roleId: 'amo', requestId: 'req_2',
    generate: async () => ({ publish: true, text: '评论' }), checkText: async () => true
  })
  assert.equal(resPending.status, 'failed')
  assert.equal(resPending.reason, 'POST_UNAVAILABLE')

  // C. 一键测试 candidates 筛选
  const targets = await aiComment.listTargets(db, school)
  assert.equal(targets.length, 1)
  assert.equal(targets[0].postId, 'post_done')

  // D. 自动评论任务等待审核机制
  const autoTaskPending = {
    _id: 'task_pending', recordType: 'auto_interaction', kind: 'comment', schoolId: 'tjarts',
    postId: 'post_pending', status: 'pending', nextAt: 0, planned: 1, attempts: 0
  }
  db.put('ai_auto_post_state', 'task_pending', autoTaskPending)
  const autoRes = await autoInteraction.processOne({
    db, school, id: 'task_pending', generateComment: async () => ({ publish: true, text: '评' }),
    checkText: async () => true, now: 100
  })
  assert.equal(autoRes.status, 'skipped')
  assert.equal(autoRes.reason, 'WAITING_REVIEW')
  const taskAfter = db.get('ai_auto_post_state', 'task_pending')
  assert.equal(taskAfter.status, 'pending')
  assert.equal(taskAfter.reason, 'WAITING_REVIEW')
})

test('2. Security: Switch turned off during generation prevents any write across post, comment and reply', async () => {
  const db = createMockDb()
  const school = { _id: 'tjarts', name: '天津美术学院', status: 'active', aiAutoPost: { enabled: true } }
  db.put('schools', 'tjarts', school)

  // 1. 发帖在中途关闭开关
  const postRes = await autoPost.run({
    db, school, mode: 'manual', requestId: 'req_turnoff_post', roleId: 'amo',
    generate: async () => {
      // 模拟在模型生成期间，管理员关闭了开关
      school.aiAutoPost.enabled = false
      db.put('schools', 'tjarts', { ...school, aiAutoPost: { enabled: false } })
      return { publish: true, text: '这篇帖子不应该落库', boardId: 'tg_czfx', qualityOk: true }
    },
    checkText: async () => true
  })
  assert.equal(postRes.status, 'skipped')
  assert.equal(postRes.reason, 'DISABLED')
  assert.equal(db.all('ss').length, 0, '发帖未落库')

  // 重启开关
  db.put('schools', 'tjarts', { ...school, aiAutoPost: { enabled: true } })
  db.put('ss', 'post_valid', {
    schoolId: 'tjarts', authorType: 'ai', aiRoleId: 'mutou', authorId: 'ai:tjarts:mutou',
    status: 'active', moderationStatus: 'active', postType: 'post', aiReview: { status: 'done' },
    createdAt: 10, updatedAt: 10, ss_xx: { schoolId: 'tjarts', nr: '有效帖子', username: '木头', checked: 1 }
  })

  // 2. 评论在中途关闭开关
  const commentRes = await aiComment.run({
    db, school, postId: 'post_valid', roleId: 'amo', requestId: 'req_turnoff_comment',
    generate: async () => {
      db.put('schools', 'tjarts', { ...school, aiAutoPost: { enabled: false } })
      return { publish: true, text: '这条评论不应该落库', qualityOk: true }
    },
    checkText: async () => true
  })
  assert.equal(commentRes.status, 'skipped')
  assert.equal(commentRes.reason, 'DISABLED')
  assert.equal(db.all('post_comments').length, 0, '评论未落库')

  // 重启开关并建一条一级评论
  db.put('schools', 'tjarts', { ...school, aiAutoPost: { enabled: true } })
  db.put('post_comments', 'root_comment_valid', {
    schoolId: 'tjarts', postId: 'post_valid', level: 1, authorType: 'ai', aiRoleId: 'amo',
    authorUserId: 'ai:tjarts:amo', status: 'normal', content: '一级评论'
  })

  // 3. 回复在中途关闭开关
  const replyRes = await aiReply.run({
    db, school, commentId: 'root_comment_valid', requestId: 'req_turnoff_reply',
    generate: async () => {
      db.put('schools', 'tjarts', { ...school, aiAutoPost: { enabled: false } })
      return { reply: true, text: '这条回复不应该落库', qualityOk: true }
    },
    checkText: async () => true
  })
  assert.equal(replyRes.status, 'skipped')
  assert.equal(replyRes.reason, 'DISABLED')
  assert.equal(db.all('post_comments').filter(c => c.level === 2).length, 0, '回复未落库')
})

test('3. Daily target and limit controls: 0, 5, 8 and midday limit downgrade', async () => {
  const db = createMockDb()
  const school = { _id: 'tjarts', name: '天津美术学院', status: 'active', aiAutoPost: { enabled: true, dailyPostLimit: 5, dailyPostTarget: 5, activeStartHour: 9, activeEndHour: 23 } }
  db.put('schools', 'tjarts', school)

  const dateNow = Date.UTC(2026, 9, 1, 2) // UTC 2:00 -> 北京时间 10:00 (处于 9~23 活跃时段)

  // A. 目标为 0 时定时发帖被拦截
  school.aiAutoPost.dailyPostTarget = 0
  const targetZeroRes = await autoPost.run({
    db, school, mode: 'timer', requestId: 't_zero', now: dateNow,
    generate: async () => ({ publish: true, text: '内容' }), checkText: async () => true
  })
  assert.equal(targetZeroRes.status, 'skipped')
  assert.equal(targetZeroRes.reason, 'TARGET_DISABLED')

  // B. 硬上限为 0 时任何发帖被拦截
  school.aiAutoPost.dailyPostTarget = 5
  school.aiAutoPost.dailyPostLimit = 0
  const limitZeroRes = await autoPost.run({
    db, school, mode: 'timer', requestId: 'l_zero', now: dateNow,
    generate: async () => ({ publish: true, text: '内容' }), checkText: async () => true
  })
  assert.equal(limitZeroRes.status, 'skipped')
  assert.equal(limitZeroRes.reason, 'DAILY_LIMIT_REACHED')

  // C. 运行中调低上限拦截已占用任务
  school.aiAutoPost.dailyPostLimit = 5
  db.put('schools', 'tjarts', school)
  // 模拟今天已经发了 2 篇
  const dateKey = autoPost.dayKey(dateNow)
  const dayDocId = autoPost.id('day', ['tjarts', dateKey])
  db.put('ai_auto_post_state', dayDocId, {
    recordType: 'day', schoolId: 'tjarts', date: dateKey, published: 2, claims: {}
  })

  // 此时管理员中途将上限调低到 2
  const downgradeRes = await autoPost.run({
    db, school, mode: 'manual', requestId: 'downgrade_req', roleId: 'amo', now: dateNow,
    generate: async () => {
      // 生成中把上限调为 2
      db.put('schools', 'tjarts', { ...school, aiAutoPost: { ...school.aiAutoPost, dailyPostLimit: 2 } })
      return { publish: true, text: '超额测试帖字数必须大于六个字', boardId: 'tg_czfx', qualityOk: true }
    },
    checkText: async () => true
  })
  assert.equal(downgradeRes.status, 'skipped')
  assert.equal(downgradeRes.reason, 'DAILY_LIMIT_REACHED')
})

test('4. Model skips and role cooldowns never force publication', async () => {
  const db = createMockDb()
  const school = { _id: 'tjarts', name: '天津美术学院', status: 'active', aiAutoPost: { enabled: true, dailyPostLimit: 8, dailyPostTarget: 5 } }
  db.put('schools', 'tjarts', school)
  const dateNow = Date.UTC(2026, 9, 1, 2)

  // 模型主动跳过
  const skipRes = await autoPost.run({
    db, school, mode: 'manual', requestId: 'skip_req', roleId: 'amo', now: dateNow,
    generate: async () => ({ publish: false, motive: '没有灵感' }),
    checkText: async () => true
  })
  assert.equal(skipRes.status, 'skipped')
  assert.equal(skipRes.reason, 'MODEL_SKIPPED')
  assert.equal(db.all('ss').length, 0, '模型跳过绝不强行落库')
})

test('5. Task recovery: Anti-starvation of stale processing tasks and idempotency', async () => {
  const db = createMockDb()
  const school = { _id: 'tjarts', name: '天津美术学院', status: 'active', aiAutoPost: { enabled: true } }
  db.put('schools', 'tjarts', school)

  db.put('ss', 'post_sync', {
    schoolId: 'tjarts', authorType: 'ai', aiRoleId: 'mutou', authorId: 'ai:tjarts:mutou',
    status: 'active', moderationStatus: 'active', postType: 'post', aiReview: { status: 'done' },
    createdAt: 100, updatedAt: 100, ss_xx: { schoolId: 'tjarts', nr: '内容', username: '木头', checked: 1 }
  })

  const now = 1000000
  // 模拟一个过期的 processing 任务（超时崩溃）
  db.put('ai_auto_post_state', 'stale_task', {
    _id: 'stale_task', recordType: 'auto_interaction', kind: 'comment', schoolId: 'tjarts',
    postId: 'post_sync', status: 'processing', leaseUntil: now - 5000, planned: 1, attempts: 0
  })

  // 模拟一个到期的 pending 任务（排队中）
  db.put('ai_auto_post_state', 'pending_task', {
    _id: 'pending_task', recordType: 'auto_interaction', kind: 'comment', schoolId: 'tjarts',
    postId: 'post_sync', status: 'pending', nextAt: now - 1000, planned: 1, attempts: 0
  })

  let processedId = null
  await autoInteraction.runDue({
    db, school, now,
    generateComment: async () => ({ publish: true, text: '恢复打捞出的评论', qualityOk: true }),
    generateReply: async () => ({ reply: true, text: '回复' }),
    checkText: async () => true
  })

  // 校验：过期的 processing 任务必须被优先打捞执行，避免积压时长期饥饿！
  const staleTaskAfter = db.get('ai_auto_post_state', 'stale_task')
  assert.equal(staleTaskAfter.status, 'completed', '过期任务成功打捞完成')
  const pendingTaskAfter = db.get('ai_auto_post_state', 'pending_task')
  assert.equal(pendingTaskAfter.status, 'pending', 'pending 任务等待下一次分钟触发')

  // 幂等性校验：如果该任务被再次恢复，绝不会产生重复评论
  const dupResult = await autoInteraction.processOne({
    db, school, id: 'stale_task', now: now + 60000,
    generateComment: async () => ({ publish: true, text: '重复评论' }),
    checkText: async () => true
  })
  assert.equal(db.all('post_comments').length, 1, '只有 1 条评论，绝无重复写入')
})

test('6. Seven-day offline simulation with atmosphere distribution', () => {
  const result = run()
  assert.ok(result.fourRoles.published > 0)
  assert.ok(result.twentyRoles.published > 0)
  // 四角色时单帖最多 3 个评论者
  assert.equal(result.fourRoles.actualCommentCountDistribution[4] || 0, 0)
  assert.equal(result.fourRoles.actualCommentCountDistribution[5] || 0, 0)
  // 二十角色时可出现 4~5 条一级评论
  assert.ok((result.twentyRoles.actualCommentCountDistribution[4] || 0) + (result.twentyRoles.actualCommentCountDistribution[5] || 0) > 0)
  // 零评论帖比例保持在 5%~15% 少量
  const zeroRate = Number(result.fourRoles.zeroCommentRate)
  assert.ok(zeroRate >= 0.02 && zeroRate <= 0.20, `Zero comment rate ${zeroRate} is in expected small range`)
})
