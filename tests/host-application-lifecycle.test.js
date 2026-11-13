const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

// 模拟初始用户
const initialUsers = [
  { _id: 'u_hq', userId: 'hq-user', _openid: 'hq-openid', username: '总部管理员', registrationCompleted: true, homeSchoolId: 'school_a', message: [] },
  { _id: 'u_bha', userId: 'big-host-a', _openid: 'bha-openid', username: '甲校大主持', registrationCompleted: true, homeSchoolId: 'school_a', message: [] },
  { _id: 'u_bhb', userId: 'big-host-b', _openid: 'bhb-openid', username: '乙校大主持', registrationCompleted: true, homeSchoolId: 'school_b', message: [] },
  { _id: 'u_sha', userId: 'small-host-a', _openid: 'sha-openid', username: '甲校小主持', registrationCompleted: true, homeSchoolId: 'school_a', message: [] },
  { _id: 'u_sa', userId: 'student-a', _openid: 'sa-openid', username: '小A同学', registrationCompleted: true, homeSchoolId: 'school_a', message: [] },
  { _id: 'u_sb', userId: 'student-b', _openid: 'sb-openid', username: '小B同学', registrationCompleted: true, homeSchoolId: 'school_b', message: [] },
  { _id: 'u_unbound', userId: 'student-unbound', _openid: 'unbound-openid', username: '未绑定同学', registrationCompleted: true, message: [] }
]

const initialAdminRoles = [
  { _id: 'role_hq', userId: 'hq-user', role: 'hq_admin', schoolId: '*', schemaVersion: 2, subjectIdType: 'userId', active: true },
  { _id: 'role_bha', userId: 'big-host-a', role: 'big_host', schoolId: 'school_a', schemaVersion: 2, subjectIdType: 'userId', active: true },
  { _id: 'role_bhb', userId: 'big-host-b', role: 'big_host', schoolId: 'school_b', schemaVersion: 2, subjectIdType: 'userId', active: true },
  { _id: 'role_sha', userId: 'small-host-a', role: 'small_host', schoolId: 'school_a', schemaVersion: 2, subjectIdType: 'userId', active: true }
]

const initialSchools = [
  { _id: 'school_a', id: 'school_a', schoolId: 'school_a', name: '甲大学', status: 'active' },
  { _id: 'school_b', id: 'school_b', schoolId: 'school_b', name: '乙大学', status: 'preparing' },
  { _id: 'school_paused', id: 'school_paused', schoolId: 'school_paused', name: '丙大学', status: 'paused' }
]

let users = []
let adminRoles = []
let schools = []
let hostApplications = []
let adminLogs = []
let notificationSignals = {}
let currentOpenid = 'sa-openid'
let shouldFailNotification = false

function resetDb() {
  users = JSON.parse(JSON.stringify(initialUsers))
  adminRoles = JSON.parse(JSON.stringify(initialAdminRoles))
  schools = JSON.parse(JSON.stringify(initialSchools))
  hostApplications = []
  adminLogs = []
  notificationSignals = {}
  currentOpenid = 'sa-openid'
  shouldFailNotification = false
}

function makeChain(data = []) {
  let list = Array.isArray(data) ? data.slice() : []
  let offset = 0
  let limit = 100
  const chain = {
    where: () => chain,
    orderBy: () => chain,
    skip: s => { offset = Math.max(0, s || 0); return chain },
    limit: l => { limit = Math.max(0, l || 100); return chain },
    field: () => chain,
    count: async () => ({ total: list.length }),
    get: async () => ({ data: list.slice(offset, offset + limit) })
  }
  return chain
}

let txQueue = Promise.resolve()
let injectTxFault = false

