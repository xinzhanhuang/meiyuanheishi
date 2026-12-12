const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const fs = require('node:fs')
const path = require('node:path')

function createStep3Fixture() {
  let openid = 'openid-bighost-a'
  let idSeq = 1
  const dbState = {
    users: {
      doc_bighost: { _id: 'doc_bighost', userId: 'u_bighost', _openid: 'openid-bighost-a', schoolId: 'A', phone: '13800000001', userinfo: { username: 'A大主持', userphoto: '/avatar.png' } },
      doc_smallhost: { _id: 'doc_smallhost', userId: 'u_smallhost', _openid: 'openid-smallhost-b', schoolId: 'B', phone: '13800000002', userinfo: { username: 'B小主持', userphoto: '/avatar.png' } },
      doc_hq: { _id: 'doc_hq', userId: 'u_hq', _openid: 'openid-hq', schoolId: 'A', phone: '13800000003', userinfo: { username: '总部', userphoto: '/avatar.png' } },
      doc_target: { _id: 'doc_target', userId: 'u_target', _openid: 'openid-target', schoolId: 'A', homeSchoolId: 'A', phone: '13800000004', userinfo: { username: '违规同学', userphoto: '/avatar.png' }, message: [] },
      doc_owner_b: { _id: 'doc_owner_b', userId: 'u_owner_b', _openid: 'openid-owner-b', schoolId: 'B', homeSchoolId: 'B', phone: '13800000005', userinfo: { username: 'B发单人', userphoto: '/avatar.png' }, message: [] }
    },
    schools: [
      { _id: 'A', id: 'A', schoolId: 'A', status: 'active' },
      { _id: 'B', id: 'B', schoolId: 'B', status: 'active' }
    ],
    admin_roles: [
      { _id: 'g_1', userId: 'u_bighost', role: 'big_host', schoolId: 'A', schemaVersion: 2, subjectIdType: 'userId', active: true },
      { _id: 'g_2', userId: 'u_bighost', role: 'small_host', schoolId: 'B', schemaVersion: 2, subjectIdType: 'userId', active: true },
      { _id: 'g_3', userId: 'u_smallhost', role: 'small_host', schoolId: 'B', schemaVersion: 2, subjectIdType: 'userId', active: true },
      { _id: 'g_4', userId: 'u_hq', role: 'hq_admin', schoolId: '*', schemaVersion: 2, subjectIdType: 'userId', active: true }
    ],
    ss: {
      post_a: { _id: 'post_a', schoolId: 'A', userId: 'u_target', postType: 'post', status: 'active', moderationStatus: 'active', ss_xx: { lzid: 'u_target', nr: 'A校测试帖', orderdetail: {} } },
      order_a: { _id: 'order_a', schoolId: 'A', userId: 'u_owner_b', postType: 'order', status: 'active', moderationStatus: 'active', ss_xx: { lzid: 'u_owner_b', orderdetail: { openlocationtitle: '食堂', ordertitle: '代取快递', takeorder: false } } },
      order_b: { _id: 'order_b', schoolId: 'B', userId: 'u_owner_b', postType: 'order', status: 'active', moderationStatus: 'active', ss_xx: { lzid: 'u_owner_b', orderdetail: { openlocationtitle: '教学楼', ordertitle: '带饭', takeorder: false } } }
    },
    tianmeizhoubian: {},
    user_restrictions: {},
    moderation_requests: {},
    admin_logs: [],
    user_notification_signals: {}
  }

  const clone = (v) => JSON.parse(JSON.stringify(v))

  function matchesQuery(row, query) {
    if (!query || !row) return true
    if (Array.isArray(query.$or)) {
      return query.$or.some(sub => matchesQuery(row, sub))
    }
    if (Array.isArray(query.$and)) {
      return query.$and.every(sub => matchesQuery(row, sub))
    }
    return Object.keys(query).every((k) => {
      if (k === '$or' || k === '$and') return true
      const val = query[k]
      if (val && typeof val === 'object' && Array.isArray(val.$in)) {
        return val.$in.includes(row[k])
      }
      return row[k] === val
    })
  }

  function makeCollection(name, txOps) {
    const getRowsMap = () => {
      if (name === 'schools') {
        const map = {}
        dbState.schools.forEach(s => { map[s._id] = s })
        return map
      }
      if (name === 'admin_roles') {
        const map = {}
        dbState.admin_roles.forEach(r => { map[r._id] = r })
        return map
      }
      if (name === 'admin_logs') {
        const map = {}
        dbState.admin_logs.forEach((l, i) => { map[l._id || `log_${i}`] = l })
        return map
      }
      return dbState[name] || {}
    }

    return {
      doc(id) {
        return {
          async get() {
            const map = getRowsMap()
            return { data: map[id] ? clone(map[id]) : null }
          },
          async update({ data }) {
            const exec = () => {
              const map = getRowsMap()
              const target = map[id]
              if (!target) return { stats: { updated: 0 } }
              Object.keys(data).forEach((key) => {
                const v = data[key]
                if (v && v.__push !== undefined) {
                  target[key] = Array.isArray(target[key]) ? [...target[key], clone(v.__push)] : [clone(v.__push)]
                } else if (v && v.__inc !== undefined) {
                  target[key] = Number(target[key] || 0) + v.__inc
                } else if (key.includes('.')) {
                  const parts = key.split('.')
                  let cur = target
                  for (let i = 0; i < parts.length - 1; i++) {
                    if (!cur[parts[i]]) cur[parts[i]] = {}
                    cur = cur[parts[i]]
                  }
                  cur[parts[parts.length - 1]] = clone(v)
                } else {
                  target[key] = clone(v)
                }
              })
              return { stats: { updated: 1 } }
            }
            if (txOps) { txOps.push(exec); return { stats: { updated: 1 } } }
            return exec()
          }
        }
      },
      where(query) {
        let sortField = null
        let skipNum = 0
        let limitNum = 100
        const chain = {
          orderBy(f) { sortField = f; return chain },
          skip(n) { skipNum = n; return chain },
          limit(n) { limitNum = n; return chain },
          async get() {
            const map = getRowsMap()
            let list = Object.values(map).filter(row => matchesQuery(row, query))
            if (sortField) {
              list.sort((a, b) => (b[sortField] || 0) - (a[sortField] || 0))
            }
            return { data: list.slice(skipNum, skipNum + limitNum).map(clone) }
          }
        }
        return chain
      },
      async add({ data }) {
        const newId = `${name}_${idSeq++}`
        const exec = () => {
          const record = Object.assign({ _id: newId }, clone(data))
          if (name === 'admin_logs') dbState.admin_logs.push(record)
          else dbState[name][newId] = record
          return { _id: newId }
        }
        if (txOps) { txOps.push(exec); return { _id: newId } }
        return exec()
      }
    }
  }

  const db = {
    command: {
      in: (vals) => ({ $in: vals }),
      or: (conds) => ({ $or: conds }),
      and: (conds) => ({ $and: conds }),
      push: (val) => ({ __push: val }),
      inc: (val) => ({ __inc: val })
    },
    async createCollection() {},
    collection(name) { return makeCollection(name, null) },
    async runTransaction(fn) {
      const txOps = []
      const txDb = {
        command: db.command,
        collection(name) { return makeCollection(name, txOps) }
      }
      const res = await fn(txDb)
      txOps.forEach(op => op())
      return res
    }
  }

  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => db,
    getWXContext: () => ({ OPENID: openid }),
    openapi: { subscribeMessage: { async send() {} } }
  }

  function loadCloudFn(relPath) {
    const absPath = path.resolve(__dirname, '..', relPath)
    const originalLoad = Module._load
    Module._load = function (request, parent, isMain) {
      if (request === 'wx-server-sdk') return cloud
      return originalLoad.call(this, request, parent, isMain)
    }
    delete require.cache[absPath]
    try {
      return require(absPath)
    } finally {
      Module._load = originalLoad
    }
  }

  return {
    dbState,
    setOpenid(v) { openid = v },
    loadCloudFn
  }
}

