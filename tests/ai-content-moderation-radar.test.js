const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const state = { posts: [], suggestions: [], users: [], dbCalls: 0, transactions: 0, failPublish: false, failCommit: false,
  failSuggestion: false, failPostUpdate: false, beforeReviewWrite: null }
let transactionQueue = Promise.resolve()
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value))
const db = {
  command: { push: value => value, in: value => value, lte: value => ({ lte: value }) },
  collection(name) {
    if (name === 'users') return {
      where: query => ({ limit: () => ({ get: async () => ({ data: state.users.filter(u => u._openid === query._openid) }) }) }),
      doc: id => ({ update: async () => { assert.ok(state.users.some(u => u._id === id)) } })
    }
    if (name === 'schools') return {
      doc: id => ({ get: async () => ({ data: { _id: id, id, status: 'active' } }) })
    }
    if (name === 'user_restrictions') return { where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }
    if (name === 'spam_samples') return { where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }
    if (name === 'VoteOption') return { add: async () => ({ _id: 'vote-1' }) }
    if (name === 'moderation_suggestions') return {
      doc: id => ({ set: async ({ data }) => {
        if (state.failSuggestion) throw new Error('suggestion write failed')
        const index = state.suggestions.findIndex(s => s._id === id)
        if (index < 0) state.suggestions.push({ _id: id, ...clone(data) })
        else state.suggestions[index] = { _id: id, ...clone(data) }
      } })
    }
    if (name === 'ss') return {
      add: async ({ data }) => {
        const post = { _id: `post-${state.posts.length + 1}`, ...clone(data) }
        state.posts.push(post)
        return { _id: post._id }
      },
      doc: id => ({
        get: async () => ({ data: clone(state.posts.find(p => p._id === id) || null) }),
        update: async ({ data }) => {
          if (state.failPostUpdate) throw new Error('post review update failed')
          const post = state.posts.find(p => p._id === id)
          if (!post) throw new Error('post missing')
          Object.assign(post, clone(data))
        }
      }),
      where: query => {
        const rows = () => state.posts.filter(post => Object.entries(query).every(([key, expected]) => {
          const actual = key.split('.').reduce((value, part) => value && value[part], post)
          return expected && expected.lte !== undefined ? actual <= expected.lte : actual === expected
        }))
        return {
          limit: size => ({ get: async () => ({ data: rows().slice(0, size).map(clone) }) }),
          orderBy: (key) => ({ limit: size => ({ field: () => ({ get: async () => ({
            data: rows().sort((a, b) => {
              const path = value => key.split('.').reduce((item, part) => item && item[part], value)
              return path(a) - path(b)
            }).slice(0, size).map(row => ({ _id: row._id }))
          }) }) }) }),
          count: async () => ({ total: rows().length })
        }
      }
    }
    throw new Error(`unexpected collection ${name}`)
  },
  async runTransaction(fn) {
    state.transactions++
    const transactionNumber = state.transactions
    const previous = transactionQueue
    let release
    transactionQueue = new Promise(resolve => { release = resolve })
    await previous
    if (transactionNumber === 1 && state.failPublish) { release(); throw new Error('publish transaction failed') }
    if (transactionNumber === 3 && state.beforeReviewWrite) {
      const change = state.beforeReviewWrite
      state.beforeReviewWrite = null
      change(state.posts[0])
    }
    const postsBefore = clone(state.posts)
    const suggestionsBefore = clone(state.suggestions)
    try {
      const result = await fn({ collection: name => db.collection(name) })
      if (transactionNumber === 1 && state.failCommit) throw new Error('publish commit failed')
      return result
    } catch (error) {
      state.posts = postsBefore
      state.suggestions = suggestionsBefore
      throw error
    } finally {
      release()
    }
  }
}
const cloud = {
  DYNAMIC_CURRENT_ENV: 'test', init() {},
  database() { state.dbCalls++; return db },
  getWXContext: () => ({ OPENID: 'real-openid' })
}
const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud
  return originalLoad.call(this, request, parent, isMain)
}
let publicReview, publish, internalReview, workerReview, retryWorker
try {
  publicReview = require('../cloudfunctions/aiContentReview/index.js')
  publish = require('../cloudfunctions/publishPost/index.js')
  internalReview = require('../cloudfunctions/publishPost/ai-review.js')
  workerReview = require('../cloudfunctions/aiReviewRetry/ai-review.js')
  retryWorker = require('../cloudfunctions/aiReviewRetry/index.js')
} finally { Module._load = originalLoad }

