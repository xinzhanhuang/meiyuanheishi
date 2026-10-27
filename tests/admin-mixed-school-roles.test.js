const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const actor = { _id: 'document-id', userId: 'permanent-user-id', _openid: 'trusted-openid' }
let grants = []
let roleReads = 0
const db = {
  command: { in: value => ({ in: value }) },
  collection(name) {
    if (name === 'users') return { where: () => ({ limit: () => ({ get: async () => ({ data: [actor] }) }) }) }
    if (name === 'schools') return { where: () => ({
      orderBy() { return this }, skip() { return this },
      limit() { return { get: async () => ({ data: [
        { _id: 'A', status: 'active' }, { _id: 'B', status: 'preparing' }
      ] }) } }
    }) }
    if (name === 'admin_roles') return { where: query => {
      roleReads++
      let offset = 0
      return { orderBy() { return this }, skip(value) { offset = value; return this },
        limit(size) { return { get: async () => ({ data: grants.filter(item => item.userId === query.userId && item.active).slice(offset, offset + size) }) } } }
    } }
    throw Error(`unexpected collection ${name}`)
  }
}
const cloud = { DYNAMIC_CURRENT_ENV: 'test', init() {}, database: () => db,
  getWXContext: () => ({ OPENID: actor._openid }) }
const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud
  return originalLoad.call(this, request, parent, isMain)
}
let admin
try { admin = require('../cloudfunctions/adminAction/index.js') } finally { Module._load = originalLoad }
const grant = (role, schoolId, extra = {}) => ({ userId: actor.userId, role, schoolId,
  schemaVersion: 2, subjectIdType: 'userId', active: true, ...extra })

test('different host roles in two schools do not inherit each other’s powers', async () => {
  grants = [grant('big_host', 'A'), grant('small_host', 'B')]
  roleReads = 0
  const a = await admin.main({ action: 'getContext', schoolId: 'A' })
  const b = await admin.main({ action: 'getContext', schoolId: 'B' })
  assert.equal(a.data.role, 'big_host')
  assert.equal(b.data.role, 'small_host')
  assert.equal(admin._private.v2Permission(a.data.v2, 'hideHostPost', 'A'), true)
  assert.equal(admin._private.v2Permission(b.data.v2, 'hideHostPost', 'B'), false)
  assert.equal(admin._private.v2Permission(a.data.v2, 'hideHostPost', 'B'), false)
  assert.equal(roleReads, 2)
})

test('only a valid v2 HQ grant opens explicit headquarters actions', async () => {
  grants = [grant('super_admin', '*'), { userId: actor._id, role: 'school_admin', active: true }]
  assert.equal((await admin.main({ action: 'getContext', schoolId: 'A' })).code, 'PERMISSION_DENIED')
  grants = [grant('hq_admin', '*')]
  const hq = await admin.main({ action: 'getContext', schoolId: 'B' })
  assert.equal(hq.data.role, 'hq_admin')
  assert.equal(hq.data.permissions.includes('listUsers'), true)
  assert.equal(hq.data.permissions.includes('*'), false)
  assert.equal((await admin.main({ action: 'createAdminRole', userId: 'someone' })).code, 'UNKNOWN_ACTION')
})

test('expired, revoked and duplicate HQ grants fail closed', async () => {
  grants = [grant('hq_admin', '*', { expiresAt: Date.now() - 1 })]
  assert.equal((await admin.main({ action: 'getContext' })).code, 'PERMISSION_DENIED')
  grants = [grant('hq_admin', '*', { revokedAt: Date.now() })]
  assert.equal((await admin.main({ action: 'getContext' })).code, 'PERMISSION_DENIED')
  grants = [grant('hq_admin', '*'), grant('hq_admin', '*')]
  assert.equal((await admin.main({ action: 'getContext' })).code, 'PERMISSION_DENIED')
})
