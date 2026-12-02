const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const aiComment = require('../cloudfunctions/aiAutoPost/ai-comment')
const aiReply = require('../cloudfunctions/aiAutoPost/ai-reply')
const autoPost = require('../cloudfunctions/aiAutoPost/auto-post')
const commentService = require('../miniprogram/services/comment-service')

function database() {
  const tables = new Map()
  const writes = []
  let failAdminLog = false
  let queue = Promise.resolve()
  const clone = value => JSON.parse(JSON.stringify(value))
  const table = (name, view = tables) => {
    if (!view.has(name)) view.set(name, new Map())
    return view.get(name)
  }
  function context(view, log) {
    return {
      command: { inc: n => ({ increment: n }) },
      collection(name) {
        return {
          doc(id) {
            return {
              async get() {
                const row = table(name, view).get(id)
                if (!row) throw Object.assign(new Error('document not exists'), { code: 'DOCUMENT_NOT_FOUND' })
                return { data: { ...clone(row), _id: id } }
              },
              async set({ data }) {
                if (name === 'admin_logs' && failAdminLog) throw new Error('ADMIN_LOG_FAILED')
                if (Object.prototype.hasOwnProperty.call(data, '_id')) throw new Error('CANNOT_SET_ID')
                table(name, view).set(id, clone(data))
                log.push([name, id, 'set'])
              },
              async update({ data }) {
                const row = table(name, view).get(id)
                if (!row) throw new Error('document not exists')
                const next = clone(row)
                for (const [key, value] of Object.entries(data)) {
                  const parts = key.split('.')
                  let owner = next
                  for (const part of parts.slice(0, -1)) owner = owner[part]
                  const leaf = parts.at(-1)
                  owner[leaf] = value && value.increment !== undefined
                    ? (Number(owner[leaf]) || 0) + value.increment : value
                }
                table(name, view).set(id, next)
                log.push([name, id, 'update'])
              }
            }
          },
          async add({ data }) {
            const id = data._id
            if (table(name, view).has(id)) throw new Error('duplicate key')
            table(name, view).set(id, clone(data))
            log.push([name, id, 'add'])
          },
          where(query) {
            let sortField = ''
            let sortDirection = 'asc'
            let max = Infinity
            const builder = {
              orderBy(field, direction) { sortField = field; sortDirection = direction; return builder },
              limit(n) { max = n; return builder },
              async get() {
                const rows = [...table(name, view).entries()]
                  .map(([id, row]) => ({ ...clone(row), _id: id }))
                  .filter(row => Object.entries(query).every(([key, val]) => row[key] === val))
                if (sortField) rows.sort((a, b) => sortDirection === 'desc'
                  ? (Number(b[sortField]) || 0) - (Number(a[sortField]) || 0)
                  : (Number(a[sortField]) || 0) - (Number(b[sortField]) || 0))
                return { data: rows.slice(0, max) }
              }
            }
            return builder
          }
        }
      }
    }
  }
  const db = context(tables, writes)
  db.tables = tables
  db.writes = writes
  db.put = (name, id, value) => table(name).set(id, clone(value))
  db.get = (name, id) => table(name).get(id)
  db.rows = name => [...table(name).values()]
  db.failAdminLog = () => { failAdminLog = true }
  db.runTransaction = fn => {
    const task = queue.then(async () => {
      const snapshot = new Map([...tables].map(([name, rows]) => [name,
        new Map([...rows].map(([id, row]) => [id, clone(row)]))]))
      const staged = []
      const result = await fn(context(snapshot, staged))
      tables.clear()
      for (const [name, rows] of snapshot) tables.set(name, rows)
      writes.push(...staged)
      return result
    })
    queue = task.catch(() => {})
    return task
  }
  return db
}

const school = { _id: 'tjarts', name: '天津美术学院', status: 'active', aiAutoPost: { enabled: true } }
function post(overrides = {}) {
  return { _id: 'ai-post-1', schoolId: 'tjarts', schoolName: school.name,
    authorType: 'ai', aiRoleId: 'amo', postType: 'post', status: 'active',
    moderationStatus: 'active', updatedAt: 100, aiReview: { status: 'done' },
    ss_xx: { schoolId: 'tjarts', username: '阿墨', nr: '这个游戏的地图设计，两种版本你更喜欢哪一种？',
      choosetitle: '电子游戏', huifunb: 0, jubao: [[], 0] }, ...overrides }
}
function preparedDb(value = post()) {
  const db = database()
  db.put('schools', school._id, school)
  db.put('ss', value._id, value)
  return db
}
function run(db, overrides = {}) {
  return aiComment.run({ db, school, postId: 'ai-post-1', roleId: 'xiaoyu',
    requestId: 'comment-1', actorId: 'hq-test-user', generate: async () => ({ publish: true,
      text: '我更喜欢第二版，地图路线清楚一点。', motive: '观点', qualityOk: true }),
    checkText: async () => true, ...overrides })
}