test('受限总部管理员不能利用运行时测试豁免执行主持人任命', async () => {
  const fx = createStep3Fixture()
  fx.dbState.user_restrictions.r_hq_global = {
    _id: 'r_hq_global',
    userId: 'u_hq',
    scopeSchoolId: '*',
    type: 'global_ban',
    active: true,
    expiresAt: null
  }
  fx.setOpenid('openid-hq')
  const adminAction = fx.loadCloudFn('cloudfunctions/adminAction/index.js')

  const result = await adminAction.main({ action: 'appointHost', schoolId: 'A', userId: 'u_target', role: 'small_host' })
  assert.equal(result.code, 'ACCOUNT_RESTRICTED')
  assert.equal(fx.dbState.admin_logs.length, 0)
  assert.equal(fx.dbState.admin_roles.length, 4)
})

test('1. big_host 校级处罚授权、跨校隔离与冻结自动进总部审核队列', async () => {
  const fx = createStep3Fixture()
  const adminAction = fx.loadCloudFn('cloudfunctions/adminAction/index.js')

  // 1.1 A校 big_host 与 B校 small_host 的 getContext permissions 精准区分
  fx.setOpenid('openid-bighost-a')
  const ctxA = await adminAction.main({ action: 'getContext', schoolId: 'A' })
  assert.equal(ctxA.success, true)
  assert.equal(ctxA.data.role, 'big_host')
  assert.equal(ctxA.data.permissions.includes('restrictUser'), true)
  assert.equal(ctxA.data.permissions.includes('emergencyFreeze'), true)
  assert.equal(ctxA.data.permissions.includes('restoreRestriction'), true)
  assert.equal(ctxA.data.permissions.includes('listUserRestrictions'), true)
  assert.equal(ctxA.data.permissions.includes('listUsers'), false)

  const ctxB = await adminAction.main({ action: 'getContext', schoolId: 'B' })
  assert.equal(ctxB.success, true)
  assert.equal(ctxB.data.role, 'small_host')
  assert.deepEqual(ctxB.data.permissions, [])

  // 1.2 big_host 在管辖校 A 执行 restrictUser(comment, days: 3)
  const restrictRes = await adminAction.main({
    action: 'restrictUser',
    userId: 'u_target',
    schoolId: 'A',
    restrictionType: 'comment',
    days: 3,
    reason: '发表引战评论'
  })
  assert.equal(restrictRes.success, true, JSON.stringify(restrictRes))
  assert.equal(restrictRes.data.type, 'comment')
  assert.equal(restrictRes.data.scopeSchoolId, 'A')
  assert.equal(restrictRes.data.durationText, '封禁3天')
  assert.ok(restrictRes.data.restrictionId)

  // 校验下发给被罚用户的通知携带 restrictionId / restrictionType 及准确 scopeDesc
  const userNotices = fx.dbState.users.doc_target.message
  assert.equal(userNotices.length, 1)
  assert.equal(userNotices[0].restrictionId, restrictRes.data.restrictionId)
  assert.equal(userNotices[0].restrictionType, 'comment')
  assert.match(userNotices[0].scopeDesc, /评论与回复权限受限中/)

  // 1.3 big_host 查询本校用户限制记录成功（不会误拦截为 getUser 缺失）
  const listRes = await adminAction.main({ action: 'listUserRestrictions', userId: 'u_target', schoolId: 'A' })
  assert.equal(listRes.success, true)
  assert.equal(listRes.data.restrictions.length, 1)

  // 1.4 big_host 在兼任 small_host 的 B 校无权处罚(PERMISSION_DENIED)、在未授权限的 C 校被跨校隔离(SCHOOL_SCOPE_DENIED)，且无权调用 HQ 接口
  const smallHostSchoolDenied = await adminAction.main({
    action: 'restrictUser',
    userId: 'u_target',
    schoolId: 'B',
    restrictionType: 'both',
    durationDays: 3,
    reason: '越权测试B'
  })
  assert.equal(smallHostSchoolDenied.success, false)
  assert.equal(smallHostSchoolDenied.code, 'PERMISSION_DENIED')

  const crossSchool = await adminAction.main({
    action: 'restrictUser',
    userId: 'u_target',
    schoolId: 'C',
    restrictionType: 'both',
    durationDays: 3,
    reason: '越权测试C'
  })
  assert.equal(crossSchool.success, false)
  assert.equal(crossSchool.code, 'SCHOOL_SCOPE_DENIED')

  const getUserDenied = await adminAction.main({ action: 'getUser', userId: 'u_target' })
  assert.equal(getUserDenied.success, false)
  assert.equal(getUserDenied.code, 'PERMISSION_DENIED')

  // 1.5 small_host 严禁执行处罚
  fx.setOpenid('openid-smallhost-b')
  const smallRestrict = await adminAction.main({
    action: 'restrictUser',
    userId: 'u_target',
    schoolId: 'B',
    restrictionType: 'both',
    reason: '小主持越权测试'
  })
  assert.equal(smallRestrict.success, false)
  assert.equal(smallRestrict.code, 'PERMISSION_DENIED')

  // 1.6 big_host 对本校帖子执行 emergencyFreeze：写入 24h 全平台冻结 + 自动投递总部 global_ban 审核单
  fx.setOpenid('openid-bighost-a')
  const freezeRes = await adminAction.main({
    action: 'emergencyFreeze',
    userId: 'u_target',
    postId: 'post_a',
    reason: '严重广告诈骗刷屏'
  })
  assert.equal(freezeRes.success, true)
  assert.equal(freezeRes.data.type, 'emergency_freeze')
  assert.equal(freezeRes.data.scopeSchoolId, '*')
  assert.equal(freezeRes.data.durationText, '紧急冻结24小时')
  assert.ok(freezeRes.data.moderationRequestId, '紧急冻结必须自动创建总部审批请求')

  const pendingReqs = Object.values(fx.dbState.moderation_requests)
  assert.equal(pendingReqs.length, 1)
  assert.equal(pendingReqs[0].type, 'global_ban')
  assert.equal(pendingReqs[0].status, 'pending')
  assert.equal(pendingReqs[0].sourceAction, 'emergencyFreeze')
  assert.equal(pendingReqs[0].sourceSchoolId, 'A')
  assert.deepEqual(pendingReqs[0].evidencePostIds, ['post_a'])

  // 1.7 big_host 无权自行解除全平台紧急冻结(*), 只有 hq_admin 可以解除
  const bigRestoreFreeze = await adminAction.main({
    action: 'restoreRestriction',
    restrictionId: freezeRes.data.restrictionId,
    reason: '尝试自解冻结'
  })
  assert.equal(bigRestoreFreeze.success, false)
  assert.equal(bigRestoreFreeze.code, 'SCHOOL_SCOPE_DENIED')

  // big_host 可以解除自己在 A 校设的校内禁言
  const bigRestoreLocal = await adminAction.main({
    action: 'restoreRestriction',
    restrictionId: restrictRes.data.restrictionId,
    reason: '确认误判解除'
  })
  assert.equal(bigRestoreLocal.success, true)
  assert.equal(bigRestoreLocal.data.active, false)

  // HQ 总部审批列表可见该紧急冻结请求，并可批准
  fx.setOpenid('openid-hq')
  const reqListRes = await adminAction.main({ action: 'listGlobalBanRequests', status: 'pending' })
  assert.equal(reqListRes.success, true)
  assert.equal(reqListRes.data.requests.length, 1)
  assert.equal(reqListRes.data.requests[0]._id, freezeRes.data.moderationRequestId)
})