const mockDb = {
  command: {
    in: val => ({ in: val }),
    gte: val => ({ gte: val }),
    and: val => ({ and: val }),
    or: val => ({ or: val }),
    inc: val => ({ inc: val })
  },
  collection(name) {
    if (name === 'users') {
      return {
        doc: id => ({
          get: async () => {
            const found = users.find(u => u._id === id || u.userId === id)
            if (!found) {
              const err = new Error('not found')
              err.code = 'DOCUMENT_NOT_FOUND'
              throw err
            }
            return { data: found }
          },
          update: async ({ data }) => {
            if (shouldFailNotification) throw new Error('MOCK_NOTIFICATION_NETWORK_FAIL')
            const found = users.find(u => u._id === id || u.userId === id)
            if (found) Object.assign(found, data)
            return { stats: { updated: 1 } }
          }
        }),
        where: query => {
          const filtered = users.filter(u => {
            if (query._openid && u._openid !== query._openid) return false
            if (query.userId && u.userId !== query.userId) return false
            return true
          })
          return makeChain(filtered)
        }
      }
    }

    if (name === 'schools') {
      return {
        doc: id => ({
          get: async () => {
            const found = schools.find(s => s._id === id || s.id === id || s.schoolId === id)
            if (!found) {
              const err = new Error('not found')
              err.code = 'DOCUMENT_NOT_FOUND'
              throw err
            }
            return { data: found }
          }
        }),
        where: () => makeChain(schools),
        orderBy: () => makeChain(schools)
      }
    }

    if (name === 'admin_roles') {
      return {
        doc: id => ({
          get: async () => {
            const found = adminRoles.find(r => r._id === id)
            if (!found) {
              const err = new Error('not found')
              err.code = 'DOCUMENT_NOT_FOUND'
              throw err
            }
            return { data: found }
          }
        }),
        where: query => {
          const filtered = adminRoles.filter(r => {
            if (query.userId && r.userId !== query.userId) return false
            if (query.schoolId && r.schoolId !== query.schoolId) return false
            if (query.active !== undefined && r.active !== query.active) return false
            if (query.schemaVersion && r.schemaVersion !== query.schemaVersion) return false
            return true
          })
          return makeChain(filtered)
        }
      }
    }

    if (name === 'host_applications') {
      return {
        doc: id => ({
          get: async () => {
            const found = hostApplications.find(a => a._id === id)
            if (!found) {
              const err = new Error('not found')
              err.code = 'DOCUMENT_NOT_FOUND'
              throw err
            }
            return { data: found }
          },
          set: async ({ data }) => {
            const idx = hostApplications.findIndex(a => a._id === id)
            if (idx >= 0) hostApplications[idx] = Object.assign({}, hostApplications[idx], data)
            else hostApplications.push(Object.assign({ _id: id }, data))
            return { _id: id }
          },
          update: async ({ data }) => {
            const found = hostApplications.find(a => a._id === id)
            if (!found) {
              const err = new Error('not found')
              err.code = 'DOCUMENT_NOT_FOUND'
              throw err
            }
            Object.assign(found, data)
            return { stats: { updated: 1 } }
          }
        }),
        where: query => {
          const filtered = hostApplications.filter(a => {
            if (query.userId && a.userId !== query.userId) return false
            if (query.schoolId && a.schoolId !== query.schoolId) return false
            if (query.status && a.status !== query.status) return false
            if (query.appliedRole && a.appliedRole !== query.appliedRole) return false
            return true
          })
          return makeChain(filtered)
        }
      }
    }

    if (name === 'admin_logs') {
      return {
        add: async ({ data }) => {
          adminLogs.push(data)
          return { _id: 'log_' + Date.now() }
        }
      }
    }

    if (name === 'user_notification_signals') {
      return {
        doc: id => ({
          update: async ({ data }) => {
            notificationSignals[id] = Object.assign({}, notificationSignals[id], data)
            return { stats: { updated: 1 } }
          }
        })
      }
    }

    return {
      doc: () => ({ get: async () => ({ data: null }), set: async () => {}, update: async () => {} }),
      where: () => makeChain([]),
      add: async () => ({ _id: 'mock_id' })
    }
  },

  runTransaction(callback) {
    const work = txQueue.then(async () => {
      if (injectTxFault) {
        throw new Error('DATABASE_TRANSACTION_FATAL_ERROR')
      }
      const backupRoles = JSON.parse(JSON.stringify(adminRoles))
      const backupApps = JSON.parse(JSON.stringify(hostApplications))
      const backupLogs = JSON.parse(JSON.stringify(adminLogs))
      const tx = {
        collection(name) {
          if (name === 'admin_roles') {
            return {
              doc: id => ({
                get: async () => {
                  const found = adminRoles.find(r => r._id === id)
                  if (!found) {
                    const err = new Error('not found')
                    err.code = 'DOCUMENT_NOT_FOUND'
                    throw err
                  }
                  return { data: found }
                },
                set: async ({ data }) => {
                  const idx = adminRoles.findIndex(r => r._id === id)
                  if (idx >= 0) adminRoles[idx] = Object.assign({}, adminRoles[idx], data)
                  else adminRoles.push(Object.assign({ _id: id }, data))
                  return { _id: id }
                },
                update: async ({ data }) => {
                  const found = adminRoles.find(r => r._id === id)
                  if (!found) throw new Error('DOCUMENT_NOT_FOUND')
                  Object.assign(found, data)
                  return { stats: { updated: 1 } }
                }
              })
            }
          }
          if (name === 'host_applications') {
            return {
              doc: id => ({
                get: async () => {
                  const found = hostApplications.find(a => a._id === id)
                  if (!found) {
                    const err = new Error('not found')
                    err.code = 'DOCUMENT_NOT_FOUND'
                    throw err
                  }
                  return { data: found }
                },
                set: async ({ data }) => {
                  const idx = hostApplications.findIndex(a => a._id === id)
                  if (idx >= 0) hostApplications[idx] = Object.assign({}, hostApplications[idx], data)
                  else hostApplications.push(Object.assign({ _id: id }, data))
                  return { _id: id }
                },
                update: async ({ data }) => {
                  const found = hostApplications.find(a => a._id === id)
                  if (!found) throw new Error('DOCUMENT_NOT_FOUND')
                  Object.assign(found, data)
                  return { stats: { updated: 1 } }
                }
              })
            }
          }
          if (name === 'admin_logs') {
            return {
              add: async ({ data }) => {
                adminLogs.push(data)
                return { _id: 'tx_log_' + Date.now() }
              }
            }
          }
          return mockDb.collection(name)
        }
      }
      try {
        return await callback(tx)
      } catch (err) {
        adminRoles = backupRoles
        hostApplications = backupApps
        adminLogs = backupLogs
        throw err
      }
    })
    txQueue = work.catch(() => {})
    return work
  }
}

