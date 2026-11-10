const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// 初始化全局 wx 模拟对象，以便 require services 和 pages
const storage = {}
let tabBadgeText = null
let redDotVisible = false
let scrollToTopCalled = false

global.wx = {
  cloud: {
    database: () => ({
      command: {
        in: arr => ({ $in: arr }),
        gte: val => ({ $gte: val }),
        gt: val => ({ $gt: val }),
        lte: val => ({ $lte: val }),
        neq: val => ({ $neq: val }),
        nin: arr => ({ $nin: arr })
      },
      collection: () => ({
        where: () => ({
          limit: () => ({
            get: () => Promise.resolve({ data: [] })
          })
        })
      })
    })
  },
  getStorageSync(key) { return storage[key] },
  setStorageSync(key, val) { storage[key] = val },
  setTabBarBadge({ index, text }) {
    if (index === 0) tabBadgeText = text
  },
  removeTabBarBadge({ index }) {
    if (index === 0) tabBadgeText = null
  },
  showTabBarRedDot({ index }) {
    if (index === 0) redDotVisible = true
  },
  hideTabBarRedDot({ index }) {
    if (index === 0) redDotVisible = false
  },
  pageScrollTo({ scrollTop }) {
    if (scrollTop === 0) scrollToTopCalled = true
  },
  stopPullDownRefresh() {},
  showToast() {},
  vibrateShort() {},
  getWindowInfo() {
    return { windowHeight: 800, statusBarHeight: 20 }
  },
  getMenuButtonBoundingClientRect() {
    return { top: 24, width: 80, height: 32, right: 350 }
  }
}

// 1. 静态检查：验证去除蓝色气泡，并保留“上次看到这里”分水岭卡片结构与样式
test('index.wxml 去除蓝色气泡，并保留上次看到这里分水岭卡片结构', () => {
  const wxmlPath = path.join(__dirname, '../miniprogram/pages/index/index.wxml')
  const content = fs.readFileSync(wxmlPath, 'utf8')

  // 验证蓝色胶囊气泡已去除
  assert.ok(!content.includes('class="new-post-pill"'), 'index.wxml 必须去除 new-post-pill 气泡容器')
  assert.ok(!content.includes('bindtap="refreshNewPosts"'), 'index.wxml 必须去除 refreshNewPosts 点击')

  // 验证保留朵朵同款“上次看到这里”卡片
  assert.ok(content.includes('class="last-read-card"'), 'index.wxml 必须保留 last-read-card 卡片')
  assert.ok(content.includes('item0._id === lastReadPostId && index0 > 0'), 'index.wxml 必须保留分水岭判断条件')
  assert.ok(content.includes('上次看到这里'), 'index.wxml 必须保留“上次看到这里”文案')
  assert.ok(content.includes('想看更多错过的精彩内容？'), 'index.wxml 必须保留副标题文案')
  assert.ok(content.includes('bindtap="toHotTopic"'), 'index.wxml 必须包含查看各版热门内容点击事件')
  assert.ok(content.includes('/images/icon/icon_last_read.png'), 'index.wxml 必须引用朵朵同款阅读标记图标')
})

test('index.wxss 去除蓝色气泡样式，并保留分水岭卡片样式', () => {
  const wxssPath = path.join(__dirname, '../miniprogram/pages/index/index.wxss')
  const content = fs.readFileSync(wxssPath, 'utf8')

  assert.ok(!content.includes('.new-post-pill'), 'index.wxss 必须去除 .new-post-pill 样式')
  assert.ok(!content.includes('@keyframes pillSlideDown'), 'index.wxss 必须去除 pillSlideDown 动画')

  assert.ok(content.includes('.last-read-card'), 'index.wxss 必须保留 .last-read-card 样式')
  assert.ok(content.includes('.last-read-icon'), 'index.wxss 必须保留 .last-read-icon 样式')
  assert.ok(content.includes('.last-read-title'), 'index.wxss 必须保留 .last-read-title 样式')
  assert.ok(content.includes('.last-read-action'), 'index.wxss 必须保留 .last-read-action 样式')
})

