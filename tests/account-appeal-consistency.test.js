const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

let users, roles, restrictions, appeals, logs, openid, failRestriction, failAudit, beforeTransaction
let transactionQueue = Promise.resolve()

function matches(row, query) {
  return Object.entries(query || {}).every(([key, value]) => row[key] === value)
}

function collection(name, transactional = false) {
  if (name === 'users') return {
    where: query => ({ limit: size => ({ get: async () => ({ data: users.filter(row => matches(row, query)).slice(0, size) }) }) })
  }
  if (name === 'admin_roles') return {
    where: query => ({
      orderBy: () => ({
        skip: offset => ({
          limit: size => ({
            get: async () => ({ data: roles.filter(row => matches(row, query)).slice(offset, offset + size) })
          })
        })
      })
    })
  }
  if (name === 'schools') return {
    where: () => ({ orderBy: () => ({ skip: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }) })
  }
  if (name === 'system') return {
    doc: () => ({ get: async () => ({ data: { system: { glids: ['legacy-doc'] } } }) })
  }
  if (name === 'admin_logs') return {
    where: query => ({ limit: size => ({ get: async () => ({ data: logs.filter(row => matches(row, query)).slice(0, size) }) }) }),
    add: async ({ data }) => {
      if (failAudit) throw new Error('audit unavailable')
      logs.push(data)
    }
  }
  if (name === 'appeals') return {
    doc: id => ({
      get: async () => ({ data: appeals.find(row => row._id === id) || null }),
      update: async ({ data }) => Object.assign(appeals.find(row => row._id === id), data)
    }),
    add: async ({ data }) => {
      const _id = `appeal-${appeals.length + 1}`
      appeals.push({ _id, ...data })
      return { _id }
    }
  }
  if (name === 'user_restrictions') return {
    doc: id => ({
      get: async () => ({ data: restrictions.find(row => row._id === id) || null }),
      update: async ({ data }) => {
        if (failRestriction) throw new Error('restriction update unavailable')
        Object.assign(restrictions.find(row => row._id === id), data)
      }
    })
  }
  throw new Error(`unexpected ${transactional ? 'transaction' : 'db'} collection: ${name}`)
}

const db = {
  command: { in: value => ({ in: value }) },
  collection: name => collection(name),
  runTransaction: async work => {
    const previous = transactionQueue
    let release
    transactionQueue = new Promise(resolve => { release = resolve })
    await previous
    if (beforeTransaction) {
      const hook = beforeTransaction
      beforeTransaction = null
      hook()
    }
    const snapshot = JSON.parse(JSON.stringify({ restrictions, appeals, logs }))
    try {
      return await work({ collection: name => collection(name, true) })
    } catch (error) {
      restrictions = snapshot.restrictions
      appeals = snapshot.appeals
      logs = snapshot.logs
      throw error
    } finally {
      release()
    }
  }
}
const cloud = { DYNAMIC_CURRENT_ENV: 'test', init() {}, database: () => db, getWXContext: () => ({ OPENID: openid }) }
const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud
  return originalLoad.call(this, request, parent, isMain)
}
let admin
try { admin = require('../cloudfunctions/adminAction/index.js') } finally { Module._load = originalLoad }

test.beforeEach(() => {
  users = [
    { _id: 'hq-doc', userId: 'hq-user', _openid: 'hq-openid' },
    { _id: 'other-doc', userId: 'other-hq', _openid: 'other-openid' },
    { _id: 'author-doc', userId: 'author-user', _openid: 'author-openid', ban: true },
    { _id: 'stranger-doc', userId: 'stranger', _openid: 'stranger-openid' }
  ]
  roles = [
    { _id: 'hq-role', userId: 'hq-user', role: 'hq_admin', schoolId: '*', active: true, schemaVersion: 2, subjectIdType: 'userId' },
    { _id: 'other-role', userId: 'other-hq', role: 'hq_admin', schoolId: '*', active: true, schemaVersion: 2, subjectIdType: 'userId' },
    { _id: 'host-role', userId: 'stranger', role: 'big_host', schoolId: 'A', active: true, schemaVersion: 2, subjectIdType: 'userId' }
  ]
  restrictions = [
    { _id: 'r-1', userId: 'author-user', scopeSchoolId: '*', type: 'global_ban', active: true },
    { _id: 'r-2', userId: 'author-user', scopeSchoolId: 'A', type: 'comment', active: true },
    { _id: 'r-other', userId: 'stranger', scopeSchoolId: 'A', type: 'publish', active: true }
  ]
  appeals = [{ _id: 'a-1', targetType: 'restriction', restrictionId: 'r-1', targetUserId: 'author-user', status: 'pending', schoolId: '*' }]
  logs = []
  openid = 'hq-openid'
  failRestriction = false
  failAudit = false
  beforeTransaction = null
  transactionQueue = Promise.resolve()
})

