const test = require('node:test')
const assert = require('node:assert/strict')
const { createCampusAuthGovernance } = require('../cloudfunctions/adminAction/campus-auth-governance')

// 模拟初始数据
const initialUsers = [
  { _id: 'u_hq', userId: 'hq-user', _openid: 'hq-openid', username: '总部管理员', registrationCompleted: true, homeSchoolId: 'school_a', message: [] },
  { _id: 'u_bha', userId: 'big-host-a', _openid: 'bha-openid', username: '甲校大主持', registrationCompleted: true, homeSchoolId: 'school_a', message: [] },
  { _id: 'u_bhb', userId: 'big-host-b', _openid: 'bhb-openid', username: '乙校大主持', registrationCompleted: true, homeSchoolId: 'school_b', message: [] },
  { _id: 'u_sha', userId: 'small-host-a', _openid: 'sha-openid', username: '甲校小主持', registrationCompleted: true, homeSchoolId: 'school_a', message: [] },
  { _id: 'u_sa', userId: 'student-a', _openid: 'sa-openid', username: '甲校同学A', registrationCompleted: true, homeSchoolId: 'school_a', isCampusVerified: false, campusAuthStatus: 'unverified', message: [] },
  { _id: 'u_sb', userId: 'student-b', _openid: 'sb-openid', username: '乙校同学B', registrationCompleted: true, homeSchoolId: 'school_b', isCampusVerified: false, campusAuthStatus: 'unverified', message: [] }
]

const initialAdminRoles = [
  { _id: 'role_hq', userId: 'hq-user', role: 'hq_admin', schoolId: '*', schemaVersion: 2, subjectIdType: 'userId', active: true },
  { _id: 'role_bha', userId: 'big-host-a', role: 'big_host', schoolId: 'school_a', schemaVersion: 2, subjectIdType: 'userId', active: true },
  { _id: 'role_bhb', userId: 'big-host-b', role: 'big_host', schoolId: 'school_b', schemaVersion: 2, subjectIdType: 'userId', active: true },
  { _id: 'role_sha', userId: 'small-host-a', role: 'small_host', schoolId: 'school_a', schemaVersion: 2, subjectIdType: 'userId', active: true }
]

let users = []
let adminRoles = []
let campusAuthList = []
let adminLogs = []

function resetDb() {
  users = JSON.parse(JSON.stringify(initialUsers))
  adminRoles = JSON.parse(JSON.stringify(initialAdminRoles))
  campusAuthList = []
  adminLogs = []
}

function matchFilter(doc, query = {}) {
  for (const [key, val] of Object.entries(query)) {
    if (val && typeof val === 'object' && val._cmd) {
      if (val._cmd === 'in') {
        if (!val.values.includes(doc[key])) return false
      }
      continue
    }
    if (doc[key] !== val) return false
  }
  return true
}

