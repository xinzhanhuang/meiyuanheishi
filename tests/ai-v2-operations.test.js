const test = require('node:test')
const assert = require('node:assert/strict')
const interaction = require('../cloudfunctions/aiAutoPost/auto-interaction')
const autoPost = require('../cloudfunctions/aiAutoPost/auto-post')
const aiComment = require('../cloudfunctions/aiAutoPost/ai-comment')
const aiReply = require('../cloudfunctions/aiAutoPost/ai-reply')
const Module = require('node:module')

function database() {
  const tables = new Map()
  let queue = Promise.resolve()
  const copy = value => JSON.parse(JSON.stringify(value))
  const table = (name, view = tables) => {
    if (!view.has(name)) view.set(name, new Map())
    return view.get(name)
  }
  function context(view) {
    return {
      command: { inc: n => ({ increment: n }), lte: n => ({ lte: n }) },
      collection(name) {
        return {
          doc(id) {
            return {
              async get() {
                const row = table(name, view).get(id)
                if (!row) throw Object.assign(new Error('document not exists'), { code: 'DOCUMENT_NOT_FOUND' })
                return { data: { ...copy(row), _id: id } }
              },
              async set({ data }) {
                if ('_id' in data) throw new Error('CANNOT_SET_ID')
                table(name, view).set(id, copy(data))
              },
              async update({ data }) {
                const old = table(name, view).get(id)
                if (!old) throw new Error('document not exists')
                const next = copy(old)
                for (const [key, value] of Object.entries(data)) {
                  const parts = key.split('.')
                  let target = next
                  for (const part of parts.slice(0, -1)) target = target[part]
                  const leaf = parts.at(-1)
                  target[leaf] = value && 'increment' in value
                    ? (Number(target[leaf]) || 0) + value.increment : value
                }
                table(name, view).set(id, next)
              }
            }
          },
          async add({ data }) {
            const id = data._id || String(table(name, view).size + 1)
            if (table(name, view).has(id)) throw new Error('duplicate key')
            table(name, view).set(id, copy(data))
          },
          where(query) {
            let order = '', direction = 'asc', count = Infinity
            const builder = {
              orderBy(field, sort) { order = field; direction = sort; return builder },
              limit(value) { count = value; return builder },
              async get() {
                const rows = [...table(name, view)].map(([id, row]) => ({ ...copy(row), _id: id }))
                  .filter(row => Object.entries(query).every(([key, value]) => value && typeof value === 'object' && 'lte' in value
                    ? Number(row[key]) <= value.lte : row[key] === value))
                if (order) rows.sort((a, b) => direction === 'desc'
                  ? Number(b[order]) - Number(a[order]) : Number(a[order]) - Number(b[order]))
                return { data: rows.slice(0, count) }
              },
              async count() { return { total: (await builder.get()).data.length } }
            }
            return builder
          }
        }
      }
    }
  }
  const db = context(tables)
  db.put = (name, id, value) => table(name).set(id, copy(value))
  db.get = (name, id) => table(name).get(id)
  db.rows = name => [...table(name).values()]
  db.runTransaction = fn => {
    const work = queue.then(async () => {
      const snapshot = new Map([...tables].map(([name, rows]) =>
        [name, new Map([...rows].map(([id, row]) => [id, copy(row)]))]))
      const answer = await fn(context(snapshot))
      tables.clear()
      for (const [name, rows] of snapshot) tables.set(name, rows)
      return answer
    })
    queue = work.catch(() => {})
    return work
  }
  return db
}

const now = Date.now()
const school = { _id: 'tjarts', id: 'tjarts', status: 'active',
  aiAutoPost: { enabled: true, dailyPostLimit: 5 } }
function seed(db, id = 'p1', roleId = 'amo', review = 'done') {
  db.put('schools', 'tjarts', school)
  db.put('ss', id, { schoolId: 'tjarts', postType: 'post', authorType: 'ai', aiRoleId: roleId,
    authorId: `ai:tjarts:${roleId}`, status: 'active', moderationStatus: 'active',
    updatedAt: now, aiReview: { status: review }, aiCommentCount: 0,
    ss_xx: { schoolId: 'tjarts', nr: '有什么适合边画画边听的音乐？', huifunb: 0, jubao: [[], 0] } })
}

