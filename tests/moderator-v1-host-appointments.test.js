const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const users = [
  { _id: 'hq-doc', userId: 'hq-user', _openid: 'hq-openid' },
  { _id: 'host-doc', userId: 'host-user', _openid: 'host-openid', registrationCompleted: true },
  { _id: 'ordinary-doc', userId: 'ordinary-user', _openid: 'ordinary-openid' }
]
let roles = []
let logs = []
let posts = []
let legacyIds = []
let openid = 'hq-openid'
let auditFailure = false
let noticeFailure = false
let beforeTransaction = null
let transactions = Promise.resolve()
const command = { in: values => ({ in: values }), gt: value => ({ gt: value }),
  and: values => ({ and: values }), or: values => ({ or: values }) }
function matches(row, query) {
  if (query.and) return query.and.every(item => matches(row, item))
  if (query.or) return query.or.some(item => matches(row, item))
  return Object.entries(query).every(([key, value]) => {
    const actual = key.split('.').reduce((item, part) => item == null ? undefined : item[part], row)
    return value && value.in ? value.in.includes(actual) : value && value.gt !== undefined
      ? actual > value.gt : actual === value
  })
}
function collection(name, state) {
  if (name === 'system') return { doc() { return { get: async () => ({ data: { system: { glids: legacyIds } } }) } } }
  if (name === 'schools') return { where() { return { orderBy() { return this }, skip() { return this }, limit() { return { get: async () => ({ data: [{ _id: 'A', status: 'active' }, { _id: 'B', status: 'preparing' }] }) } } } } }
  if (name === 'admin_logs') return {
    where(query) { return { orderBy() { return this }, limit() { return { get: async () => ({ data: state.logs.filter(row => matches(row, query)) }) } } } },
    add: async ({ data }) => { if (auditFailure) throw Error('audit failed'); state.logs.push(data) }
  }
  if (name === 'users') return {
    where(query) { return { limit() { return { get: async () => ({ data: users.filter(row => matches(row, query)).slice(0, 1) }) } } } },
    doc(id) { return { get: async () => ({ data: users.find(item => item._id === id) || null }),
      update: async ({ data }) => {
        const row = users.find(item => item._id === id)
        if (!row) throw Error('missing user')
        if (noticeFailure) throw Error('notice failed')
        Object.assign(row, data)
      } } }
  }
  if (name === 'ss') return {
    where(query) { let offset = 0; return { orderBy() { return this }, skip(value) { offset = value; return this }, limit(size) { return { field() { return this }, get: async () => ({ data: state.posts.filter(row => matches(row, query)).slice(offset, offset + size) }) } } } },
    doc(id) { return { get: async () => ({ data: state.posts.find(row => row._id === id) || null }),
      update: async ({ data }) => { const row = state.posts.find(item => item._id === id); if (!row) throw Error('missing post'); Object.assign(row, data) } } }
  }
  if (name !== 'admin_roles') throw Error(`unexpected collection ${name}`)
  return {
    where(query) {
      let offset = 0
      return { orderBy() { return this }, skip(value) { offset = value; return this }, limit(size) { return { get: async () => ({ data: state.roles.filter(row => matches(row, query)).sort((a, b) => a._id.localeCompare(b._id)).slice(offset, offset + size) }) } } }
    },
    doc(id) { return {
      get: async () => ({ data: state.roles.find(row => row._id === id) || null }),
      set: async ({ data }) => { const i = state.roles.findIndex(row => row._id === id); if (i >= 0) state.roles[i] = { _id: id, ...data }; else state.roles.push({ _id: id, ...data }) },
      update: async ({ data }) => { const row = state.roles.find(item => item._id === id); if (!row) throw Error('missing'); Object.assign(row, data) }
    } }
  }
}
const db = {
  command,
  collection(name) { return collection(name, { roles, logs, posts }) },
  runTransaction(fn) {
    const work = transactions.then(async () => {
      if (beforeTransaction) { const change = beforeTransaction; beforeTransaction = null; change() }
      const state = { roles: JSON.parse(JSON.stringify(roles)), logs: JSON.parse(JSON.stringify(logs)), posts: JSON.parse(JSON.stringify(posts)) }
      const result = await fn({ collection: name => collection(name, state) })
      roles = state.roles
      logs = state.logs
      posts = state.posts
      return result
    })
    transactions = work.catch(() => {})
    return work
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
const call = (action, extra = {}) => admin.main({ action, userId: 'host-user', schoolId: 'A', reason: '运营任命', role: 'big_host', ...extra })
test.beforeEach(() => { roles = []; logs = []; posts = []; legacyIds = []; openid = 'hq-openid'; auditFailure = false; noticeFailure = false; beforeTransaction = null; transactions = Promise.resolve(); users.forEach(user => { user.message = [] }) })

test('HQ appoints and lists a single v2 host grant with permanent userId', async () => {
  roles.push({ _id: 'hq', userId: 'hq-user', role: 'hq_admin', schoolId: '*', active: true, schemaVersion: 2, subjectIdType: 'userId' })
  const result = await call('appointHost')
  assert.equal(result.success, true)
  assert.equal(roles.filter(row => row.role === 'big_host' && row.active).length, 1)
  assert.equal(roles.find(row => row.role === 'big_host').userId, 'host-user')
  assert.equal(logs.length, 1)
  assert.equal((await admin.main({ action: 'listHostGrants', schoolId: 'A' })).data.grants.length, 1)
})

test('direct appointment and revocation each create one deduplicated system notice', async () => {
  grantHq()
  const target = users.find(user => user.userId === 'host-user')
  assert.equal((await call('appointHost')).success, true)
  assert.equal(target.message.length, 1)
  assert.equal(target.message[0].type, 'host_grant')
  assert.equal(target.message[0].decision, 'approved')
  await call('appointHost')
  assert.equal(target.message.length, 1)
  assert.equal((await call('revokeHost')).success, true)
  assert.equal(target.message.length, 2)
  assert.equal(target.message[1].decision, 'revoked')
  await call('revokeHost')
  assert.equal(target.message.length, 2)
})

test('failed direct notice is visible to HQ and can be retried without another grant', async () => {
  grantHq()
  noticeFailure = true
  const first = await call('appointHost')
  assert.equal(first.success, true)
  assert.equal(first.data.notificationPending, true)
  assert.equal(roles.filter(row => row.role === 'big_host' && row.active).length, 1)
  noticeFailure = false
  const retry = await call('appointHost')
  assert.equal(retry.data.alreadyAppointed, true)
  assert.equal(retry.data.notificationDelivered, true)
  assert.equal(users.find(user => user.userId === 'host-user').message.length, 1)
})

test('one school permits only one active big host; revoking the incumbent releases that school seat', async () => {
  roles.push({ _id: 'hq', userId: 'hq-user', role: 'hq_admin', schoolId: '*', active: true, schemaVersion: 2, subjectIdType: 'userId' })
  const challenger = users.find(user => user.userId === 'ordinary-user')
  challenger.registrationCompleted = true
  try {
    assert.equal((await call('appointHost')).success, true)
    assert.equal((await call('appointHost', { userId: 'ordinary-user' })).code, 'BIG_HOST_OCCUPIED')
    assert.equal(roles.filter(row => row.role === 'big_host' && row.active).length, 1)
    assert.equal((await call('revokeHost')).success, true)
    assert.equal((await call('appointHost', { userId: 'ordinary-user' })).success, true)
    assert.equal(roles.filter(row => row.role === 'big_host' && row.active).length, 1)
  } finally { delete challenger.registrationCompleted }
})

test('ordinary and school-level users cannot appoint, even with forged role or userId', async () => {
  openid = 'ordinary-openid'
  assert.equal((await call('appointHost', { userId: 'host-user', actorUserId: 'hq-user', actorRole: 'hq_admin' })).code, 'PERMISSION_DENIED')
  roles.push({ _id: 'school-host', userId: 'ordinary-user', role: 'big_host', schoolId: 'A', active: true, schemaVersion: 2, subjectIdType: 'userId' })
  assert.equal((await call('appointHost')).code, 'PERMISSION_DENIED')
  assert.equal(logs.length, 0)
})

test('repeated and concurrent appointments produce one effective grant and one audit entry', async () => {
  grantHq()
  const results = await Promise.all([call('appointHost'), call('appointHost')])
  assert.equal(results.every(item => item.success), true)
  assert.equal(roles.filter(row => row.role === 'big_host' && row.active).length, 1)
  assert.equal(logs.length, 1)
  assert.equal((await call('appointHost', { role: 'small_host' })).code, 'ROLE_CHANGE_REQUIRED')
})

test('revoke is school-specific, immediate, and idempotent', async () => {
  grantHq()
  await call('appointHost')
  await call('appointHost', { schoolId: 'B', role: 'small_host' })
  assert.equal((await call('revokeHost')).success, true)
  assert.equal((await call('revokeHost')).data.alreadyRevoked, true)
  const a = roles.find(row => row.schoolId === 'A' && row.userId === 'host-user')
  const b = roles.find(row => row.schoolId === 'B' && row.userId === 'host-user')
  assert.equal(a.active, false)
  assert.equal(b.active, true)
  openid = 'host-openid'
  const context = await admin.main({ action: 'getContext', schoolId: 'B' })
  assert.equal(context.data.v2.schools.some(row => row.schoolId === 'A'), false)
  assert.equal(context.data.v2.schools.some(row => row.schoolId === 'B'), true)
})

test('audit failure rolls back appointment; old role remains untouched', async () => {
  grantHq()
  roles.push({ _id: 'old', userId: 'host-user', role: 'school_admin', schoolIds: ['A'], active: true })
  auditFailure = true
  assert.equal((await call('appointHost')).code, 'INTERNAL_ERROR')
  assert.equal(roles.length, 2)
  assert.equal(roles.find(row => row._id === 'old').role, 'school_admin')
  assert.equal(roles.some(row => row.role === 'big_host'), false)
})

test('school administrator has no HQ appointment right; invalid target and school are rejected', async () => {
  roles.push({ _id: 'legacy-school', userId: 'ordinary-user', role: 'school_admin', schoolIds: ['A'], active: true })
  openid = 'ordinary-openid'
  assert.equal((await call('appointHost')).code, 'PERMISSION_DENIED')
  openid = 'hq-openid'
  grantHq()
  assert.equal((await call('appointHost', { userId: 'missing-user' })).code, 'USER_NOT_FOUND')
  assert.equal((await call('appointHost', { schoolId: 'unknown' })).code, 'INVALID_SCHOOL')
  assert.equal(roles.filter(row => row.role === 'big_host').length, 0)
})

test('silent-login user and imported material cannot be appointed', async () => {
  grantHq()
  users.push({ _id: 'silent-doc', userId: 'silent-user', registrationCompleted: false })
  users.push({ _id: 'material-doc', userId: 'material-user' })
  try {
    assert.equal((await call('appointHost', { userId: 'silent-user' })).code, 'REGISTRATION_REQUIRED')
    assert.equal((await call('appointHost', { userId: 'material-user' })).code, 'REGISTRATION_REQUIRED')
    assert.equal((await call('appointHost', { userId: 'missing-user' })).code, 'USER_NOT_FOUND')
    assert.equal(roles.filter(row => row.role !== 'hq_admin').length, 0)
    assert.equal(logs.length, 0)
  } finally {
    users.splice(-2)
  }
})

test('registration check does not block revoking an existing host grant', async () => {
  grantHq()
  await call('appointHost')
  const host = users.find(row => row.userId === 'host-user')
  host.registrationCompleted = false
  try {
    assert.equal((await call('revokeHost')).success, true)
    assert.equal(roles.find(row => row.userId === 'host-user' && row.schoolId === 'A').active, false)
  } finally {
    host.registrationCompleted = true
  }
})

function grantHq() {
  roles.push({ _id: 'hq', userId: 'hq-user', role: 'hq_admin', schoolId: '*', active: true, schemaVersion: 2, subjectIdType: 'userId' })
}

function hostGrant(role, schoolId) {
  return { _id: `${role}-${schoolId}`, userId: 'host-user', role, schoolId, active: true,
    schemaVersion: 2, subjectIdType: 'userId' }
}
function ordinaryPost(id, schoolId, extra = {}) {
  return { _id: id, schoolId, postType: 'post', time: 1,
    ss_xx: { nr: '公开帖子', tp: [], username: '作者', checked: 1,
      orderdetail: { openlocationtitle: '' }, phone: 'private-phone', Mazhu: ['private-id'] }, ...extra }
}

test('big host can view, hide and restore only school A ordinary posts', async () => {
  roles.push(hostGrant('big_host', 'A'))
  posts = [ordinaryPost('post-a', 'A'), ordinaryPost('post-b', 'B'),
    ordinaryPost('order-a', 'A', { postType: 'order', ss_xx: { nr: 'private-order', orderdetail: { openlocationtitle: '接单' } } })]
  openid = 'host-openid'
  const listing = await admin.main({ action: 'listHostPosts', schoolId: 'A' })
  assert.equal(listing.success, true)
  assert.equal(listing.data.posts.length, 0)
  assert.equal(JSON.stringify(listing).includes('private-phone'), false)
  assert.equal(JSON.stringify(listing).includes('private-id'), false)
  const hostDetail = await admin.main({ action: 'getHostPost', postId: 'post-a', schoolId: 'A' })
  assert.equal(hostDetail.success, true)
  assert.equal(hostDetail.data.canHide, true)
  assert.equal(hostDetail.data.canRestore, false)
  assert.equal(JSON.stringify(hostDetail).includes('private-phone'), false)
  assert.equal((await admin.main({ action: 'getHostPost', postId: 'order-a', schoolId: 'A' })).code, 'POST_NOT_FOUND')
  assert.equal((await admin.main({ action: 'hideHostPost', postId: 'post-b', schoolId: 'B', reason: '违规' })).code, 'SCHOOL_SCOPE_DENIED')
  assert.equal((await admin.main({ action: 'hideHostPost', postId: 'post-a', schoolId: 'A', reason: '违规' })).success, true)
  assert.equal(posts[0].moderationStatus, 'hidden')
  assert.equal(posts[0].ss_xx.nr, '公开帖子')
  const hiddenListing = await admin.main({ action: 'listHostPosts', schoolId: 'A' })
  assert.deepEqual(hiddenListing.data.posts.map(item => item._id), ['post-a'])
  assert.equal(hiddenListing.data.posts[0].canRestore, true)
  const hiddenDetail = await admin.main({ action: 'getHostPost', postId: 'post-a', schoolId: 'A' })
  assert.equal(hiddenDetail.data.canHide, false)
  assert.equal(hiddenDetail.data.canRestore, true)
  assert.equal((await admin.main({ action: 'restoreHostPost', postId: 'post-a', schoolId: 'A', reason: '复核' })).success, true)
  assert.equal(posts[0].moderationStatus, 'active')
  assert.equal((await admin.main({ action: 'listHostPosts', schoolId: 'A' })).data.posts.length, 0)
  assert.equal(logs.filter(row => row.action === 'hideHostPost' || row.action === 'restoreHostPost').length, 2)
})

test('small host and ordinary user cannot hide; revoked grant loses next-request access', async () => {
  roles.push(hostGrant('small_host', 'B'))
  posts = [ordinaryPost('post-b', 'B')]
  openid = 'host-openid'
  assert.equal((await admin.main({ action: 'listHostPosts', schoolId: 'B' })).success, true)
  assert.equal((await admin.main({ action: 'getHostPost', postId: 'post-b', schoolId: 'B' })).data.canHide, false)
  assert.equal((await admin.main({ action: 'hideHostPost', postId: 'post-b', schoolId: 'B', reason: '违规' })).code, 'SCHOOL_SCOPE_DENIED')
  openid = 'ordinary-openid'
  assert.equal((await admin.main({ action: 'listHostPosts', schoolId: 'B' })).code, 'SCHOOL_SCOPE_DENIED')
  roles[0].active = false
  openid = 'host-openid'
  assert.equal((await admin.main({ action: 'getHostPost', postId: 'post-b', schoolId: 'B' })).code, 'SCHOOL_SCOPE_DENIED')
})

test('hidden list includes legacy ten-report posts but never offers host restoration', async () => {
  roles.push(hostGrant('big_host', 'A'))
  posts = [ordinaryPost('normal-a', 'A'), ordinaryPost('reported-a', 'A', {
    ss_xx: { nr: '历史举报帖', orderdetail: { openlocationtitle: '' }, jubao: [[], 10] }
  }), ordinaryPost('hidden-b', 'B', { status: 'hidden', moderationStatus: 'hidden' })]
  openid = 'host-openid'
  const result = await admin.main({ action: 'listHostPosts', schoolId: 'A' })
  assert.deepEqual(result.data.posts.map(item => item._id), ['reported-a'])
  assert.equal(result.data.posts[0].moderationStatus, 'hidden')
  assert.equal(result.data.posts[0].canRestore, false)
})

test('big host cannot restore HQ-hidden content', async () => {
  roles.push(hostGrant('big_host', 'A'))
  posts = [ordinaryPost('post-a', 'A', { moderationStatus: 'hidden', status: 'hidden', hostHiddenByRole: 'hq_admin' })]
  openid = 'host-openid'
  assert.equal((await admin.main({ action: 'getHostPost', postId: 'post-a', schoolId: 'A' })).data.canRestore, false)
  assert.equal((await admin.main({ action: 'restoreHostPost', postId: 'post-a', schoolId: 'A', reason: '复核' })).code, 'PERMISSION_DENIED')
  assert.equal(posts[0].moderationStatus, 'hidden')
})

test('old hidden status cannot be re-hidden to acquire a host restore path', async () => {
  roles.push(hostGrant('big_host', 'A'))
  posts = [ordinaryPost('post-a', 'A', { status: 'hidden' })]
  openid = 'host-openid'
  const detail = await admin.main({ action: 'getHostPost', postId: 'post-a', schoolId: 'A' })
  assert.equal(detail.data.canHide, false)
  assert.equal(detail.data.canRestore, false)
  assert.equal((await admin.main({ action: 'hideHostPost', postId: 'post-a', schoolId: 'A', reason: '违规' })).code, 'INVALID_STATE')
  assert.equal((await admin.main({ action: 'restoreHostPost', postId: 'post-a', schoolId: 'A', reason: '复核' })).code, 'INVALID_STATE')
  assert.equal(logs.length, 0)
})

test('inconsistent hidden source state cannot be restored by host or HQ', async () => {
  roles.push(hostGrant('big_host', 'A'))
  posts = [ordinaryPost('post-a', 'A', { status: 'active', moderationStatus: 'hidden', hostHiddenByRole: 'big_host' })]
  openid = 'host-openid'
  assert.equal((await admin.main({ action: 'getHostPost', postId: 'post-a', schoolId: 'A' })).data.canRestore, false)
  assert.equal((await admin.main({ action: 'restoreHostPost', postId: 'post-a', schoolId: 'A', reason: '复核' })).code, 'INVALID_STATE')
  openid = 'hq-openid'
  grantHq()
  assert.equal((await admin.main({ action: 'getHostPost', postId: 'post-a', schoolId: 'A' })).data.canRestore, false)
  assert.equal((await admin.main({ action: 'restoreHostPost', postId: 'post-a', schoolId: 'A', reason: '复核' })).code, 'INVALID_STATE')
  assert.equal(logs.length, 0)
})

test('concurrent state change returns a retryable error without overwriting another decision', async () => {
  roles.push(hostGrant('big_host', 'A'))
  posts = [ordinaryPost('post-a', 'A')]
  openid = 'host-openid'
  beforeTransaction = () => { posts[0] = { ...posts[0], status: 'deleted' } }
  const result = await admin.main({ action: 'hideHostPost', postId: 'post-a', schoolId: 'A', reason: '违规' })
  assert.equal(result.code, 'POST_STATE_CHANGED')
  assert.equal(posts[0].status, 'deleted')
  assert.equal(logs.length, 0)
})

test('host hide and restore update author publication state and send one notice per decision', async () => {
  const owner = users.find(row => row.userId === 'ordinary-user')
  owner.wenzhang = [{ id: 'post-a', weigui: false }]
  owner.message = []
  try {
    roles.push(hostGrant('big_host', 'A'))
    posts = [ordinaryPost('post-a', 'A', { authorId: 'ordinary-user' })]
    openid = 'host-openid'
    assert.equal((await admin.main({ action: 'hideHostPost', postId: 'post-a', schoolId: 'A', reason: '公开原因' })).success, true)
    assert.equal(owner.wenzhang[0].weigui, true)
    assert.equal(owner.message.length, 1)
    assert.equal(owner.message[0].moderationReason, '公开原因')
    assert.equal((await admin.main({ action: 'restoreHostPost', postId: 'post-a', schoolId: 'A', reason: '复核恢复' })).success, true)
    assert.equal(owner.wenzhang[0].weigui, false)
    assert.equal(owner.message.length, 2)
  } finally {
    delete owner.wenzhang
    delete owner.message
  }
})