async function preparedReply() {
  const db = preparedDb(post({ authorId: 'ai:tjarts:amo' }))
  const first = await run(db)
  assert.equal(first.status, 'published')
  return { db, rootId: first.commentId }
}

function reply(db, rootId, overrides = {}) {
  return aiReply.run({ db, school, commentId: rootId, actorId: 'hq-test-user',
    generate: async () => ({ reply: true, text: '第二版。出口没那么绕。', qualityOk: true }),
    checkText: async () => true, ...overrides })
}

test('AI comments on an active AI post using Comments V2 and atomically increments the visible count', async () => {
  const db = preparedDb()
  const result = await run(db)
  assert.equal(result.status, 'published')
  const saved = db.rows('post_comments')[0]
  assert.equal(saved.schoolId, 'tjarts')
  assert.equal(saved.postId, 'ai-post-1')
  assert.equal(saved.authorType, 'ai')
  assert.equal(saved.authorUserId, 'ai:tjarts:xiaoyu')
  assert.equal(saved.authorSnapshot.nickname, '小鱼')
  assert.equal(saved.level, 1)
  assert.equal(saved.status, 'normal')
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 1)
  assert.equal(db.rows('admin_logs').length, 1)
  assert.equal(db.rows('admin_logs')[0].actorId, 'hq-test-user')
  assert.equal(db.writes.some(([name]) => name === 'users' || name === 'user_notification_signals'), false)
})

test('human, cross-school, hidden, deleted and rejected posts are never AI comment targets', async () => {
  const variants = [
    { authorType: 'user' }, { schoolId: 'other' }, { status: 'hidden' },
    { status: 'deleted' }, { moderationStatus: 'hidden' },
    { ss_xx: { ...post().ss_xx, nr: '   ' } },
    { aiReview: { status: 'rejected' } }, { aiReview: { status: 'pending' } },
    { aiReview: undefined }, { ss_xx: { ...post().ss_xx, jubao: [[], 10] } }
  ]
  for (const change of variants) {
    const db = preparedDb(post(change))
    const result = await run(db)
    assert.equal(result.reason, 'POST_UNAVAILABLE')
    assert.equal(db.rows('post_comments').length, 0)
    assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, change.ss_xx ? change.ss_xx.huifunb : 0)
  }
  const foreign = await run(preparedDb(), { school: { ...school, _id: 'other' } })
  assert.equal(foreign.reason, 'SCHOOL_UNAVAILABLE')
})

test('post author cannot comment on itself and random choice excludes the author', async () => {
  const db = preparedDb()
  assert.equal((await run(db, { roleId: 'amo' })).reason, 'SELF_COMMENT_DENIED')
  const random = await run(db, { roleId: '', random: () => 0 })
  assert.equal(random.status, 'published')
  assert.notEqual(random.roleId, 'amo')
})

test('same request and same role on one post cannot create duplicate comments', async () => {
  const db = preparedDb()
  let calls = 0
  const generate = async () => { calls++; return { publish: true, text: '我更喜欢第二版，路线更清楚。' } }
  const first = await run(db, { generate })
  const duplicate = await run(db, { generate })
  const nextRequest = await run(db, { requestId: 'comment-2', generate })
  assert.equal(first.status, 'published')
  assert.equal(duplicate.reason, 'ALREADY_COMMENTED')
  assert.equal(nextRequest.reason, 'ALREADY_COMMENTED')
  assert.equal(calls, 1)
  assert.equal(db.rows('post_comments').length, 1)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 1)
})

test('concurrent requests for the same AI role and post write one comment only', async () => {
  const db = preparedDb()
  let release
  const gate = new Promise(resolve => { release = resolve })
  let started
  const entered = new Promise(resolve => { started = resolve })
  const first = run(db, { generate: async () => {
    started()
    await gate
    return { publish: true, text: '第二版地图的出口更好找。' }
  } })
  await entered
  const second = await run(db)
  assert.equal(second.reason, 'IN_PROGRESS')
  release()
  assert.equal((await first).status, 'published')
  assert.equal(db.rows('post_comments').length, 1)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 1)
})

