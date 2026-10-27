const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const actor = { _id: 'actor-doc', userId: 'actor-permanent', _openid: 'trusted-openid' }
let grants = []
let legacyIds = []
let openid = actor._openid
let roleFailure = false
const command = { in: values => ({ in: values }) }
function match(row, query) {
  return Object.entries(query).every(([key, value]) => value && value.in
    ? value.in.includes(row[key]) : row[key] === value)
}
const db = { command, collection(name) {
  if (name === 'users') return { where(query) { return { limit() { return { get: async () => ({ data: query._openid === openid ? [actor] : [] }) } } } } }
  if (name === 'system') return { doc() { return { get: async () => ({ data: { system: { glids: legacyIds } } }) } } }
  if (name === 'admin_logs') return { where() { return { limit() { return { get: async () => ({ data: [] }) } } } } }
  if (name === 'admin_roles') return {
    where(query) {
      let offset = 0
      return { orderBy(field, direction) { assert.equal(field, '_id'); assert.equal(direction, 'asc'); return this },
        skip(value) { offset = value; return this }, limit(size) { return { get: async () => {
          if (roleFailure) throw Error('role query failed')
          return { data: grants.filter(row => match(row, query)).sort((a, b) => a._id.localeCompare(b._id)).slice(offset, offset + size) }
        } } } }
    },
    doc(id) { return { get: async () => ({ data: grants.find(row => row._id === id) || null }) } }
  }
  throw Error(`unexpected collection: ${name}`)
} }
const cloud = { DYNAMIC_CURRENT_ENV: 'test', init() {}, database: () => db, getWXContext: () => ({ OPENID: openid }) }
const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud
  return originalLoad.call(this, request, parent, isMain)
}
let admin
try { admin = require('../cloudfunctions/adminAction/index.js') } finally { Module._load = originalLoad }
const v2 = (id, role, schoolId, extra = {}) => ({ _id: id, userId: actor.userId, schemaVersion: 2,
  subjectIdType: 'userId', active: true, role, schoolId, createdAt: 1, ...extra })
const list = extra => admin.main({ action: 'listHostGrants', ...extra })

test.beforeEach(() => { grants = []; legacyIds = []; openid = actor._openid; roleFailure = false })

test('only trusted HQ can list host grants; client identity and role do not help', async () => {
  grants = [v2('1', 'big_host', 'A', { userId: 'host' })]
  assert.equal((await list({ userId: 'hq', role: 'hq_admin' })).code, 'PERMISSION_DENIED')
  grants.push(v2('2', 'big_host', 'A'))
  assert.equal((await list({ role: 'hq_admin' })).code, 'PERMISSION_DENIED')
  grants.push(v2('3', 'hq_admin', '*'))
  assert.equal((await list()).success, true)
  openid = ''
  assert.equal((await list()).code, 'UNAUTHENTICATED')
})

test('legacy glids and school roles cannot list; valid v2 HQ can list', async () => {
  grants = [v2('1', 'small_host', 'A', { userId: 'host' }), { _id: 'old', userId: actor.userId,
    role: 'school_admin', schoolIds: ['A'], active: true }]
  assert.equal((await list()).code, 'PERMISSION_DENIED')
  legacyIds = [actor._id]
  assert.equal((await list()).code, 'PERMISSION_DENIED')
  grants.push(v2('hq', 'hq_admin', '*'))
  const result = await list()
  assert.equal(result.success, true)
  assert.equal(result.data.grants.length, 1)
  assert.deepEqual(Object.keys(result.data.grants[0]).sort(),
    ['grantId', 'userId', 'schoolId', 'role', 'status', 'createdAt', 'startsAt', 'expiresAt', 'revokedAt'].sort())
})

test('HQ listing filters and paginates across 100-record boundary without exposing private fields', async () => {
  grants = [v2('hq', 'hq_admin', '*')]
  for (let i = 0; i < 105; i++) grants.push(v2(`host-${String(i).padStart(3, '0')}`, i % 2 ? 'small_host' : 'big_host', i % 2 ? 'B' : 'A', {
    userId: `user-${i}`, phone: 'private-phone', _openid: 'private-openid'
  }))
  grants.push(v2('revoked', 'big_host', 'A', { active: false, revokedAt: 10, userId: 'old-host' }))
  grants.push(v2('expired', 'small_host', 'A', { expiresAt: 1, userId: 'expired-host' }))
  const first = await list({ schoolId: 'A', status: 'active', limit: 20 })
  const second = await list({ schoolId: 'A', status: 'active', limit: 20, skip: first.data.nextSkip })
  assert.equal(first.data.grants.length, 20)
  assert.equal(second.data.grants.length, 20)
  assert.equal(new Set([...first.data.grants, ...second.data.grants].map(row => row.grantId)).size, 40)
  assert.equal(JSON.stringify(first).includes('private-phone'), false)
  assert.equal((await list({ status: 'revoked' })).data.grants.some(row => row.grantId === 'revoked'), true)
  assert.equal((await list({ status: 'expired' })).data.grants.some(row => row.grantId === 'expired'), true)
  assert.equal((await list({ schoolId: '*' })).data.grants.length, 0)
  assert.equal((await list({ limit: 101 })).code, 'INVALID_ARGUMENT')
})

test('HQ role query errors are not converted into authorization', async () => {
  grants = [v2('hq', 'hq_admin', '*')]
  roleFailure = true
  assert.equal((await list()).code, 'INTERNAL_ERROR')
})

test('old deactivation action cannot revoke a v2 grant', async () => {
  grants = [v2('hq', 'hq_admin', '*'), v2('host-grant', 'big_host', 'A', { userId: 'host' })]
  const result = await admin.main({ action: 'deactivateAdminRole', roleId: 'host-grant', requestId: 'old-revoke' })
  assert.equal(result.code, 'UNKNOWN_ACTION')
  assert.equal(grants[1].active, true)
})
