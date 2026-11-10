const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const appJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../miniprogram/app.json'), 'utf8'))
const messageService = require('../miniprogram/services/message-service')
const indexPageSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.js'), 'utf8')
const xiaoxiPageSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')
const appJsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/app.js'), 'utf8')

test('1. app.json has correct 3-tab configuration: Home, Message, My', () => {
  assert.ok(Array.isArray(appJson.tabBar.list), 'tabBar.list should be array')
  assert.equal(appJson.tabBar.list.length, 3, 'tabBar.list should have 3 items')

  const [homeTab, messageTab, myTab] = appJson.tabBar.list

  assert.equal(homeTab.pagePath, 'pages/index/index')
  assert.equal(homeTab.text, '首页')

  assert.equal(messageTab.pagePath, 'pages/message/index/index')
  assert.equal(messageTab.text, '消息')

  assert.equal(myTab.pagePath, 'pages/my/wd/wd')
  assert.equal(myTab.text, '我的')

  // 验证页面注册在 pages 中
  assert.ok(appJson.pages.includes('pages/message/index/index'), 'pages/message/index/index must be registered in pages')

  // 验证 tabBar 图标文件真实存在
  const icon0 = path.join(__dirname, '../miniprogram', messageTab.iconPath)
  const icon1 = path.join(__dirname, '../miniprogram', messageTab.selectedIconPath)
  assert.ok(fs.existsSync(icon0), `iconPath file should exist: ${messageTab.iconPath}`)
  assert.ok(fs.existsSync(icon1), `selectedIconPath file should exist: ${messageTab.selectedIconPath}`)
})

test('2. app.js badge logic sets badge on messageTabIndex using strictly unread count and ignores read ones', () => {
  assert.ok(appJsSource.includes('this.messageTabIndex = 1'), 'app.js should set messageTabIndex = 1')
  assert.ok(appJsSource.includes('this.myTabIndex = 2'), 'app.js should set myTabIndex = 2')

  const badgeCalls = []
  const removeCalls = []

  const sandbox = {
    wx: {
      setTabBarBadge: opt => badgeCalls.push(opt),
      removeTabBarBadge: opt => removeCalls.push(opt),
      setStorageSync: () => {}
    },
    schoolContext: { get: () => null, list: () => [] },
    messageService,
    console: { warn() {}, error() {}, log() {} }
  }

  let appInstance
  const fnMatch = appJsSource.match(/refreshMessageBadge\(\)\s*\{[\s\S]*?\n  \},/)
  assert.ok(fnMatch, 'refreshMessageBadge should be present in app.js')
  sandbox.setInstance = inst => { appInstance = inst }

  // 包含2条未读、1条已读、1条点赞未读
  vm.runInNewContext(`
    const appDef = {
      messageTabIndex: 1,
      myTabIndex: 2,
      userInfo: {
        userId: 'u1',
        message: [
          { id: 'm1', schoolId: 'sc1', read: false },
          { id: 'm2', schoolId: 'sc1', read: false },
          { id: 'm3_read', schoolId: 'sc1', read: true }
        ],
        dzmessage: [
          { id: 'dz1', schoolId: 'sc1', read: false }
        ]
      },
      ${fnMatch[0].replace(/,$/, '')}
    };
    setInstance(appDef);
  `, sandbox)

  appInstance.refreshMessageBadge()

  // 预期：未读数为 2(m1, m2) + 1(dz1) = 3，已读的 m3 不得计入
  assert.equal(badgeCalls.length, 1)
  assert.equal(badgeCalls[0].index, 1, 'Badge must be set on messageTabIndex (1)')
  assert.equal(badgeCalls[0].text, '3', 'Badge text should reflect total unread (3)')
  assert.ok(removeCalls.some(c => c.index === 2), 'Should ensure clean badge on myTabIndex (2)')

  // 全部已读时应清空角标
  appInstance.userInfo.message.forEach(m => { m.read = true })
  appInstance.userInfo.dzmessage.forEach(m => { m.read = true })
  badgeCalls.length = 0
  removeCalls.length = 0

  appInstance.refreshMessageBadge()
  assert.equal(badgeCalls.length, 0, 'No badge set when 0 unread')
  assert.ok(removeCalls.some(c => c.index === 1), 'Badge should be removed from messageTabIndex (1)')
})

function createMessageIndexPage(app, cloudCallImpl, wxOverrides = {}) {
  let page
  const navigations = []
  const toasts = []
  const wx = {
    navigateTo: opt => navigations.push(opt.url),
    showToast: opt => toasts.push(opt),
    stopPullDownRefresh() {},
    ...wxOverrides
  }
  vm.runInNewContext(indexPageSource, {
    Page: value => { page = value },
    getApp: () => app,
    require: name => {
      if (name.endsWith('message-service')) return messageService
      if (name.endsWith('cloud-call')) return { callCloudFunction: cloudCallImpl || (async () => ({ result: { success: true } })) }
      return {}
    },
    wx,
    console: { log() {}, warn() {}, error() {} }
  })
  page.data = { ...page.data }
  page.setData = update => Object.assign(page.data, update)
  return { page, navigations, toasts }
}

