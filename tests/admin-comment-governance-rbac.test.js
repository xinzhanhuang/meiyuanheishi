const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

let currentOpenid = 'test-openid'
let dbData = {
  users: [],
  admin_roles: [],
  user_restrictions: [],
  schools: [{ schoolId: 'school-A', status: 'active' }, { schoolId: 'school-B', status: 'active' }, { schoolId: 'tjarts', status: 'active' }],
  system: [{ _id: 'system01', system: { glids: [] } }],
  ss: [],
  admin_logs: []
}

let failAdminLogsAdd = false

const db = {
  command: {
    pull: () => {},
    in: v => v,
    gt: v => v,
    and: arr => arr
  },
  collection(name) {
    return {
      doc(id) {
        return {
          async get() {
            const list = dbData[name] || []
            const item = list.find(row => row._id === id)
            if (!item) {
              const err = new Error('Document not found')
              err.code = 'DOCUMENT_NOT_FOUND'
              throw err
            }
            return { data: JSON.parse(JSON.stringify(item)) }
          },
          async update({ data }) {
            const list = dbData[name] || []
            const item = list.find(row => row._id === id)
            if (item) {
              Object.assign(item, data)
              if (data['ss_xx.huifunr']) item.ss_xx.huifunr = data['ss_xx.huifunr']
              if (data['ss_xx.huifunb'] !== undefined) item.ss_xx.huifunb = data['ss_xx.huifunb']
            }
            return { stats: { updated: 1 } }
          }
        }
      },
      where(query = {}) {
        return {
          orderBy() { return this },
          skip() { return this },
          limit() {
            return {
              async get() {
                const list = dbData[name] || []
                const filtered = list.filter(item => {
                  for (const key of Object.keys(query)) {
                    if (query[key] === undefined) continue
                    if (Array.isArray(query[key])) {
                      if (!query[key].includes(item[key])) return false
                    } else if (item[key] !== query[key]) {
                      return false
                    }
                  }
                  return true
                })
                return { data: JSON.parse(JSON.stringify(filtered)) }
              }
            }
          }
        }
      },
      async add({ data }) {
        const item = Object.assign({ _id: 'gen_' + Date.now() + Math.random().toString(36).slice(2, 6) }, data)
        if (!dbData[name]) dbData[name] = []
        dbData[name].push(item)
        return { _id: item._id }
      }
    }
  },
  async runTransaction(cb) {
    const snapshot = JSON.parse(JSON.stringify(dbData))
    const tx = {
      collection(name) {
        return {
          doc(id) {
            return {
              async get() {
                const list = dbData[name] || []
                const item = list.find(row => row._id === id)
                if (!item) {
                  const err = new Error('Document not found')
                  err.code = 'DOCUMENT_NOT_FOUND'
                  throw err
                }
                return { data: JSON.parse(JSON.stringify(item)) }
              },
              async update({ data }) {
                const list = dbData[name] || []
                const item = list.find(row => row._id === id)
                if (item) {
                  Object.assign(item, data)
                  if (data['ss_xx.huifunr']) item.ss_xx.huifunr = data['ss_xx.huifunr']
                  if (data['ss_xx.huifunb'] !== undefined) item.ss_xx.huifunb = data['ss_xx.huifunb']
                }
                return { stats: { updated: 1 } }
              }
            }
          },
          async add({ data }) {
            if (name === 'admin_logs' && failAdminLogsAdd) {
              throw new Error('SIMULATED_AUDIT_LOG_WRITE_FAILURE')
            }
            const item = Object.assign({ _id: 'gen_' + Date.now() + Math.random().toString(36).slice(2, 6) }, data)
            if (!dbData[name]) dbData[name] = []
            dbData[name].push(item)
            return { _id: item._id }
          }
        }
      }
    }
    try {
      return await cb(tx)
    } catch (err) {
      dbData = snapshot
      throw err
    }
  }
}

const cloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  database: () => db,
  getWXContext: () => ({ OPENID: currentOpenid }),
  deleteFile: async () => ({ fileList: [] })
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud
  return originalLoad.call(this, request, parent, isMain)
}

