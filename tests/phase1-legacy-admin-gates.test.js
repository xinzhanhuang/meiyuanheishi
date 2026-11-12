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

test('jubaoplus 旧管理入口不再随当前版本发布', () => {
  const fs = require('node:fs')
  assert.equal(fs.existsSync(require('node:path').resolve(__dirname, '../cloudfunctions/jubaoplus')), false)
})

test('公众号文章抓取任务（getworkmessage）已下线', () => {
  const fs = require('node:fs')
  assert.equal(fs.existsSync(require('node:path').resolve(__dirname, '../cloudfunctions/getworkmessage')), false)
})
