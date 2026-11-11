const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const fs = require('node:fs')
const path = require('node:path')

function createBanRequestCloudFixture() {
  const openid = 'openid-hq'
  const dbState = {
    users: [
      { _id: 'doc_hq', userId: 'u_hq', _openid: openid, schoolId: 'school_a', nickName: '总部管理员' },
      { _id: 'doc_target_1', userId: 'u_target_1', _openid: 'op_1', nickName: '违规广告号', avatarUrl: 'https://img/a1.png', numericId: 10011 },
      { _id: 'doc_target_2', userId: 'u_target_2', _openid: 'op_2', nickName: '已处理用户', avatarUrl: 'https://img/a2.png', numericId: 10022 }
    ],
    schools: [
      { _id: 'school_a', name: '第一测试学院', shortName: '一院', status: 'active' },
      { _id: 'school_b', name: '第二测试学院', shortName: '二院', status: 'active' }
    ],
    admin_roles: [
      { _id: 'role_hq', userId: 'u_hq', role: 'hq_admin', schoolId: '*', schemaVersion: 2, subjectIdType: 'userId', active: true }
    ],
    moderation_requests: [
      {
        _id: 'req_approved',
        type: 'global_ban',
        targetUserId: 'u_target_2',
        sourceSchoolId: 'school_b',
        sourceAction: 'manual',
        reason: '历史已处理违规',
        processReason: '核实已封禁',
        status: 'approved',
        createdAt: 1700000001000
      },
      {
        _id: 'req_pending',
        type: 'global_ban',
        targetUserId: 'u_target_1',
        sourceSchoolId: 'school_a',
        sourceAction: 'emergencyFreeze',
        reason: '批量引流广告',
        status: 'pending',
        createdAt: 1700000002000
      }
    ]
  }

  function matches(row, query) {
    if (!query) return true
    if (Array.isArray(query.$or)) return query.$or.some(sub => matches(row, sub))
    if (Array.isArray(query.$and)) return query.$and.every(sub => matches(row, sub))
    return Object.keys(query).every((k) => {
      if (k === '$or' || k === '$and') return true
      const val = query[k]
      if (val && typeof val === 'object' && Array.isArray(val.$in)) return val.$in.includes(row[k])
      return row[k] === val
    })
  }

  const db = {
    command: {
      in: arr => ({ $in: arr }),
      or: arr => ({ $or: arr }),
      and: arr => ({ $and: arr }),
      exists: flag => ({ $exists: flag }),
      neq: val => ({ $neq: val })
    },
    serverDate: () => new Date(),
    collection(name) {
      const rows = dbState[name] || []
      return {
        where(query) {
          let limitN = 100
          let orderField = ''
          let orderDir = 'desc'
          const q = {
            orderBy(f, d = 'asc') { orderField = f; orderDir = d; return q },
            skip() { return q },
            limit(n) { limitN = n; return q },
            async get() {
              let matched = rows.filter(r => matches(r, query)).map(r => JSON.parse(JSON.stringify(r)))
              if (orderField) {
                matched.sort((a, b) => orderDir === 'desc'
                  ? (b[orderField] || 0) - (a[orderField] || 0)
                  : (a[orderField] || 0) - (b[orderField] || 0))
              }
              return { data: matched.slice(0, limitN) }
            },
            async count() {
              return { total: rows.filter(r => matches(r, query)).length }
            }
          }
          return q
        },
        doc(id) {
          return {
            async get() {
              const found = rows.find(r => r._id === id)
              return { data: found ? JSON.parse(JSON.stringify(found)) : null }
            }
          }
        }
      }
    }
  }

  const cloudMock = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => db,
    getWXContext: () => ({ OPENID: openid })
  }

  const origLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloudMock
    return origLoad.call(this, request, parent, isMain)
  }
  const fnPath = path.resolve(__dirname, '../cloudfunctions/adminAction/index.js')
  delete require.cache[fnPath]
  const adminAction = require(fnPath)
  return {
    main: adminAction.main,
    cleanup() {
      Module._load = origLoad
      delete require.cache[fnPath]
    }
  }
}