let adminActionMain
let deleteMain
try {
  adminActionMain = require('../cloudfunctions/adminAction/index.js').main
  deleteMain = require('../cloudfunctions/delete/index.js').main
} finally {
  Module._load = originalLoad
}

// ----------------------------------------------------
// 1. 普通用户与帖子作者在 delete 云函数的既有权限
// ----------------------------------------------------
test('普通用户与帖子作者权限：普通用户只能删自己评论，楼主可删除本帖任何评论', async () => {
  dbData.users = [
    { _id: 'doc_lz', userId: 'user_lz_1', _openid: 'lz_openid' },
    { _id: 'doc_c1', userId: 'user_c1', _openid: 'c1_openid' },
    { _id: 'doc_c2', userId: 'user_c2', _openid: 'c2_openid' },
    { _id: 'doc_c3', userId: 'user_c3', _openid: 'c3_openid' }
  ]
  dbData.ss = [
    {
      _id: 'post_p1',
      schoolId: 'tjarts',
      ss_xx: {
        schoolId: 'tjarts',
        lzid: 'user_lz_1',
        huifunb: 2,
        huifunr: [
          { plrid: 'user_c1', time: 1000, pinglunID: 'c1', wbnr: '用户1的评论', huifu: [], huifunb: 0 },
          { plrid: 'user_c2', time: 2000, pinglunID: 'c2', wbnr: '用户2的评论', huifu: [], huifunb: 0 }
        ]
      }
    }
  ]

  // A. 用户3试图删除用户1的评论 -> 拒绝 PERMISSION_DENIED
  currentOpenid = 'c3_openid'
  const res3 = await deleteMain({
    _data: { id: 'post_p1', id0: 'user_c1', time: 1000, schoolId: 'tjarts' }
  })
  assert.equal(res3.success, false)
  assert.equal(res3.errCode, 'PERMISSION_DENIED')

  // B. 用户1删除自己的评论 -> 成功
  currentOpenid = 'c1_openid'
  const res1 = await deleteMain({
    _data: { id: 'post_p1', id0: 'user_c1', time: 1000, schoolId: 'tjarts' }
  })
  assert.equal(res1.success, true)
  assert.equal(res1.deleted, 'comment')
  assert.equal(dbData.ss[0].ss_xx.huifunb, 1)
  assert.equal(dbData.ss[0].ss_xx.huifunr.length, 1)

  // C. 楼主(user_lz_1)删除剩余的普通用户2评论 -> 成功
  currentOpenid = 'lz_openid'
  const res2 = await deleteMain({
    _data: { id: 'post_p1', id0: 'user_c2', time: 2000, schoolId: 'tjarts' }
  })
  assert.equal(res2.success, true)
  assert.equal(res2.deleted, 'comment')
  assert.equal(dbData.ss[0].ss_xx.huifunb, 0)
  assert.equal(dbData.ss[0].ss_xx.huifunr.length, 0)
})