test('2. ordernotice 校级 post/both 接单限制与中文报错对齐', async () => {
  const fx = createStep3Fixture()
  const ordernotice = fx.loadCloudFn('cloudfunctions/ordernotice/index.js')

  // 目标用户仅在 A 校被禁止发帖/接单 (post)
  fx.setOpenid('openid-target')
  fx.dbState.user_restrictions.r_post_a = {
    _id: 'r_post_a',
    userId: 'u_target',
    scopeSchoolId: 'A',
    type: 'post',
    active: true,
    expiresAt: Date.now() + 86400000
  }

  const resA = await ordernotice.main({ orderid: 'order_a', schoolId: 'A' })
  assert.equal(resA.success, false)
  assert.equal(resA.code, 'ACCOUNT_RESTRICTED')
  assert.match(resA.errMsg, /[\u4e00-\u9fa5]/)

  // B 校未受限，可以接单
  const resB = await ordernotice.main({ orderid: 'order_b', schoolId: 'B' })
  assert.equal(resB.success, true)

  // 若仅为 comment 单项禁言，A 校接单不受限制
  fx.dbState.user_restrictions.r_post_a.type = 'comment'
  const resACommentOnly = await ordernotice.main({ orderid: 'order_a', schoolId: 'A' })
  assert.equal(resACommentOnly.success, true)

  // 静态检查英文 'Account restricted' 已被彻底清理
  for (const rel of [
    'cloudfunctions/ordernotice/index.js',
    'cloudfunctions/delete/index.js',
    'cloudfunctions/dianzan/index.js',
    'cloudfunctions/VoteOption/index.js'
  ]) {
    const src = fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8')
    assert.ok(!src.includes("'Account restricted'"), `${rel} 不应再包含英文 Account restricted`)
  }
})

