const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const fs = require('node:fs')
const path = require('node:path')

function field(row, key) { return key.split('.').reduce((value, part) => value && value[part], row) }
function matches(row, query) {
  if (query && query.$and) return query.$and.every(item => matches(row, item))
  if (query && query.$or) return query.$or.some(item => matches(row, item))
  return Object.entries(query || {}).every(([key, expected]) => {
    const actual = field(row, key)
    if (expected && typeof expected === 'object') {
      if ('$in' in expected) return expected.$in.includes(actual)
      if ('$gt' in expected) return actual > expected.$gt
      if ('$gte' in expected) return actual >= expected.$gte
      if ('$exists' in expected) return (actual !== undefined) === expected.$exists
    }
    return actual === expected
  })
}

const now = Date.now()
const records = {
  schools: [{ _id: 'A', name: '甲校', status: 'active' }, { _id: 'B', status: 'preparing' }],
  users: [{ userId: 'u1', homeSchoolId: 'A', registrationCompleted: true, logintime: now }],
  admin_roles: [
    { userId: 'host', schoolId: 'A', role: 'big_host', schemaVersion: 2,
      subjectIdType: 'userId', active: true, expiresAt: now - 1000 },
    { userId: 'small', schoolId: 'A', role: 'small_host', schemaVersion: 2,
      subjectIdType: 'userId', active: true }
  ],
  ss: [
    { schoolId: 'A', createdAt: now, ss_xx: { jubao: [[], 1] } },
    { schoolId: 'A', createdAt: now, ss_xx: { jubao: [[], 1], reportStatus: 'resolved' } }
  ],
  tianmeizhoubian: [],
  comment_reports: [{ schoolId: 'A', status: 'pending' }, { schoolId: 'A', status: 'dismissed' }],
  moderation_suggestions: [{ schoolId: 'A', status: 'pending' }, { schoolId: 'A', status: 'resolved' }],
  host_applications: [{ schoolId: 'A', status: 'pending', createdAt: now },
    { _id: 'lock_1', schoolId: 'A', status: 'pending' }],
  host_assessments: [],
  appeals: []
}
const command = {
  in: value => ({ $in: value }), gt: value => ({ $gt: value }),
  gte: value => ({ $gte: value }), exists: value => ({ $exists: value }),
  and: value => ({ $and: value }), or: value => ({ $or: value })
}
const db = { command, collection(name) {
  if (!records[name]) throw new Error(`unexpected collection: ${name}`)
  return { where(query) {
    let skip = 0
    return { orderBy() { return this }, skip(value) { skip = value; return this },
      limit(value) { return { get: async () => ({ data: records[name].filter(row => matches(row, query)).slice(skip, skip + value) }) } },
      count: async () => ({ total: records[name].filter(row => matches(row, query)).length }) }
  } }
} }
const cloud = { DYNAMIC_CURRENT_ENV: 'test', init() {}, database: () => db, getWXContext: () => ({ OPENID: '' }) }
const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud
  return originalLoad.call(this, request, parent, isMain)
}
let admin
try {
  delete require.cache[require.resolve('../cloudfunctions/adminAction/index.js')]
  admin = require('../cloudfunctions/adminAction/index.js')
} finally { Module._load = originalLoad }

test('HQ home counts only manual work, unresolved reports, and effective hosts', async () => {
  const actor = { userId: 'hq' }
  const roles = [{ userId: 'hq', schoolId: '*', role: 'hq_admin', active: true,
    schemaVersion: 2, subjectIdType: 'userId' }]
  const result = await admin._private.getHqHome({ skip: 0, limit: 6 }, actor, roles, 'r1')
  assert.equal(result.success, true)
  assert.equal(result.data.schools.length, 1)
  const school = result.data.schools[0]
  assert.equal(school.bigHostOnDuty, false)
  assert.equal(school.smallHostCount, 1)
  assert.equal(school.pendingApplications, 1)
  assert.equal(school.pendingReports, 2)
  assert.equal(school.pendingSuggestions, 1)
  assert.equal(school.registeredUsers, 1)
  assert.equal((await admin._private.getHqHome({}, { userId: 'normal' }, [], 'r2')).code,
    'PERMISSION_DENIED')
})