// ----------------------------------------------------
// 2. 小主持人、大主持人与总部管理员的 RBAC 权限边界与跨校隔离
// ----------------------------------------------------
test('RBAC 权限边界与跨校隔离：小主持无权删除，大主持仅能删本校，HQ 全局生效，跨校被拒', async () => {
  dbData.users = [
    { _id: 'u_norm', userId: 'user_normal', _openid: 'norm_openid' },
    { _id: 'u_small', userId: 'user_small_host', _openid: 'small_openid' },
    { _id: 'u_big_A', userId: 'user_big_A', _openid: 'big_A_openid' },
    { _id: 'u_hq', userId: 'user_hq', _openid: 'hq_openid' }
  ]
  dbData.admin_roles = [
    { _id: 'g_small', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_small_host', role: 'small_host', schoolId: 'school-A', active: true },
    { _id: 'g_big_A', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_big_A', role: 'big_host', schoolId: 'school-A', active: true },
    { _id: 'g_hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_hq', role: 'hq_admin', schoolId: '*', active: true }
  ]
  dbData.user_restrictions = []
  dbData.admin_logs = []
  dbData.ss = [
    {
      _id: 'post_school_A_1',
      schoolId: 'school-A',
      ss_xx: {
        schoolId: 'school-A',
        lzid: 'author_A',
        huifunb: 1,
        huifunr: [
          { plrid: 'spammer_1', time: 1000, pinglunID: 'cA1', wbnr: '违规引流广告', huifu: [], huifunb: 0 }
        ]
      }
    },
    {
      _id: 'post_school_B_1',
      schoolId: 'school-B',
      ss_xx: {
        schoolId: 'school-B',
        lzid: 'author_B',
        huifunb: 1,
        huifunr: [
          { plrid: 'spammer_2', time: 2000, pinglunID: 'cB1', wbnr: 'B校违规评论', huifu: [], huifunb: 0 }
        ]
      }
    }
  ]

  // A. 普通用户调用 deleteComment -> 拒绝 PERMISSION_DENIED
  currentOpenid = 'norm_openid'
  const resNormal = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_school_A_1',
    id0: 'spammer_1',
    time: 1000,
    reason: '普通用户试图删除'
  })
  assert.equal(resNormal.success, false)
  assert.equal(resNormal.code, 'PERMISSION_DENIED')

  // B. 小主持人调用 deleteComment 试图删除本校评论 -> 拒绝 PERMISSION_DENIED（小主持无处置权）
  currentOpenid = 'small_openid'
  const resSmall = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_school_A_1',
    id0: 'spammer_1',
    time: 1000,
    reason: '小主持试图删除'
  })
  assert.equal(resSmall.success, false)
  assert.equal(resSmall.code, 'PERMISSION_DENIED')
  assert.match(resSmall.message, /小主持人无权直接删除评论/)

  // C. 大主持人跨校越权：A校大主持试图删除 B校帖子评论 -> 拒绝 SCHOOL_SCOPE_DENIED
  currentOpenid = 'big_A_openid'
  const resCross = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_school_B_1',
    id0: 'spammer_2',
    time: 2000,
    reason: '跨校尝试'
  })
  assert.equal(resCross.success, false)
  assert.equal(resCross.code, 'SCHOOL_SCOPE_DENIED')

  // D. 大主持人正常治理本校 A 帖子的评论 -> 成功，且审计日志写入
  currentOpenid = 'big_A_openid'
  const resBigOk = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_school_A_1',
    id0: 'spammer_1',
    time: 1000,
    reason: '发布违规引流广告'
  })
  assert.equal(resBigOk.success, true)
  assert.equal(resBigOk.data.deleted, 'comment')
  assert.equal(resBigOk.data.removedCount, 1)
  assert.equal(resBigOk.data.nextTotal, 0)
  assert.equal(dbData.ss[0].ss_xx.huifunb, 0)
  assert.equal(dbData.ss[0].ss_xx.huifunr.length, 0)

  // 验证审计日志
  assert.equal(dbData.admin_logs.length, 1)
  const log = dbData.admin_logs[0]
  assert.equal(log.action, 'deleteComment')
  assert.equal(log.actorId, 'user_big_A')
  assert.equal(log.actorRole, 'big_host')
  assert.equal(log.schoolId, 'school-A')
  assert.equal(log.target.reason, '发布违规引流广告')

  // E. 重复操作已删除的评论 -> 报错 COMMENT_NOT_FOUND，防二次扣减
  currentOpenid = 'big_A_openid'
  const resDup = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_school_A_1',
    id0: 'spammer_1',
    time: 1000,
    reason: '重复删除'
  })
  assert.equal(resDup.success, false)
  assert.equal(resDup.code, 'COMMENT_NOT_FOUND')

  // F. 总部管理员 HQ 可治理任意学校评论（包括 B 校） -> 成功
  currentOpenid = 'hq_openid'
  const resHq = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_school_B_1',
    id0: 'spammer_2',
    time: 2000,
    reason: '总部违规处理'
  })
  assert.equal(resHq.success, true)
  assert.equal(resHq.data.schoolId, 'school-B')
  assert.equal(dbData.ss[1].ss_xx.huifunb, 0)
  assert.equal(dbData.ss[1].ss_xx.huifunr.length, 0)
})

