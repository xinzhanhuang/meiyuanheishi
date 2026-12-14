const test = require('node:test')
const assert = require('node:assert/strict')

// 全局环境 Mock
global.wx = global.wx || {}
const storageMap = new Map()
global.wx.getStorageSync = (key) => storageMap.get(key) || ''
global.wx.setStorageSync = (key, val) => storageMap.set(key, val)

let toastTitle = ''
global.wx.showToast = ({ title }) => { toastTitle = title }

let callCloudCount = 0
let cloudDelayMs = 0
global.wx.cloud = {
  callFunction: async ({ name, data }) => {
    callCloudCount++
    if (cloudDelayMs > 0) {
      await new Promise(r => setTimeout(r, cloudDelayMs))
    }
    if (data && data.action === 'getMyIdentities') {
      return { result: { success: true, masks: global.mockUserMasks || [] } }
    }
    if (data && data.action === 'createMaskIdentity') {
      const newMask = { identityId: 'mask_new_01', nickname: data.nickname, avatar: data.avatar, createdAt: Date.now() }
      global.mockUserMasks = [...(global.mockUserMasks || []), newMask]
      return { result: { success: true, masks: global.mockUserMasks, mask: newMask } }
    }
    if (data && data.action === 'deleteMaskIdentity') {
      global.mockUserMasks = (global.mockUserMasks || []).filter(m => m.identityId !== data.identityId)
      return { result: { success: true, masks: global.mockUserMasks } }
    }
    return { result: { success: true } }
  }
}

global.mockUserMasks = [
  { identityId: 'mask_1', nickname: '马甲1号', avatar: 'https://example.com/1.png', createdAt: 1000 },
  { identityId: 'mask_2', nickname: '马甲2号', avatar: 'https://example.com/2.png', createdAt: 2000 }
]

const mockUser = {
  userId: 'user_test_999',
  _id: 'user_doc_999',
  homeSchoolId: 'tjarts',
  phone: '13800138000',
  hasPhone: true,
  userinfo: { username: '主号测试官', userphoto: 'https://example.com/main.png', login: true },
  masks: global.mockUserMasks
}

global.getApp = () => ({
  userInfo: mockUser,
  getCurrentSchoolId: () => 'school_tjarts',
  getSchools: () => ({ school_tjarts: { name: '天美' } }),
  currentSchool: { schoolId: 'school_tjarts', name: '天美' }
})

const identityService = require('../miniprogram/services/identity-service')

// ========================================================
// 1. identityService 软缓存与在途 Promise 复用
// ========================================================
test('identityService: 60s soft caching and in-flight promise reuse', async () => {
  identityService.clearIdentityCache()
  callCloudCount = 0
  cloudDelayMs = 20

  // 1.1 首次拉取：应发起真实网络请求
  const res1 = await identityService.fetchMyIdentities(true)
  assert.equal(callCloudCount, 1)
  assert.equal(res1.masks.length, 2)

  // 1.2 缓存期内拉取：直接命中内存缓存，不发网络请求
  const res2 = await identityService.fetchMyIdentities()
  assert.equal(callCloudCount, 1, '未超期且未强制刷新时，不应发起二次云函数请求')
  assert.equal(res2.cached, true)

  // 1.3 并发拉取：在途合并为一个 Promise
  const [p1, p2] = await Promise.all([
    identityService.fetchMyIdentities(true),
    identityService.fetchMyIdentities(true)
  ])
  assert.equal(callCloudCount, 2, '并发调用 fetchMyIdentities 应复用同一在途 Promise')
  assert.deepEqual(p1.masks, p2.masks)

  // 1.4 创建与删除马甲立即失效缓存
  await identityService.createMask('临时马甲', 'https://example.com/temp.png')
  assert.equal(mockUser.masks.length, 3)

  await identityService.deleteMask('mask_new_01')
  assert.equal(mockUser.masks.length, 2)

  cloudDelayMs = 0
})