test('model skip, generic comment and safety-check failure leave comments and counters untouched', async () => {
  const db = preparedDb()
  assert.equal((await run(db, { generate: async () => ({ publish: false }) })).reason, 'MODEL_SKIPPED')
  assert.equal((await run(db, { requestId: 'generic', generate: async () => ({ publish: true, text: '确实如此。' }) })).reason, 'LOW_QUALITY')
  assert.equal((await run(db, { requestId: 'unsafe', checkText: async () => false })).reason, 'CONTENT_CHECK_FAILED')
  assert.equal(db.rows('post_comments').length, 0)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 0)
})

test('a short, specific first-level comment is kept intact and still checked for safety', async () => {
  assert.equal(aiComment.acceptable('第二版吧', []), true)
  assert.equal(aiComment.acceptable('哈哈', []), false)
  assert.equal(autoPost.acceptable('第二版吧', []), false)

  const db = preparedDb()
  let checked = ''
  const result = await run(db, { generate: async () => ({ publish: true,
    text: '第二版吧', qualityOk: true }),
  checkText: async text => { checked = text; return true } })
  assert.equal(result.status, 'published')
  assert.equal(checked, '第二版吧')
  assert.equal(db.get('post_comments', result.commentId).content, '第二版吧')
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 1)

  const blocked = preparedDb()
  const denied = await run(blocked, { generate: async () => ({ publish: true,
    text: '第二版吧', qualityOk: true }), checkText: async () => false })
  assert.equal(denied.reason, 'CONTENT_CHECK_FAILED')
  assert.equal(blocked.rows('post_comments').length, 0)
  assert.equal(blocked.get('ss', 'ai-post-1').ss_xx.huifunb, 0)
})

test('changed post cannot receive a stale generated comment', async () => {
  const db = preparedDb()
  const result = await run(db, { generate: async () => {
    db.put('ss', 'ai-post-1', post({ updatedAt: 200 }))
    return { publish: true, text: '我更喜欢第二版，路线更清楚。' }
  } })
  assert.equal(result.reason, 'POST_CHANGED')
  assert.equal(db.rows('post_comments').length, 0)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 0)
})

test('transaction error rolls back comment, count and success record', async () => {
  const db = preparedDb()
  const original = db.collection.bind(db)
  db.collection = name => {
    const col = original(name)
    if (name !== 'ss') return col
    return { ...col, doc(id) {
      const ref = col.doc(id)
      return { ...ref, async update() { throw new Error('WRITE_FAILED') } }
    } }
  }
  // The in-memory transaction uses its own collection facade; use a failing command to exercise rollback.
  db.command.inc = () => { throw new Error('WRITE_FAILED') }
  await assert.rejects(run(db), /WRITE_FAILED/)
  assert.equal(db.rows('post_comments').length, 0)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 0)
})

test('admin audit write failure rolls back AI comment and comment count', async () => {
  const db = preparedDb()
  db.failAdminLog()
  await assert.rejects(run(db), /ADMIN_LOG_FAILED/)
  assert.equal(db.rows('post_comments').length, 0)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 0)
  assert.equal(db.rows('admin_logs').length, 0)
})

test('generation context references exact AI post and recent comments without a second model call', async () => {
  const db = preparedDb()
  db.put('post_comments', 'c_old', { postId: 'ai-post-1', authorUserId: 'ai:tjarts:qiqi',
    level: 1, status: 'normal', content: '第一版更耐看。', createdAt: 80,
    authorSnapshot: { nickname: '七七' } })
  db.put('post_comments', 'c_own', { postId: 'another', authorUserId: 'ai:tjarts:xiaoyu',
    level: 1, status: 'normal', content: '这款配乐很有意思。', createdAt: 70 })
  let input
  const result = await run(db, { generate: async value => {
    input = value
    return { publish: false }
  } })
  assert.equal(result.reason, 'MODEL_SKIPPED')
  const messages = aiComment.buildMessages(input)
  const context = JSON.parse(messages[1].content)
  assert.match(messages[0].content, /回应原帖里的具体话题/)
  assert.match(messages[0].content, /能用一句话说清就别写两句/)
  assert.match(messages[0].content, /短而具体的评论也合格/)
  assert.doesNotMatch(messages[0].content, /完整回答原帖|至少.{0,8}字/)
  assert.equal(context.post.authorType, 'ai')
  assert.equal(context.post.board, '电子游戏')
  assert.equal(context.existingComments[0].text, '第一版更耐看。')
  assert.equal(context.ownRecentComments[0], '这款配乐很有意思。')
})