// 2. 云函数 getPublicContent 中的 ssWhere 时间过滤校验
test('cloudfunctions/getPublicContent 中的 ssWhere 必须支持 since > 0 过滤，不能因 contentType: all 而重置为 0', () => {
  const gpcSource = fs.readFileSync(path.join(__dirname, '../cloudfunctions/getPublicContent/index.js'), 'utf8')
  // 必须正确提取 sinceTime，且当 since > 0 时生效
  assert.ok(
    gpcSource.includes("const minTime = (typeof event.since === 'number' && event.since > 0) ? event.since : (event.contentType === 'all' ? 0 : (event.since || 0))"),
    'getPublicContent 必须正确保持 event.since > 0 的过滤条件'
  )
})

// 3. 单元测试：homeService.checkNewPosts
test('homeService.checkNewPosts 单元测试', async () => {
  const homeServicePath = path.join(__dirname, '../miniprogram/services/home-service.js')
  const homeService = require(homeServicePath)

  assert.strictEqual(typeof homeService.checkNewPosts, 'function', 'homeService 必须导出 checkNewPosts')

  // 当 sinceTime 为空或无效时，应安全返回 0
  const zeroCount1 = await homeService.checkNewPosts(0)
  assert.strictEqual(zeroCount1, 0)
  const zeroCount2 = await homeService.checkNewPosts(null)
  assert.strictEqual(zeroCount2, 0)
  const zeroCount3 = await homeService.checkNewPosts(NaN)
  assert.strictEqual(zeroCount3, 0)
})

