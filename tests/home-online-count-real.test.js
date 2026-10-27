const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

test('首页人数统计真实性: 移除伪随机偏移，口径准确展示近期活跃人数', async () => {
  let capturedToast = null
  let requestedSince = null

  // Mock global wx
  global.wx = {
    showToast: (options) => {
      capturedToast = options
    }
  }

  // Mock getApp
  global.getApp = () => ({
    currentSchool: { id: 'tjarts', name: '天津美术学院' },
    getCurrentSchoolId: () => 'tjarts'
  })

  // Mock homeService
  const mockHomeService = {
    getOnlineCount: async (since) => {
      requestedSince = since
      return 42 // 假设真实统计数量为 42
    },
    getHotSearches: async () => [],
    getPinnedPosts: async () => [],
    getBannerConfig: async () => null
  }

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === '../services/home-service') return mockHomeService
    return originalLoad.call(this, request, parent, isMain)
  }

  let indexHome
  try {
    delete require.cache[require.resolve('../miniprogram/utils/index-home.js')]
    indexHome = require('../miniprogram/utils/index-home.js')
  } finally {
    Module._load = originalLoad
  }

  // 模拟 setTimeout 立即执行
  const originalSetTimeout = global.setTimeout
  global.setTimeout = (fn) => { fn(); return 0 }

  try {
    const now = Date.now()
    await indexHome.currentOnlineNum()

    // 1. 验证统计时间窗口：严格为 5 小时（18e6 ms）范围
    assert.ok(requestedSince, '必须调用 getOnlineCount 并传入 since 时间戳')
    const diff = Math.abs(now - 18e6 - requestedSince)
    assert.ok(diff < 5000, `传入的时间戳范围应为近5小时左右，当前差值: ${diff}ms`)

    // 2. 验证展示结果：绝无随机 offset 注水，必须严格等于真实返回值 42
    assert.ok(capturedToast, '必须弹出提示信息')
    assert.equal(capturedToast.icon, 'none')
    assert.equal(capturedToast.title, '42 位同学近5小时登录', '文案必须准确反映真实人数 42，不得注水')

    // 3. 验证文案不得谎称“实时在线”，必须体现真实的近5小时登录口径
    assert.ok(!capturedToast.title.includes('人在线'), '展示文案严禁使用注水的“人在线”')
    assert.ok(capturedToast.title.includes('近5小时登录'), '展示文案必须体现真实的“近5小时登录”口径')

    // 4. 重复执行多次，验证无任何伪随机数波动
    for (let i = 0; i < 5; i++) {
      capturedToast = null
      await indexHome.currentOnlineNum()
      assert.equal(capturedToast.title, '42 位同学近5小时登录', `第 ${i+1} 次运行依然严格为 42，无随机波动`)
    }
  } finally {
    global.setTimeout = originalSetTimeout
  }
})