test('post queue is created atomically, with low-count bias and 1–10 minute first delay', async () => {
  const db = database()
  await db.runTransaction(tx => interaction.enqueuePost(tx, 'tjarts', 'p1', now, () => 0))
  const zero = db.get(autoPost.COLLECTION, interaction.taskId('comment', 'tjarts', 'p1'))
  assert.equal(zero.status, 'completed')
  assert.equal(zero.planned, 0)
  await db.runTransaction(tx => interaction.enqueuePost(tx, 'tjarts', 'p2', now, () => 0.99))
  const high = db.get(autoPost.COLLECTION, interaction.taskId('comment', 'tjarts', 'p2'))
  assert.equal(high.planned, 5)
  assert.ok(high.nextAt >= now + 60000 && high.nextAt <= now + 600000)
  assert.equal(interaction.plannedAttempts(() => 0), 0)
  assert.equal(interaction.plannedAttempts(() => 0.1), 1)
})

test('duplicate minute workers claim only once; comment is followed by at most one author reply', async () => {
  const db = database()
  seed(db)
  const taskId = interaction.taskId('comment', 'tjarts', 'p1')
  await db.runTransaction(tx => interaction.enqueuePost(tx, 'tjarts', 'p1', now, () => 0.6))
  const task = db.get(autoPost.COLLECTION, taskId)
  task.nextAt = now
  db.put(autoPost.COLLECTION, taskId, task)
  let comments = 0, replies = 0
  const oldComment = aiComment.run, oldReply = aiReply.run
  aiComment.run = async ({ roleId }) => {
    comments++
    const id = interaction.hashId('ai_comment', ['tjarts', 'p1', roleId])
    db.put('post_comments', id, { postId: 'p1', schoolId: 'tjarts', level: 1,
      authorType: 'ai', aiRoleId: roleId, authorUserId: `ai:tjarts:${roleId}`,
      content: '这个歌单可以试试。', status: 'normal', createdAt: now })
    return { status: 'published', reason: 'PUBLISHED', commentId: id }
  }
  aiReply.run = async () => { replies++; return { status: 'skipped', reason: 'MODEL_SKIPPED' } }
  try {
    const args = { db, school, id: taskId, now, random: () => 0.2,
      generateComment: async () => {}, generateReply: async () => {}, checkText: async () => true }
    const pair = await Promise.all([interaction.processOne(args), interaction.processOne(args)])
    assert.equal(pair.filter(item => item.status === 'published').length, 1)
    assert.equal(comments, 1)
    const replyTask = db.rows(autoPost.COLLECTION).find(item => item.kind === 'reply')
    assert.ok(replyTask)
    await interaction.processOne({ ...args, id: interaction.taskId('reply', 'tjarts', replyTask.commentId),
      now: replyTask.nextAt })
    assert.equal(replies, 1)
    const repeat = await interaction.processOne({ ...args,
      id: interaction.taskId('reply', 'tjarts', replyTask.commentId), now: replyTask.nextAt })
    assert.equal(repeat.reason, 'NOT_DUE_OR_CLAIMED')
  } finally { aiComment.run = oldComment; aiReply.run = oldReply }
})