function decide(status = 'approved', appealId = 'a-1', extra = {}) {
  return admin.main({ action: 'processAppeal', appealId, status, reason: '复核完成', ...extra })
}

test('批准只解除申诉指向的一项限制，保留独立限制和旧 users.ban，并写审计', async () => {
  const result = await decide()
  assert.equal(result.success, true)
  assert.equal(appeals[0].status, 'approved')
  assert.equal(restrictions[0].active, false)
  assert.equal(restrictions[1].active, true)
  assert.equal(users[2].ban, true)
  assert.equal(logs.length, 1)
  assert.equal(logs[0].target.restrictionId, 'r-1')
  assert.equal(logs[0].after.restrictionActive, false)
})

test('驳回保留处罚，重复裁决不重复日志，反向重复裁决拒绝', async () => {
  assert.equal((await decide('rejected')).success, true)
  assert.equal(restrictions[0].active, true)
  assert.equal((await decide('rejected')).data.duplicate, true)
  assert.equal((await decide('approved')).code, 'ALREADY_RESOLVED')
  assert.equal(logs.length, 1)
})

test('解除限制失败或日志失败时，申诉和处罚均回滚', async () => {
  failRestriction = true
  assert.equal((await decide()).code, 'INTERNAL_ERROR')
  assert.equal(appeals[0].status, 'pending')
  assert.equal(restrictions[0].active, true)
  assert.equal(logs.length, 0)
  failRestriction = false
  failAudit = true
  assert.equal((await decide()).code, 'INTERNAL_ERROR')
  assert.equal(appeals[0].status, 'pending')
  assert.equal(restrictions[0].active, true)
  assert.equal(logs.length, 0)
})

test('两名总部并发裁决仅一次成功，另一请求返回状态已变化', async () => {
  const first = decide()
  openid = 'other-openid'
  const second = decide('rejected')
  const outcomes = await Promise.all([first, second])
  assert.equal(outcomes.filter(item => item.success).length, 1)
  assert.equal(outcomes.filter(item => !item.success).length, 1)
  assert.equal(logs.length, 1)
  assert.equal(restrictions[0].active, appeals[0].status !== 'approved')
})

test('处罚被其他接口提前解除时不能批准，也不能留下已批准申诉', async () => {
  beforeTransaction = () => { restrictions[0].active = false }
  const result = await decide()
  assert.equal(result.code, 'RESTRICTION_STATE_CHANGED')
  assert.equal(appeals[0].status, 'pending')
  assert.equal(restrictions[0].active, false)
  assert.equal(logs.length, 0)
})

test('历史记录缺处罚关联、处罚归属不匹配均保持待复核', async () => {
  appeals[0].restrictionId = null
  assert.equal((await decide()).code, 'MANUAL_REVIEW_REQUIRED')
  appeals[0].restrictionId = 'r-other'
  assert.equal((await decide()).code, 'MANUAL_REVIEW_REQUIRED')
  assert.equal(appeals[0].status, 'pending')
  assert.equal(restrictions[2].active, true)
  assert.equal(logs.length, 0)
})

test('伪造用户身份和处罚 ID 不能创建或批准其他人的申诉', async () => {
  openid = 'author-openid'
  assert.equal((await admin.main({ action: 'createAppeal', targetUserId: 'stranger', restrictionId: 'r-other', reason: '伪造' })).code, 'PERMISSION_DENIED')
  assert.equal((await admin.main({ action: 'createAppeal', restrictionId: 'r-other', reason: '伪造' })).code, 'RESTRICTION_TARGET_MISMATCH')
  assert.equal((await admin.main({ action: 'createAppeal', reason: '缺失关联' })).code, 'MANUAL_REVIEW_REQUIRED')
  assert.equal((await admin.main({ action: 'createAppeal', restrictionId: 'r-2', schoolId: 'B', reason: '本人申诉' })).success, true)
  assert.equal(appeals[1].schoolId, 'A')
  openid = 'stranger-openid'
  assert.equal((await decide('approved', 'a-1', { actorUserId: 'hq-user', role: 'hq_admin' })).code, 'PERMISSION_DENIED')
  assert.equal(restrictions[0].active, true)
})

test('已结束的处罚不能通过旧申诉自动批准；帖子申诉行为由独立回归覆盖', async () => {
  restrictions[0].active = false
  assert.equal((await decide()).code, 'RESTRICTION_STATE_CHANGED')
  assert.equal(appeals[0].status, 'pending')
})