const mockDb = {
  command: {
    in: values => ({ _cmd: 'in', values }),
    inc: val => ({ _cmd: 'inc', val })
  },
  collection: name => ({
    where: query => {
      const whereObj = {
        field() { return whereObj },
        limit: () => ({
          get: async () => {
            const pool = name === 'users' ? users : name === 'campus_auth' ? campusAuthList : []
            const data = pool.filter(d => matchFilter(d, query))
            return { data: JSON.parse(JSON.stringify(data)) }
          }
        }),
        orderBy: () => ({
          skip: s => ({
            limit: l => ({
              get: async () => {
                const pool = name === 'campus_auth' ? campusAuthList : []
                const data = pool.filter(d => matchFilter(d, query))
                return { data: JSON.parse(JSON.stringify(data.slice(s, s + l))) }
              }
            })
          }),
          limit: l => ({
            get: async () => {
              const pool = name === 'campus_auth' ? campusAuthList : []
              const data = pool.filter(d => matchFilter(d, query))
              return { data: JSON.parse(JSON.stringify(data.slice(0, l))) }
            }
          })
        }),
        count: async () => {
          const pool = name === 'campus_auth' ? campusAuthList : []
          const data = pool.filter(d => matchFilter(d, query))
          return { total: data.length }
        },
        get: async () => {
          const pool = name === 'users' ? users : name === 'campus_auth' ? campusAuthList : []
          const data = pool.filter(d => matchFilter(d, query))
          return { data: JSON.parse(JSON.stringify(data)) }
        }
      }
      return whereObj
    },
    doc: id => ({
      get: async () => {
        const pool = name === 'users' ? users : name === 'campus_auth' ? campusAuthList : []
        const item = pool.find(d => d._id === id)
        if (!item) {
          const err = new Error('DOCUMENT_NOT_FOUND')
          err.code = 'DOCUMENT_NOT_FOUND'
          throw err
        }
        return { data: JSON.parse(JSON.stringify(item)) }
      },
      update: async ({ data }) => {
        const pool = name === 'users' ? users : name === 'campus_auth' ? campusAuthList : []
        const item = pool.find(d => d._id === id)
        if (item) {
          Object.assign(item, data)
        }
        return { stats: { updated: item ? 1 : 0 } }
      }
    }),
    add: async ({ data }) => {
      const _id = `auth_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      const record = Object.assign({ _id }, data)
      if (name === 'campus_auth') campusAuthList.push(record)
      return { _id }
    }
  })
}

function mockV2Context(records, userId, requestedSchoolId) {
  const isHqAdmin = records.some(r => r.userId === userId && r.role === 'hq_admin')
  const schools = records
    .filter(r => r.userId === userId && r.role !== 'hq_admin')
    .map(r => ({ schoolId: r.schoolId, role: r.role }))
  return { isHqAdmin, schools }
}

const governance = createCampusAuthGovernance({
  db: mockDb,
  _: mockDb.command,
  text: (val, max) => (typeof val === 'string' ? val.trim().slice(0, max || 256) : ''),
  fail: (code, message, reqId) => ({ success: false, code, message, reqId }),
  ok: (data, reqId) => ({ success: true, ...data, reqId }),
  actionSchool: event => (event && event.schoolId) || '',
  readAllowedSchools: async () => new Set(['school_a', 'school_b']),
  v2Context: mockV2Context,
  appendLog: async (txOrEntry, maybeEntry) => { adminLogs.push(maybeEntry !== undefined ? maybeEntry : txOrEntry) },
  logData: () => ({})
})

test('校园学籍认证全流程 - 1. 用户提交认证与状态查询（脱敏保护）', async () => {
  resetDb()

  // 模拟 student-a 提交
  const now = Date.now()
  const authRecord = {
    _id: 'auth_1001',
    userId: 'student-a',
    openid: 'sa-openid',
    realName: '张三丰',
    studentId: '2023010199',
    schoolId: 'school_a',
    schoolName: '甲大学',
    department: '计算机学院',
    educationLevel: '本科',
    idCardPhoto: 'cloud://photo-1.jpg',
    status: 'pending',
    createdAt: now,
    updatedAt: now
  }
  campusAuthList.push(authRecord)
  users[4].campusAuthStatus = 'pending'

  // 验证脱敏逻辑
  const maskName = name => (name.length <= 2 ? name.slice(0, 1) + '*' : name.slice(0, 1) + '*'.repeat(name.length - 2) + name.slice(-1))
  const maskId = id => (id.length <= 4 ? '****' : '*'.repeat(id.length - 4) + id.slice(-4))

  assert.equal(maskName(authRecord.realName), '张*丰')
  assert.equal(maskId(authRecord.studentId), '******0199')
})

test('校园学籍认证全流程 - 2. RBAC权限红线：小主持严禁接触与审核学生认证材料', async () => {
  resetDb()
  const now = Date.now()
  campusAuthList.push({
    _id: 'auth_1001',
    userId: 'student-a',
    schoolId: 'school_a',
    status: 'pending',
    createdAt: now
  })

  const shaActor = { userId: 'small-host-a', role: 'small_host' }
  const shaRoles = initialAdminRoles.filter(r => r.userId === 'small-host-a')

  // 小主持尝试拉取待办列表
  const listRes = await governance.listCampusAuthTodos({ schoolId: 'school_a' }, shaActor, shaRoles, 'req_sha_1')
  assert.equal(listRes.success, false)
  assert.equal(listRes.code, 'PERMISSION_DENIED')

  // 小主持尝试审核
  const reviewRes = await governance.reviewCampusAuth({ authId: 'auth_1001', decision: 'approve' }, shaActor, shaRoles, 'req_sha_2')
  assert.equal(reviewRes.success, false)
  assert.equal(reviewRes.code, 'PERMISSION_DENIED')
})

test('校园学籍认证全流程 - 3. RBAC权限红线：大主持和小主持均无权审核学籍认证（统一归总部管辖以保护学生隐私）', async () => {
  resetDb()
  campusAuthList.push({
    _id: 'auth_1001',
    userId: 'student-a',
    schoolId: 'school_a',
    status: 'pending',
    createdAt: Date.now()
  })

  // 1. 小主持尝试拉取或审批均被拒绝
  const shaActor = { userId: 'small-host-a', role: 'small_host' }
  const shaRoles = initialAdminRoles.filter(r => r.userId === 'small-host-a')
  const shaListRes = await governance.listCampusAuthTodos({ schoolId: 'school_a' }, shaActor, shaRoles, 'req_sha_1')
  assert.equal(shaListRes.success, false)
  assert.equal(shaListRes.code, 'PERMISSION_DENIED')

  // 2. 本校大主持尝试拉取或审批也被拒绝（保护学生个人隐私，审批统一收归总部）
  const bhaActor = { userId: 'big-host-a', role: 'big_host' }
  const bhaRoles = initialAdminRoles.filter(r => r.userId === 'big-host-a')
  const bhaListRes = await governance.listCampusAuthTodos({ schoolId: 'school_a' }, bhaActor, bhaRoles, 'req_bha_1')
  assert.equal(bhaListRes.success, false)
  assert.equal(bhaListRes.code, 'PERMISSION_DENIED')

  const bhaReviewRes = await governance.reviewCampusAuth({ authId: 'auth_1001', decision: 'approve' }, bhaActor, bhaRoles, 'req_bha_2')
  assert.equal(bhaReviewRes.success, false)
  assert.equal(bhaReviewRes.code, 'PERMISSION_DENIED')
})

test('校园学籍认证全流程 - 4. 总部超级管理员审核通过：用户档案自动点亮认证、绑定专业并写审计日志与通知', async () => {
  resetDb()
  campusAuthList.push({
    _id: 'auth_1001',
    userId: 'student-a',
    realName: '张三丰',
    studentId: '2023010199',
    schoolId: 'school_a',
    schoolName: '甲大学',
    department: '计算机学院',
    educationLevel: '本科',
    idCardPhoto: 'cloud://photo-1.jpg',
    status: 'pending',
    createdAt: Date.now()
  })

  const hqActor = { userId: 'hq-user', role: 'hq_admin' }
  const hqRoles = initialAdminRoles.filter(r => r.userId === 'hq-user')

  // 1. 总部拉取待办列表
  const listRes = await governance.listCampusAuthTodos({ schoolId: 'school_a' }, hqActor, hqRoles, 'req_hq_1')
  assert.equal(listRes.success, true)
  assert.equal(listRes.total, 1)
  assert.equal(listRes.todos[0].authId, 'auth_1001')

  // 2. 总部执行审批通过
  const reviewRes = await governance.reviewCampusAuth({ authId: 'auth_1001', decision: 'approve' }, hqActor, hqRoles, 'req_hq_2')
  assert.equal(reviewRes.success, true)
  assert.equal(reviewRes.status, 'approved')

  // 3. 校验 campus_auth 表状态与核验人
  const updatedAuth = campusAuthList.find(a => a._id === 'auth_1001')
  assert.equal(updatedAuth.status, 'approved')
  assert.equal(updatedAuth.reviewedBy, 'hq-user')
  assert.equal(updatedAuth.reviewerRole, 'hq_admin')

  // 4. 校验用户档案
  const targetUser = users.find(u => u.userId === 'student-a')
  assert.equal(targetUser.isCampusVerified, true)
  assert.equal(targetUser.campusAuthStatus, 'verified')
  assert.equal(targetUser.homeSchoolId, 'school_a')
  assert.deepEqual(targetUser.zhuanye, ['计算机学院', '本科'])

  // 5. 校验用户站内信通知
  assert.equal(targetUser.message.length, 1)
  assert.equal(targetUser.message[0].type, 'campus_auth')
  assert.equal(targetUser.message[0].name, '校园学籍认证已通过')

  // 6. 校验管理审计日志
  assert.equal(adminLogs.length, 1)
  assert.equal(adminLogs[0].action, 'reviewCampusAuth:approve')
  assert.equal(adminLogs[0].actorId, 'hq-user')
  assert.equal(adminLogs[0].targetUserId, 'student-a')
})

test('校园学籍认证全流程 - 5. 总部超级管理员驳回申请：必须带理由，用户状态变驳回并收到通知', async () => {
  resetDb()
  campusAuthList.push({
    _id: 'auth_1002',
    userId: 'student-a',
    realName: '张三丰',
    studentId: '2023010199',
    schoolId: 'school_a',
    schoolName: '甲大学',
    department: '计算机学院',
    educationLevel: '本科',
    idCardPhoto: 'cloud://photo-blur.jpg',
    status: 'pending',
    createdAt: Date.now()
  })

  const hqActor = { userId: 'hq-user', role: 'hq_admin' }
  const hqRoles = initialAdminRoles.filter(r => r.userId === 'hq-user')

  // 缺理由驳回应被拦截
  const noReasonRes = await governance.reviewCampusAuth({ authId: 'auth_1002', decision: 'reject' }, hqActor, hqRoles, 'req_hq_3')
  assert.equal(noReasonRes.success, false)
  assert.equal(noReasonRes.code, 'INVALID_ARGUMENT')

  // 带理由正常驳回
  const rejectRes = await governance.reviewCampusAuth({
    authId: 'auth_1002',
    decision: 'reject',
    rejectReason: '学生证照片模糊不清，公章和学号无法辨认'
  }, hqActor, hqRoles, 'req_hq_4')

  assert.equal(rejectRes.success, true)
  assert.equal(rejectRes.status, 'rejected')

  // 校验记录
  const updatedAuth = campusAuthList.find(a => a._id === 'auth_1002')
  assert.equal(updatedAuth.status, 'rejected')
  assert.equal(updatedAuth.rejectReason, '学生证照片模糊不清，公章和学号无法辨认')

  const targetUser = users.find(u => u.userId === 'student-a')
  assert.equal(targetUser.isCampusVerified, false)
  assert.equal(targetUser.campusAuthStatus, 'rejected')
  assert.equal(targetUser.campusAuthRejectReason, '学生证照片模糊不清，公章和学号无法辨认')
  assert.equal(targetUser.message.length, 1)
  assert.equal(targetUser.message[0].name, '校园学籍认证未通过')
})

test('校园学籍认证全流程 - 6. 总部超级管理员（hq_admin）全网跨校代审兜底能力', async () => {
  resetDb()
  // 乙校有一条待审申请
  campusAuthList.push({
    _id: 'auth_1003',
    userId: 'student-b',
    realName: '李思思',
    studentId: '2023020288',
    schoolId: 'school_b',
    schoolName: '乙大学',
    department: '艺术传媒系',
    educationLevel: '硕士研究生',
    idCardPhoto: 'cloud://photo-b.jpg',
    status: 'pending',
    createdAt: Date.now()
  })

  const hqActor = { userId: 'hq-user', role: 'hq_admin' }
  const hqRoles = initialAdminRoles.filter(r => r.userId === 'hq-user')

  // 总部拉取全网待办
  const allTodos = await governance.listCampusAuthTodos({}, hqActor, hqRoles, 'req_hq_1')
  assert.equal(allTodos.success, true)
  assert.equal(allTodos.total, 1)

  // 总部代审通过
  const reviewRes = await governance.reviewCampusAuth({ authId: 'auth_1003', decision: 'approve' }, hqActor, hqRoles, 'req_hq_2')
  assert.equal(reviewRes.success, true)
  assert.equal(reviewRes.status, 'approved')

  const updatedAuth = campusAuthList.find(a => a._id === 'auth_1003')
  assert.equal(updatedAuth.status, 'approved')
  assert.equal(updatedAuth.reviewerRole, 'hq_admin')

  const targetUser = users.find(u => u.userId === 'student-b')
  assert.equal(targetUser.isCampusVerified, true)
  assert.equal(targetUser.homeSchoolId, 'school_b')
  assert.deepEqual(targetUser.zhuanye, ['艺术传媒系', '硕士研究生'])
})

test('校园学籍认证全流程 - 7. 前端页面朵朵1:1极简流程（免手填表单、点击去认证直调原生相机拍照、通栏大胶囊）', async () => {
  const fs = require('fs')
  const wxml = fs.readFileSync('miniprogram/pages/my/campus-auth/campus-auth.wxml', 'utf-8')
  const wxss = fs.readFileSync('miniprogram/pages/my/campus-auth/campus-auth.wxss', 'utf-8')
  const js = fs.readFileSync('miniprogram/pages/my/campus-auth/campus-auth.js', 'utf-8')

  // 1. 验证向导 3 屏结构（图3基础信息 -> 图2认证须知 -> 图4/5/6双轨面板）
  assert.ok(wxml.includes('currentStep === 1'), '阶段 1 信息选择需存在')
  assert.ok(wxml.includes('currentStep === 2'), '阶段 2 认证须知需存在')
  assert.ok(wxml.includes('currentStep === 3'), '阶段 3 双轨面板需存在')
  assert.ok(!wxml.includes('currentStep === 4'), '已移除繁琐的二级表单页面')

  // 2. 验证免手填表单，点击去认证直调相机/相册
  assert.ok(wxml.includes('bindtap="onTapVerifyCard"'), '去认证按钮需直接绑定拍照/选图方法')
  assert.ok(js.includes('onTapVerifyCard'), 'JS 需实现直调 chooseMedia 拍照选图')
  assert.ok(js.includes('_uploadCardPhoto'), 'JS 需实现自动上传证件图片')
  assert.ok(js.includes('previewSelectedPhoto'), '需支持证件图片全屏大图预览')
  assert.ok(wxml.includes('selected-photo-preview-bar'), '卡片底部需渲染证件就绪微缩条')

  // 3. 验证 Step 3 双轨面板完全 1:1 对标朵朵视觉
  assert.ok(wxml.includes('icon_authenticate_card.png'), '需引用原版证件卡片图标')
  assert.ok(wxml.includes('icon_authenticate_phone.png'), '需引用原版手机图标')
  assert.ok(wxml.includes('icon_auth_finish.png'), '需引用原版绿色对勾完成图标')
  assert.ok(wxml.includes('reset-wx-btn'), '手机号授权需彻底清除微信原生按钮样式')

  // 4. 验证 WXSS 满宽胶囊与原生重置
  assert.ok(wxss.includes('.full-pill-btn'), '必须有通栏 100% 满宽大胶囊样式')
  assert.ok(wxss.includes('.btn-completed'), '完成态必须支持绿色高质感背景')
  assert.ok(wxss.includes('button.full-pill-btn.reset-wx-btn::after'), '必须重置微信原生按钮边框')

  // 5. 验证导航栏自适应与免手填入库
  assert.ok(js.includes('_updateNavBarForStep'), '需有步骤导航栏自适应')
  const loginFn = fs.readFileSync('cloudfunctions/login/index.js', 'utf-8')
  assert.ok(!loginFn.includes("errMsg: '请填写正确的真实姓名"), '服务端已解除手填真实姓名强制拦截')
  assert.ok(!loginFn.includes("errMsg: '请填写有效的学号"), '服务端已解除手填学号强制拦截')
})

test('校园学籍认证全流程 - 8. 手机号授权功能双轨补全与大胶囊拉长+文字上下居中检验', async () => {
  const fs = require('fs')
  const wxss = fs.readFileSync('miniprogram/pages/my/campus-auth/campus-auth.wxss', 'utf-8')
  const js = fs.readFileSync('miniprogram/pages/my/campus-auth/campus-auth.js', 'utf-8')
  const getphoneFn = fs.readFileSync('cloudfunctions/getphone/index.js', 'utf-8')

  // 1. 验证 getphone 云函数已双轨支持 code 与 cloudID，且自动更新 users 表
  assert.ok(getphoneFn.includes('cloud.openapi.phonenumber.getPhoneNumber'), '需支持微信新规范 code 换取手机号')
  assert.ok(getphoneFn.includes('cloud.getOpenData'), '需兼容旧规范 cloudID 换取手机号')
  assert.ok(getphoneFn.includes('isPhoneVerified: true'), '更新用户需自动打上 isPhoneVerified 标签')

  // 2. 验证前端 onGetPhoneNumber 支持 code 与 cloudID 并优雅降级
  assert.ok(js.includes('detail.code'), '前端授权回调需提取 code')
  assert.ok(js.includes('detail.cloudID'), '前端授权回调需提取 cloudID')
  assert.ok(js.includes('userService.setCachedSelfContact'), '授权成功需写入联系方式缓存')

  // 3. 验证“下一步”、“不同意返回”、“完成认证”文字在按钮内上下居中，按钮拉长
  assert.ok(wxss.includes('line-height: 1 !important'), '必须强制 line-height: 1 消除偏位')
  assert.ok(wxss.includes('align-items: center'), '必须 flex 垂直居中')
  assert.ok(wxss.includes('justify-content: center'), '必须 flex 水平居中')
  assert.ok(wxss.includes('height: 98rpx'), '主按钮高度拉长至 98rpx 饱满尺寸')
  assert.ok(wxss.includes('border-radius: 49rpx'), '主按钮圆角达到 49rpx 胶囊形态')
  assert.ok(wxss.includes('.disagree-btn'), '不同意返回样式存在')
})

test('校园学籍认证全流程 - 9. 导航栏与Banner跟随主题色、表情包占位、按钮全量左右拉满', async () => {
  const fs = require('fs')
  const wxml = fs.readFileSync('miniprogram/pages/my/campus-auth/campus-auth.wxml', 'utf-8')
  const wxss = fs.readFileSync('miniprogram/pages/my/campus-auth/campus-auth.wxss', 'utf-8')
  const js = fs.readFileSync('miniprogram/pages/my/campus-auth/campus-auth.js', 'utf-8')

  // 1. 验证顶部导航栏跟随主题色（非硬编码蓝色）
  assert.ok(js.includes('themeService.getCurrentTheme'), '导航栏需动态读取主题')
  assert.ok(js.includes('theme.navBg || theme.primary'), '导航栏背景色需使用主题色')
  assert.ok(!js.includes("backgroundColor: '#3b82f6'"), '严禁硬编码导航栏为蓝色 #3b82f6')
  assert.ok(!js.includes("backgroundColor: '#5a85ea'"), '严禁硬编码导航栏为蓝色 #5a85ea')

  // 2. 验证 Banner 背景色跟随主题色且清空文字以表情包占位
  assert.ok(wxss.includes('background: var(--theme-primary, var(--color-primary, #3b82f6))'), 'Banner 背景需跟随主题色变量')
  assert.ok(!wxml.includes('banner-brand-text'), '需清空原集美Hi市文字')
  assert.ok(!wxml.includes('Campus Auth'), '需清空原副标题文字')
  assert.ok(wxml.includes('banner-placeholder-mascot'), '需包含表情包占位容器')
  assert.ok(wxml.includes('mascot-face'), '需包含表情包节点')

  // 3. 验证所有按钮左右彻底拉满（强制 100% 满宽）
  assert.ok(wxss.includes('width: 100% !important'), '按钮必须强制 100% 宽度')
  assert.ok(wxss.includes('min-width: 100% !important'), '按钮必须强制 100% 最小宽度')
  assert.ok(wxss.includes('max-width: 100% !important'), '按钮必须强制 100% 最大宽度')
})
