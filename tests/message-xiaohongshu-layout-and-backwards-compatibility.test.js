const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const messageService = require('../miniprogram/services/message-service')
const indexPageSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.js'), 'utf8')
const indexWxmlSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.wxml'), 'utf8')
const xiaoxiPageSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')
const xiaoxiWxmlSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml'), 'utf8')

test('1. Message index page matches Duoduo layout structure with full dynamic stream', () => {
  // 检查朵朵四大分类金刚位：评论、赞和收藏、派单、系统通知
  const commentReplyIdx = indexWxmlSource.indexOf('data-tab="comment_reply"')
  const likeFavIdx = indexWxmlSource.indexOf('data-tab="like_fav"')
  const orderIdx = indexWxmlSource.indexOf('data-tab="order"')
  const systemIdx = indexWxmlSource.indexOf('data-tab="system"')
  
  assert.ok(commentReplyIdx > 0, 'Must have comment_reply entry')
  assert.ok(likeFavIdx > 0, 'Must have like_fav entry')
  assert.ok(orderIdx > 0, 'Must have order entry')
  assert.ok(systemIdx > 0, 'Must have system entry')
  assert.ok(commentReplyIdx < likeFavIdx, 'Comment must precede like_fav')
  assert.ok(indexWxmlSource.includes('system-entry-card'), 'Must have system-entry-card in list area')

  // 检查中间包含“最新动态”与“全部已读”
  assert.ok(indexWxmlSource.includes('最新动态'), 'Must have latest dynamic stream title')
  assert.ok(indexWxmlSource.includes('全部已读'), 'Must have all-read button')

  // 检查下方包含消息流及长按删除事件
  assert.ok(indexWxmlSource.includes('onMessageItemTap'), 'Must bind onMessageItemTap')
  assert.ok(indexWxmlSource.includes('onMessageItemLongPress'), 'Must bind onMessageItemLongPress for easy delete')
})

test('2. Message service categorization splits like_fav and comment_reply while preserving interactive compatibility', () => {
  const mixed = [
    { id: 'm1', type: 'dianzan', time: 1000 },
    { id: 'm2', type: 'pldianzan', time: 1100 },
    { id: 'm3', type: 'shoucang', time: 1200 },
    { id: 'm4', type: 'pinglun', time: 1300 },
    { id: 'm5', type: 'huifu', time: 1400 },
    { id: 'm6', type: 'takeorder', time: 1500 },
    { id: 'm7', type: 'post_moderation', time: 1600 }
  ]

  const categorized = messageService.categorizeMessages(mixed)
  // like_fav 应包含 dianzan, pldianzan, shoucang
  assert.equal(categorized.like_fav.length, 3)
  assert.deepEqual(categorized.like_fav.map(m => m.id), ['m1', 'm2', 'm3'])

  // comment_reply 应包含 pinglun, huifu
  assert.equal(categorized.comment_reply.length, 2)
  assert.deepEqual(categorized.comment_reply.map(m => m.id), ['m4', 'm5'])

  // interactive 保持完全向后兼容，包含全部 5 条互动消息
  assert.equal(categorized.interactive.length, 5)
  assert.deepEqual(categorized.interactive.map(m => m.id), ['m1', 'm2', 'm3', 'm4', 'm5'])

  // order 和 system 保持完整
  assert.equal(categorized.order.length, 1)
  assert.equal(categorized.system.length, 1)

  // 未读数准确
  assert.equal(categorized.unreadCounts.like_fav, 3)
  assert.equal(categorized.unreadCounts.comment_reply, 2)
  assert.equal(categorized.unreadCounts.interactive, 5)
  assert.equal(categorized.unreadCounts.order, 1)
  assert.equal(categorized.unreadCounts.system, 1)
  assert.equal(categorized.totalUnread, 7)
})