test('3. message index page computes counts, latest summaries, and syncs badges', async () => {
  const messages = [
    { id: '1', type: 'pinglun', name: '小明', liuyan: '写得真好！', time: '2026-10-16T12:00:00Z', read: false, schoolId: 'sc1' },
    { id: '2', type: 'takeorder', name: '张三', isTaker: false, time: '2026-10-16T14:30:00Z', read: false, schoolId: 'sc1' },
    { id: '3', type: 'post_moderation', moderationAction: 'restored', time: '2026-10-16T15:00:00Z', read: true, schoolId: 'sc1' }
  ]
  const dzmessages = [
    { id: 'dz1', type: 'dianzan', name: '李四', time: '2026-10-16T16:00:00Z', read: false, schoolId: 'sc1' }
  ]

  let badgeRefreshed = false
  const app = {
    userInfo: { userId: 'u1', message: messages, dzmessage: dzmessages },
    refreshMessageBadge: () => { badgeRefreshed = true }
  }

  const { page, navigations, toasts } = createMessageIndexPage(app)

  page.onLoad()

  assert.equal(badgeRefreshed, true, 'Badge refresh should be triggered')
  assert.equal(page.data.totalUnread, 3, 'Total unread should be 2 interactive + 1 order + 0 system')
  assert.equal(page.data.unreadCounts.interactive, 2, 'Interactive unread should be 2')
  assert.equal(page.data.unreadCounts.order, 1, 'Order unread should be 1')
  assert.equal(page.data.unreadCounts.system, 0, 'System unread should be 0')

  // 验证最新一条消息摘要（互动最新为点赞 16:00）
  assert.ok(page.data.latestMessages.interactive.summary.includes('李四 赞了你的帖子'))
  assert.ok(page.data.latestMessages.order.summary.includes('张三 接了你的派单'))
  assert.ok(page.data.latestMessages.system.summary.includes('帖子已恢复正常展示'))

  // 验证点击分类跳转
  page.navigateToCategory({ currentTarget: { dataset: { tab: 'order' } } })
  assert.equal(navigations[0], '/pages/message/xiaoxi/xiaoxi?tab=order')

  // 验证一键全标已读成功
  await page.handleMarkAllRead()
  assert.equal(page.data.totalUnread, 0, 'Total unread should become 0 after mark all read')
  assert.equal(page.data.unreadCounts.interactive, 0)
  assert.equal(page.data.unreadCounts.order, 0)
  assert.equal(toasts.length, 1)
  assert.equal(toasts[0].title, '已全部标为已读')
})

test('4. message index page rolls back and recovers when markMessageRead fails on cloud', async () => {
  const initialMessages = [
    { id: '1', type: 'pinglun', name: '小明', liuyan: '测试', time: '2026-10-16T12:00:00Z', read: false, schoolId: 'sc1' }
  ]
  let ensuredRefreshed = false

  const app = {
    userInfo: { userId: 'u1', message: [...initialMessages], dzmessage: [] },
    refreshMessageBadge: () => {},
    ensureCurrentUser: async ({ refresh }) => {
      ensuredRefreshed = true
      // 模拟服务端返回真实未读状态（未被标为已读）
      app.userInfo.message = [
        { id: '1', type: 'pinglun', name: '小明', liuyan: '测试', time: '2026-10-16T12:00:00Z', read: false, schoolId: 'sc1' }
      ]
      return app.userInfo
    }
  }

  // 模拟云端接口超时或报错
  const failingCloudCall = async () => {
    throw new Error('CLOUD_TRANSACTION_FAILED')
  }

  const { page, toasts } = createMessageIndexPage(app, failingCloudCall)
  page.onLoad()
  assert.equal(page.data.totalUnread, 1)

  // 执行全部已读，云端发生故障
  await page.handleMarkAllRead()

  assert.equal(ensuredRefreshed, true, 'Should re-fetch server state upon failure')
  assert.equal(page.data.totalUnread, 1, 'Should restore unread count to 1 instead of staying in false read state')
  assert.ok(toasts.some(t => t.title && t.title.includes('同步失败')), 'Should notify user about sync failure')
})

test('5. message index page prevents concurrent mark-all-read and handles not-logged-in', async () => {
  const appNotLoggedIn = {
    userInfo: null,
    refreshMessageBadge: () => {}
  }
  const { page: pageNotLoggedIn, toasts: toastsNotLoggedIn } = createMessageIndexPage(appNotLoggedIn)
  await pageNotLoggedIn.handleMarkAllRead()
  assert.equal(toastsNotLoggedIn[0].title, '请先登录')

  // 测试防并发
  let cloudCallCount = 0
  const slowCloudCall = async () => {
    cloudCallCount++
    await new Promise(r => setTimeout(r, 50))
    return { result: { success: true } }
  }

  const appUser = {
    userInfo: { userId: 'u1', message: [{ id: '1', schoolId: 'sc1', read: false, type: 'pinglun' }], dzmessage: [] },
    refreshMessageBadge: () => {}
  }
  const { page: busyPage } = createMessageIndexPage(appUser, slowCloudCall)
  busyPage.onLoad()

  // 连续点击2次
  const p1 = busyPage.handleMarkAllRead()
  const p2 = busyPage.handleMarkAllRead()
  await Promise.all([p1, p2])

  assert.equal(cloudCallCount, 1, 'Concurrent clicks should only trigger one cloud call')
})

