const test = require('node:test')
const assert = require('node:assert/strict')

const app = { userInfo: {}, applyCurrentUser(user) { this.userInfo = user; this.applyCount += 1 }, applyCount: 0 }
global.getApp = () => app
global.wx = { cloud: { callFunction() { throw new Error('unconfigured test call') } } }
const postService = require('../miniprogram/services/post-service')

function mockCalls(handler) {
  const calls = []
  app.applyCount = 0
  app.userInfo = {}
  global.wx.cloud.callFunction = ({ name, data }) => {
    calls.push({ name, data })
    return Promise.resolve(handler(name, data, calls.length))
  }
  return calls
}

const payload = { schoolId: 'school-a', ss_xx: { nr: '正文' }, requestId: 'publish-request-1' }

test('normal publish makes one publish request and no user initialization request', async () => {
  const calls = mockCalls(name => {
    assert.equal(name, 'publishPost')
    return { result: { success: true, id: 'post-1' } }
  })
  assert.equal((await postService.publishPost(payload)).id, 'post-1')
  assert.deepEqual(calls.map(call => call.name), ['publishPost'])
  assert.equal(app.applyCount, 0)
})

test('USER_NOT_FOUND initializes through login, applies session and retries same request once', async () => {
  const user = { _id: 'legacy-document', userId: 'permanent-user', userinfo: { login: true } }
  const calls = mockCalls((name, data, number) => {
    if (number === 1) return { result: { success: false, errCode: 'USER_NOT_FOUND', errMsg: 'User not found' } }
    if (number === 2) {
      assert.equal(name, 'login')
      assert.equal(data.action, 'ensureUser')
      return { result: { success: true, user } }
    }
    return { result: { success: true, id: 'post-1' } }
  })
  assert.equal((await postService.publishPost(payload)).id, 'post-1')
  assert.deepEqual(calls.map(call => call.name), ['publishPost', 'login', 'publishPost'])
  assert.strictEqual(calls[0].data, calls[2].data)
  assert.equal(calls[2].data.requestId, payload.requestId)
  assert.equal(app.applyCount, 1)
  assert.strictEqual(app.userInfo, user)
})

test('failed user initialization does not retry the publish request', async () => {
  const calls = mockCalls((name, data, number) => number === 1
    ? { result: { success: false, errCode: 'USER_NOT_FOUND' } }
    : { result: { success: false, errCode: 'UNAUTHENTICATED' } })
  await assert.rejects(postService.publishPost(payload), error => error.result && error.result.errCode === 'UNAUTHENTICATED')
  assert.deepEqual(calls.map(call => call.name), ['publishPost', 'login'])
  assert.equal(app.applyCount, 0)
})

test('empty initialized user does not retry and preserves USER_NOT_FOUND', async () => {
  const calls = mockCalls((name, data, number) => number === 1
    ? { result: { success: false, errCode: 'USER_NOT_FOUND' } }
    : { result: { success: true, user: null } })
  await assert.rejects(postService.publishPost(payload), error => error.code === 'USER_NOT_FOUND')
  assert.deepEqual(calls.map(call => call.name), ['publishPost', 'login'])
})

test('retry failure stops after one retry, keeping the original requestId', async () => {
  const calls = mockCalls((name, data, number) => number === 2
    ? { result: { success: true, user: { _id: 'legacy-document', userId: 'permanent-user' } } }
    : { result: { success: false, errCode: 'USER_NOT_FOUND' } })
  await assert.rejects(postService.publishPost(payload), error => error.result && error.result.errCode === 'USER_NOT_FOUND')
  assert.deepEqual(calls.map(call => call.name), ['publishPost', 'login', 'publishPost'])
  assert.equal(calls[2].data.requestId, payload.requestId)
})

test('non-user error does not initialize or retry', async () => {
  const calls = mockCalls(() => ({ result: { success: false, errCode: 'INVALID_SCHOOL' } }))
  await assert.rejects(postService.publishPost(payload), error => error.result && error.result.errCode === 'INVALID_SCHOOL')
  assert.deepEqual(calls.map(call => call.name), ['publishPost'])
})