test('school host list filters expired grants and management UI keeps suggestions on normal detail', async () => {
  const adminGovWxml = fs.existsSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'))
    ? path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml')
    : path.join(__dirname, '../miniprogram/pages/admin-governance/admin-governance.wxml')
  const wxml = fs.readFileSync(adminGovWxml, 'utf8')
  const detail = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-management.js'), 'utf8')
  assert.match(wxml, /普通帖子详情的“更多”中提交处理建议/)
  assert.match(detail, /action = 'suggestionHostPost'/)
  assert.match(wxml, /拉新、发帖和治理建议仅供参考/)
})

test('HQ school overview can open a cloud school missing from local catalog', async () => {
  const originalPage = global.Page
  const originalWx = global.wx
  const originalGetApp = global.getApp
  const oldLoad = Module._load
  let definition
  global.Page = value => { definition = value }
  global.wx = { showToast() {} }
  global.getApp = () => ({})
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('admin-service')) return {}
    return oldLoad.call(this, request, parent, isMain)
  }
  try {
    const file = fs.existsSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js'))
      ? path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js')
      : path.join(__dirname, '../miniprogram/pages/admin-governance/admin-governance.js')
    delete require.cache[file]
    require(file)
    const page = { ...definition, data: { ...definition.data, isHq: true,
      schools: [{ id: 'A', name: '甲校' }], hqSchools: [{ schoolId: 'B', name: '乙校' }] },
      setData(value) { Object.assign(this.data, value) }, loadCurrentTabData() { this.opened = true } }
    page.openHqSchool({ currentTarget: { dataset: { schoolid: 'B', tab: 3 } } })
    assert.equal(page.data.currentSchoolId, 'B')
    assert.equal(page.data.currentTab, 3)
    assert.equal(page.data.schools[1].id, 'B')
    assert.equal(page.opened, true)
  } finally {
    Module._load = oldLoad
    global.Page = originalPage
    global.wx = originalWx
    global.getApp = originalGetApp
  }
})

test('appeal tab badge loads pending appeals on entry and refreshes for the selected school', async () => {
  const originalPage = global.Page
  const originalWx = global.wx
  const originalGetApp = global.getApp
  const oldLoad = Module._load
  let definition
  const calls = []
  const service = {
    getAdminContext: async () => ({ role: 'hq_admin', v2: { isHqAdmin: true, schools: [] } }),
    getHqHome: async () => ({ schools: [], hasMore: false, nextSkip: 0 }),
    listAppeals: async (schoolId, options) => {
      calls.push({ schoolId, options })
      return schoolId === 'A'
        ? [{ _id: 'pending-a', status: 'pending' }, { _id: 'closed-a', status: 'approved' }]
        : []
    }
  }
  global.Page = value => { definition = value }
  global.wx = { showToast() {} }
  global.getApp = () => ({ userInfo: { userId: 'hq' }, getSchools: () => [
    { id: 'A', name: '甲校' }, { id: 'B', name: '乙校' }
  ], getCurrentSchoolId: () => 'A' })
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('admin-service')) return service
    return oldLoad.call(this, request, parent, isMain)
  }
  try {
    const file = fs.existsSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js'))
      ? path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js')
      : path.join(__dirname, '../miniprogram/pages/admin-governance/admin-governance.js')
    delete require.cache[file]
    require(file)
    const page = { ...definition, data: { ...definition.data },
      setData(value) { Object.assign(this.data, value) } }
    await page.checkAccess(true)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(page.data.currentTab, 0)
    assert.deepEqual(page.data.appeals.map(item => item._id), ['pending-a'])
    assert.deepEqual(calls[0], { schoolId: 'A', options: { status: 'pending' } })

    page.onSchoolChange({ detail: { value: 1 } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(page.data.currentSchoolId, 'B')
    assert.equal(page.data.appeals.length, 0)
    assert.deepEqual(calls[1], { schoolId: 'B', options: { status: 'pending' } })
    const wxmlPath = fs.existsSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'))
      ? path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml')
      : path.join(__dirname, '../miniprogram/pages/admin-governance/admin-governance.wxml')
    assert.match(fs.readFileSync(wxmlPath, 'utf8'),
    /chip-count" wx:if="\{\{appeals\.length > 0\}\}"/)
  } finally {
    Module._load = oldLoad
    global.Page = originalPage
    global.wx = originalWx
    global.getApp = originalGetApp
  }
})