function createXiaoxiPage(app, cloudCallImpl, wxOverrides = {}) {
  let page
  const navigations = []
  const toasts = []
  const wx = {
    navigateTo: opt => navigations.push(opt.url),
    showToast: opt => toasts.push(opt),
    ...wxOverrides
  }
  vm.runInNewContext(xiaoxiPageSource, {
    Page: value => { page = value },
    getApp: () => app,
    require: name => {
      if (name.endsWith('message-service')) return messageService
      if (name.endsWith('cloud-call')) return { callCloudFunction: cloudCallImpl || (async () => ({ result: { success: true } })) }
      if (name.endsWith('util.js') || name.endsWith('util')) return { getPostTargetUrl: () => '/target' }
      return {}
    },
    wx,
    console: { log() {}, warn() {}, error() {} }
  })
  page.data = { ...page.data }
  page.setData = update => Object.assign(page.data, update)
  return { page, navigations, toasts }
}

test('6. xiaoxi page reads options.tab and recovers when alldelete fails', async () => {
  const app = {
    userInfo: {
      userId: 'u1',
      message: [
        { id: 'm_interactive', type: 'pinglun', schoolId: 'sc1', read: false, time: 1000 },
        { id: 'm_order', type: 'takeorder', schoolId: 'sc1', read: false, time: 2000 },
        { id: 'm_system', type: 'announcement', schoolId: 'sc1', read: false, time: 3000 }
      ],
      dzmessage: []
    },
    refreshMessageBadge: () => {},
    ensureCurrentUser: async () => app.userInfo
  }

  // 1. 验证 options.tab = 'order'
  const { page: pageOrder } = createXiaoxiPage(app)
  await pageOrder.onLoad({ tab: 'order' })
  assert.equal(pageOrder.data.activeTab, 'order')
  assert.equal(pageOrder.data.message.length, 1)
  assert.equal(pageOrder.data.message[0].id, 'm_order')

  // 2. 验证 options.tab = 'system'
  const { page: pageSystem } = createXiaoxiPage(app)
  await pageSystem.onLoad({ tab: 'system' })
  assert.equal(pageSystem.data.activeTab, 'system')
  assert.equal(pageSystem.data.message.length, 1)
  assert.equal(pageSystem.data.message[0].id, 'm_system')

  // 3. 验证 alldelete 失败恢复
  let refreshedServer = false
  const failingApp = {
    userInfo: {
      userId: 'u1',
      message: [{ id: 'm_order', type: 'takeorder', schoolId: 'sc1', read: false, time: 2000 }],
      dzmessage: []
    },
    refreshMessageBadge: () => {},
    ensureCurrentUser: async () => {
      refreshedServer = true
      return failingApp.userInfo
    }
  }
  const { page: failingPage, toasts } = createXiaoxiPage(failingApp, async () => {
    throw new Error('NETWORK_TIMEOUT')
  })
  await failingPage.onLoad({ tab: 'order' })
  assert.equal(failingPage.data.counts.order, 1)

  await failingPage.alldelete()
  assert.equal(refreshedServer, true, 'Should re-fetch server state upon alldelete failure')
  assert.ok(toasts.some(t => t.title && t.title.includes('同步失败')))
})

test('9. utils.toQueryString and reply notification navigation resolution', () => {
  const utils = require('../miniprogram/utils/util')
  assert.equal(typeof utils.toQueryString, 'function')
  assert.equal(utils.toQueryString({ id: 'post123', schoolId: 'sc1', query: 'foo bar' }), 'id=post123&schoolId=sc1&query=foo%20bar')
  assert.equal(utils.toQueryString(null), '')
  assert.equal(utils.toQueryString({}), '')

  const raw = {
    postId: 'post_abc',
    schoolId: 'tianmei',
    commentId: 'comment_xyz',
    postType: 'ss'
  }
  const target = utils.getPostTarget({
    postId: raw.postId,
    postType: raw.postType,
    source: 'message',
    schoolId: raw.schoolId,
    commentId: raw.commentId
  }, raw.postType)
  const targetUrl = utils.getPostTargetUrl(target)

  assert.ok(targetUrl.includes('/pages/plate2/plate2'))
  assert.ok(targetUrl.includes('id=post_abc'))
  assert.ok(targetUrl.includes('postId=post_abc'))
  assert.ok(targetUrl.includes('source=message'))
  assert.ok(targetUrl.includes('commentId=comment_xyz'))
  assert.ok(targetUrl.includes('schoolId=tianmei'))
})