// ----------------------------------------------------
// 3. 马甲隐私脱敏、二级回复删除及计数联动
// ----------------------------------------------------
test('马甲隐私脱敏与回复计数联动：删除马甲二级回复仅减1且不泄露真实userId，删除马甲一级评论扣减1+子回复数', async () => {
  dbData.users = [
    { _id: 'u_big_A', userId: 'user_big_A', _openid: 'big_A_openid' }
  ]
  dbData.admin_roles = [
    { _id: 'g_big_A', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_big_A', role: 'big_host', schoolId: 'school-A', active: true }
  ]
  dbData.user_restrictions = []
  dbData.admin_logs = []
  dbData.ss = [
    {
      _id: 'post_mask_nested_1',
      schoolId: 'school-A',
      ss_xx: {
        schoolId: 'school-A',
        lzid: 'lz_real_id',
        huifunb: 3,
        huifunr: [
          {
            plrid: 'mask_parent_identity',
            time: 1111,
            pinglunID: 'c_parent',
            wbnr: '马甲一级评论内容',
            isMask: true,
            maskId: 'mask_parent_identity',
            identityId: 'mask_parent_identity',
            huifunb: 2,
            huifu: [
              {
                plrid: 'mask_sub_identity_1',
                time: 2221,
                wbnr: '马甲二级回复1',
                isMask: true,
                maskId: 'mask_sub_identity_1',
                identityId: 'mask_sub_identity_1'
              },
              {
                plrid: 'user_plain_sub_2',
                time: 2222,
                wbnr: '普通二级回复2',
                isMask: false
              }
            ]
          }
        ]
      }
    }
  ]

  currentOpenid = 'big_A_openid'

  // 1. 删除马甲二级回复
  const res1 = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_mask_nested_1',
    id0: 'mask_parent_identity',
    time: 1111,
    id1: 'mask_sub_identity_1',
    time1: 2221,
    reason: '删除涉违规马甲二级回复'
  })

  assert.equal(res1.success, true)
  assert.equal(res1.data.deleted, 'reply')
  assert.equal(res1.data.removedCount, 1)
  assert.equal(res1.data.nextTotal, 2)
  assert.equal(dbData.ss[0].ss_xx.huifunb, 2)
  assert.equal(dbData.ss[0].ss_xx.huifunr[0].huifunb, 1)
  assert.equal(dbData.ss[0].ss_xx.huifunr[0].huifu.length, 1)

  // 检查日志是否保护了马甲隐私
  const log1 = dbData.admin_logs[dbData.admin_logs.length - 1]
  assert.equal(log1.target.isMask, true)
  assert.equal(log1.target.targetIdentityId, 'mask_sub_identity_1')
  assert.equal(log1.before.isMask, true)
  assert.equal(log1.before.userId, undefined)

  // 2. 删除马甲一级评论（其下还剩 1 条二级回复，因此总扣减 1 + 1 = 2）
  const res2 = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_mask_nested_1',
    id0: 'mask_parent_identity',
    time: 1111,
    reason: '违规马甲评论清理'
  })

  assert.equal(res2.success, true)
  assert.equal(res2.data.deleted, 'comment')
  assert.equal(res2.data.removedCount, 2)
  assert.equal(res2.data.nextTotal, 0)
  assert.equal(dbData.ss[0].ss_xx.huifunb, 0)
  assert.equal(dbData.ss[0].ss_xx.huifunr.length, 0)

  const log2 = dbData.admin_logs[dbData.admin_logs.length - 1]
  assert.equal(log2.target.commentType, 'comment')
  assert.equal(log2.target.isMask, true)
  assert.equal(log2.target.targetIdentityId, 'mask_parent_identity')
  assert.equal(log2.before.userId, undefined)
})

