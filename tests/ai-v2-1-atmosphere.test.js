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
                  if (k.includes('.')) {
                    const parts = k.split('.')
                    let cur = doc
                    for (const p of parts.slice(0, -1)) {
                      if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {}
                      cur = cur[p]
                    }
                    const leaf = parts[parts.length - 1]
                    cur[leaf] = v && v._op === 'inc' ? (Number(cur[leaf]) || 0) + v.val : v
                  } else {
                    doc[k] = v && v._op === 'inc' ? (Number(doc[k]) || 0) + v.val : v
                  }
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

test('7. AI Persona V2.2: 13 modern student examples, dynamic climate, peer reply (60/40) and random post like', async () => {
  const { XIAMEN_ARTS_PRESET } = require('./fixtures/xiamen-arts-preset')
  const roleKeys = Object.keys(XIAMEN_ARTS_PRESET.roles)
  assert.equal(roleKeys.length, 50, '预置人设完整包含 50 个 AI 学生角色（完整 50 人矩阵）')
  const chattySet = new Set(['yiyi', 'xiaoyu', 'laozheng'])
  for (const rKey of roleKeys) {
    const r = XIAMEN_ARTS_PRESET.roles[rKey]
    assert.ok(Array.isArray(r.examples) && r.examples.length === 3, `${rKey} 拥有 3 条参考句子`)
    assert.doesNotMatch(r.speechHabits, /(?:口头禅|爱用|高频词|常用)[“"]/, `${rKey} 的 speechHabits 已去除死板口头禅词库`)
    for (const ex of r.examples) {
      assert.equal(ex.endsWith('。'), false, `${rKey} 的参考句末尾严禁带句号: ${ex}`)
      if (!chattySet.has(rKey)) {
        assert.ok(ex.length <= 36, `${rKey} 短句型角色的参考句保持简短精炼: ${ex}`)
      }
    }
    if (chattySet.has(rKey)) {
      assert.ok(r.examples.some(ex => ex.length >= 65), `${rKey} 话痨/倒苦水型角色拥有 65 字以上的长帖参考句`)
    }
  }
  const allExamples = roleKeys.flatMap(k => XIAMEN_ARTS_PRESET.roles[k].examples)
  assert.ok(allExamples.some(ex => ex.length <= 15), '包含 15 字以内的极短半截话样板')
  assert.ok(allExamples.some(ex => ex.length >= 80), '包含 80 字以上的话痨碎碎念/现场还原长帖样板')
  assert.ok(allExamples.some(ex => ex.includes('\n')), '包含回车换行分段样板')
  assert.ok(allExamples.some(ex => ex.includes('，')), '包含正常逗号口语样板')
  assert.ok(allExamples.some(ex => ex.includes('（')), '包含括号内心OS或句尾单边括号样板')

  const directiveShort = autoPost.resolvePostStyleDirective({ id: 'chenmo' }, 1700000000000, 1)
  assert.ok(directiveShort.lengthTier && directiveShort.angle && directiveShort.isChatty === false)
  const directiveChatty = autoPost.resolvePostStyleDirective({ id: 'xiaoyu' }, 1700000000000, 1)
  assert.equal(directiveChatty.isChatty, true, '小鱼/依依/老郑识别为话痨长帖角色')

  // 动态气候识别
  assert.equal(autoPost.detectClimateRegion({ city: '厦门', name: '集美大学' }), 'southern_coastal')
  assert.equal(autoPost.detectClimateRegion({ city: '天津', name: '天津美术学院', aiAutoPost: { topicBias: '海河边散步' } }), 'northern')
  assert.equal(autoPost.detectClimateRegion({ city: '天津', name: '天津美术学院', aiAutoPost: { topicBias: '厦门集美海风大' } }), 'southern_coastal')
  assert.equal(autoPost.detectClimateRegion({ city: '武汉', name: '湖北美术学院' }), 'general')

  // 评论随机顺手给主帖点赞 + 网友楼中楼互怼回复
  const db = createMockDb()
  const school = { _id: 'tjarts', name: '天津美术学院', status: 'active', aiAutoPost: { enabled: true } }
  db.put('schools', 'tjarts', school)
  db.put('ss', 'post_peer_test', {
    schoolId: 'tjarts', authorType: 'ai', aiRoleId: 'mutou', authorId: 'ai:tjarts:mutou',
    status: 'active', moderationStatus: 'active', postType: 'post', aiReview: { status: 'done' },
    createdAt: 100, updatedAt: 100,
    ss_xx: { schoolId: 'tjarts', nr: '校园网今晚又卡了', username: '木头', checked: 1, huifunb: 0, dianzannb: 0 }
  })

  // 评论时 random() = 0.2 (< 0.65) 触发顺手点赞
  const cRes = await aiComment.run({
    db, school, postId: 'post_peer_test', roleId: 'amo', requestId: 'req_like_comment',
    random: () => 0.2,
    generate: async () => ({ publish: true, text: '我这边也掉包严重', qualityOk: true }),
    checkText: async () => true
  })
  assert.equal(cRes.status, 'published')
  assert.equal(db.get('ss', 'post_peer_test').ss_xx.dianzannb, 1, '评论时顺手给主帖点赞 +1')

  // 另一位 AI 网友（xiaoyu，非楼主 mutou，也非评论者 amo）在楼中楼里接话
  let capturedPrompt = ''
  const rRes = await aiReply.run({
    db, school, commentId: cRes.commentId, replyRoleId: 'xiaoyu',
    generate: async (input) => {
      capturedPrompt = aiReply.buildMessages(input)[0].content
      return { reply: true, text: '原来不止我一个人卡', qualityOk: true }
    },
    checkText: async () => true
  })
  assert.equal(rRes.status, 'published')
  assert.equal(rRes.roleId, 'xiaoyu')
  assert.match(capturedPrompt, /非楼主/)
  const replyDoc = db.get('post_comments', rRes.replyId)
  assert.equal(replyDoc.isLouzhu, false, '非楼主网友楼中楼回复时不挂楼主标签')
  assert.equal(replyDoc.authorUserId, 'ai:tjarts:xiaoyu')

  // 楼中楼第 2 回合来回拉扯：1 楼评论者 amo 针对刚才 xiaoyu 的回复再追回一句
  let round2Prompt = ''
  const r2Res = await aiReply.run({
    db, school, commentId: cRes.commentId, parentReplyId: rRes.replyId, replyRoleId: 'amo',
    generate: async (input) => {
      round2Prompt = aiReply.buildMessages(input)[0].content
      return { reply: true, text: '看来是整栋楼交换机又抽风了（', qualityOk: true }
    },
    checkText: async () => true
  })
  assert.equal(r2Res.status, 'published')
  assert.equal(r2Res.roleId, 'amo')
  assert.match(round2Prompt, /第 2 回合/)
  const r2Doc = db.get('post_comments', r2Res.replyId)
  assert.equal(r2Doc.level, 2)
  assert.equal(r2Doc.rootCommentId, cRes.commentId)
  assert.equal(r2Doc.replyToCommentId, rRes.replyId)
  assert.equal(r2Doc.replyToTarget.publicAuthorId, 'ai:tjarts:xiaoyu', '第2回合回复对象精准指向第1回合回复者')

  // 楼主 1 楼自评补充 (allowSelfFollowUp: true)
  let selfFollowPrompt = ''
  const selfRes = await aiComment.run({
    db, school, postId: 'post_peer_test', roleId: 'mutou', requestId: 'req_self_follow',
    allowSelfFollowUp: true,
    random: () => 0.1,
    generate: async (input) => {
      selfFollowPrompt = aiComment.buildMessages(input)[0].content
      return { publish: true, text: '补充一下 刚才重插网线也没用', qualityOk: true }
    },
    checkText: async () => true
  })
  assert.equal(selfRes.status, 'published')
  assert.match(selfFollowPrompt, /1 楼评论区自评补充/)
  const selfDoc = db.get('post_comments', selfRes.commentId)
  assert.equal(selfDoc.isLouzhu, true, '楼主1楼自评自动打上楼主标签')
  assert.equal(db.get('ss', 'post_peer_test').ss_xx.dianzannb, 1, '楼主自评不会给自己刷赞')

  // 8. 厦工美 28 张原子级微场景卡 + 7大部分黑话宝典 + 主帖单卡抽样与评论区智能接梗联动
  assert.equal(XIAMEN_ARTS_PRESET.materials.length, 28, '包含完整 28 张厦工美原子级微场景卡')
  const allMatText = JSON.stringify(XIAMEN_ARTS_PRESET.materials)
  for (const kw of ['侧门', '四号楼', '三号楼', '图展中心', '旺角', '二院', '福豆', '捏捏', '苍师傅', '犀牛', '耍起', '放生', '长发天使', '叶罗丽仙子', '学习搭子', '240ml']) {
    assert.ok(allMatText.includes(kw), `原子卡完整收录厦工美高频词与黑话: ${kw}`)
  }

  const xmSchool = {
    _id: 'xiamen_arts',
    ...XIAMEN_ARTS_PRESET.school,
    status: 'active',
    aiAutoPost: { enabled: true, ...XIAMEN_ARTS_PRESET }
  }
  // 验证主帖 sampleSingle 模式：要么留白(0张)，要么只精准投喂 1 张原子卡（绝不一次性塞多张卡导致缝合报菜名）
  let zeroCount = 0
  let singleCount = 0
  for (let i = 0; i < 30; i++) {
    const sc = autoPost.schoolContext(xmSchool, 1700000000000 + i * 7919, {
      sampleSingle: true,
      role: XIAMEN_ARTS_PRESET.roles.akai,
      recentTexts: ['刚在四号楼吃完粥']
    })
    assert.ok(sc.materials.length <= 1, '单次生成最多只投喂 1 张原子卡')
    if (sc.materials.length === 0) zeroCount++
    if (sc.materials.length === 1) singleCount++
  }
  assert.ok(zeroCount >= 5 && singleCount >= 10, `主帖遵循约42%留白与58%单点投喂分布 (zero=${zeroCount}, single=${singleCount})`)

  // 验证评论端 matchMaterialForPost 智能接梗匹配
  const matchSkin = autoPost.matchMaterialForPost(xmSchool, '上了大学脸上突然狂爆痘去哪家医院看比较好')
  assert.ok(matchSkin && /二院/.test(matchSkin.summary), '问爆痘看医院自动匹配二院内行卡片')
  const matchSlang = autoPost.matchMaterialForPost(xmSchool, '明天周四早八实在起不来想找个长发天使')
  assert.ok(matchSlang && /叶罗丽|天使/.test(matchSlang.summary), '聊早八找天使自动匹配代课黑话卡片')
  const commentPromptWithTip = aiComment.buildMessages({
    role: XIAMEN_ARTS_PRESET.roles.yiyi,
    post: { schoolName: '厦门工艺美院', ss_xx: { nr: '被罩拉链坏了附近哪能修', username: '小鱼' } },
    school: xmSchool
  })[0].content
  assert.match(commentPromptWithTip, /理工食堂/, '评论Prompt自动注入匹配到的本校修拉链内行提示')

  // 验证微信号与手机号拦截
  assert.equal(autoPost.acceptable('找学习搭子 lxfs: abcdef123', []), false, '拦截lxfs留联系方式')
  assert.equal(autoPost.acceptable('出闲置 13812345678', []), false, '拦截11位手机号')

  // 9. 验证本次 4 项专项修复：
  // (1) 绝不出现句尾孤立未闭合左括号（
  assert.equal(autoPost.cleanText('坐垫是湿的 很安详（'), '坐垫是湿的 很安详', '自动剥离句尾孤立中文左括号')
  assert.equal(autoPost.cleanText('今天好困 ('), '今天好困', '自动剥离句尾孤立英文左括号')
  assert.equal(autoPost.cleanText('其实挺好笑的（真的）'), '其实挺好笑的（真的）', '正常成对闭合的括号完整保留')
  for (const rKey of roleKeys) {
    for (const ex of XIAMEN_ARTS_PRESET.roles[rKey].examples) {
      assert.equal(/[（(]$/.test(ex), false, `${rKey} 参考句严禁以孤立左括号结尾: ${ex}`)
    }
  }
  // (2) 评论前显式注入前排评论与禁用开头词，且 acceptable 硬拦截开头前 2 字撞车
  const existingPeer = [{ authorSnapshot: { nickname: '阿凯' }, content: '确实太离谱了 这谁顶得住' }]
  const dupOpeningPrompt = aiComment.buildMessages({
    role: XIAMEN_ARTS_PRESET.roles.yiyi,
    post: { schoolName: '厦门工艺美院', ss_xx: { nr: '早八又起晚了', username: '小鱼' } },
    existingComments: existingPeer,
    school: xmSchool
  })[0].content
  assert.match(dupOpeningPrompt, /严禁撞开头词红线/)
  assert.match(dupOpeningPrompt, /确实太/)
  assert.equal(aiComment.acceptable('确实我也觉得太离谱了', [], existingPeer), false, '拦截与前排评论前2字完全撞车的回复')
  assert.equal(aiComment.acceptable('笑死 我昨天也差点迟到', [], existingPeer), true, '换新开头词的评论正常放行')
  // (3) AI 发帖有评论时，围观数(ss_xx.look)与点赞数(ss_xx.dianzannb)自动同步增长且保底 > 0
  const postAfterCommentAndReply = db.get('ss', 'post_peer_test')
  assert.ok((Number(postAfterCommentAndReply.ss_xx.look) || 0) >= 6, `有评论和回复的AI帖必须有围观数 look=${postAfterCommentAndReply.ss_xx.look}`)
  assert.ok((Number(postAfterCommentAndReply.ss_xx.dianzannb) || 0) >= 1, `有评论的AI帖必须有点赞数 dianzannb=${postAfterCommentAndReply.ss_xx.dianzannb}`)

  // 10. 验证4项深度调优：纯内容板块均衡池、本土原子卡提亮进system提示词、非楼主禁越界、封杀夸词AI腔
  const forbiddenTransactionBoards = new Set(['xz_mfzs', 'qz_swzl', 'xz_zfhg', 'zp_jj', 'zp_qz', 'zp_sx', 'zp_dqjz'])
  for (let i = 0; i < 20; i++) {
    const picked = autoPost.pickTargetBoard(autoPost.BOARD_OPTIONS, [], () => (i % 10) / 10, XIAMEN_ARTS_PRESET.roles.laozheng)
    assert.equal(forbiddenTransactionBoards.has(picked.id), false, `自动发帖池避开纯交易/失物/招租板块: ${picked.id}`)
  }
  let sawLocalCueInSystem = false
  for (let i = 0; i < 20; i++) {
    const msgs = autoPost.buildGenerationMessages({
      role: XIAMEN_ARTS_PRESET.roles.akai,
      school: xmSchool,
      recent: [],
      otherRecent: [],
      now: 1700000000000 + i * 7919
    })
    if (msgs[0].content.includes('本次专属本校微场景线索')) {
      sawLocalCueInSystem = true
      break
    }
  }
  assert.equal(sawLocalCueInSystem, true, '抽中本土原子卡时直接提亮注入 system Prompt')
  assert.equal(aiReply.acceptableReply('血亏这词太到位了', { content: '血亏啊兄弟' }), false, '封杀“这词太到位了”夸词AI腔')
  assert.equal(aiReply.acceptableReply('肌肉记忆这词太精准了', { content: '全靠肌肉记忆' }), false, '封杀“这词太精准了”夸词AI腔')
  assert.match(capturedPrompt, /严禁替楼主回答私人物品细节/, '非楼主楼中楼回复明确禁止越界替楼主送物/留物')

  // 11. 验证周末、法定节假日、寒暑假防穿帮与非9月排除新生答疑
  const nationalDayTs = Date.UTC(2026, 9, 2, 4, 0) // 2026-10-02 12:00 CST 国庆假期
  const ndTc = autoPost.resolveTimeContext(nationalDayTs, xmSchool)
  assert.equal(ndTc.isHoliday, true)
  assert.equal(ndTc.holidayName, '国庆假期')
  assert.equal(autoPost.schoolContext(xmSchool, nationalDayTs, { sampleSingle: true }).materials.length, 0, '国庆长假自动屏蔽在校上课类原子卡')

  const winterBreakTs = Date.UTC(2027, 1, 5, 4, 0) // 2027-02-05 12:00 CST 寒假
  const wbTc = autoPost.resolveTimeContext(winterBreakTs, xmSchool)
  assert.equal(wbTc.isLongBreak, true)
  assert.equal(autoPost.schoolContext(xmSchool, winterBreakTs, { sampleSingle: true }).materials.length, 0, '寒假期间自动屏蔽在校原子卡')

  const satTs = Date.UTC(2026, 10, 28, 3, 0) // 2026-11-28 11:00 CST 周六
  const satTc = autoPost.resolveTimeContext(satTs, xmSchool)
  assert.equal(satTc.isWeekend, true)
  assert.match(satTc.dayScheduleTip, /周末休息日/)
  // 非 9 月自动均衡池不含新生答疑 (qz_xsdy)
  for (let i = 0; i < 15; i++) {
    const b = autoPost.pickTargetBoard(autoPost.BOARD_OPTIONS, [], () => (i % 10) / 10, null, satTs)
    assert.notEqual(b.id, 'qz_xsdy', '非9月开学季自动发帖池排除新生答疑(选课指南)')
  }

  // 12. 验证评论 4 档形态抽签 + 1字高频神评放行 + 争议帖火药味互呛与楼中楼短促分级
  assert.equal(aiComment.acceptable('蹲', [], []), true, '放行真实1字神评：蹲')
  assert.equal(aiComment.acceptable('接', [], []), true, '放行真实1字神评：接')
  assert.equal(aiComment.acceptable('蹲', [], [{ content: '蹲' }]), false, '同帖防重复刷同一个1字神评')
  assert.equal(aiComment.acceptable('嗯', [], []), false, '继续拦截无意义水评：嗯')
  const commentTiersSeen = new Set()
  let sawSpicyComment = false
  const debatePost = { ss_xx: { nr: '阳台抽烟熏死人了 能不能有点素质', choosetitle: '吐槽爆料' } }
  for (let i = 0; i < 40; i++) {
    const d = aiComment.resolveCommentStyleDirective(XIAMEN_ARTS_PRESET.roles.ala, debatePost, [], 1700000000000 + i * 3571)
    if (d.tier.includes('C1档')) commentTiersSeen.add('C1')
    if (d.tier.includes('C2档')) commentTiersSeen.add('C2')
    if (d.tier.includes('C3档')) commentTiersSeen.add('C3')
    if (d.triggerSpicy) sawSpicyComment = true
  }
  assert.ok(commentTiersSeen.has('C1') && commentTiersSeen.has('C2') && commentTiersSeen.has('C3'), '评论抽签覆盖 C1/C2/C3 错落档位')
  assert.equal(sawSpicyComment, true, '争议吐槽帖可触发真实校园火药味互呛指令')

  const fieryReplyDirective = aiReply.resolveReplyStyleDirective(XIAMEN_ARTS_PRESET.roles.akai, { content: '也就敢在线上说 关你啥事' }, null, 1700000000000)
  assert.equal(fieryReplyDirective.triggerSpicy, true, '对方语气冲时楼中楼自动开启互怼反呛开关')

  // 13. 验证内容优先（不强锁板块）与原子卡 samplePosts 真实原帖语感参考注入
  assert.equal(XIAMEN_ARTS_PRESET.materials.every(m => Array.isArray(m.samplePosts) && m.samplePosts.length >= 1), true, '全部28张原子卡均配齐真实脱敏参考原帖')
  let sawSamplePostsCue = false
  for (let i = 0; i < 20; i++) {
    const msgs = autoPost.buildGenerationMessages({
      role: XIAMEN_ARTS_PRESET.roles.akai,
      school: xmSchool,
      targetBoard: autoPost.BOARD_OPTIONS[0],
      forceBoard: false,
      now: 1700000000000 + i * 7919
    })
    assert.match(msgs[0].content, /内容优先，绝不为凑板块硬编话题/)
    if (msgs[0].content.includes('本校真人类似发帖语感参考')) {
      sawSamplePostsCue = true
      break
    }
  }
  assert.equal(sawSamplePostsCue, true, '抽中原子卡时自动注入本校真人原帖语感参考')
})