test.beforeEach(() => {
  state.posts = []; state.suggestions = []; state.users = [{ _id: 'doc-1', _openid: 'real-openid',
    userId: 'usr-real', homeSchoolId: 'A', userinfo: { username: '测试用户' } }]
  state.dbCalls = 0; state.transactions = 0; state.failPublish = false; state.failCommit = false
  state.failSuggestion = false; state.failPostUpdate = false; state.beforeReviewWrite = null
  transactionQueue = Promise.resolve()
})
const publishPost = (text, extras = {}) => publish.main({ ...extras, schoolId: extras.schoolId || 'A',
  requestId: 'req-1', ss_xx: { nr: text, schoolId: 'B', ...extras.ss_xx } })
const unsafe = '兼职刷单，日入300元'
const runWorker = (now = Date.now()) => retryWorker._private.runBatch(db, now)

test('公开 aiContentReview 直接调用及伪造参数不会初始化数据库或写入', async () => {
  state.posts.push({ _id: 'another-post', schoolId: 'B', status: 'active', ss_xx: { nr: '正常内容' } })
  const result = await publicReview.main({ postId: 'another-post', schoolId: 'B', text: unsafe,
    samplesOverride: [{ content: '任意内容', action: 'block' }], role: 'hq_admin' })
  assert.equal(result.code, 'DIRECT_INVOKE_DISABLED')
  assert.equal(state.dbCalls, 0)
  assert.equal(state.posts[0].status, 'active')
  assert.equal(state.suggestions.length, 0)
})

test('纯评估器保留原风险分级', () => {
  assert.equal(publicReview._private.evaluateContent(unsafe).suggestion, 'block')
  assert.equal(publicReview._private.evaluateContent('图书馆几点开门').suggestion, 'pass')
  assert.equal(internalReview._private.evaluateContent(unsafe).suggestion, 'block')
  assert.deepEqual(workerReview._private.evaluateContent(unsafe), internalReview._private.evaluateContent(unsafe))
})

test('事务提交后从真实帖子读取学校和正文，忽略客户端伪造字段', async () => {
  const result = await publishPost(unsafe, { schoolId: 'A', postId: 'victim-in-B',
    text: '图书馆几点开门', samplesOverride: [{ action: 'pass' }],
    ss_xx: { schoolId: 'B', moderationStatus: 'active' } })
  assert.equal(result.success, true)
  assert.equal(state.posts[0].schoolId, 'A')
  assert.equal(state.posts[0].ss_xx.schoolId, 'A')
  assert.equal(state.posts[0].aiReview.status, 'pending')
  await runWorker()
  assert.equal(state.posts[0].status, 'hidden')
  assert.equal(state.suggestions.length, 1)
  assert.equal(state.suggestions[0].schoolId, 'A')
  assert.equal(state.posts[0].aiReview.status, 'done')
  assert.equal(state.posts.length, 1, '客户端 postId 不得导致写入另一帖子')
})

test('正常内容只完成审核状态，不产生待办或隐藏', async () => {
  const result = await publishPost('图书馆几点开门')
  assert.equal(result.success, true)
  await runWorker()
  assert.equal(state.posts[0].status, 'active')
  assert.equal(state.posts[0].aiReview.status, 'done')
  assert.equal(state.suggestions.length, 0)
})

test('重复发布请求只保留一条帖子和一条建议', async () => {
  await publishPost(unsafe)
  const again = await publishPost(unsafe)
  assert.equal(again.duplicate, true)
  await runWorker()
  assert.equal(state.posts.length, 1)
  assert.equal(state.suggestions.length, 1)
})

test('审核待办写入失败时已发布帖子仍成功，保留 pending 供安全重试', async () => {
  state.failSuggestion = true
  const result = await publishPost(unsafe)
  assert.equal(result.success, true)
  await runWorker()
  assert.equal(state.posts[0].status, 'active')
  assert.equal(state.posts[0].aiReview.status, 'pending')
  assert.equal(state.suggestions.length, 0)
  state.failSuggestion = false
  const nextAttemptAt = state.posts[0].aiReview.nextAttemptAt
  await runWorker(nextAttemptAt)
  assert.equal(state.posts[0].status, 'hidden')
  assert.equal(state.suggestions.length, 1)
})

test('帖子审核写回失败时回滚待办，保留 pending', async () => {
  state.failPostUpdate = true
  const result = await publishPost(unsafe)
  assert.equal(result.success, true)
  await runWorker()
  assert.equal(state.posts[0].status, 'active')
  assert.equal(state.posts[0].aiReview.status, 'pending')
  assert.equal(state.suggestions.length, 0)
})