test('all four comment roles pass their distinct effective voice to the same prompt structure', () => {
  const roles = autoPost.configuredRoles({ roles: { xiaoyu: { voice: '自定义的小鱼语气' } } })
  assert.deepEqual(roles.map(role => role.id), ['amo', 'xiaoyu', 'mutou', 'qiqi'])
  const prompts = roles.map(role => aiComment.buildMessages({ role, post: post() })[1].content)
  assert.equal(new Set(prompts).size, 4)
  assert.match(prompts[1], /自定义的小鱼语气/)
  assert.ok(prompts.every(prompt => prompt.includes('authorType')))
})

test('recent target list contains only eligible same-school AI posts', async () => {
  const db = preparedDb()
  db.put('ss', 'human', post({ _id: 'human', authorType: 'user' }))
  db.put('ss', 'hidden', post({ _id: 'hidden', status: 'hidden' }))
  const list = await aiComment.listTargets(db)
  assert.deepEqual(list.map(item => item.postId), ['ai-post-1'])
  assert.equal(list[0].roleName, '阿墨')
})

test('one-click batch plans at most five legal pairs and prefers posts with fewer AI comments', async () => {
  const db = database()
  for (let i = 0; i < 7; i++) {
    const id = `ai-post-${i}`
    db.put('ss', id, post({ _id: id, createdAt: 100 + i,
      aiRoleId: ['amo', 'xiaoyu', 'mutou', 'qiqi'][i % 4] }))
  }
  db.put('ss', 'human-post', post({ _id: 'human-post', authorType: 'user', createdAt: 999 }))
  db.put('ss', 'other-school', post({ _id: 'other-school', schoolId: 'other', createdAt: 998 }))
  for (const [index, roleId] of ['xiaoyu', 'mutou', 'qiqi'].entries()) {
    db.put('post_comments', `old-${index}`, { postId: 'ai-post-6', level: 1,
      status: 'normal', authorType: 'ai', aiRoleId: roleId })
  }
  const plan = await aiComment.prepareBatch({ db, school, batchId: 'batch-1', actorId: 'hq-1', random: () => 0 })
  assert.equal(plan.status, 'ready')
  assert.equal(plan.tasks.length, 5)
  assert.equal(new Set(plan.tasks.map(item => item.postId)).size, 5)
  assert.equal(plan.tasks.some(item => item.postId === 'ai-post-6'), false)
  assert.ok(plan.tasks.every(item => item.postId.startsWith('ai-post-')))
  for (const task of plan.tasks) {
    assert.notEqual(task.roleId, db.get('ss', task.postId).aiRoleId)
    assert.match(task.requestId, /^ai_batch_step_/)
  }
})

test('batch commenter choice is not fixed to one role for a post author', () => {
  const targets = [{ postId: 'ai-post-1', roleId: 'amo', roleName: '阿墨', excerpt: '游戏地图' }]
  const first = aiComment.selectBatchTasks(targets, {}, () => 0)
  const second = aiComment.selectBatchTasks(targets, {}, () => 0.9)
  assert.equal(first.length, 3)
  assert.equal(second.length, 3)
  assert.notEqual(first[0].roleId, second[0].roleId)
  assert.ok([...first, ...second].every(item => item.roleId !== 'amo'))
})

test('batch plan is reused and its step cannot be redirected or executed twice', async () => {
  const db = preparedDb()
  const args = { db, school, batchId: 'same-batch', actorId: 'hq-1', random: () => 0 }
  const firstPlan = await aiComment.prepareBatch(args)
  const again = await aiComment.prepareBatch(args)
  assert.deepEqual(again.tasks, firstPlan.tasks)
  assert.equal(again.reason, 'BATCH_REUSED')
  assert.equal((await aiComment.prepareBatch({ ...args, actorId: 'hq-2' })).reason, 'REQUEST_CONFLICT')
  const runStep = (step, overrides = {}) => aiComment.runBatchStep({ db, school,
    batchId: 'same-batch', step, actorId: 'hq-1', checkText: async () => true,
    generate: async () => ({ publish: true, text: '我觉得第二版的路线更清楚。' }), ...overrides })
  assert.equal((await runStep(0)).status, 'published')
  assert.equal((await runStep(0)).reason, 'ALREADY_COMMENTED')
  assert.equal((await runStep(5)).reason, 'INVALID_REQUEST')
  assert.equal((await aiComment.runBatchStep({ db, school, batchId: 'same-batch', step: 0,
    actorId: 'hq-2' })).reason, 'BATCH_NOT_FOUND')
  assert.equal(db.rows('post_comments').length, 1)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 1)
})

