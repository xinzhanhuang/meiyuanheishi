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
      if (name.endsWith('post-service')) return { getPost: async () => null }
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

  // 从 interactive 入口进入
  page.onLoad({ tab: 'interactive' })
  assert.equal(page.data.activeTab, 'interactive')
  assert.equal(page.data.message.length, 1)
  assert.equal(page.data.message[0].id, '1')
})

test('xiaoxi page chakan navigates to plate3 with precise postId for moderation notifications', () => {
  const app = { userInfo: { message: [], dzmessage: [] } }
  const { page, navigations, modals } = createXiaoxiPage(app)

  // 1. 封帖/违规处置通知跳转至帖子审核详情新页面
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
  assert.match(navigations[0], /\/pages\/post\/audit-detail\/audit-detail\?postId=post-xyz/)
  // 2. 账号处罚通知：点击直接跳转至专属【账号处罚与申诉详情】界面
  page.data.message = [{ id: 'm2', type: 'user_restriction', plnr: '账号被限制发帖3天' }]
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
  assert.ok(navigations[1].startsWith('/pages/my/appeal/appeal'))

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

test('pldianzan and shoucang notifications preserve their types, render proper texts in xiaoxi.wxml, and locate comment on tap', () => {
  const xiaoxiWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml'), 'utf8')
  assert.ok(xiaoxiWxml.includes('👍 点赞了你的评论'), 'xiaoxi.wxml 必须包含“👍 点赞了你的评论”文案')
  assert.ok(xiaoxiWxml.includes('⭐ 收藏了你的'), 'xiaoxi.wxml 必须包含“⭐ 收藏了你的”文案')

  const categorized = messageService.categorizeMessages([], [
    { id: 'dz_post', type: 'dianzan', postId: 'p1', ywnr: '原帖1', time: 1000 },
    { id: 'dz_comment', type: 'pldianzan', postId: 'p1', commentId: 'c_99', bhfpl: '这是被赞的一级评论', time: 2000 },
    { id: 'dz_fav', type: 'shoucang', postId: 'p2', ywnr: '被收藏的帖子', time: 3000 }
  ])
  assert.equal(categorized.interactive.length, 3)
  assert.equal(categorized.interactive[0].type, 'dianzan')
  assert.equal(categorized.interactive[1].type, 'pldianzan')
  assert.equal(categorized.interactive[1].bhfpl, '这是被赞的一级评论')
  assert.equal(categorized.interactive[2].type, 'shoucang')

  // 验证点击评论点赞通知时携带 commentId 精准跳转定位，点击收藏通知跳转原帖
  let capturedTargets = []
  let page
  const navigations = []
  vm.runInNewContext(xiaoxiSource, {
    Page: value => { page = value },
    getApp: () => ({ userInfo: { message: [], dzmessage: [] } }),
    require: name => {
      if (name.endsWith('message-service')) return messageService
      if (name.endsWith('util.js') || name.endsWith('util')) {
        return {
          getPostTarget: (opts) => opts,
          getPostTargetUrl: (target) => {
            capturedTargets.push(target)
            return `/pages/plate2/plate2?postId=${target.postId}&commentId=${target.commentId || ''}`
          }
        }
      }
      if (name.endsWith('cloud-call')) return { callCloudFunction: async () => ({}) }
      return {}
    },
    wx: { navigateTo: opt => navigations.push(opt.url), showToast() {} },
    console: { log() {}, error() {} }
  })
  page.data = { ...page.data, message: categorized.interactive }
  page.setData = update => Object.assign(page.data, update)

  // 点击评论点赞通知 -> 必须携带 commentId 走评论定位
  page.chakan({
    currentTarget: {
      dataset: {
        id: 'dz_comment',
        type: 'pldianzan',
        postId: 'p1',
        postType: 'ss',
        commentId: 'c_99',
        schoolId: 'tjarts'
      }
    }
  })
  assert.equal(capturedTargets.length, 1)
  assert.equal(capturedTargets[0].postId, 'p1')
  assert.equal(capturedTargets[0].commentId, 'c_99', '点击评论被点赞通知必须传递 commentId 以定位到该评论')

  // 点击收藏通知 -> 直接跳转帖子详情
  page.chakan({
    currentTarget: {
      dataset: {
        id: 'dz_fav',
        type: 'shoucang',
        postId: 'p2',
        postType: 'ss',
        schoolId: 'tjarts'
      }
    }
  })
  assert.equal(capturedTargets.length, 2)
  assert.equal(capturedTargets[1].postId, 'p2')
  assert.equal(capturedTargets[1].commentId, undefined)
})

test('xiaoxi.wxml renders Xiaohongshu-style violation bar card without feng avatar', () => {
  const xiaoxiWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml'), 'utf8')
  // 1. 确认已废除生硬的 /images/icon/feng.png
  assert.ok(!xiaoxiWxml.includes('/images/icon/feng.png'), 'Must not render /images/icon/feng.png icon')
  // 2. 确认拥有小红书同款横条卡片类名
  assert.ok(xiaoxiWxml.includes('post-violation-card'), 'Must contain post-violation-card class')
  assert.ok(xiaoxiWxml.includes('violation-header'), 'Must contain violation-header')
  assert.ok(xiaoxiWxml.includes('violation-title'), 'Must contain violation-title')
  assert.ok(xiaoxiWxml.includes('帖子已隐藏'), 'Must display 帖子已隐藏')
  assert.ok(xiaoxiWxml.includes('card-notice'), 'Must include non-violation notice card style')
  assert.ok(xiaoxiWxml.includes('violation-time'), 'Must display violation-time')
  assert.ok(xiaoxiWxml.includes('笔记内容：'), 'Must contain 笔记内容 label')
  assert.ok(xiaoxiWxml.includes('处理原因：'), 'Must contain 处理原因 label')
})

test('xiaoxi page loadMessages automatically enriches violation notifications with concrete note content', () => {
  const app = {
    userInfo: {
      message: [
        {
          id: 'v1',
          type: 'post_moderation',
          postId: 'post_999',
          moderationReason: '存在违规引流内容',
          schoolId: 'tjarts',
          time: 1700000000000
          // ywnr 原本为空
        }
      ],
      dzmessage: [],
      wenzhang: [
        {
          id: 'post_999',
          nr: '出二手九成新美术画板，低价转让！',
          tp: ['https://example.com/art.png']
        }
      ]
    }
  }

  const { page } = createXiaoxiPage(app)
  page.setData({ activeTab: 'system' })
  page.loadMessages()

  assert.equal(page.data.message.length, 1)
  const systemMsg = page.data.message[0]
  assert.equal(systemMsg.id, 'v1')
  // 必须自动补齐笔记的具体正文内容
  assert.equal(systemMsg.ywnr, '出二手九成新美术画板，低价转让！')
  assert.equal(systemMsg.nr, '出二手九成新美术画板，低价转让！')
})

test('consolidated system notification types stay slim (9 active types) and host_grant/post_network_retry open cleanly', () => {
  assert.deepEqual(
    Array.from(messageService.SYSTEM_TYPES).sort(),
    ['announcement', 'comment_moderation', 'host_assessment', 'host_grant', 'jubao', 'post_audit_fail', 'post_moderation', 'post_network_retry', 'user_restriction']
  )

  const loginSource = fs.readFileSync(path.join(__dirname, '../cloudfunctions/login/index.js'), 'utf8')
  assert.ok(loginSource.includes("'comment_moderation'"), 'login markMessageRead 必须识别 comment_moderation')
  assert.ok(loginSource.includes("'post_network_retry'"), 'login markMessageRead 必须识别 post_network_retry')
  assert.ok(!loginSource.includes("'jubaoplus'") && !loginSource.includes("'appeal_result'"), 'login markMessageRead 应清理已退役类型')

  const { page, navigations, modals } = createXiaoxiPage({ userInfo: { message: [], dzmessage: [] } })
  page.data.message = [
    { id: 'hg1', type: 'host_grant', name: '小主持人任命通知', plnr: '您已成为本校小主持人' },
    { id: 'nr1', type: 'post_network_retry', isorder: true }
  ]
  page.chakan({ currentTarget: { dataset: { id: 'hg1', type: 'host_grant', schoolId: 'A' } } })
  assert.equal(modals.length, 1)
  assert.equal(modals[0].title, '小主持人任命通知')
  assert.equal(modals[0].content, '您已成为本校小主持人')

  page.chakan({ currentTarget: { dataset: { id: 'nr1', type: 'post_network_retry', isorder: true } } })
  assert.equal(navigations[0], '/package-post/pages/post/post?neworder=true')
})