// ----------------------------------------------------
// 4. 被封禁管理员的权限拦截处理
// ----------------------------------------------------
test('被封禁管理员拦截：管理员自身处于 global_ban 或 ban===true 时，禁止执行管理操作', async () => {
  dbData.users = [
    { _id: 'u_banned_admin', userId: 'user_banned_admin', _openid: 'banned_admin_openid', ban: true },
    { _id: 'u_restr_admin', userId: 'user_restr_admin', _openid: 'restr_admin_openid', ban: false }
  ]
  dbData.admin_roles = [
    { _id: 'g_banned', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_banned_admin', role: 'big_host', schoolId: 'school-A', active: true },
    { _id: 'g_restr', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_restr_admin', role: 'big_host', schoolId: 'school-A', active: true }
  ]
  dbData.user_restrictions = [
    {
      _id: 'r_global_ban',
      userId: 'user_restr_admin',
      type: 'global_ban',
      scopeSchoolId: '*',
      active: true,
      expiresAt: Date.now() + 10000000
    }
  ]
  dbData.ss = [
    {
      _id: 'post_t1',
      schoolId: 'school-A',
      ss_xx: { schoolId: 'school-A', lzid: 'author_1', huifunb: 1, huifunr: [{ plrid: 'p1', time: 100 }] }
    }
  ]

  // 1. actor.ban === true 的管理员尝试删除评论 -> 拦截 ACCOUNT_RESTRICTED
  currentOpenid = 'banned_admin_openid'
  const res1 = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_t1',
    id0: 'p1',
    time: 100,
    reason: '封号管理操作'
  })
  assert.equal(res1.success, false)
  assert.equal(res1.code, 'ACCOUNT_RESTRICTED')

  // 2. user_restrictions 中存在生效 global_ban 的管理员尝试删除评论 -> 拦截 ACCOUNT_RESTRICTED
  currentOpenid = 'restr_admin_openid'
  const res2 = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_t1',
    id0: 'p1',
    time: 100,
    reason: '受限管理操作'
  })
  assert.equal(res2.success, false)
  assert.equal(res2.code, 'ACCOUNT_RESTRICTED')

  // 3. 受限管理员仍可合法查询自身限制 (getMyRestrictions) 与提交自身申诉 (createAppeal) -> 不误伤
  const resMyRestr = await adminActionMain({
    action: 'getMyRestrictions'
  })
  assert.equal(resMyRestr.success, true)
  assert.equal(Array.isArray(resMyRestr.data.restrictions), true)

  const resAppeal = await adminActionMain({
    action: 'createAppeal',
    restrictionId: 'r_global_ban',
    reason: '我已被解除违规误封，请求复核'
  })
  assert.equal(resAppeal.success, true)
  assert.equal(resAppeal.data.status, 'pending')
  assert.ok(resAppeal.data.appealId)

  const resMyAppeals = await adminActionMain({
    action: 'listMyAppeals'
  })
  assert.equal(resMyAppeals.success, true)
  assert.equal(Array.isArray(resMyAppeals.data.appeals), true)
  assert.equal(resMyAppeals.data.appeals.length, 1)
})

// ----------------------------------------------------
// 5. 审计写入失败事务回滚测试
// ----------------------------------------------------
test('事务一致性：审计写入若抛出异常，整个事务回滚，评论不被删除且计数不扣减', async () => {
  currentOpenid = 'hq_openid'
  dbData.users = [
    { _id: 'u_hq', userId: 'user_hq', _openid: 'hq_openid' }
  ]
  dbData.admin_roles = [
    { _id: 'g_hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_hq', role: 'hq_admin', schoolId: '*', active: true }
  ]
  dbData.user_restrictions = []
  dbData.ss = [
    {
      _id: 'post_rollback_1',
      schoolId: 'school-A',
      ss_xx: {
        schoolId: 'school-A',
        lzid: 'lz_1',
        huifunb: 1,
        huifunr: [{ plrid: 'c1', time: 500, wbnr: '准备被删除的内容' }]
      }
    }
  ]
  dbData.admin_logs = []

  failAdminLogsAdd = true
  try {
    const res = await adminActionMain({
      action: 'deleteComment',
      postId: 'post_rollback_1',
      id0: 'c1',
      time: 500,
      reason: '测试回滚'
    })
    assert.equal(res.success, false)
    assert.equal(res.code, 'INTERNAL_ERROR')

    // 验证回滚后：评论和计数完好如初
    const post = dbData.ss.find(p => p._id === 'post_rollback_1')
    assert.equal(post.ss_xx.huifunb, 1)
    assert.equal(post.ss_xx.huifunr.length, 1)
    assert.equal(dbData.admin_logs.length, 0)
  } finally {
    failAdminLogsAdd = false
  }
})