test('batch model skip and one failed attempt do not block later independent steps', async () => {
  const db = preparedDb()
  const plan = await aiComment.prepareBatch({ db, school, batchId: 'mixed-batch', actorId: 'hq-1', random: () => 0 })
  assert.equal(plan.tasks.length, 3)
  const step = (index, generate) => aiComment.runBatchStep({ db, school,
    batchId: 'mixed-batch', step: index, actorId: 'hq-1', checkText: async () => true, generate })
  assert.equal((await step(0, async () => ({ publish: false }))).reason, 'MODEL_SKIPPED')
  assert.equal((await step(1, async () => { throw new Error('MODEL_DOWN') })).status, 'failed')
  assert.equal((await step(2, async () => ({ publish: true, text: '这个地图出口的位置确实更顺手。' }))).status, 'published')
  assert.equal(db.rows('post_comments').length, 1)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 1)
})

test('AI author replies to another AI root through Comments V2 and updates both counts atomically', async () => {
  const { db, rootId } = await preparedReply()
  let input
  const result = await reply(db, rootId, { generate: async value => {
    input = value
    return { reply: true, text: '第二版。出口没那么绕。', qualityOk: true }
  } })
  assert.equal(result.status, 'published')
  const saved = db.get('post_comments', result.replyId)
  assert.equal(saved.level, 2)
  assert.equal(saved.rootCommentId, rootId)
  assert.equal(saved.replyToCommentId, rootId)
  assert.equal(saved.authorType, 'ai')
  assert.equal(saved.authorUserId, 'ai:tjarts:amo')
  assert.equal(saved.isLouzhu, true)
  assert.equal(saved.replyToTarget.publicAuthorId, 'ai:tjarts:xiaoyu')
  assert.equal(db.get('post_comments', rootId).replyCount, 1)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 2)
  assert.equal(db.rows('admin_logs').length, 2)
  assert.equal(db.rows('users').length, 0)
  assert.equal(db.rows('user_notification_signals').length, 0)
  const prompt = aiReply.buildMessages(input)
  assert.match(prompt[0].content, /不需要回应时 reply=false/)
  assert.match(prompt[1].content, /这个游戏的地图设计/)
  assert.match(prompt[1].content, /小鱼/)
})

test('model can skip an author reply and even a one-word reply may pass local quality checks', async () => {
  const { db, rootId } = await preparedReply()
  assert.equal(aiReply.acceptableReply('可以', db.get('post_comments', rootId)), true)
  assert.equal(aiReply.acceptableReply('第二版。', db.get('post_comments', rootId)), true)
  assert.equal(aiReply.acceptableReply('嗯', db.get('post_comments', rootId)), false)
  const result = await reply(db, rootId, { generate: async () => ({ reply: false }) })
  assert.equal(result.reason, 'MODEL_SKIPPED')
  assert.equal(db.rows('post_comments').length, 1)
  assert.equal(db.get('post_comments', rootId).replyCount, 0)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 1)
})

test('short contextual author reply is published unchanged and still passes the safety check', async () => {
  const { db, rootId } = await preparedReply()
  let checked = ''
  const text = '第二版。'
  const result = await reply(db, rootId, {
    generate: async () => ({ reply: true, text, qualityOk: true }),
    checkText: async value => { checked = value; return true }
  })
  assert.equal(result.status, 'published')
  assert.equal(checked, text)
  assert.equal(db.get('post_comments', result.replyId).content, text)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 2)

  const longer = await preparedReply()
  const twoSentences = '主要是出口标得不清楚。第二版至少少绕一圈。'
  const longerResult = await reply(longer.db, longer.rootId, {
    generate: async () => ({ reply: true, text: twoSentences, qualityOk: true })
  })
  assert.equal(longerResult.status, 'published')
  assert.equal(longer.db.get('post_comments', longerResult.replyId).content, twoSentences)

  const blocked = await preparedReply()
  let safetyCalls = 0
  const rejected = await reply(blocked.db, blocked.rootId, {
    generate: async () => ({ reply: true, text, qualityOk: true }),
    checkText: async () => { safetyCalls++; return false }
  })
  assert.equal(safetyCalls, 1)
  assert.equal(rejected.reason, 'CONTENT_CHECK_FAILED')
  assert.equal(blocked.db.rows('post_comments').length, 1)
  assert.equal(blocked.db.get('ss', 'ai-post-1').ss_xx.huifunb, 1)
})