// ========================================================
// 2. plate2.openIdentitySheet 即时响应与性能打点
// ========================================================
test('plate2.openIdentitySheet: instant popup response without waiting network, with full perf logs', async () => {
  cloudDelayMs = 200 // 模拟云函数网络延迟 200ms
  callCloudCount = 0

  let capturedPlate2 = null
  const originalPage = global.Page
  global.Page = (cfg) => { capturedPlate2 = cfg }
  delete require.cache[require.resolve('../miniprogram/pages/plate2/plate2.js')]
  require('../miniprogram/pages/plate2/plate2.js')
  global.Page = originalPage

  const logs = []
  const originalConsoleLog = console.log
  console.log = (...args) => {
    logs.push(args)
    originalConsoleLog(...args)
  }

  const plate2Instance = {
    ...capturedPlate2,
    data: Object.assign({}, capturedPlate2.data, {
      showIdentitySheet: false,
      activeIdentity: null,
      identityList: [],
      maskList: []
    }),
    checkFullLogin: () => true,
    setData(updates, cb) {
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    }
  }

  // 第一次打开
  plate2Instance.openIdentitySheet()

  // 核心断言：不需要 await，弹窗立即同步打开！
  assert.equal(plate2Instance.data.showIdentitySheet, true, '弹窗必须同步立即打开，不阻塞在网络请求上')
  assert.equal(plate2Instance.data.maskList.length, 2)
  assert.equal(plate2Instance.data.activeIdentity.identityId, 'user_test_999')

  // 验证打点格式与首次打开标记
  const firstPerfLog = logs.find(item => item[0] === '[PERF][plate2][openIdentitySheet]')
  assert.ok(firstPerfLog, '必须输出 plate2 性能日志')
  const metrics1 = firstPerfLog[1]
  assert.equal(metrics1.openCount, 1)
  assert.equal(metrics1.isFirstOpen, true)
  assert.ok(typeof metrics1.clickStartTime === 'number')
  assert.ok(typeof metrics1.dataReadyTime === 'number')
  assert.ok(typeof metrics1.setDataStartTime === 'number')
  assert.ok(typeof metrics1.renderCompleteTime === 'number')
  assert.ok(metrics1.prepDurationMs >= 0)
  assert.ok(metrics1.renderDurationMs >= 0)
  assert.ok(metrics1.totalDurationMs >= 0)

  // 关闭弹窗
  plate2Instance.closeIdentitySheet()
  assert.equal(plate2Instance.data.showIdentitySheet, false)

  // 第二次打开
  plate2Instance.openIdentitySheet()
  assert.equal(plate2Instance.data.showIdentitySheet, true)

  const secondPerfLog = logs.filter(item => item[0] === '[PERF][plate2][openIdentitySheet]')[1]
  assert.ok(secondPerfLog, '必须记录第二次打开性能日志')
  const metrics2 = secondPerfLog[1]
  assert.equal(metrics2.openCount, 2)
  assert.equal(metrics2.isFirstOpen, false)

  // 等待后台 SWR 静默拉取完成
  await new Promise(r => setTimeout(r, 250))

  console.log = originalConsoleLog
  cloudDelayMs = 0
})

// ========================================================
// 3. post.openIdentitySheet 即时响应、性能打点与派单模式保护
// ========================================================
test('post.openIdentitySheet: instant popup response, perf logging and order mode protection', async () => {
  cloudDelayMs = 200
  let capturedPost = null
  const originalPage = global.Page
  global.Page = (cfg) => { capturedPost = cfg }
  delete require.cache[require.resolve('../miniprogram/package-post/pages/post/post.js')]
  require('../miniprogram/package-post/pages/post/post.js')
  global.Page = originalPage

  const logs = []
  const originalConsoleLog = console.log
  console.log = (...args) => {
    logs.push(args)
    originalConsoleLog(...args)
  }

  // 3.1 普通帖模式：即时弹出与打点
  const postNormal = {
    ...capturedPost,
    data: Object.assign({}, capturedPost.data, {
      isOrderMode: false,
      neworder: '',
      showIdentitySheet: false,
      activeIdentity: null
    }),
    checkFullLogin: () => true,
    setData(updates, cb) {
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    }
  }

  // 第一次打开
  postNormal.openIdentitySheet()
  assert.equal(postNormal.data.showIdentitySheet, true, '发帖页弹窗必须同步立即打开')
  assert.equal(postNormal.data.maskList.length, 2)

  const firstPostLog = logs.find(item => item[0] === '[PERF][post][openIdentitySheet]')
  assert.ok(firstPostLog, '发帖页必须记录性能日志')
  const postMetrics1 = firstPostLog[1]
  assert.equal(postMetrics1.openCount, 1)
  assert.equal(postMetrics1.isFirstOpen, true)

  // 第二次打开
  postNormal.closeIdentitySheet()
  postNormal.openIdentitySheet()
  const secondPostLog = logs.filter(item => item[0] === '[PERF][post][openIdentitySheet]')[1]
  assert.ok(secondPostLog, '发帖页必须记录第二次性能日志')
  assert.equal(secondPostLog[1].openCount, 2)
  assert.equal(secondPostLog[1].isFirstOpen, false)

  // 3.2 派单模式：严格拦截弹窗
  toastTitle = ''
  const postOrder = {
    ...capturedPost,
    data: Object.assign({}, capturedPost.data, {
      isOrderMode: true,
      neworder: '1',
      showIdentitySheet: false
    }),
    checkFullLogin: () => true,
    setData(updates, cb) {
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    }
  }

  postOrder.openIdentitySheet()
  assert.equal(postOrder.data.showIdentitySheet, false, '派单模式绝不可打开身份切换弹窗')
  assert.equal(toastTitle, '派单必须使用主号身份')

  console.log = originalConsoleLog
  cloudDelayMs = 0
})