// ----------------------------------------------------
// 6. 治理删除理由必填校验
// ----------------------------------------------------
test('理由必填校验：管理员删除违规评论时未提供理由，前置拒绝 INVALID_ARGUMENT', async () => {
  dbData.users = [
    { _id: 'u_big_A', userId: 'user_big_A', _openid: 'big_A_openid' }
  ]
  dbData.admin_roles = [
    { _id: 'g_big_A', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_big_A', role: 'big_host', schoolId: 'school-A', active: true }
  ]
  dbData.user_restrictions = []
  dbData.ss = [
    {
      _id: 'post_reason_1',
      schoolId: 'school-A',
      ss_xx: { schoolId: 'school-A', lzid: 'author_1', huifunb: 1, huifunr: [{ plrid: 'p1', time: 100 }] }
    }
  ]

  currentOpenid = 'big_A_openid'
  const res = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_reason_1',
    id0: 'p1',
    time: 100,
    reason: '   ' // 空白字符串
  })

  assert.equal(res.success, false)
  assert.equal(res.code, 'INVALID_ARGUMENT')
  assert.match(res.message, /请填写删除理由/)
})

// ----------------------------------------------------
// 7. 一级评论带多个二级回复时原子扣减 1 + n，及重复删除回复报错
// ----------------------------------------------------
test('复杂回复扣减与不存在回复报错：删除包含3条二级回复的一级评论扣减4，已删除二级回复报错REPLY_NOT_FOUND', async () => {
  dbData.users = [
    { _id: 'u_big_A', userId: 'user_big_A', _openid: 'big_A_openid' }
  ]
  dbData.admin_roles = [
    { _id: 'g_big_A', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_big_A', role: 'big_host', schoolId: 'school-A', active: true }
  ]
  dbData.user_restrictions = []
  dbData.ss = [
    {
      _id: 'post_multi_1',
      schoolId: 'school-A',
      ss_xx: {
        schoolId: 'school-A',
        lzid: 'author_1',
        huifunb: 4, // 1 + 3
        huifunr: [
          {
            plrid: 'parent_user',
            time: 1000,
            wbnr: '一级评论',
            huifunb: 3,
            huifu: [
              { plrid: 'sub_1', time: 1001, wbnr: '回复1' },
              { plrid: 'sub_2', time: 1002, wbnr: '回复2' },
              { plrid: 'sub_3', time: 1003, wbnr: '回复3' }
            ]
          }
        ]
      }
    }
  ]

  currentOpenid = 'big_A_openid'

  // A. 尝试删除一个不存在的二级回复 -> 报错 REPLY_NOT_FOUND
  const resNonExist = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_multi_1',
    id0: 'parent_user',
    time: 1000,
    id1: 'non_exist_user',
    time1: 9999,
    reason: '删除不存在回复'
  })
  assert.equal(resNonExist.success, false)
  assert.equal(resNonExist.code, 'REPLY_NOT_FOUND')

  // B. 删除该包含 3 条回复的一级评论 -> 一次性精确扣减 1 + 3 = 4
  const resDelParent = await adminActionMain({
    action: 'deleteComment',
    postId: 'post_multi_1',
    id0: 'parent_user',
    time: 1000,
    reason: '整层违规删除'
  })
  assert.equal(resDelParent.success, true)
  assert.equal(resDelParent.data.removedCount, 4)
  assert.equal(resDelParent.data.nextTotal, 0)
  assert.equal(dbData.ss[0].ss_xx.huifunb, 0)
  assert.equal(dbData.ss[0].ss_xx.huifunr.length, 0)
})