test('pending review, hidden post, closed switch, and cross-school post never call the model', async () => {
  const db = database()
  seed(db, 'pending', 'amo', 'pending')
  await db.runTransaction(tx => interaction.enqueuePost(tx, 'tjarts', 'pending', now, () => 0.6))
  const id = interaction.taskId('comment', 'tjarts', 'pending')
  const task = db.get(autoPost.COLLECTION, id); task.nextAt = now; db.put(autoPost.COLLECTION, id, task)
  const args = { db, school, id, now, generateComment: () => { throw new Error('called') },
    generateReply: () => { throw new Error('called') }, checkText: () => true }
  assert.equal((await interaction.processOne(args)).reason, 'WAITING_REVIEW')
  const hidden = db.get('ss', 'pending'); hidden.aiReview.status = 'done'; hidden.status = 'hidden'
  db.put('ss', 'pending', hidden)
  assert.equal((await interaction.processOne({ ...args, now: now + 300000 })).reason, 'POST_UNAVAILABLE')
  assert.equal((await interaction.runDue({ ...args, school: { ...school,
    aiAutoPost: { enabled: false } } })).reason, 'DISABLED_OR_SCHOOL_UNAVAILABLE')
  seed(db, 'foreign'); const cross = db.get('ss', 'foreign'); cross.schoolId = 'other'
  db.put('ss', 'foreign', cross)
  await db.runTransaction(tx => interaction.enqueuePost(tx, 'tjarts', 'foreign', now, () => 0.6))
  const foreignId = interaction.taskId('comment', 'tjarts', 'foreign')
  const foreignTask = db.get(autoPost.COLLECTION, foreignId); foreignTask.nextAt = now
  db.put(autoPost.COLLECTION, foreignId, foreignTask)
  assert.equal((await interaction.processOne({ ...args, id: foreignId })).reason, 'POST_UNAVAILABLE')
})

test('transient comment failure retries once and a saved comment is recovered without a second write', async () => {
  const db = database()
  seed(db)
  const id = interaction.taskId('comment', 'tjarts', 'p1')
  await db.runTransaction(tx => interaction.enqueuePost(tx, 'tjarts', 'p1', now, () => 0.6))
  const task = db.get(autoPost.COLLECTION, id); task.nextAt = now
  db.put(autoPost.COLLECTION, id, task)
  const old = aiComment.run
  let invoked = 0
  aiComment.run = async ({ roleId }) => {
    invoked++
    if (invoked === 1) return { status: 'failed', reason: 'MODEL_FAILED' }
    const commentId = interaction.hashId('ai_comment', ['tjarts', 'p1', roleId])
    db.put('post_comments', commentId, { postId: 'p1', schoolId: 'tjarts', level: 1,
      authorType: 'ai', aiRoleId: roleId, authorUserId: `ai:tjarts:${roleId}`,
      content: '可以试试这首。', status: 'normal', createdAt: now })
    return { status: 'published', reason: 'PUBLISHED', commentId }
  }
  const args = { db, school, id, now, random: () => 0.6,
    generateComment: async () => {}, generateReply: async () => {}, checkText: async () => true }
  try {
    assert.equal((await interaction.processOne(args)).status, 'failed')
    assert.equal(db.get(autoPost.COLLECTION, id).status, 'pending')
    const retryAt = db.get(autoPost.COLLECTION, id).nextAt
    assert.equal((await interaction.processOne({ ...args, now: retryAt })).status, 'published')
    assert.equal(invoked, 2)
    const latest = db.get(autoPost.COLLECTION, id)
    latest.nextAt = retryAt + 60000
    latest.roleId = db.rows('post_comments')[0].aiRoleId
    db.put(autoPost.COLLECTION, id, latest)
    await interaction.processOne({ ...args, now: latest.nextAt })
    assert.equal(invoked, 2)
    assert.equal(db.rows('post_comments').length, 1)
  } finally { aiComment.run = old }
})

test('three failed comment executions leave a queryable failed task and do not loop', async () => {
  const db = database()
  seed(db)
  const id = interaction.taskId('comment', 'tjarts', 'p1')
  await db.runTransaction(tx => interaction.enqueuePost(tx, 'tjarts', 'p1', now, () => 0.6))
  const task = db.get(autoPost.COLLECTION, id); task.nextAt = now
  db.put(autoPost.COLLECTION, id, task)
  const old = aiComment.run
  let calls = 0
  aiComment.run = async () => { calls++; return { status: 'failed', reason: 'MODEL_FAILED' } }
  const args = { db, school, id, random: () => 0.6,
    generateComment: async () => {}, generateReply: async () => {}, checkText: async () => true }
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const due = db.get(autoPost.COLLECTION, id).nextAt
      assert.equal((await interaction.processOne({ ...args, now: due })).status, 'failed')
    }
    assert.equal(calls, 3)
    assert.equal(db.get(autoPost.COLLECTION, id).status, 'failed')
    assert.equal(db.get(autoPost.COLLECTION, id).failures, 3)
    assert.equal((await interaction.processOne({ ...args, now: now + 999999 })).reason,
      'NOT_DUE_OR_CLAIMED')
  } finally { aiComment.run = old }
})