// 4. 逻辑链路测试：朵朵同款“红底数字角标”与上次看到这里分水岭全链路
test('index.js 朵朵同款红底数字角标探测、消除与上次看到这里分水岭全链路', async () => {
  tabBadgeText = null
  redDotVisible = false
  scrollToTopCalled = false

  const appMock = {
    userInfo: { userId: 'u1', userinfo: { login: true } },
    currentSchool: { id: 'SCH_001', schoolId: 'SCH_001' },
    getCurrentSchoolId: () => 'SCH_001',
    ensureCurrentUser: () => Promise.resolve({ userId: 'u1' })
  }
  global.getApp = () => appMock

  // 加载 index.js 定义的 Page 选项
  let pageOptions = null
  global.Page = options => {
    pageOptions = options
  }

  // 清除 require 缓存并载入
  delete require.cache[require.resolve('../miniprogram/pages/index/index.js')]
  require('../miniprogram/pages/index/index.js')

  assert.ok(pageOptions, '未能捕获到 index.js 的 Page 配置')
  assert.strictEqual(pageOptions.data.newPostCount, 0, '初始 newPostCount 应为 0')
  assert.strictEqual(pageOptions.data.lastReadPostId, '', '初始 lastReadPostId 应为空字符串')

  // 创建 page 实例上下文
  const page = {
    data: { ...pageOptions.data, ss_xx: [] },
    setData(patch) {
      Object.assign(this.data, patch)
    },
    loadHomePin() { return Promise.resolve(null) },
    love(posts) { return Promise.resolve(posts) }
  }
  for (const [k, v] of Object.entries(pageOptions)) {
    if (typeof v === 'function' && k !== 'loadHomePin' && k !== 'love') {
      page[k] = v.bind(page)
    }
  }

  const homeService = require('../miniprogram/services/home-service.js')
  const originalGetPosts = homeService.getPosts
  const originalCheckNewPosts = homeService.checkNewPosts

  // 场景 0：当前没有内容（ss_xx 为空且 _lastSeenPostTime 为 0）时，checkNewPosts 绝不设置角标！
  let checkCalled = false
  homeService.checkNewPosts = () => {
    checkCalled = true
    return Promise.resolve(20) // 哪怕 mock 返回 20，也不应该调用
  }
  page.checkNewPosts()
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.strictEqual(checkCalled, false, '页面没有内容时绝不能发起 checkNewPosts 探测')
  assert.strictEqual(tabBadgeText, null, '页面没有内容时绝不能显示红点或角标')

  // 场景 1：第一次首屏加载（jiazai），不设置 lastReadPostId，记录最新帖子时间
  const mockInitialPosts = [
    { _id: 'post_100', time: 1700000000000, ss_xx: { nr: '初始首帖' } },
    { _id: 'post_99', time: 1699999000000, ss_xx: { nr: '初始次帖' } }
  ]

  homeService.getPosts = () => Promise.resolve(mockInitialPosts)

  page.jiazai(false)
  await new Promise(resolve => setTimeout(resolve, 50))

  assert.strictEqual(page.data.ss_xx.length, 2)
  assert.strictEqual(page.data.lastReadPostId, '', '初次加载不应该有 lastReadPostId')
  assert.strictEqual(page._lastSeenPostTime, 1700000000000, '应记录最新帖子时间戳')
  assert.strictEqual(storage['home_last_seen_post_time'], 1700000000000)

  // 场景 2：后台检测到有 5 条新帖，触发 checkNewPosts，展示朵朵同款“红底数字角标”
  homeService.checkNewPosts = () => Promise.resolve(5)
  page.checkNewPosts()
  await new Promise(resolve => setTimeout(resolve, 50))

  assert.strictEqual(page.data.newPostCount, 5, 'newPostCount 应更新为 5')
  assert.strictEqual(tabBadgeText, '5', 'TabBar 首页必须设置文字为 5 的红底数字角标')

  // 场景 3：用户点击 TabBar 首页（onTabItemTap），自动清除角标
  page.onTabItemTap({})
  assert.strictEqual(tabBadgeText, null, '点击 Tab 后 TabBar 数字角标应消除')

  // 场景 4：再次探测到 1200 条新帖（极大值），验证 999+ 上限截断
  homeService.checkNewPosts = () => Promise.resolve(1200)
  page.checkNewPosts()
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.strictEqual(tabBadgeText, '999+', '超过 999 条新帖时角标应显示 999+')

  // 场景 5：下拉刷新（shuaxin），清除角标，并展示“上次看到这里”分水岭
  const mockRefreshedPosts = [
    { _id: 'post_103', time: 1700000300000, ss_xx: { nr: '最新帖3' } },
    { _id: 'post_102', time: 1700000200000, ss_xx: { nr: '最新帖2' } },
    { _id: 'post_101', time: 1700000100000, ss_xx: { nr: '最新帖1' } },
    { _id: 'post_100', time: 1700000000000, ss_xx: { nr: '初始首帖' } }, // 上次看到的位置
    { _id: 'post_99', time: 1699999000000, ss_xx: { nr: '初始次帖' } }
  ]
  homeService.getPosts = () => Promise.resolve(mockRefreshedPosts)

  page.shuaxin()
  assert.strictEqual(tabBadgeText, null, '下拉刷新时 TabBar 数字角标应清空')
  assert.strictEqual(page.data.newPostCount, 0, '刷新开始时 newPostCount 应清零')
  assert.strictEqual(page._pendingLastReadId, 'post_100', '应将原顶层帖子 post_100 记为分水岭锚点')

  // 等待 jiazai 异步完成
  await new Promise(resolve => setTimeout(resolve, 50))

  assert.strictEqual(page.data.lastReadPostId, 'post_100', '刷新完成后 lastReadPostId 应为 post_100')
  assert.strictEqual(page.data.ss_xx.length, 5, '列表应包含刷新后的 5 条帖子')
  assert.strictEqual(page.data.ss_xx[3]._id, 'post_100', '原第 0 条帖子此时应排在 index=3 处，分水岭卡片将在此渲染')
  assert.strictEqual(page._lastSeenPostTime, 1700000300000, '最新已读时间戳应更新为 1700000300000')

  // 场景 6：若新帖数量变为 0，角标自动清除
  homeService.checkNewPosts = () => Promise.resolve(0)
  page.setData({ newPostCount: 1 })
  tabBadgeText = '1'
  page.checkNewPosts()
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.strictEqual(page.data.newPostCount, 0)
  assert.strictEqual(tabBadgeText, null, '新帖为 0 时角标应自动清除')

  // 场景 7：用户点击分水岭卡片上的“回到最新内容 ↑”按钮
  scrollToTopCalled = false
  page.scrollToTop()
  assert.strictEqual(scrollToTopCalled, true, 'scrollToTop 必须调用 wx.pageScrollTo 回滚至 0')

  // 还原 mock
  homeService.getPosts = originalGetPosts
  homeService.checkNewPosts = originalCheckNewPosts
})