// ----------------------------------------------------
// 8. 前端菜单展示纯净度测试：移除旧 isAdmin 兜底，仅依 2.0 RBAC 上下文展示“违规删除”
// ----------------------------------------------------
test('前端菜单展示纯净度：大主持与HQ展示违规删除，小主持与普通用户不展示，旧isAdmin不再放行', () => {
  const fs = require('node:fs')
  const vm = require('node:vm')
  const commentsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-comments.js'), 'utf8')

  function createMenuTester(currentUser, pageData) {
    const appMock = { userInfo: currentUser }
    const moduleMock = { exports: {} }
    vm.runInNewContext(commentsSource, {
      module: moduleMock,
      getApp: () => appMock,
      require: () => ({})
    })

    const pageInstance = {
      data: Object.assign({}, pageData),
      setData(updates) {
        Object.assign(this.data, updates)
      }
    }
    return (commentItem) => {
      moduleMock.exports.showCommentMenu.call(pageInstance, {
        currentTarget: {
          dataset: {
            item: commentItem,
            index0: 0,
            type: 'main'
          }
        }
      })
      return pageInstance.data.groups || []
    }
  }

  const commentOfOther = { plrid: 'user_other', wbnr: '别人发的违规内容' }
  const commentOfMine = { plrid: 'user_tester', wbnr: '我自己的评论' }

  // 1. 普通用户（无角色）：
  // - 看到别人的评论：无“删除”或“违规删除”
  // - 看到自己的评论：有“删除”
  const normalTester = createMenuTester({ userId: 'user_tester' }, {
    ss_xx: { ss_xx: { lzid: 'user_lz' } },
    hostModerationRole: '',
    isAdmin: false
  })
  const groupsNormalOther = normalTester(commentOfOther)
  assert.equal(groupsNormalOther.some(g => g.value === 'delete'), false)
  const groupsNormalMine = normalTester(commentOfMine)
  assert.equal(groupsNormalMine.find(g => g.value === 'delete')?.text, '删除')

  // 2. 存在旧 1.0 isAdmin===true 但 2.0 无治理角色（如普通用户或旧管理未授权 2.0）：
  // - 核心验证点：旧 isAdmin===true 不再展示“违规删除”！
  const legacyAdminTester = createMenuTester({ userId: 'user_tester' }, {
    ss_xx: { ss_xx: { lzid: 'user_lz' } },
    hostModerationRole: '',
    isAdmin: true
  })
  const groupsLegacy = legacyAdminTester(commentOfOther)
  assert.equal(groupsLegacy.some(g => g.value === 'delete'), false)

  // 3. 小主持人（small_host）：
  // - 即使 isAdmin 为 true，也不应有违规删除菜单
  const smallHostTester = createMenuTester({ userId: 'user_tester' }, {
    ss_xx: { ss_xx: { lzid: 'user_lz' } },
    hostModerationRole: 'small_host',
    isAdmin: true
  })
  const groupsSmallHost = smallHostTester(commentOfOther)
  assert.equal(groupsSmallHost.some(g => g.value === 'delete'), false)

  // 4. 大主持人（big_host）：
  // - 对他人评论展示“违规删除”
  // - 对本人评论优先展示“删除”
  const bigHostTester = createMenuTester({ userId: 'user_tester' }, {
    ss_xx: { ss_xx: { lzid: 'user_lz' } },
    hostModerationRole: 'big_host',
    isAdmin: false
  })
  const groupsBigHostOther = bigHostTester(commentOfOther)
  assert.equal(groupsBigHostOther.find(g => g.value === 'delete')?.text, '违规删除')
  const groupsBigHostMine = bigHostTester(commentOfMine)
  assert.equal(groupsBigHostMine.find(g => g.value === 'delete')?.text, '删除')

  // 5. 总部管理员（hq_admin）：
  // - 对他人评论展示“违规删除”
  const hqTester = createMenuTester({ userId: 'user_tester' }, {
    ss_xx: { ss_xx: { lzid: 'user_lz' } },
    hostModerationRole: 'hq_admin',
    isAdmin: false
  })
  const groupsHq = hqTester(commentOfOther)
  assert.equal(groupsHq.find(g => g.value === 'delete')?.text, '违规删除')
})

