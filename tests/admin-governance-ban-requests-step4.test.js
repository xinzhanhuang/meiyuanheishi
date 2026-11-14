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

test('全平台封禁审核已迁到工作台，治理页不再渲染旧 Ban 面板', () => {
  const wxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
  const workbench = fs.readFileSync(path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-workbench/admin-workbench.wxml'), 'utf8')
  assert.equal(wxml.includes('openBanRequestsFromHome'), false, '治理页不再保留旧封禁入口')
  assert.equal(wxml.includes('全平台封禁待审'), false, '治理页不再保留旧封禁卡片')
  assert.ok(workbench.includes('<admin-ban-review-sheet'), '工作台负责封禁审核')
})