test('reply prompt favours one specific conversational point and keeps four effective voices', () => {
  const roles = autoPost.configuredRoles({ roles: { xiaoyu: { voice: '轻快但不夸张' } } })
  const prompts = roles.map(role => aiReply.buildMessages({ role, post: post(), root: {
    _id: 'root', content: '第二版的出口会不会更绕？', authorSnapshot: { nickname: '木头' }
  } }))
  assert.equal(new Set(prompts.map(messages => messages[1].content)).size, 4)
  assert.match(prompts[1][1].content, /轻快但不夸张/)
  assert.match(prompts[0][0].content, /能用一句话说清就别写两句/)
  assert.match(prompts[0][0].content, /短而具体的回复也算合格/)
  assert.doesNotMatch(prompts[0][0].content, /固定字数|每次必须提问|至少.{0,8}字/)
  assert.equal(aiComment.acceptable('可以', []), true)
  const source = fs.readFileSync(path.resolve(__dirname, '../cloudfunctions/aiAutoPost/index.js'), 'utf8')
  assert.match(source, /function modelRequest\(messages, apiKey, maxTokens = 700\)/)
  assert.match(source, /modelRequest\(aiReply\.buildMessages\(input\), apiKey, 300\)/)
  assert.match(source, /modelRequest\(aiComment\.buildMessages\(input\), apiKey, 320\)/)
  assert.match(source, /modelRequest\(autoPost\.buildGenerationMessages\(input\), apiKey\)/)
})

test('local reply comparison emits old and new samples for four roles without network or publishing', async () => {
  const comparison = require('../tools/ai-auto-post-compare')
  const parsed = comparison.options(['--school-name', '天津美术学院', '--mode', 'reply',
    '--count', '1', '--version', 'both'])
  const records = []
  const tokenLimits = []
  await comparison.compareReply(parsed, 'unused-test-key', line => records.push(JSON.parse(line)),
    async (messages, _key, maxTokens) => {
      tokenLimits.push(maxTokens)
      assert.match(messages[1].content, /导出按钮藏在菜单最下面/)
      return { reply: true, text: '菜单藏太深了。', qualityOk: true }
    })
  assert.equal(records.length, 8)
  assert.deepEqual([...new Set(records.map(item => item.role))], ['阿墨', '小鱼', '木头', '七七'])
  assert.deepEqual(tokenLimits, [700, 700, 700, 700, 300, 300, 300, 300])
  assert.ok(records.every(item => item.status === 'generated' && item.text === '菜单藏太深了。'))
})

test('human, foreign, hidden, deleted, self and second-level targets cannot trigger AI author replies', async () => {
  const variants = [
    { root: { authorType: 'user' } },
    { root: { schoolId: 'other' } },
    { root: { status: 'deleted_by_user' } },
    { root: { aiRoleId: 'amo', authorUserId: 'ai:tjarts:amo' } },
    { root: { level: 2 } },
    { post: { schoolId: 'other' } },
    { post: { status: 'hidden' } },
    { post: { status: 'deleted' } },
    { post: { aiReview: { status: 'rejected' } } }
  ]
  for (const variant of variants) {
    const { db, rootId } = await preparedReply()
    if (variant.root) db.put('post_comments', rootId, { ...db.get('post_comments', rootId), ...variant.root })
    if (variant.post) db.put('ss', 'ai-post-1', { ...db.get('ss', 'ai-post-1'), ...variant.post })
    const result = await reply(db, rootId)
    assert.equal(result.reason, 'REPLY_TARGET_UNAVAILABLE')
    assert.equal(db.rows('post_comments').length, 1)
    assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 1)
  }
  const { db, rootId } = await preparedReply()
  assert.equal((await reply(db, rootId, { school: { ...school, _id: 'other' } })).reason, 'SCHOOL_UNAVAILABLE')
  assert.equal((await reply(db, 'unknown')).reason, 'REPLY_TARGET_UNAVAILABLE')
})

test('author reply is idempotent under duplicate and concurrent requests', async () => {
  const { db, rootId } = await preparedReply()
  let release
  const gate = new Promise(resolve => { release = resolve })
  let entered
  const started = new Promise(resolve => { entered = resolve })
  const first = reply(db, rootId, { generate: async () => {
    entered()
    await gate
    return { reply: true, text: '出口不绕。' }
  } })
  await started
  assert.equal((await reply(db, rootId)).reason, 'IN_PROGRESS')
  release()
  assert.equal((await first).status, 'published')
  assert.equal((await reply(db, rootId)).reason, 'ALREADY_REPLIED')
  assert.equal(db.rows('post_comments').length, 2)
  assert.equal(db.get('post_comments', rootId).replyCount, 1)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 2)
})

