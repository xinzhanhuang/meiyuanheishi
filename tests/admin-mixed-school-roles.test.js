const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const originalLoad = Module._load
const actor = { _id: 'legacy-user-document', userId: 'permanent-user-id', _openid: 'trusted-openid' }
let assignments = []
let roleQueries = 0
let legacyIds = []

const db = {
  command: { in: value => ({ in: value }) },
  collection(name) {
    if (name === 'system') return { doc() { return { get: async () => ({ data: { system: { glids: legacyIds } } }) } } }
    if (name === 'users') return { where(query) {
      assert.equal(query._openid, actor._openid)
      return { limit() { return { get: async () => ({ data: [actor] }) } } }
    } }
    if (name === 'admin_roles') return { where(query) {
      assert.deepEqual(query, { userId: actor.userId, active: true })
      roleQueries += 1
      let offset = 0
      return { orderBy() { return this }, skip(value) { offset = value; return this }, limit(size) { return { get: async () => ({ data: assignments.filter(item => item.userId === query.userId && item.active === query.active).slice(offset, offset + size) }) } } }
    } }
    throw new Error(`Unexpected collection: ${name}`)
  }
}
const cloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  database: () => db,
  getWXContext: () => ({ OPENID: actor._openid })
}

Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud
  return originalLoad.call(this, request, parent, isMain)
}
let admin
try { admin = require('../cloudfunctions/adminAction/index.js') } finally { Module._load = originalLoad }

const { mergeRoleRecords, roleForSchool, scopeError } = admin._private
const grant = (role, schoolIds) => ({ userId: actor.userId, role, schoolIds, active: true })

test('school permissions allow only the assigned role in each school', () => {
  const cases = [
    { name: 'single admin', grants: [grant('school_admin', ['A'])], allowed: [['A', 'listUsers'], ['A', 'reviewPost']], denied: [['A', 'emergencyFreeze'], ['B', 'listUsers'], ['B', 'reviewPost']] },
    { name: 'single moderator', grants: [grant('school_moderator', ['A'])], allowed: [['A', 'reviewPost']], denied: [['A', 'listUsers'], ['B', 'reviewPost']] },
    { name: 'same role across schools', grants: [grant('school_admin', ['A']), grant('school_admin', ['B'])], allowed: [['A', 'listUsers'], ['B', 'listUsers']], denied: [['C', 'listUsers']] },
    { name: 'admin A moderator B', grants: [grant('school_admin', ['A']), grant('school_moderator', ['B'])], allowed: [['A', 'listUsers'], ['A', 'reviewPost'], ['B', 'reviewPost']], denied: [['B', 'listUsers'], ['B', 'restrictUser'], ['C', 'reviewPost']] },
    { name: 'moderator A admin B', grants: [grant('school_moderator', ['A']), grant('school_admin', ['B'])], allowed: [['A', 'reviewPost'], ['B', 'listUsers']], denied: [['A', 'listUsers'], ['A', 'restrictUser'], ['C', 'reviewPost']] },
    { name: 'overlapping grants', grants: [grant('school_moderator', ['A', 'B']), grant('school_admin', ['A'])], allowed: [['A', 'listUsers'], ['B', 'reviewPost']], denied: [['B', 'listUsers']] }
  ]
  for (const item of cases) {
    const merged = mergeRoleRecords(item.grants)
    assert.deepEqual(merged.schoolIds.sort(), [...new Set(item.grants.flatMap(record => record.schoolIds))].sort(), item.name)
    for (const [schoolId, action] of item.allowed) assert.equal(scopeError(merged, action, schoolId), '', `${item.name}: ${schoolId} ${action}`)
    for (const [schoolId, action] of item.denied) assert.notEqual(scopeError(merged, action, schoolId), '', `${item.name}: ${schoolId} ${action}`)
  }
})

test('super admin and legacy system.glids role remain global', () => {
  for (const role of [grant('super_admin', []), { userId: actor._id, role: 'super_admin', schoolIds: [], source: 'system.glids', active: true }]) {
    assert.equal(roleForSchool(role, 'A').role, 'super_admin')
    assert.equal(scopeError(role, 'manageAdminRoles', 'A'), '')
    assert.equal(scopeError(role, 'listUsers', 'unassigned'), '')
  }
})

test('getContext selects target school role without another role query', async () => {
  legacyIds = []
  assignments = [grant('school_admin', ['A']), grant('school_moderator', ['B'])]
  roleQueries = 0
  const b = await admin.main({ action: 'getContext', schoolId: 'B' })
  assert.equal(b.success, true)
  assert.equal(b.data.role, 'school_moderator')
  assert.deepEqual(b.data.schoolIds, ['A', 'B'])
  assert.equal(b.data.permissions.includes('listUsers'), false)
  const a = await admin.main({ action: 'getContext', schoolId: 'A' })
  assert.equal(a.success, true)
  assert.equal(a.data.role, 'school_admin')
  assert.equal(a.data.permissions.includes('listUsers'), true)
  assert.equal(roleQueries, 2)
})

test('legacy system.glids grants global context while the shared role read can include v2 context', async () => {
  legacyIds = [actor._id]
  roleQueries = 0
  const result = await admin.main({ action: 'getContext', schoolId: 'unassigned' })
  assert.equal(result.success, true)
  assert.equal(result.data.role, 'super_admin')
  assert.deepEqual(result.data.schoolIds, ['*'])
  assert.equal(roleQueries, 1)
  legacyIds = []
})

test('a legacy document-id role is not treated as a permanent userId grant', async () => {
  legacyIds = []
  assignments = [{ userId: actor._id, role: 'school_admin', schoolIds: ['A'], active: true }]
  const oldRole = await admin.main({ action: 'getContext', schoolId: 'A' })
  assert.equal(oldRole.code, 'PERMISSION_DENIED')
  assignments = [grant('school_admin', ['A'])]
  const currentRole = await admin.main({ action: 'getContext', schoolId: 'A' })
  assert.equal(currentRole.success, true)
  assert.equal(currentRole.data.role, 'school_admin')
})

test('permanent super_admin can enter HQ context; school admin cannot grant roles', async () => {
  legacyIds = []
  assignments = [grant('school_admin', ['A'])]
  const denied = await admin.main({ action: 'createAdminRole', userId: 'target-user', role: 'school_admin', schoolIds: ['B'] })
  assert.equal(denied.code, 'PERMISSION_DENIED')
  assignments = [grant('super_admin', [])]
  const hq = await admin.main({ action: 'getContext', schoolId: 'B' })
  assert.equal(hq.success, true)
  assert.equal(hq.data.role, 'super_admin')
})