test('timer scan handles due tasks and expired leases without duplicate claims', async () => {
  const db = database()
  seed(db, 'waiting', 'amo', 'pending')
  const id = interaction.taskId('comment', 'tjarts', 'waiting')
  await db.runTransaction(tx => interaction.enqueuePost(tx, 'tjarts', 'waiting', now, () => 0.6))
  const task = db.get(autoPost.COLLECTION, id); task.nextAt = now
  db.put(autoPost.COLLECTION, id, task)
  const args = { db, school, now, generateComment: () => { throw new Error('unexpected') },
    generateReply: () => { throw new Error('unexpected') }, checkText: async () => true }
  assert.equal((await interaction.runDue(args)).reason, 'WAITING_REVIEW')
  const stale = db.get(autoPost.COLLECTION, id)
  stale.status = 'processing'; stale.leaseUntil = now - 1
  db.put(autoPost.COLLECTION, id, stale)
  const scanAt = now + ((5 - new Date(now).getUTCMinutes() % 5) % 5) * 60000
  const a = await interaction.runDue({ ...args, now: scanAt })
  assert.equal(a.reason, 'WAITING_REVIEW')
  assert.equal(db.get(autoPost.COLLECTION, id).status, 'pending')
})

test('published post is not written when the school switch closes during generation', async () => {
  const db = database()
  seed(db, 'seed')
  const answer = await autoPost.run({ db, school, mode: 'manual', requestId: 'switch-during',
    roleId: 'xiaoyu', now, enforceLiveSwitch: true,
    generate: async () => {
      db.put('schools', 'tjarts', { ...school, aiAutoPost: { enabled: false, dailyPostLimit: 5 } })
      return { publish: true, boardId: 'tg_sbqs', text: '有人推荐适合画画时听的歌吗？' }
    }, checkText: async () => true })
  assert.equal(answer.reason, 'DISABLED')
  assert.equal(db.rows('ss').length, 1)
})

test('school context uses only enabled current material and configured yearly dates', () => {
  const contextSchool = { ...school, aiAutoPost: { ...school.aiAutoPost, topicBias: '多聊创作',
    materials: [
      { title: '展览', summary: '公开展览信息', source: '学校官网', enabled: true },
      { title: '过期', summary: '旧通知', source: '官网', expiresAt: '2020-01-01' }
    ], timeline: [{ label: '开学季', topic: '新学期创作', startMonthDay: '09-01', endMonthDay: '09-30' }] } }
  const context = autoPost.schoolContext(contextSchool, Date.UTC(2026, 8, 15))
  assert.equal(context.materials.length, 1)
  assert.equal(context.timeline.length, 1)
  assert.equal(context.topicBias, '多聊创作')
  assert.equal(autoPost.schoolContext(contextSchool, Date.UTC(2026, 9, 15)).timeline.length, 0)
  const prompt = autoPost.buildGenerationMessages({ school: contextSchool, role: autoPost.DEFAULT_ROLES[0],
    now: Date.UTC(2026, 8, 15) })[1].content
  assert.match(prompt, /学校官网/)
  assert.doesNotMatch(prompt, /旧通知/)
})

