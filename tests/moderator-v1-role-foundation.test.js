const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const actor = { _id: 'user-document', userId: 'permanent-user', _openid: 'trusted-openid' }
let grants = []
let legacyHq = []
let openid = actor._openid
let roleReads = 0
let roleReadFailure = false
let schoolReadFailure = false
let schoolRows = []
const db = {
  command: { in: values => ({ in: values }) },
  collection(name) {
    if (name === 'users') return { where(query) {
      assert.deepEqual(query, { _openid: openid })
      return { limit() { return { get: async () => ({ data: [actor] }) } } }
    } }
    if (name === 'system') return { doc() { return { get: async () => ({ data: { system: { glids: legacyHq } } }) } } }
    if (name === 'schools') return { where(query) {
      assert.deepEqual(query, { status: { in: ['active', 'preparing'] } })
      let offset = 0
      return { orderBy(field) { assert.equal(field, '_id'); return this }, skip(value) { offset = value; return this }, limit(size) { return { get: async () => {
        if (schoolReadFailure) throw new Error('schools unavailable')
        return { data: schoolRows.filter(row => ['active', 'preparing'].includes(row.status)).slice(offset, offset + size) }
      } } } }
    } }
    if (name === 'admin_roles') return { where(query) {
      assert.deepEqual(query, { userId: actor.userId, active: true })
      let offset = 0
      return { orderBy(field, direction) { assert.equal(field, '_id'); assert.equal(direction, 'asc'); return this }, skip(value) { offset = value; return this }, limit(size) { return { get: async () => {
        roleReads += 1
        if (roleReadFailure) throw new Error('admin_roles unavailable')
        return { data: grants.filter(item => item.userId === query.userId && item.active === query.active).slice(offset, offset + size) }
      } } } }
    } }
    throw new Error(`Unexpected collection ${name}`)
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

const grant = (role, schoolId, extra = {}) => Object.assign({
  userId: actor.userId, active: true, schemaVersion: 2, subjectIdType: 'userId', role, schoolId
}, extra)
const context = schoolId => admin.main({ action: 'getContext', schoolId })

test.beforeEach(() => {
  grants = []; legacyHq = []; openid = actor._openid; roleReads = 0
  roleReadFailure = false; schoolReadFailure = false
  schoolRows = ['A', 'B', 'P', 'X'].map(id => ({ _id: id, id, status: id === 'P' ? 'preparing' : 'active' }))
})

test('ordinary user has no admin context and spoofed actor fields cannot create one', async () => {
  assert.equal((await admin.main({ action: 'getContext', userId: 'another', role: 'hq_admin', schoolId: 'A' })).code, 'PERMISSION_DENIED')
  openid = ''
  assert.equal((await context('A')).code, 'UNAUTHENTICATED')
})

test('A big host and B small host are separate; client school cannot grant old actions', async () => {
  grants = [grant('big_host', 'A'), grant('small_host', 'B')]
  const a = await context('A')
  assert.equal(a.success, true)
  assert.equal(a.data.role, 'big_host')
  assert.deepEqual(a.data.v2.schools.map(item => [item.schoolId, item.role]), [['A', 'big_host'], ['B', 'small_host']])
  assert.equal(a.data.v2.selectedRole, 'big_host')
  assert.deepEqual(a.data.v2.permissions, ['context.view', 'getHostPinStatus', 'pinHostPost', 'cancelHostPin', 'listHostPosts', 'getHostPost', 'listHostPostLogs', 'hideHostPost', 'restoreHostPost'])
  assert.equal(admin._private.v2Permission(a.data.v2, 'context.view', 'A'), true)
  assert.equal(admin._private.v2Permission(a.data.v2, 'context.view', 'B'), true)
  assert.equal(admin._private.v2Permission(a.data.v2, 'context.view', 'C'), false)
  assert.equal(admin._private.v2Permission(a.data.v2, 'hideHostPost', 'A'), true)
  assert.equal(admin._private.v2Permission(a.data.v2, 'hideHostPost', 'B'), false)
  assert.equal(admin._private.v2Permission(a.data.v2, 'pinHostPost', 'B'), true)
  assert.equal(admin._private.v2Permission(a.data.v2, 'pinHostPost', 'C'), false)
  assert.equal(admin._private.v2Permission(a.data.v2, 'cancelHostPin', 'B'), true)
  assert.equal(admin._private.v2Permission(a.data.v2, 'cancelHostPin', 'C'), false)
  assert.equal(admin._private.v2Permission(a.data.v2, 'reviewPost', 'A'), false)
  const b = await context('B')
  assert.equal(b.data.v2.selectedRole, 'small_host')
  assert.deepEqual(b.data.permissions, [])
  const other = await context('C')
  assert.equal(other.code, 'SCHOOL_SCOPE_DENIED')
  assert.equal((await admin.main({ action: 'reviewPost', userId: actor.userId, role: 'super_admin', schoolId: 'A' })).code, 'PERMISSION_DENIED')
  assert.equal((await admin.main({ action: 'listUsers', schoolId: 'B' })).code, 'PERMISSION_DENIED')
  assert.equal((await admin.main({ action: 'createAdminRole', userId: 'target', role: 'school_admin', schoolIds: ['A'] })).code, 'PERMISSION_DENIED')
})

test('v2 HQ coexists with school grant and receives explicit headquarters actions', async () => {
  grants = [grant('hq_admin', '*'), grant('small_host', 'B')]
  const response = await context('B')
  assert.equal(response.data.role, 'hq_admin')
  assert.equal(response.data.v2.isHqAdmin, true)
  assert.equal(response.data.v2.selectedRole, 'small_host')
  assert.equal(admin._private.v2Permission(response.data.v2, 'context.view', 'any-school'), true)
  assert.equal(response.data.permissions.includes('listUsers'), true)
  assert.equal(response.data.permissions.includes('reviewPost'), true)
  assert.equal(response.data.permissions.includes('*'), false)
  assert.equal((await admin.main({ action: 'listAdminRoles' })).code, 'UNKNOWN_ACTION')
})

test('legacy glids and school roles no longer authorize management', async () => {
  legacyHq = [actor._id]
  grants = [grant('small_host', 'B')]
  const hq = await context('B')
  assert.equal(hq.data.role, 'small_host')
  assert.equal(hq.data.v2.isHqAdmin, false)
  assert.equal(admin._private.v2Permission(hq.data.v2, 'context.view', 'B'), true)
  legacyHq = []
  grants = [{ userId: actor.userId, role: 'school_moderator', schoolIds: ['A'], active: true }, grant('big_host', 'B')]
  const school = await context('A')
  assert.equal(school.code, 'SCHOOL_SCOPE_DENIED')
  assert.equal((await context('B')).data.v2.selectedRole, 'big_host')
})

test('revoked, expired, invalid and duplicate v2 records fail closed', async () => {
  const now = Date.now()
  grants = [
    grant('big_host', 'A', { active: false }),
    grant('big_host', 'B', { expiresAt: now - 1 }),
    grant('big_host', 'C', { startsAt: now + 100000 }),
    grant('big_host', 'D', { revokedAt: now - 1 }),
    grant('big_host', 'E', { subjectIdType: '_id' }),
    grant('big_host', '*'),
    grant('big_host', 'Z', { schoolIds: ['A'] }),
    grant('super_admin', '*'),
    grant('hq_admin', 'F'),
    grant('small_host', 'P'),
    grant('small_host', 'X'), grant('big_host', 'X')
  ]
  const response = await context('P')
  assert.equal(response.data.v2.selectedRole, 'small_host')
  assert.deepEqual(response.data.v2.schools.map(item => item.schoolId), ['P'])
  assert.equal(response.data.v2.isHqAdmin, false)
  assert.equal((await context('X')).code, 'SCHOOL_SCOPE_DENIED')
  grants = [grant('hq_admin', '*'), grant('hq_admin', '*')]
  assert.equal((await context('A')).code, 'PERMISSION_DENIED')
})

test('preparing-school grant remains valid and more than ten grants are paginated', async () => {
  grants = Array.from({ length: 115 }, (_, i) => grant(i === 114 ? 'big_host' : 'small_host', i === 114 ? 'preparing' : `school-${String(i).padStart(3, '0')}`))
  schoolRows = grants.map(item => ({ _id: item.schoolId, id: item.schoolId, status: item.schoolId === 'preparing' ? 'preparing' : 'active' }))
  const response = await context('preparing')
  assert.equal(response.success, true)
  assert.equal(response.data.v2.schools.length, 115)
  assert.equal(response.data.v2.selectedRole, 'big_host')
  assert.equal(roleReads, 2)
  grants = []
  assert.equal((await context('preparing')).code, 'PERMISSION_DENIED')
})

test('missing, closed and unavailable schools cannot grant v2 context', async () => {
  grants = [grant('big_host', 'missing'), grant('small_host', 'closed'), grant('small_host', 'P')]
  schoolRows.push({ _id: 'closed', id: 'closed', status: 'closed' })
  assert.deepEqual((await context('P')).data.v2.schools.map(item => item.schoolId), ['P'])
  assert.equal((await context('missing')).code, 'SCHOOL_SCOPE_DENIED')
  schoolReadFailure = true
  assert.equal((await context('P')).code, 'INTERNAL_ERROR')
})

test('legacy glids do not bypass authorization query failures', async () => {
  legacyHq = [actor._id]
  roleReadFailure = true
  const result = await context('A')
  assert.equal(result.code, 'INTERNAL_ERROR')
  roleReadFailure = false
  grants = [grant('small_host', 'A')]
  schoolReadFailure = true
  assert.equal((await context('A')).code, 'INTERNAL_ERROR')
  legacyHq = []
  roleReadFailure = true
  assert.equal((await context('A')).code, 'INTERNAL_ERROR')
  roleReadFailure = false
  assert.equal((await context('A')).code, 'INTERNAL_ERROR')
})

test('page boundaries and cross-page duplicates fail closed', async () => {
  for (const count of [100, 101, 200]) {
    roleReads = 0
    grants = Array.from({ length: count }, (_, i) => grant('small_host', `s${i}`))
    schoolRows = grants.map(item => ({ _id: item.schoolId, id: item.schoolId, status: 'active' }))
    if (count === 200) {
      grants[199] = grant('big_host', 's0')
      schoolRows[199] = { _id: 's199', id: 's199', status: 'active' }
    }
    const result = await context('s1')
    assert.equal(result.success, true)
    assert.equal(result.data.v2.schools.length, count === 200 ? 198 : count)
    assert.equal(roleReads, Math.floor(count / 100) + 1)
    if (count === 200) assert.equal((await context('s0')).code, 'SCHOOL_SCOPE_DENIED')
  }
})