test('listGlobalBanRequests enriches targetUserInfo, sourceSchoolName, and pendingCount', async () => {
  const fx = createBanRequestCloudFixture()
  try {
    const res = await fx.main({ action: 'listGlobalBanRequests', requestId: 'req_step4_1' })
    assert.equal(res.success, true)
    assert.equal(res.data.pendingCount, 1)
    assert.equal(res.data.requests.length, 2)

    const pendingItem = res.data.requests.find(item => item._id === 'req_pending')
    assert.ok(pendingItem)
    assert.equal(pendingItem.sourceSchoolName, '第一测试学院')
    assert.deepEqual(pendingItem.targetUserInfo, {
      userId: 'u_target_1',
      nickName: '违规广告号',
      avatarUrl: 'https://img/a1.png',
      numericId: 10011
    })

    const approvedItem = res.data.requests.find(item => item._id === 'req_approved')
    assert.ok(approvedItem)
    assert.equal(approvedItem.sourceSchoolName, '第二测试学院')
    assert.equal(approvedItem.targetUserInfo.nickName, '已处理用户')
  } finally {
    fx.cleanup()
  }
})

test('admin-governance sorts pending ban requests first, wires home entry, and renders user clamp', async () => {
  const originalLoad = Module._load
  const originalPage = global.Page
  const originalWx = global.wx
  const originalGetApp = global.getApp
  let definition = null
  let banCalls = 0
  let logCalls = 0
  let schoolCalls = 0

  const mockBanList = [
    {
      _id: 'req_done',
      targetUserId: 'u_done',
      targetUserInfo: { userId: 'u_done', nickName: '已审批同学', avatarUrl: 'https://img/done.png' },
      sourceSchoolId: 'school_b',
      sourceSchoolName: '二院',
      reason: '历史工单',
      processReason: '已处理',
      status: 'approved',
      createdAt: 1700000009000
    },
    {
      _id: 'req_wait',
      targetUserId: 'u_wait',
      targetUserInfo: { userId: 'u_wait', nickName: '待审核同学', avatarUrl: 'https://img/wait.png' },
      sourceSchoolId: 'school_a',
      sourceSchoolName: '一院',
      sourceAction: 'emergencyFreeze',
      reason: '恶意刷屏',
      status: 'pending',
      createdAt: 1700000001000
    }
  ]

  const serviceStub = {
    getHqHome: async () => ({ schools: [], hasMore: false, nextSkip: 0 }),
    listGlobalBanRequests: async () => { banCalls += 1; return mockBanList },
    listLogs: async () => { logCalls += 1; return [] },
    listSchoolsAdmin: async () => { schoolCalls += 1; return { schools: [] } }
  }

  global.Page = (def) => { definition = def }
  global.wx = { showToast() {}, stopPullDownRefresh() {} }
  global.getApp = () => ({ userInfo: { userId: 'u_hq' }, getSchools: () => [], getCurrentSchoolId: () => 'school_a' })

  Module._load = function (request, parent, isMain) {
    if (request.endsWith('admin-service')) return serviceStub
    return originalLoad.call(this, request, parent, isMain)
  }

  try {
    const jsPath = path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js')
    delete require.cache[jsPath]
    require(jsPath)
    const page = {
      ...definition,
      data: { ...definition.data, isHq: true },
      setData(patch) { Object.assign(this.data, patch) }
    }

    await page.loadGlobalBanRequests()
    assert.equal(page.data.hqTotalBanRequests, 1)
    assert.deepEqual(page.data.banRequests.map(i => i._id), ['req_wait', 'req_done'])
    assert.ok(page.data.banRequests[0].createdAtFormatted)

    page.openBanRequestsFromHome()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(page.data.currentTab, 3)
    assert.equal(page.data.teamSubTab, 'settings')
    assert.equal(page.data.isHqDrilled, false)
    assert.ok(banCalls >= 2)
    assert.ok(schoolCalls >= 1)
    assert.ok(logCalls >= 1)

    const wxml = fs.readFileSync(
      path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'),
      'utf8'
    )
    assert.match(wxml, /bindtap="openBanRequestsFromHome"/)
    assert.match(wxml, /全平台封禁待审/)
    assert.match(wxml, /<view class="todo-user-clamp" data-userid="\{\{item\.targetUserId\}\}" bindtap="viewUserProfile">/)
    assert.match(wxml, /item\.targetUserInfo\.nickName/)
    assert.match(wxml, /class="card-actions" wx:if="\{\{item\.status === 'pending'\}\}"/)
  } finally {
    Module._load = originalLoad
    global.Page = originalPage
    global.wx = originalWx
    global.getApp = originalGetApp
  }
})