// ========================================================
// 4. 登录预加载、用户切换清理与降级容错
// ========================================================
test('app.applyCurrentUser & identityService: login preloading, user-switch cache clearance and graceful fallback', async () => {
  identityService.clearIdentityCache()
  storageMap.clear()
  callCloudCount = 0

  // 加载 app.js 定义
  let capturedApp = null
  const originalApp = global.App
  global.App = (cfg) => { capturedApp = cfg }
  delete require.cache[require.resolve('../miniprogram/app.js')]
  require('../miniprogram/app.js')
  global.App = originalApp

  const appInstance = Object.assign({}, capturedApp, {
    userInfo: {
      userId: 'user_A',
      userinfo: { username: '用户A', login: true }
    },
    _messageSource: { message: [], dzmessage: [] },
    refreshVisibleMessages: () => {},
    startUserWatcher: () => {},
    stopUserWatcher: () => {}
  })
  const prevGetApp = global.getApp
  global.getApp = () => appInstance


  // 4.1 用户 A 登录/会话应用，自动触发后台预加载
  global.mockUserMasks = [
    { identityId: 'mask_a1', nickname: 'A的马甲', avatar: 'https://example.com/a1.png' }
  ]
  appInstance.applyCurrentUser({
    _id: 'doc_A',
    userId: 'user_A',
    userinfo: { username: '用户A', login: true }
  })

  // 等待异步非阻塞预加载完成
  await new Promise(r => setTimeout(r, 20))
  assert.equal(callCloudCount >= 1, true, '登录应用时必须触发马甲后台预加载')
  assert.equal(appInstance.userInfo.masks.length, 1)
  assert.equal(appInstance.userInfo.masks[0].identityId, 'mask_a1')

  // 用户 A 选择马甲 a1
  identityService.setActiveIdentityId('mask_a1')
  assert.equal(identityService.getActiveIdentityId(), 'mask_a1')

  // 4.2 切换账号为用户 B：上一用户的马甲缓存与激活身份必须立即彻底清空！
  global.mockUserMasks = [
    { identityId: 'mask_b1', nickname: 'B的马甲', avatar: 'https://example.com/b1.png' }
  ]
  appInstance.applyCurrentUser({
    _id: 'doc_B',
    userId: 'user_B',
    userinfo: { username: '用户B', login: true }
  })

  // 激活马甲必须已清空，避免串号
  assert.equal(identityService.getActiveIdentityId(), '', '切换账号后激活身份必须被重置为空')

  // 等待用户 B 的预加载完成
  await new Promise(r => setTimeout(r, 20))
  assert.equal(appInstance.userInfo.masks.length, 1)
  assert.equal(appInstance.userInfo.masks[0].identityId, 'mask_b1', '用户B必须预加载属于自己的马甲')

  // 4.3 预加载发生网络异常时静默降级，不阻断任何业务
  const prevCloudCall = global.wx.cloud.callFunction
  global.wx.cloud.callFunction = async () => { throw new Error('Network Error') }
  identityService.clearIdentityCache()

  const fallbackResult = await identityService.preloadIdentities()
  assert.equal(fallbackResult, null, '预加载失败时应静默捕获并返回 null，不向上抛出异常')

  // 恢复 mock
  global.wx.cloud.callFunction = prevCloudCall

  // 4.4 退出登录彻底清理
  appInstance.clearCurrentUser()
  assert.equal(appInstance.userInfo.userId, '')
  assert.equal(identityService.getActiveIdentityId(), '')
  global.getApp = prevGetApp
})