test('3. Xiaoxi detail page operates as dedicated category page without top tabs', () => {
  // 检查 WXML 中已移除顶部 Tab 栏，成为专栏专属页面
  assert.ok(!xiaoxiWxmlSource.includes('class="msg-tabs"'), 'xiaoxi.wxml should have no msg-tabs (dedicated page design)')
  assert.ok(xiaoxiWxmlSource.includes('tab-summary'), 'xiaoxi.wxml has tab-summary')
  assert.ok(xiaoxiWxmlSource.includes('alldelete'), 'xiaoxi.wxml has alldelete')

  const user = {
    message: [
      { id: '1', schoolId: 'S1', type: 'takeorder', time: 1000 },
      { id: '2', schoolId: 'S1', type: 'dianzan', time: 2000 },
      { id: '3', schoolId: 'S1', type: 'pinglun', time: 3000 },
      { id: '4', schoolId: 'S1', type: 'user_restriction', time: 4000 }
    ],
    dzmessage: []
  }

  let page
  const app = { userInfo: user }
  vm.runInNewContext(xiaoxiPageSource, {
    Page: def => { page = def },
    getApp: () => app,
    require: name => {
      if (name.endsWith('message-service')) return messageService
      if (name.endsWith('util.js') || name.endsWith('util')) return { getPostTargetUrl: () => '/target' }
      if (name.endsWith('cloud-call')) return { callCloudFunction: async () => ({}) }
      return {}
    },
    wx: {
      setNavigationBarTitle: async () => {},
      showToast() {},
      showModal() {}
    },
    console: { log() {}, error() {} }
  })

  page.data = { ...page.data }
  page.setData = update => Object.assign(page.data, update)

  // 1. 测试从派单入口进入
  page.onLoad({ tab: 'order' })
  assert.equal(page.data.activeTab, 'order')
  assert.equal(page.data.message.length, 1)
  assert.equal(page.data.message[0].id, '1')

  // 2. 切换到 赞和收藏
  page.switchTab({ currentTarget: { dataset: { tab: 'like_fav' } } })
  assert.equal(page.data.activeTab, 'like_fav')
  assert.equal(page.data.message.length, 1)
  assert.equal(page.data.message[0].id, '2')

  // 3. 切换到 评论回复
  page.switchTab({ currentTarget: { dataset: { tab: 'comment_reply' } } })
  assert.equal(page.data.activeTab, 'comment_reply')
  assert.equal(page.data.message.length, 1)
  assert.equal(page.data.message[0].id, '3')

  // 4. 切换到 系统通知
  page.switchTab({ currentTarget: { dataset: { tab: 'system' } } })
  assert.equal(page.data.activeTab, 'system')
  assert.equal(page.data.message.length, 1)
  assert.equal(page.data.message[0].id, '4')
})

test('4. Mark read and click-through preserve full functionality', () => {
  const user = {
    message: [
      { id: '1', schoolId: 'S1', type: 'takeorder', time: 1000, read: false },
      { id: '2', schoolId: 'S1', type: 'dianzan', time: 2000, read: false, postId: 'post-1' },
      { id: '3', schoolId: 'S1', type: 'user_restriction', time: 3000, read: false }
    ],
    dzmessage: []
  }

  // 验证对指定分类 markAllMessagesLocallyRead 的局部准确性
  messageService.markAllMessagesLocallyRead(user, 'like_fav')
  assert.equal(user.message.find(m => m.id === '2').read, true, 'like_fav message marked read')
  assert.equal(user.message.find(m => m.id === '1').read, false, 'order message untouched')
  assert.equal(user.message.find(m => m.id === '3').read, false, 'system message untouched')

  // 验证全部标读 markAllMessagesLocallyRead(user, 'all')
  messageService.markAllMessagesLocallyRead(user, 'all')
  assert.ok(user.message.every(m => m.read === true), 'all messages are now read')
})

test('5. Message index page isolates banned/system notifications into system row, not showing in dynamic stream', () => {
  const user = {
    userId: 'u1',
    message: [
      { id: '1', schoolId: 'S1', type: 'pinglun', time: 1000 },
      { id: '2', schoolId: 'S1', type: 'takeorder', time: 2000 },
      { id: '3', schoolId: 'S1', type: 'post_moderation', moderationReason: '涉嫌违规', time: 3000 },
      { id: '4', schoolId: 'S1', type: 'user_restriction', time: 4000 }
    ],
    dzmessage: [
      { id: '5', schoolId: 'S1', type: 'dianzan', time: 2500 }
    ]
  }

  let indexPage
  const app = { userInfo: user }
  vm.runInNewContext(indexPageSource, {
    Page: def => { indexPage = def },
    getApp: () => app,
    require: name => {
      if (name.endsWith('message-service')) return messageService
      if (name.endsWith('util.js') || name.endsWith('util')) return { getPostTargetUrl: () => '/target' }
      if (name.endsWith('cloud-call')) return { callCloudFunction: async () => ({}) }
      return {}
    },
    wx: {
      showToast() {},
      showModal() {},
      showActionSheet() {},
      stopPullDownRefresh() {}
    },
    console: { log() {}, warn() {}, error() {} }
  })

  indexPage.data = { ...indexPage.data }
  indexPage.setData = update => Object.assign(indexPage.data, update)

  indexPage.onLoad()

  // 1. 系统通知一栏中应当正常统计并提示最新的系统/封禁摘要
  assert.equal(indexPage.data.unreadCounts.system, 2)
  assert.ok(indexPage.data.latestMessages.system, 'system latest item exists')
  assert.equal(indexPage.data.latestMessages.system.raw.id, '4')

  // 2. 下方的动态列表中不包含任何封禁/系统通知
  assert.equal(indexPage.data.recentMessages.length, 3, 'only business messages in stream')
  const streamTypes = indexPage.data.recentMessages.map(m => m.type)
  assert.ok(!streamTypes.includes('post_moderation'), 'no moderation ban message in stream')
  assert.ok(!streamTypes.includes('user_restriction'), 'no restriction ban message in stream')
  assert.ok(streamTypes.includes('pinglun'), 'includes comment')
  assert.ok(streamTypes.includes('takeorder'), 'includes order')
  assert.ok(streamTypes.includes('dianzan'), 'includes like')
})