test('model transport retries twice, quality regenerates once, and voluntary skip is not retried', async () => {
  const original = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return { DYNAMIC_CURRENT_ENV: 'test', init() {} }
    return original.call(this, request, parent, isMain)
  }
  let retry, schoolRecord
  try {
    const filename = require.resolve('../cloudfunctions/aiAutoPost/index')
    delete require.cache[filename]
    const privateApi = require(filename)._private
    retry = privateApi.withModelRetry
    schoolRecord = privateApi.schoolRecord
  } finally { Module._load = original }
  let calls = 0
  const recovered = await retry(async () => {
    calls++
    if (calls <= 2) throw new Error('MODEL_TIMEOUT')
    return { publish: true, text: '有效内容' }
  }, () => false, async () => {})
  assert.equal(calls, 3)
  assert.equal(recovered.modelAttempts, 3)
  calls = 0
  await assert.rejects(retry(async () => { calls++; throw new Error('MODEL_TIMEOUT') },
    () => false, async () => {}), /MODEL_TIMEOUT/)
  assert.equal(calls, 3)
  calls = 0
  await retry(async () => { calls++; return calls === 1
    ? { publish: true, qualityOk: false } : { publish: true, qualityOk: true } },
  output => output.qualityOk === false, async () => {})
  assert.equal(calls, 2)
  calls = 0
  await retry(async () => { calls++; return { publish: false } }, () => false, async () => {})
  assert.equal(calls, 1)
  const found = await schoolRecord({ collection() { return {
    doc() { return { async get() { throw Object.assign(new Error('not found'), { errCode: -502001 }) } } },
    where(query) { return { limit() { return { async get() {
      return { data: query.schoolId === 'tjarts' ? [{ _id: 'real-id', schoolId: 'tjarts' }] : [] }
    } } } } }
  } } })
  assert.equal(found._id, 'real-id')
})

test('HQ can store scoped topic bias, manual materials and timeline with audit; ordinary user cannot', async () => {
  const db = database()
  seed(db)
  db.put('users', 'u1', { _openid: 'hq-open', userId: 'hq-1', registrationCompleted: true })
  db.put('admin_roles', 'r1', { userId: 'hq-1', role: 'hq_admin', active: true,
    schemaVersion: 2, subjectIdType: 'userId', schoolId: '*' })
  let openid = 'other-open'
  const original = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return { DYNAMIC_CURRENT_ENV: 'test', init() {},
      getWXContext() { return { OPENID: openid } }, database() { return db } }
    return original.call(this, request, parent, isMain)
  }
  let main
  try {
    const filename = require.resolve('../cloudfunctions/aiAutoPost/index')
    delete require.cache[filename]
    main = require(filename).main
  } finally { Module._load = original }
  assert.equal((await main({ action: 'addMaterial', entry: {
    title: '展览', summary: '校园公开展览', source: '学校官网' } })).reason, 'PERMISSION_DENIED')
  assert.equal(db.rows('admin_logs').length, 0)
  openid = 'hq-open'
  assert.equal((await main({ action: 'updateConfig', enabled: true,
    dailyPostLimit: 8, topicBias: '适当多聊兴趣' })).status, 'updated')
  assert.equal((await main({ action: 'addMaterial', entry: {
    title: '展览', summary: '校园公开展览', source: '学校官网', category: '艺术' } })).status, 'updated')
  assert.equal((await main({ action: 'addTimeline', entry: { label: '开学季',
    topic: '新学期', startMonthDay: '09-01', endMonthDay: '09-30' } })).status, 'updated')
  const config = (await main({ action: 'getConfig' })).config
  assert.equal(config.dailyPostLimit, 8)
  assert.equal(config.materials.length, 1)
  assert.equal(config.timeline.length, 1)
  assert.equal(db.rows('admin_logs').length, 3)
  assert.equal((await main({ action: 'toggleContextEntry', kind: 'materials',
    id: config.materials[0].id })).config.materials[0].enabled, false)
  assert.equal((await main({ action: 'removeContextEntry', kind: 'materials',
    id: config.materials[0].id })).config.materials.length, 0)
  assert.equal(db.rows('admin_logs').length, 5)
  assert.equal((await main({ action: 'getOperationsStatus' })).pending, 0)
})
