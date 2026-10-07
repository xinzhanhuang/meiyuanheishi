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

test('message subscription reports changes and stops after close', async () => {
  const userService = require('../miniprogram/services/user-service')
  const initial = { _id: 'u1', message: [], dzmessage: [] }
  let requests = 0
  const updates = []
  global.wx.cloud.callFunction = ({ data }) => {
    assert.equal(data.action, 'getUserUpdates')
    requests += 1
    return Promise.resolve({ result: { success: true, user: {
      _id: 'u1', message: requests >= 2 ? [{ id: 'm1', schoolId: 'a' }] : [], dzmessage: []
    } } })
  }
  let updated
  let timeout
  const changed = new Promise((resolve, reject) => {
    updated = resolve
    timeout = setTimeout(() => reject(new Error('message update timeout')), 200)
  })
  const subscription = userService.subscribeCurrentUser(user => { updates.push(user); updated() }, null, initial, { intervalMs: 2 })
  await changed
  clearTimeout(timeout)
  subscription.close()
  assert.equal(updates.length, 1)
  assert.equal(updates[0].message[0].id, 'm1')
  const afterClose = requests
  await new Promise(resolve => setTimeout(resolve, 8))
  assert.equal(requests, afterClose)
})