test('3. 前端各信息流 canFreeze 不再硬编码 true，并向 restrictUser 透传 schoolId', async () => {
  for (const rel of [
    'miniprogram/pages/index/index.wxml',
    'miniprogram/pages/plate1/plate1.wxml',
    'miniprogram/pages/search-result/search-result.wxml'
  ]) {
    const wxml = fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8')
    assert.ok(!wxml.includes('canFreeze="{{true}}"'), `${rel} 不得硬编码 canFreeze="{{true}}"`)
    assert.ok(wxml.includes('canFreeze="{{canFreezeAuthor}}"'), `${rel} 应绑定 canFreezeAuthor`)
  }

  const userHomeWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  assert.match(userHomeWxml, /canFreeze="\{\{canFreezeUser \|\| canFreezeAuthor\}\}"/)

  // moderatePostAndAuthor 透传 schoolId 给 restrictUser
  const cloudCallPath = path.resolve(__dirname, '../miniprogram/utils/cloud-call.js')
  const cloudCallMod = require(cloudCallPath)
  const origCallCloudFunction = cloudCallMod.callCloudFunction
  const calls = []
  cloudCallMod.callCloudFunction = async (name, data) => {
    calls.push({ name, data })
    return { success: true }
  }
  try {
    delete require.cache[require.resolve('../miniprogram/services/admin-service.js')]
    const adminService = require('../miniprogram/services/admin-service.js')
    await adminService.moderatePostAndAuthor({
      postId: 'p_1',
      schoolId: 'school_x',
      userId: 'u_2',
      reason: '刷屏广告',
      tier: 'hide_and_restrict',
      durationDays: 7
    })
    assert.equal(calls.length, 2)
    assert.equal(calls[1].data.action, 'restrictUser')
    assert.equal(calls[1].data.schoolId, 'school_x')
  } finally {
    cloudCallMod.callCloudFunction = origCallCloudFunction
  }
})