// 注入 mock cloud
const mockCloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  getWXContext: () => ({ OPENID: currentOpenid }),
  database: () => mockDb
}

const Module = require('node:module')
const origLoad = Module._load
Module._load = function(request, parent, isMain) {
  if (request === 'wx-server-sdk') return mockCloud
  return origLoad.call(this, request, parent, isMain)
}

const adminAction = require('../cloudfunctions/adminAction/index.js')

async function call(action, payload = {}) {
  return adminAction.main(Object.assign({ action }, payload))
}

test('Host Application Lifecycle - Full Coverage', async (t) => {
  resetDb()

  await t.test('1. 未绑定主学校的用户申请主持人被拦截 (HOME_SCHOOL_REQUIRED)', async () => {
    currentOpenid = 'unbound-openid'
    const res = await call('submitHostApplication', {
      schoolId: 'school_a',
      reason: '想建设社区',
      contact: 'wx_unbound',
      commitment: '每周10小时'
    })
    assert.equal(res.success, false)
    assert.equal(res.code, 'HOME_SCHOOL_REQUIRED')
  })

  await t.test('2. 学生申请非主学校被拦截 (SCHOOL_MISMATCH)', async () => {
    currentOpenid = 'sa-openid' // homeSchoolId === 'school_a'
    const res = await call('submitHostApplication', {
      schoolId: 'school_b',
      reason: '想去乙校交流',
      contact: 'wx_sa',
      commitment: '每周10小时'
    })
    assert.equal(res.success, false)
    assert.equal(res.code, 'SCHOOL_MISMATCH')
  })

  await t.test('3. 普通学生伪造 big_host 申请被拦截 (ROLE_NOT_ALLOWED)', async () => {
    currentOpenid = 'sa-openid'
    const res = await call('submitHostApplication', {
      schoolId: 'school_a',
      appliedRole: 'big_host',
      reason: '我想当大主持',
      contact: 'wx_sa',
      commitment: '每周20小时'
    })
    assert.equal(res.success, false)
    assert.equal(res.code, 'ROLE_NOT_ALLOWED')
  })

  let createdAppId = ''

  await t.test('4. 两个请求同时首次申请、锁文档尚不存在时，保证最多生成一条 pending 申请并原子拦截并发', async () => {
    currentOpenid = 'sa-openid'
    const [res1, res2] = await Promise.all([
      call('submitHostApplication', {
        schoolId: 'school_a',
        reason: '热爱校园社区并发申请1',
        contact: 'wx_student_a_1',
        commitment: '每周至少投入 8 小时'
      }),
      call('submitHostApplication', {
        schoolId: 'school_a',
        reason: '热爱校园社区并发申请2',
        contact: 'wx_student_a_2',
        commitment: '每周至少投入 8 小时'
      })
    ])

    const successCount = [res1, res2].filter(r => r.success === true).length
    const dupCount = [res1, res2].filter(r => r.success === false && r.code === 'DUPLICATE_APPLICATION').length
    assert.equal(successCount, 1, '并发提交时最多只有一条成功')
    assert.equal(dupCount, 1, '并发提交时另一条必然被拦截为 DUPLICATE_APPLICATION')

    const successRes = res1.success ? res1 : res2
    createdAppId = successRes.data.applicationId

    // 检查数据库中 pending 申请数量：必须精确为 1 条
    const pendingApps = hostApplications.filter(a => a.userId === 'student-a' && a.schoolId === 'school_a' && a.status === 'pending' && !a._id.startsWith('lock_'))
    assert.equal(pendingApps.length, 1, '数据库中有且仅有一条 pending 申请')
    assert.equal(pendingApps[0]._id, createdAppId)

    // 检查 lock 记录与申请单
    const lock = hostApplications.find(a => a._id === `lock_student-a_school_a`)
    assert.ok(lock)
    assert.equal(lock.status, 'pending')
    assert.equal(lock.currentAppId, createdAppId)

    // 用户查询自己的申请
    const myAppRes = await call('getMyHostApplication', { schoolId: 'school_a' })
    assert.equal(myAppRes.success, true)
    assert.ok(myAppRes.data.application)
    assert.equal(myAppRes.data.application._id, createdAppId)
    assert.equal(myAppRes.data.application.status, 'pending')
  })

  await t.test('5. 存在 pending 申请时，再次串行提交继续被原子拦截 (DUPLICATE_APPLICATION)', async () => {
    currentOpenid = 'sa-openid'
    const res = await call('submitHostApplication', {
      schoolId: 'school_a',
      reason: '再次提交同一学校申请',
      contact: 'wx_student_a_3',
      commitment: '每周10小时'
    })
    assert.equal(res.success, false)
    assert.equal(res.code, 'DUPLICATE_APPLICATION')
  })

  await t.test('6. 校园大主持跨校审批被拦截 (PERMISSION_DENIED)', async () => {
    currentOpenid = 'bhb-openid' // 乙校大主持试图审核甲校申请
    const res = await call('resolveHostApplication', {
      applicationId: createdAppId,
      decision: 'approved',
      reviewReason: '跨校批准'
    })
    assert.equal(res.success, false)
    assert.equal(res.code, 'PERMISSION_DENIED')
  })

  await t.test('6a. 本校大主持也不能批准小主持申请，任命权只属于总部', async () => {
    currentOpenid = 'bha-openid'
    const res = await call('resolveHostApplication', {
      applicationId: createdAppId,
      decision: 'approved',
      reviewReason: '本校审批'
    })
    assert.equal(res.success, false)
    assert.equal(res.code, 'PERMISSION_DENIED')
  })

  await t.test('7. 校园小主持或普通用户越权审批被拦截 (PERMISSION_DENIED)', async () => {
    currentOpenid = 'sha-openid' // 甲校小主持无审批权
    const resSmall = await call('resolveHostApplication', {
      applicationId: createdAppId,
      decision: 'approved'
    })
    assert.equal(resSmall.success, false)
    assert.equal(resSmall.code, 'PERMISSION_DENIED')

    currentOpenid = 'sb-openid' // 普通学生无审批权
    const resStudent = await call('resolveHostApplication', {
      applicationId: createdAppId,
      decision: 'approved'
    })
    assert.equal(resStudent.success, false)
    assert.equal(resStudent.code, 'PERMISSION_DENIED')
  })

  await t.test('8. 总部驳回申请时理由必填，驳回后不写入 admin_roles，记录审计并发送通知', async () => {
    currentOpenid = 'hq-openid'
    const noReasonRes = await call('resolveHostApplication', {
      applicationId: createdAppId,
      decision: 'rejected'
    })
    assert.equal(noReasonRes.success, false)
    assert.equal(noReasonRes.code, 'INVALID_ARGUMENT')

    const rejectRes = await call('resolveHostApplication', {
      applicationId: createdAppId,
      decision: 'rejected',
      reviewReason: '申请陈述尚需充实，建议下月再报'
    })
    assert.equal(rejectRes.success, true)
    assert.equal(rejectRes.data.status, 'rejected')

    // 检查申请记录状态更新
    const appDoc = hostApplications.find(a => a._id === createdAppId)
    assert.equal(appDoc.status, 'rejected')
    assert.equal(appDoc.reviewerUserId, 'hq-user')
    assert.equal(appDoc.reviewerRole, 'hq_admin')

    // 检查 admin_roles 未新增任何 student-a 记录
    const saRole = adminRoles.find(r => r.userId === 'student-a')
    assert.equal(saRole, undefined)

    // 检查用户消息中心收到驳回通知
    const studentUser = users.find(u => u.userId === 'student-a')
    const rejectMsg = (studentUser.message || []).find(m => m.type === 'host_grant')
    assert.ok(rejectMsg)
    assert.equal(rejectMsg.decision, 'rejected')
    assert.equal(rejectMsg.plnr, '申请陈述尚需充实，建议下月再报')

    // 检查审计日志
    const log = adminLogs.find(l => l.action === 'resolveHostApplication' && l.target && l.target.applicationId === createdAppId)
    assert.ok(log)
    assert.equal(log.schoolId, 'school_a')
  })

  let secondAppId = ''

  await t.test('9. 被驳回后允许重新申请：新申请状态为 pending，历史驳回记录完整保留', async () => {
    currentOpenid = 'sa-openid'
    const res = await call('submitHostApplication', {
      schoolId: 'school_a',
      reason: '补充说明：已有2个300人校园互助群运营经验',
      contact: 'wx_student_a_new',
      commitment: '每周可投入 12 小时'
    })
    assert.equal(res.success, true)
    assert.equal(res.data.status, 'pending')
    secondAppId = res.data.applicationId

    // 验证历史驳回申请依然存在，未被覆盖
    const oldApp = hostApplications.find(a => a._id === createdAppId)
    assert.ok(oldApp)
    assert.equal(oldApp.status, 'rejected')

    // 验证新申请已进入 pending
    const newApp = hostApplications.find(a => a._id === secondAppId)
    assert.ok(newApp)
    assert.equal(newApp.status, 'pending')
  })

  await t.test('10. 总部审批通过本校小主持申请：admin_roles 席位生成，角色任命一致，记录审计日志与通知', async () => {
    currentOpenid = 'hq-openid'
    const approveRes = await call('resolveHostApplication', {
      applicationId: secondAppId,
      decision: 'approved',
      reviewReason: '经验丰富，表现优秀，同意任命为本校小主持'
    })
    assert.equal(approveRes.success, true)
    assert.equal(approveRes.data.status, 'approved')

    // 验证 admin_roles 中生成了正确的确定性席位
    const expectedSeatId = `host_v2_${crypto.createHash('sha256').update(JSON.stringify(['student-a', 'school_a'])).digest('hex')}`
    const grant = adminRoles.find(r => r._id === expectedSeatId)
    assert.ok(grant, '确定性席位已成功生成')
    assert.equal(grant.userId, 'student-a')
    assert.equal(grant.schoolId, 'school_a')
    assert.equal(grant.role, 'small_host')
    assert.equal(grant.active, true)
    assert.equal(grant.schemaVersion, 2)
    assert.equal(grant.subjectIdType, 'userId')

    // 验证审计日志记录
    const appointLog = adminLogs.find(l => l.action === 'appointHost' && l.target && l.target.userId === 'student-a')
    assert.ok(appointLog, '角色任命已记录审计日志')

    // 验证通过系统通知已推送
    const studentUser = users.find(u => u.userId === 'student-a')
    const approveMsg = (studentUser.message || []).find(m => m.type === 'host_grant' && m.decision === 'approved')
    assert.ok(approveMsg, '申请人已收到通过通知')
    assert.equal(approveMsg.name, '主持人申请已通过')
  })

  await t.test('11. 审批幂等性验证：重复审批已通过的申请直接返回幂等结果，不造成重复任命', async () => {
    currentOpenid = 'hq-openid'
    const repeatRes = await call('resolveHostApplication', {
      applicationId: secondAppId,
      decision: 'approved',
      reviewReason: '再次点击'
    })
    assert.equal(repeatRes.success, true)
    assert.equal(repeatRes.data.idempotent, true)
  })

  await t.test('12. 已经成为主持人的用户无法再次提交新申请 (ALREADY_HOST)', async () => {
    currentOpenid = 'sa-openid'
    const res = await call('submitHostApplication', {
      schoolId: 'school_a',
      reason: '我还想再申请一次',
      contact: 'wx_sa',
      commitment: '很多时间'
    })
    assert.equal(res.success, false)
    assert.equal(res.code, 'ALREADY_HOST')
  })

  await t.test('13. 通知发送异常时，任命事务依然成功提交，不阻断业务', async () => {
    // 为 student-b 申请乙校小主持
    currentOpenid = 'sb-openid' // homeSchoolId === 'school_b'
    const applyRes = await call('submitHostApplication', {
      schoolId: 'school_b',
      reason: '乙校筹备支持',
      contact: 'wx_sb',
      commitment: '每周15小时'
    })
    assert.equal(applyRes.success, true)
    const sbAppId = applyRes.data.applicationId

    // 模拟通知发送时发生网络异常
    shouldFailNotification = true
    currentOpenid = 'hq-openid' // 总部管理员审核
    const approveRes = await call('resolveHostApplication', {
      applicationId: sbAppId,
      decision: 'approved',
      reviewReason: '总部特批入驻'
    })
    assert.equal(approveRes.success, true)
    assert.equal(approveRes.data.status, 'approved')

    // 验证即使通知失败，admin_roles 席位依然成功写入，事务未回滚！
    const expectedSeatB = `host_v2_${crypto.createHash('sha256').update(JSON.stringify(['student-b', 'school_b'])).digest('hex')}`
    const grantB = adminRoles.find(r => r._id === expectedSeatB)
    assert.ok(grantB, '通知失败时任命事务依然完整成功')
    assert.equal(grantB.active, true)
    assert.equal(grantB.schoolId, 'school_b')

    shouldFailNotification = false
  })

  await t.test('14. 小主持申请由总部统一管理，大主持不能查询申请名单', async () => {
    currentOpenid = 'bha-openid' // 甲校大主持
    const bhaList = await call('listHostApplicationsAdmin', { schoolId: 'school_a' })
    assert.equal(bhaList.success, false)
    assert.equal(bhaList.code, 'PERMISSION_DENIED')

    // 甲校大主持跨校查乙校申请被拒绝
    const bhaCrossList = await call('listHostApplicationsAdmin', { schoolId: 'school_b' })
    assert.equal(bhaCrossList.success, false)
    assert.equal(bhaCrossList.code, 'PERMISSION_DENIED')

    // 总部超管可查看所有申请
    currentOpenid = 'hq-openid'
    const hqList = await call('listHostApplicationsAdmin')
    assert.equal(hqList.success, true)
    assert.ok(hqList.data.applications.length >= 2)
  })

  await t.test('15. 两个管理员并发审批冲突时，只产生一次有效审批，冲突操作被安全拦截为 INVALID_STATE', async () => {
    users.push({ _id: 'u_hq2', userId: 'hq-user-2', _openid: 'hq2-openid', registrationCompleted: true, homeSchoolId: 'school_a', message: [] })
    adminRoles.push({ _id: 'role_hq2', userId: 'hq-user-2', role: 'hq_admin', schoolId: '*', schemaVersion: 2, subjectIdType: 'userId', active: true })
    users.push({
      _id: 'u_sc',
      userId: 'student-c',
      _openid: 'sc-openid',
      username: '小C同学',
      registrationCompleted: true,
      homeSchoolId: 'school_a',
      message: []
    })

    currentOpenid = 'sc-openid'
    const applyRes = await call('submitHostApplication', {
      schoolId: 'school_a',
      reason: '申请小主持以测试审批并发冲突',
      contact: 'wx_sc',
      commitment: '每周10小时'
    })
    assert.equal(applyRes.success, true)
    const scAppId = applyRes.data.applicationId

    // 模拟两名总部管理员并发提交不同决议。
    const [resApprove, resReject] = await Promise.all([
      (async () => {
        currentOpenid = 'hq2-openid'
        return call('resolveHostApplication', {
          applicationId: scAppId,
          decision: 'approved',
          reviewReason: '总部审核同意'
        })
      })(),
      (async () => {
        currentOpenid = 'hq-openid'
        return call('resolveHostApplication', {
          applicationId: scAppId,
          decision: 'rejected',
          reviewReason: '超管审核驳回'
        })
      })()
    ])

    const successCount = [resApprove, resReject].filter(r => r.success === true).length
    const conflictCount = [resApprove, resReject].filter(r => r.success === false && r.code === 'INVALID_STATE').length

    assert.equal(successCount, 1, '并发冲突决议时只有一条能成功')
    assert.equal(conflictCount, 1, '并发冲突决议时另一条必然返回 INVALID_STATE')

    // 检查最终状态只存在一种决议，未发生状态撕裂
    const finalApp = hostApplications.find(a => a._id === scAppId)
    assert.ok(['approved', 'rejected'].includes(finalApp.status))
  })

  await t.test('16. 审批事务中途发生数据库故障回滚时，申请状态、admin_roles 与审计日志保持严格一致', async () => {
    users.push({
      _id: 'u_sd',
      userId: 'student-d',
      _openid: 'sd-openid',
      username: '小D同学',
      registrationCompleted: true,
      homeSchoolId: 'school_a',
      message: []
    })

    currentOpenid = 'sd-openid'
    const applyRes = await call('submitHostApplication', {
      schoolId: 'school_a',
      reason: '申请小主持以测试事务回滚',
      contact: 'wx_sd',
      commitment: '每周10小时'
    })
    assert.equal(applyRes.success, true)
    const sdAppId = applyRes.data.applicationId

    // 注入事务致命故障
    injectTxFault = true
    currentOpenid = 'hq-openid'
    const failRes = await call('resolveHostApplication', {
      applicationId: sdAppId,
      decision: 'approved',
      reviewReason: '同意但遭遇事务故障'
    })
    assert.equal(failRes.success, false)
    assert.equal(failRes.code, 'INTERNAL_ERROR')

    injectTxFault = false

    // 验证事务回滚后的一致性：
    // 1. 申请状态依然是 pending，没有被改为 approved
    const appDoc = hostApplications.find(a => a._id === sdAppId)
    assert.equal(appDoc.status, 'pending', '事务回滚后申请记录依然为 pending')

    // 2. admin_roles 中绝无 student-d 的席位
    const grantD = adminRoles.find(r => r.userId === 'student-d')
    assert.equal(grantD, undefined, '事务回滚后 admin_roles 未产生席位')

    // 3. admin_logs 中没有产生该次审批的日志
    const failedLog = adminLogs.find(l => l.action === 'resolveHostApplication' && l.target && l.target.applicationId === sdAppId)
    assert.equal(failedLog, undefined, '事务回滚后 admin_logs 未产生日志')
  })
})


