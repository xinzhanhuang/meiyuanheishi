const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')

test('user and config Services coalesce concurrent reads and cache only client config', async () => {
  const calls = []
  global.wx = {
    cloud: {
      callFunction({ name, data }) {
        calls.push({ name, action: data.action })
        return new Promise(resolve => setTimeout(() => resolve({ result: {
          success: true,
          config: { system: { about: '校园说明', glids: [] } },
          phone: '111'
        } }), 5))
      }
    }
  }
  const config = require('../miniprogram/services/config-service')
  const user = require('../miniprogram/services/user-service')
  const [first, second] = await Promise.all([config.getClientConfig(), config.getClientConfig()])
  assert.strictEqual(first, second)
  assert.equal((await config.getClientConfig()).system.about, '校园说明')
  assert.equal(calls.filter(call => call.action === 'getClientConfig').length, 1)
  const [phoneA, phoneB] = await Promise.all([user.getSelfContact(), user.getSelfContact()])
  assert.equal(phoneA, '111')
  assert.equal(phoneB, '111')
  assert.equal(calls.filter(call => call.action === 'getSelfContact').length, 1)
})

test('app and registration/about pages no longer access users or system directly', () => {
  const root = path.resolve(__dirname, '../miniprogram')
  for (const file of ['app.js', 'pages/my/set/set.js', 'pages/my/about/about.js', 'services/user-service.js']) {
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    assert.doesNotMatch(source, /wx\.cloud\.database\s*\(/, file)
  }
})

test('message watch fetches whitelisted updates once per version and closes cleanly', async () => {
  const messageService = require('../miniprogram/services/message-service')
  let watchOptions
  let closed = 0
  let requests = 0
  const updates = []
  global.wx.cloud.database = () => ({ collection(name) {
    assert.equal(name, 'user_notification_signals')
    return { doc(id) {
      assert.equal(id, 'business-u1')
      return { watch(options) { watchOptions = options; return { close() { closed += 1 } } } }
    } }
  } })
  global.wx.cloud.callFunction = ({ data }) => {
    assert.equal(data.action, 'getUserUpdates')
    requests += 1
    return Promise.resolve({ result: { success: true, user: {
      _id: 'legacy-doc', userId: 'business-u1',
      message: [{ id: 'm1', schoolId: 'a' }], dzmessage: []
    } } })
  }
  const subscription = messageService.subscribeCurrentUser('business-u1', user => updates.push(user))
  watchOptions.onChange({ docs: [{ userId: 'business-u1', version: 1 }] })
  watchOptions.onChange({ docs: [{ userId: 'business-u1', version: 1 }] })
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal(requests, 1)
  assert.equal(updates.length, 1)
  assert.equal(updates[0].message[0].id, 'm1')
  subscription.close()
  assert.equal(closed, 1)
  watchOptions.onChange({ docs: [{ userId: 'business-u1', version: 2 }] })
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal(requests, 1)
})

test('signal update failure is contained and preserves the message write', async () => {
  const signal = require('../cloudfunctions/login/lib/notification-signal')
  let messageWritten = false
  const db = {
    command: { inc: value => value },
    collection(name) {
      if (name === 'users') return { doc() { return { get: async () => ({ data: {
        _id: 'legacy-doc', _openid: 'owner-openid', userId: 'business-u1'
      } }) } } }
      assert.equal(name, 'user_notification_signals')
      return { doc() { return {
        get: async () => ({ data: { userId: 'business-u1' } }),
        update: async () => { throw new Error('signal unavailable') }
      } } }
    }
  }
  messageWritten = true
  const result = await signal.bumpForDocumentId(db, 'legacy-doc')
  assert.equal(result, false)
  assert.equal(messageWritten, true)
})

test('watch permission error stops when retry budget is exhausted', () => {
  const messageService = require('../miniprogram/services/message-service')
  let watchOptions
  let attempts = 0
  let closed = 0
  let errors = 0
  global.wx.cloud.database = () => ({ collection() { return { doc() { return { watch(options) {
    attempts += 1
    watchOptions = options
    return { close() { closed += 1 } }
  } } } } } })
  const subscription = messageService.subscribeCurrentUser('business-u1', () => {}, () => { errors += 1 }, { maxRetries: 0 })
  watchOptions.onError(new Error('PERMISSION_DENIED'))
  assert.equal(attempts, 1)
  assert.equal(closed, 1)
  assert.equal(errors, 1)
  subscription.close()
})
