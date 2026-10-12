const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const messageService = require('../miniprogram/services/message-service')
const xiaoxiSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')

test('messageService.categorizeMessages properly splits interactive, order and system notifications', () => {
  const mixed = [
    { id: '1', type: 'pinglun', time: 1000 },
    { id: '2', type: 'huifu', time: 1100 },
    { id: '3', type: 'takeorder', time: 1200 },
    { id: '4', type: 'jubao', postId: 'p1', time: 1300 },
    { id: '5', type: 'post_moderation', postId: 'p2', moderationAction: 'hidden', time: 1400 },
    { id: '6', type: 'user_restriction', time: 1500 },
    { id: '7', type: 'announcement', time: 1600 },
    { id: '8', type: 'pinglun', isorder: true, time: 1700 } // 派单相关评论
  ]

  const categorized = messageService.categorizeMessages(mixed)
  assert.equal(categorized.interactive.length, 2)
  assert.deepEqual(categorized.interactive.map(m => m.id), ['1', '2'])

  assert.equal(categorized.order.length, 2)
  assert.deepEqual(categorized.order.map(m => m.id), ['3', '8'])

  assert.equal(categorized.system.length, 4)
  assert.deepEqual(categorized.system.map(m => m.id), ['4', '5', '6', '7'])
})

function createXiaoxiPage(app, wxOverrides = {}) {
  let page
  const navigations = []
  const modals = []
  const wx = {
    navigateTo: opt => navigations.push(opt.url),
    showModal: opt => modals.push(opt),
    showToast() {},
    ...wxOverrides
  }
  vm.runInNewContext(xiaoxiSource, {
    Page: value => { page = value },
    getApp: () => app,
    require: name => {
      if (name.endsWith('message-service')) return messageService
      if (name.endsWith('util.js') || name.endsWith('util')) return { getPostTargetUrl: () => '/target' }
      if (name.endsWith('cloud-call')) return { callCloudFunction: async () => ({}) }
      return {}
    },
    wx,
    console: { log() {}, error() {} }
  })
  page.data = { ...page.data }
  page.setData = update => Object.assign(page.data, update)
  return { page, navigations, modals }
}

test('xiaoxi page loads messages, updates tab counts, and filters list by activeTab', () => {
  const app = {
    userInfo: {
      message: [
        { id: '1', schoolId: 'A', type: 'pinglun', time: 1000 },
        { id: '2', schoolId: 'A', type: 'post_moderation', postId: 'p10', moderationAction: 'hidden', time: 2000 },
        { id: '3', schoolId: 'A', type: 'takeorder', time: 1500 }
      ],
      dzmessage: []
    }
  }

  const { page } = createXiaoxiPage(app)
  page.onLoad({ tab: 'system' })
  assert.equal(page.data.activeTab, 'system')
  assert.equal(page.data.counts.system, 1)
  assert.equal(page.data.counts.interactive, 1)
  assert.equal(page.data.counts.order, 1)
  assert.equal(page.data.message.length, 1)
  assert.equal(page.data.message[0].id, '2')

  // 切换到 interactive
  page.switchTab({ currentTarget: { dataset: { tab: 'interactive' } } })
  assert.equal(page.data.activeTab, 'interactive')
  assert.equal(page.data.message.length, 1)
  assert.equal(page.data.message[0].id, '1')
})

test('xiaoxi page chakan navigates to plate3 with precise postId for moderation notifications', () => {
  const app = { userInfo: { message: [], dzmessage: [] } }
  const { page, navigations, modals } = createXiaoxiPage(app)

  // 1. 封帖通知精准定位
  page.chakan({
    currentTarget: {
      dataset: {
        id: 'm1',
        type: 'post_moderation',
        postId: 'post-xyz',
        postType: 'ss',
        schoolId: 'A'
      }
    }
  })
  assert.equal(navigations.length, 1)
  assert.match(navigations[0], /\/pages\/plate3\/plate3\?postId=post-xyz/)

  // 2. 账号处罚通知跳转申诉页
  page.chakan({
    currentTarget: {
      dataset: {
        id: 'm2',
        type: 'user_restriction',
        schoolId: 'A'
      }
    }
  })
  assert.equal(navigations.length, 2)
  assert.equal(navigations[1], '/pages/my/appeal/appeal')

  // 3. 系统公告弹窗展示
  page.data.message = [{ id: 'm3', type: 'announcement', name: '维护公告', plnr: '今晚22点系统维护' }]
  page.chakan({
    currentTarget: {
      dataset: {
        id: 'm3',
        type: 'announcement',
        schoolId: 'A'
      }
    }
  })
  assert.equal(modals.length, 1)
  assert.equal(modals[0].title, '维护公告')
  assert.equal(modals[0].content, '今晚22点系统维护')
})