test('Host Application Talent Pool - 备选后仍可再次任命', async () => {
  resetDb()
  currentOpenid = 'sa-openid'
  const submitted = await call('submitHostApplication', {
    schoolId: 'school_a',
    reason: '希望加入主持人团队',
    contact: 'wx_talent_a',
    commitment: '每周 8 小时'
  })
  assert.equal(submitted.success, true)
  const applicationId = submitted.data.applicationId

  currentOpenid = 'hq-openid'
  const talentRes = await call('resolveHostApplication', {
    applicationId,
    decision: 'talent',
    reviewReason: '先加微信沟通，进入人才库'
  })
  assert.equal(talentRes.success, true)
  assert.equal(talentRes.data.status, 'talent')

  const app = hostApplications.find(item => item._id === applicationId)
  assert.equal(app.status, 'talent')
  const lock = hostApplications.find(item => item._id === 'lock_student-a_school_a')
  assert.equal(lock.status, 'talent')

  currentOpenid = 'sa-openid'
  const my = await call('getMyHostApplication', { schoolId: 'school_a' })
  assert.equal(my.data.application.status, 'talent')

  const duplicate = await call('submitHostApplication', {
    schoolId: 'school_a',
    reason: '再次申请',
    contact: 'wx_talent_a',
    commitment: '每周 8 小时'
  })
  assert.equal(duplicate.success, false)
  assert.equal(duplicate.code, 'ALREADY_IN_TALENT')

  currentOpenid = 'hq-openid'
  const talentList = await call('listHostApplicationsAdmin', { schoolId: 'school_a', status: 'talent' })
  assert.equal(talentList.success, true)
  assert.ok(talentList.data.applications.some(item => item._id === applicationId))

  const approved = await call('resolveHostApplication', {
    applicationId,
    decision: 'approved',
    reviewReason: '沟通后确认录用'
  })
  assert.equal(approved.success, true)
  assert.equal(approved.data.status, 'approved')
  assert.ok(adminRoles.some(item => item.userId === 'student-a' && item.schoolId === 'school_a' && item.role === 'small_host'))
})