for (const [label, change] of [
  ['编辑', post => { post.ss_xx.nr = '已编辑为安全内容' }],
  ['隐藏', post => { post.status = 'hidden'; post.moderationStatus = 'hidden' }],
  ['恢复', post => { post.restoredAt = Date.now() + 1 }],
  ['删除', post => { post.status = 'deleted' }],
  ['跨校归属变化', post => { post.schoolId = 'B' }]
]) {
  test(`${label}发生在评估后时，旧结果不能写回`, async () => {
    state.beforeReviewWrite = change
    const result = await publishPost(unsafe)
    assert.equal(result.success, true)
    await runWorker()
    assert.equal(state.suggestions.length, 0)
    assert.ok(['pending', 'skipped'].includes(state.posts[0].aiReview.status))
    assert.notEqual(state.posts[0].moderationSource, 'ai_radar')
  })
}

test('发帖事务失败时不会启动审核或留下帖子', async () => {
  state.failPublish = true
  await assert.rejects(publishPost(unsafe), /publish transaction failed/)
  assert.equal(state.transactions, 1)
  assert.equal(state.posts.length, 0)
  assert.equal(state.suggestions.length, 0)
})

test('发帖事务回调完成但提交失败时不会启动审核', async () => {
  state.failCommit = true
  await assert.rejects(publishPost(unsafe), /publish commit failed/)
  assert.equal(state.transactions, 1)
  assert.equal(state.posts.length, 0)
  assert.equal(state.suggestions.length, 0)
})

test('发帖成功立即保留待审任务，不等待审核服务', async () => {
  state.failSuggestion = true
  const result = await publishPost(unsafe)
  assert.equal(result.success, true)
  assert.equal(state.transactions, 1)
  assert.equal(state.posts[0].aiReview.status, 'pending')
  assert.equal(state.posts[0].aiReview.attempts, 0)
  assert.ok(state.posts[0].aiReview.nextAttemptAt)
})

test('两个补偿实例并发扫描，同一帖子只被领取一次', async () => {
  await publishPost(unsafe)
  const [first, second] = await Promise.all([runWorker(), runWorker()])
  assert.equal(first.done + second.done, 1)
  assert.equal(state.posts[0].aiReview.attempts, 1)
  assert.equal(state.suggestions.length, 1)
})

test('补偿中断后租约到期可再次领取，不产生重复建议', async () => {
  await publishPost(unsafe)
  const now = Date.now()
  const claimed = await retryWorker._private.claim(db, state.posts[0]._id, now, 'interrupted-token')
  assert.equal(claimed.claimed, true)
  assert.equal(state.posts[0].aiReview.status, 'processing')
  const recovered = await runWorker(now + retryWorker._private.LEASE_MS + 1)
  assert.equal(recovered.done, 1)
  assert.equal(state.posts[0].aiReview.attempts, 2)
  assert.equal(state.suggestions.length, 1)
})

test('审核持续失败达到最大次数后可查询失败原因，不再无限重试', async () => {
  await publishPost(unsafe)
  state.failSuggestion = true
  for (let attempt = 0; attempt < retryWorker._private.MAX_ATTEMPTS; attempt++) {
    const dueAt = state.posts[0].aiReview.nextAttemptAt
    await runWorker(dueAt)
  }
  assert.equal(state.posts[0].aiReview.status, 'failed')
  assert.equal(state.posts[0].aiReview.attempts, retryWorker._private.MAX_ATTEMPTS)
  assert.equal(state.posts[0].aiReview.lastErrorCode, 'AI_REVIEW_FAILED')
  assert.equal((await runWorker(Date.now() + 3600000)).claimed, 0)
})

test('伪造定时事件无法绕过默认关闭和真实客户端身份检查', async () => {
  await publishPost(unsafe)
  const callsBefore = state.dbCalls
  const fakeEvent = { Type: 'Timer', TriggerName: retryWorker._private.TRIGGER_NAME, internal: true,
    postId: state.posts[0]._id }
  const original = process.env.AI_REVIEW_RETRY_ENABLED
  try {
    delete process.env.AI_REVIEW_RETRY_ENABLED
    assert.equal((await retryWorker.main(fakeEvent)).code, 'WORKER_DISABLED')
    assert.equal(state.dbCalls, callsBefore)
    process.env.AI_REVIEW_RETRY_ENABLED = '1'
    assert.equal((await retryWorker.main(fakeEvent)).code, 'TIMER_ONLY')
    assert.equal(state.dbCalls, callsBefore)
  } finally {
    if (original === undefined) delete process.env.AI_REVIEW_RETRY_ENABLED
    else process.env.AI_REVIEW_RETRY_ENABLED = original
  }
})