test('AI reply generation, safety, target changes and audit failure never leave a partial reply', async () => {
  const attempts = [
    { generate: async () => { throw new Error('MODEL_DOWN') }, reason: 'MODEL_FAILED' },
    { generate: async () => ({ reply: true, text: '确实如此。' }), reason: 'LOW_QUALITY' },
    { checkText: async () => false, reason: 'CONTENT_CHECK_FAILED' },
    { generate: async () => ({ reply: true, text: '出口不绕。' }),
      mutate: (db, rootId) => db.put('post_comments', rootId,
        { ...db.get('post_comments', rootId), status: 'hidden' }), reason: 'TARGET_CHANGED' },
    { generate: async () => ({ reply: true, text: '出口不绕。' }),
      mutate: db => db.put('ss', 'ai-post-1', { ...db.get('ss', 'ai-post-1'), updatedAt: 200 }),
      reason: 'TARGET_CHANGED' }
  ]
  for (const attempt of attempts) {
    const { db, rootId } = await preparedReply()
    const result = await reply(db, rootId, { generate: async input => {
      if (attempt.mutate) attempt.mutate(db, rootId)
      return attempt.generate ? attempt.generate(input) : { reply: true, text: '出口不绕。' }
    }, checkText: attempt.checkText || (async () => true) })
    assert.equal(result.reason, attempt.reason)
    assert.equal(db.rows('post_comments').length, 1)
    assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 1)
  }
  const { db, rootId } = await preparedReply()
  db.failAdminLog()
  await assert.rejects(reply(db, rootId), /ADMIN_LOG_FAILED/)
  assert.equal(db.rows('post_comments').length, 1)
  assert.equal(db.get('post_comments', rootId).replyCount, 0)
  assert.equal(db.get('ss', 'ai-post-1').ss_xx.huifunb, 1)
})

test('AI label survives public projection and view-model adaptation; virtual author cannot open real profile', () => {
  const root = path.resolve(__dirname, '..')
  const getComments = fs.readFileSync(path.join(root, 'cloudfunctions/getComments/index.js'), 'utf8')
  const getPublic = fs.readFileSync(path.join(root, 'cloudfunctions/getPublicContent/index.js'), 'utf8')
  const detail = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  const feed = fs.readFileSync(path.join(root, 'miniprogram/components/post-item/post-item.wxml'), 'utf8')
  assert.match(getComments, /isAiComment: comment\.authorType === 'ai'/)
  assert.match(getPublic, /isAiComment: item\.authorType === 'ai'/)
  assert.doesNotMatch(detail, /wx:if="{{item\.isAiComment}}" class="author-school-tag">AI<\/text>/)
  assert.doesNotMatch(feed, /wx:if="{{item1\.isAiComment}}" class="author-school-tag">AI<\/text>/)
  assert.match(detail, /data-isai="{{item\.isAiComment}}"/)
  assert.equal((detail.match(/data-isai="{{item1\.isAiComment}}"/g) || []).length, 3, '二级回复模板化后仅保留一份 AI 标识')
  assert.equal((detail.match(/wx:if="{{item1\.isAiComment}}" class="author-school-tag">AI<\/text>/g) || []).length, 0, '二级回复前台不展示 AI 标志')
  const view = commentService.adaptCommentToViewModel({ commentId: 'test', authorType: 'ai', isAiComment: true,
    authorSnapshot: { nickname: '小鱼' }, publicAuthorId: 'ai:tjarts:xiaoyu', content: '说具体的评论。' },
  { schoolId: 'tjarts' })
  assert.equal(view.isAiComment, true)
  assert.equal(view.plrid, 'ai:tjarts:xiaoyu')
  const adapted = commentService.adaptReplyToViewModel({ commentId: 'reply', level: 2,
    authorType: 'ai', isAiComment: true, authorSnapshot: { nickname: '阿墨' },
    publicAuthorId: 'ai:tjarts:amo', content: '回复具体问题。',
    replyToTarget: { publicAuthorId: 'ai:tjarts:xiaoyu', nickname: '小鱼' } },
  { commentId: 'root' }, { schoolId: 'tjarts' })
  assert.equal(adapted.isAiComment, true)
  assert.equal(adapted.plrid, 'ai:tjarts:amo')
})

test('normal comment function remains login-bound and AI path has no user writes or notifications', async () => {
  const fbpl = fs.readFileSync(path.resolve(__dirname, '../cloudfunctions/fbpl/index.js'), 'utf8')
  const aiSource = fs.readFileSync(path.resolve(__dirname, '../cloudfunctions/aiAutoPost/ai-comment.js'), 'utf8')
  const metrics = fs.readFileSync(path.resolve(__dirname, '../cloudfunctions/smallHostMonthly/small-host-monthly-metrics.js'), 'utf8')
  assert.match(fbpl, /if \(!wxContext\.OPENID\)/)
  assert.doesNotMatch(aiSource, /collection\('users'\)/)
  assert.doesNotMatch(aiSource, /subscribeMessage|pinglunguode|user_notification_signals/)
  assert.match(metrics, /authorUserId: userId/)
})