test('4. 总部驳回紧急冻结工单时同步解除关联冻结并发送解限通知；批准封禁时收敛过渡冻结', async () => {
  const fx = createStep3Fixture()
  const adminAction = fx.loadCloudFn('cloudfunctions/adminAction/index.js')

  // 1) A校大主持触发紧急冻结
  fx.setOpenid('openid-bighost-a')
  const freezeRes = await adminAction.main({
    action: 'emergencyFreeze',
    userId: 'u_target',
    postId: 'post_a',
    schoolId: 'A',
    reason: '广告兼职引流',
    requestId: 'req_reject_freeze_1'
  })
  assert.equal(freezeRes.success, true)
  const freezeRestrictionId = freezeRes.data.restrictionId
  const moderationRequestId = freezeRes.data.moderationRequestId
  assert.ok(freezeRestrictionId)
  assert.ok(moderationRequestId)
  assert.equal(fx.dbState.user_restrictions[freezeRestrictionId].active, true)

  // 给该用户另挂一条独立校级禁言（用于验证驳回冻结不误解其他普通禁言）
  fx.dbState.user_restrictions.other_restrict = {
    _id: 'other_restrict',
    userId: 'u_target',
    scopeSchoolId: 'A',
    type: 'comment',
    active: true
  }

  // 2) 总部管理员驳回冻结申请
  fx.setOpenid('openid-hq')
  const rejectRes = await adminAction.main({
    action: 'rejectGlobalBan',
    moderationRequestId,
    reason: '证据不足不予冻结',
    requestId: 'req_reject_freeze_2'
  })
  assert.equal(rejectRes.success, true)
  assert.equal(rejectRes.data.status, 'rejected')
  assert.deepEqual(rejectRes.data.unfrozenRestrictionIds, [freezeRestrictionId])
  assert.equal(fx.dbState.moderation_requests[moderationRequestId].status, 'rejected')
  assert.equal(fx.dbState.user_restrictions[freezeRestrictionId].active, false)
  assert.equal(fx.dbState.user_restrictions[freezeRestrictionId].endReason, '证据不足不予冻结')
  assert.equal(fx.dbState.user_restrictions.other_restrict.active, true)

  const targetMsgs = fx.dbState.users.doc_target.message
  const unbanNotice = targetMsgs[targetMsgs.length - 1]
  assert.equal(unbanNotice.type, 'user_restriction')
  assert.equal(unbanNotice.subType, 'unban')
  assert.equal(unbanNotice.restrictionType, 'emergency_freeze')
  assert.equal(unbanNotice.reason, '证据不足不予冻结')

  // 3) 再次触发紧急冻结并由总部批准升级为全平台封禁 -> 原过渡 emergency_freeze 应收敛关闭
  fx.setOpenid('openid-bighost-a')
  const freeze2 = await adminAction.main({
    action: 'emergencyFreeze',
    userId: 'u_target',
    postId: 'post_a',
    schoolId: 'A',
    reason: '再次恶意引流',
    requestId: 'req_approve_freeze_1'
  })
  assert.equal(freeze2.success, true)
  fx.setOpenid('openid-hq')
  const approveRes = await adminAction.main({
    action: 'approveGlobalBan',
    moderationRequestId: freeze2.data.moderationRequestId,
    reason: '核实确认全平台封禁',
    requestId: 'req_approve_freeze_2'
  })
  assert.equal(approveRes.success, true)
  assert.equal(fx.dbState.user_restrictions[freeze2.data.restrictionId].active, false)
  const activeGlobalBans = Object.values(fx.dbState.user_restrictions).filter(
    r => r.userId === 'u_target' && r.type === 'global_ban' && r.active === true
  )
  assert.equal(activeGlobalBans.length, 1)
})

test('2. 处罚保护：非总部不能处罚管理员或自己，总部可处置管理员', async () => {
  const fx = createStep3Fixture()
  const adminAction = fx.loadCloudFn('cloudfunctions/adminAction/index.js')
  const payload = { action: 'restrictUser', restrictionType: 'comment', days: 3, reason: '测试保护' }

  fx.setOpenid('openid-bighost-a')
  const punishAdmin = await adminAction.main(Object.assign({}, payload, { userId: 'u_smallhost', schoolId: 'A' }))
  assert.equal(punishAdmin.success, false)
  assert.equal(punishAdmin.code, 'TARGET_IS_ADMIN')

  const punishSelf = await adminAction.main(Object.assign({}, payload, { userId: 'u_bighost', schoolId: 'A' }))
  assert.equal(punishSelf.success, false)
  assert.equal(punishSelf.code, 'SELF_PUNISH_FORBIDDEN')

  fx.setOpenid('openid-hq')
  const hqPunish = await adminAction.main(Object.assign({}, payload, { userId: 'u_smallhost', schoolId: 'A' }))
  assert.equal(hqPunish.success, true)
})
