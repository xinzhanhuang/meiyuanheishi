const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

global.getApp = () => ({
  getCurrentSchoolId: () => 'tianmei',
  userInfo: { userId: 'u_test', homeSchoolId: 'tianmei' }
})
global.wx = {
  getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
  getWindowInfo: () => ({ screenHeight: 800, windowHeight: 800 }),
  onKeyboardHeightChange: () => {},
  showToast: () => {},
  cloud: {
    callFunction: () => Promise.resolve({ result: { success: true } })
  }
}

const messageService = require('../miniprogram/services/message-service')
const plate2Lifecycle = require('../miniprogram/utils/plate2-lifecycle')

test('1. messageService no longer treats retired comment_audit_fail as active system notice', () => {
  assert.equal(messageService.SYSTEM_TYPES.has('comment_audit_fail'), false, 'retired comment_audit_fail should be removed from SYSTEM_TYPES')
  assert.equal(messageService.SYSTEM_TYPES.has('comment_moderation'), true, 'active comment_moderation must remain in SYSTEM_TYPES')
})

test('2. plate2Lifecycle onLoad restores draftText to input and focuses cursor', () => {
  let setDataPayload = null
  let toastTitle = ''
  
  // 模拟 Page 上下文
  const setDataHistory = []
  const pageContext = {
    data: {
      alldibutitle: ['发帖前先搜索...'],
      schoolId: 'tianmei'
    },
    setData(data) {
      setDataHistory.push(data)
    },
    loadIdentityState() {},
    syncIdentitiesQuietly() {},
    setChatListHeight() {},
    jiazai() {}
  }

  // 注入全局 wx 与 app
  global.getApp = () => ({
    getCurrentSchoolId: () => 'tianmei',
    userInfo: { userId: 'u_test', homeSchoolId: 'tianmei' }
  })
  Object.assign(global.wx, {
    getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
    showToast: (opts) => { toastTitle = opts && opts.title }
  })

  const options = {
    postId: 'post_100',
    schoolId: 'tianmei',
    draftText: encodeURIComponent('我的原始修改草稿')
  }

  plate2Lifecycle.onLoad.call(pageContext, options)

  const draftSetData = setDataHistory.find(d => d.wbnr === '我的原始修改草稿')
  assert.ok(draftSetData, 'setData should be called to restore draft')
  assert.equal(draftSetData.wbnr, '我的原始修改草稿')
  assert.equal(draftSetData.focus, true)
  assert.equal(draftSetData.input, '修改草稿后发送...')
})

test('3. plate2.js fasong uses lightweight showToast instead of blocking publish modal', () => {
  const plate2Source = [
    '../miniprogram/pages/plate2/plate2.js',
    '../miniprogram/utils/plate2-comment-send.js',
    '../miniprogram/utils/plate2-comment-manage.js'
  ].map(rel => fs.readFileSync(path.join(__dirname, rel), 'utf8')).join('\n')
  assert.ok(!plate2Source.includes("content: '内容已发布'"), 'Blocking modal "内容已发布" should be removed')
  assert.ok(plate2Source.includes("title: isReply ? '回复成功' : '评论成功'"), 'Must show lightweight success toast')
  assert.ok(plate2Source.includes('_handleOptimisticCommentFailure'), 'Must handle async failure')
  assert.ok(plate2Source.includes('_handleOptimisticCommentSuccess'), 'Must handle async success')
  assert.ok(!plate2Source.includes("type: 'comment_audit_fail'"), 'Dead comment_audit_fail notice construction should be removed')
})

test('4. Retired comment_audit_fail dead branches are removed from message pages and comment_moderation card renders cleanly', () => {
  const indexSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.js'), 'utf8')
  const xiaoxiSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')
  const xiaoxiWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml'), 'utf8')

  assert.ok(!indexSource.includes("type === 'comment_audit_fail'"))
  assert.ok(!xiaoxiSource.includes("type === 'comment_audit_fail'"))
  assert.ok(!xiaoxiWxml.includes("item0.type==='comment_audit_fail'"), 'Dead comment_audit_fail WXML branch should be removed')
  assert.ok(xiaoxiWxml.includes("item0.type==='comment_moderation'"), 'Active comment_moderation branch must exist')
  assert.ok(xiaoxiWxml.includes('item0.draftText || item0.plnr || item0.content'), 'Must show comment/draft text')
  assert.ok(xiaoxiWxml.includes("item0.postTitle || item0.ywnr || '原帖内容'"), 'Must show post title')
})

test('5. Entering a post automatically marks all notifications for that post as read', () => {
  const user = {
    message: [
      { id: 'm1', postId: 'post_100', type: 'comment_moderation', read: false },
      { id: 'm2', ssid: 'post_100', type: 'post_moderation', read: false },
      { id: 'm3', postId: 'post_200', type: 'pinglun', read: false }
    ],
    dzmessage: [
      { id: 'dz1', postId: 'post_100', type: 'dianzan', read: false },
      { id: 'dz2', postId: 'post_200', type: 'dianzan', read: false }
    ]
  }

  const changed = messageService.markPostMessagesLocallyRead(user, 'post_100')
  assert.equal(changed, true, 'Must report that messages were marked read')
  assert.equal(user.message[0].read, true, 'comment_moderation for post_100 must be read')
  assert.equal(user.message[1].read, true, 'post_moderation for post_100 must be read')
  assert.equal(user.message[2].read, false, 'post_200 message must remain unread')
  assert.equal(user.dzmessage[0].read, true, 'dianzan for post_100 must be read')
  assert.equal(user.dzmessage[1].read, false, 'dianzan for post_200 must remain unread')

  // 验证 plate2-lifecycle 和 audit-detail 都包含 markPostMessagesLocallyRead
  const lifecycleSource = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-lifecycle.js'), 'utf8')
  const auditDetailSource = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/audit-detail/audit-detail.js'), 'utf8')
  assert.ok(lifecycleSource.includes('markPostMessagesLocallyRead'), 'plate2-lifecycle must invoke markPostMessagesLocallyRead')
  assert.ok(auditDetailSource.includes('markPostMessagesLocallyRead'), 'audit-detail must invoke markPostMessagesLocallyRead')
})