test('ordinary client cannot invoke AI comment action by spoofing identity fields', async () => {
  const original = Module._load
  const filename = path.resolve(__dirname, '../cloudfunctions/aiAutoPost/index.js')
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return { DYNAMIC_CURRENT_ENV: 'test', init() {},
      getWXContext: () => ({ OPENID: 'ordinary-user' }),
      database: () => ({ collection: () => ({ where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }) }) }
    return original.call(this, request, parent, isMain)
  }
  delete require.cache[filename]
  let fn
  try { fn = require(filename) } finally { Module._load = original }
  const res = await fn.main({ action: 'runCommentNow', userId: 'hq-user', role: 'hq_admin',
    schoolId: 'tjarts', postId: 'ai-post-1', requestId: 'forged' })
  assert.equal(res.reason, 'PERMISSION_DENIED')
  assert.equal((await fn.main({ action: 'prepareCommentBatch', batchId: 'forged', role: 'hq_admin' })).reason,
    'PERMISSION_DENIED')
  assert.equal((await fn.main({ action: 'runCommentBatchStep', batchId: 'forged', step: 0 })).reason,
    'PERMISSION_DENIED')
  assert.equal((await fn.main({ action: 'runAuthorReply', commentId: 'forged' })).reason,
    'PERMISSION_DENIED')
})

test('ai-operations page runs interleaved simulation steps and records post/comment/reply/skip logs', async () => {
  const filename = path.resolve(__dirname, '../miniprogram/package-admin/pages/ai-operations/ai-operations.js')
  const wxml = fs.readFileSync(path.resolve(__dirname,
    '../miniprogram/package-admin/pages/ai-operations/ai-operations.wxml'), 'utf8')
  assert.match(wxml, /bindtap="runAiCommunityCycle">立即启动一键演练/)
  assert.match(wxml, /bindtap="viewAiCommentPost"/)
  const calls = []
  const modals = []
  const originalLoad = Module._load
  const originalPage = global.Page
  const originalWx = global.wx
  let page
  let commentStepCount = 0
  Module._load = function (request, parent, isMain) {
    if (request === '../../../services/admin-service' && parent && parent.filename === filename) {
      return { aiAutoPost: async (action, data) => {
        calls.push([action, data])
        if (action === 'getConfig') {
          return { config: { enabled: true, roles: [
            { id: 'xiaoyu', name: '小鱼', enabled: true },
            { id: 'mutou', name: '木头', enabled: true }
          ] } }
        }
        if (action === 'runSimulationStep') {
          if (data.actionType === 'post') {
            return { success: true, status: 'published', actionType: 'post', postId: `post-${data.roleId}`, roleName: data.roleId, text: '测试发帖' }
          }
          if (data.actionType === 'comment') {
            commentStepCount += 1
            return commentStepCount === 2
              ? { success: false, status: 'skipped', reason: 'MODEL_SKIPPED' }
              : { success: true, status: 'published', actionType: 'comment', commentId: 'comment-1', postId: data.targetPostId, roleName: '木头', text: '来串门了' }
          }
          if (data.actionType === 'reply') {
            return { success: true, status: 'published', actionType: 'reply', postId: 'post-mutou', roleName: '小鱼', targetRoleName: '木头', text: '欢迎' }
          }
        }
        return { success: true }
      } }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  global.Page = definition => { page = definition }
  global.wx = { showModal: opts => modals.push(opts) }
  delete require.cache[filename]
  try { require(filename) } finally {
    Module._load = originalLoad
    global.Page = originalPage
    delete require.cache[filename]
  }
  const state = {
    data: { isHq: true, aiCommunityBusy: false, simulationLogs: [] },
    setData(update) { Object.assign(this.data, update) }
  }
  try {
    await page.runInterleavedSimulation.call(state)
    assert.equal(calls[0][0], 'getConfig')
    const stepCalls = calls.filter(([action]) => action === 'runSimulationStep')
    assert.equal(stepCalls.length, 5)
    assert.match(state.data.aiCommunitySummary, /共发帖 2 篇，评论 1 条，回复 1 条/)
    assert.equal(state.data.simulationLogs.some(item => item.type === 'fail' && /角色决定本次不评论/.test(item.text)), true)
    assert.equal(state.data.simulationLogs.some(item => item.type === 'reply' && item.text === '欢迎'), true)
    assert.equal(state.data.aiCommunityBusy, false)
    assert.equal(modals.some(m => m.title === '演练完成'), true)
  } finally {
    global.wx = originalWx
  }
})
