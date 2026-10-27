const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

function loadLegacy(functionName, user, glids) {
  const original = Module._load
  const db = {
    collection(name) {
      if (name === 'work_queue') return { limit() { return { get: async () => ({ data: [] }) } } }
      if (name === 'ss') return {}
      if (name === 'users') return { where(query) {
        assert.deepEqual(query, { _openid: user._openid })
        return { limit() { return { get: async () => ({ data: [user] }) } } }
      } }
      if (name === 'admin_roles') return { where(query) { return {
        orderBy() { return this }, skip() { return this },
        limit() { return { get: async () => ({ data: query.userId === 'hq-user'
          ? [{ userId: 'hq-user', role: 'hq_admin', schoolId: '*', schemaVersion: 2, subjectIdType: 'userId', active: true }]
          : [] }) } }
      } } }
      if (name === 'system') return { doc() { return { get: async () => ({ data: { system: { glids } } }) } } }
      throw new Error(`Unexpected read: ${name}`)
    }
  }
  const cloud = { DYNAMIC_CURRENT_ENV: 'test', init() {}, database: () => db, getWXContext: () => ({ OPENID: user._openid }) }
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloud
    if (request === './notification-signal') return { bumpForDocumentId: async () => {} }
    if (request === 'axios') return {}
    if (request === 'cheerio') return {}
    return original.call(this, request, parent, isMain)
  }
  const filename = require.resolve(`../cloudfunctions/${functionName}/index.js`)
  delete require.cache[filename]
  try { return require(filename) } finally { Module._load = original }
}

test('retired management endpoints reject direct callers without writes', async () => {
  for (const user of [
    { _id: 'ordinary-doc', userId: 'ordinary-user', _openid: 'ordinary-openid' },
    { _id: 'school-doc', userId: 'school-user', _openid: 'school-openid', role: 'school_admin' }
  ]) {
    const endpoint = loadLegacy('jubaoplus', user, ['hq-doc'])
    const result = await endpoint.main({ id: 'post', type: 'ss', schoolId: 'A' })
    assert.equal(result.errCode, 'FEATURE_NOT_AVAILABLE')
    const oldNotice = loadLegacy('checknotice', user, ['hq-doc'])
    assert.equal((await oldNotice.main({ action: 'setUserBan', userId: 'target', ban: true, schoolId: 'A' })).errCode, 'FEATURE_NOT_AVAILABLE')
  }
})

test('scheduled queue entry cannot be triggered by an ordinary or school-role client with an empty event', async () => {
  for (const user of [
    { _id: 'ordinary-doc', userId: 'ordinary-user', _openid: 'ordinary-openid' },
    { _id: 'school-doc', userId: 'school-user', _openid: 'school-openid', role: 'school_admin' }
  ]) {
    const endpoint = loadLegacy('getworkmessage', user, ['hq-doc'])
    assert.equal((await endpoint.main({})).errCode, 'PERMISSION_DENIED')
    assert.equal((await endpoint.main({ Type: 'Timer', TriggerName: 'process_articles_3times_daily' })).errCode, 'PERMISSION_DENIED')
  }
  const hq = { _id: 'hq-doc', userId: 'hq-user', _openid: 'hq-openid' }
  const endpoint = loadLegacy('getworkmessage', hq, [])
  assert.equal((await endpoint.main({})).success, true)
  const timer = loadLegacy('getworkmessage', { _id: '', userId: '', _openid: '' }, [])
  assert.equal((await timer.main({ Type: 'Timer', TriggerName: 'process_articles_3times_daily' })).success, true)
})
