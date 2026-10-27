const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

function matches(doc, query) {
  if (!doc || !query) return false
  for (const [key, expected] of Object.entries(query)) {
    if (expected && typeof expected === 'object' && expected.$in) {
      if (!expected.$in.includes(doc[key])) return false
      continue
    }
    if (doc[key] !== expected) return false
  }
  return true
}

let users = []
let roles = []
let posts = []
let logs = []
let legacyGlids = []
let failLogs = false
let writes = []
let currentOpenid = 'user-openid'

const db = {
  collection(name) {
    if (name === 'system') return { doc: () => ({ get: async () => ({ data: { system: { glids: legacyGlids } } }) }) }
    if (name === 'admin_logs') return {
      add: async ({ data }) => { if (failLogs) throw new Error('audit unavailable'); logs.push(data); writes.push('admin_logs') }
    }
    if (name === 'admin_roles') return {
      where: query => ({
        limit: () => ({ get: async () => ({ data: roles.filter(r => matches(r, query)) }) })
      })
    }
    if (name === 'users') return {
      where: query => ({
        limit: () => ({ get: async () => ({ data: users.filter(u => matches(u, query)).slice(0, 1) }) })
      }),
      doc: id => ({
        get: async () => ({ data: users.find(u => u._id === id || u.userId === id) || null }),
        update: async ({ data }) => {
          const found = users.find(u => u._id === id || u.userId === id)
          if (found) { Object.assign(found, data); writes.push('users') }
        }
      })
    }
    if (name === 'ss') return {
      doc: id => ({
        get: async () => ({ data: posts.find(p => p._id === id) || null }),
        update: async ({ data }) => {
          const found = posts.find(p => p._id === id)
          if (found) {
            if (data['ss_xx.jubao']) found.ss_xx.jubao = data['ss_xx.jubao']
            Object.assign(found, data)
            writes.push('ss')
          }
        }
      })
    }
    throw new Error(`unexpected db collection: ${name}`)
  },
  async runTransaction(fn) {
    const snapshot = JSON.parse(JSON.stringify({ users, posts, logs, writes }))
    try { return await fn({ collection: this.collection.bind(this) }) } catch (error) {
      users = snapshot.users; posts = snapshot.posts; logs = snapshot.logs; writes = snapshot.writes
      throw error
    }
  }
}

const mockCloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  getWXContext: () => ({ OPENID: currentOpenid }),
  database: () => db
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return mockCloud
  if (request === './notification-signal') return { bumpForDocumentId: async () => {} }
  return originalLoad.call(this, request, parent, isMain)
}

const jubaoplus = require('../cloudfunctions/jubaoplus/index')

test('retired jubaoplus rejects all direct callers without opening the database', async () => {
  for (const openid of ['normal-openid', 'big-a-openid', 'hq-openid', 'legacy-hq-openid', '']) {
    currentOpenid = openid
    const result = await jubaoplus.main({ id: 'p1', type: 'ss', schoolId: 'A',
      userId: 'hq-user', role: 'hq_admin' })
    assert.equal(result.code, 'FEATURE_NOT_AVAILABLE')
  }
  assert.equal(writes.length, 0)
})

test('retired checknotice cannot change users.ban', async () => {
  const checknotice = require('../cloudfunctions/checknotice/index')
  const result = await checknotice.main({ action: 'setUserBan', userId: 'target', ban: true })
  assert.equal(result.code, 'FEATURE_NOT_AVAILABLE')
  assert.equal(writes.length, 0)
})

test('P2-5 大主持人工作台展示本校帖子申诉待办卡片，且 listAppeals 携带本校 schoolId', async () => {
  let calledData = null
  global.wx = {
    cloud: {
      callFunction: async ({ name, data }) => {
        calledData = data
        return { result: { code: 'OK', appeals: [{ _id: 'ap1', reason: '误封' }] } }
      }
    }
  }

  const adminService = require('../miniprogram/services/admin-service')

  try {
    const list = await adminService.listAppeals('school-a')
    assert.ok(calledData)
    assert.equal(calledData.action, 'listAppeals')
    assert.equal(calledData.schoolId, 'school-a')
    assert.equal(list.length, 1)
  } finally {
    delete global.wx
  }
})
