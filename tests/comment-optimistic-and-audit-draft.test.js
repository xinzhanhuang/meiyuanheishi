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

test('1. messageService categorizes comment_audit_fail as system notice and preserves draft payload', () => {
  const messages = [
    {
      id: 'audit_fail_1',
      type: 'comment_audit_fail',
      time: 1700000000000,
      read: false,
      schoolId: 'tianmei',
      postId: 'post_100',
      postTitle: '关于校园二手书',
      content: '包含敏感词的原评论内容',
      draftText: '包含敏感词的原评论内容',
      reason: '含有违法违规或敏感内容'
    }
  ]

  const categorized = messageService.categorizeMessages(messages, [])
  assert.equal(categorized.system.length, 1, 'comment_audit_fail must be classified into system notifications')
  assert.equal(categorized.system[0].draftText, '包含敏感词的原评论内容')
  assert.equal(categorized.system[0].postId, 'post_100')
  assert.equal(categorized.system[0].reason, '含有违法违规或敏感内容')
  assert.equal(categorized.unreadCounts.system, 1)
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

test('3. plate2.js fasong triggers modal "已发布，审核中" immediately and invokes allowup on confirm', () => {
  const plate2Source = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.js'), 'utf8')
  assert.ok(plate2Source.includes('content: \'已发布，审核中\''), 'Must show modal "已发布，审核中"')
  assert.ok(plate2Source.includes('that.allowup()'), 'Must call allowup on modal confirm')
  assert.ok(plate2Source.includes('_handleOptimisticCommentFailure'), 'Must handle async failure')
  assert.ok(plate2Source.includes('_handleOptimisticCommentSuccess'), 'Must handle async success')
  assert.ok(plate2Source.includes('type: \'comment_audit_fail\''), 'Must generate comment_audit_fail notice on failure')
})

test('4. message navigation routes comment_audit_fail to plate2 directly without redundant modal', () => {
  const indexSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.js'), 'utf8')
  const xiaoxiSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')
  const xiaoxiWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml'), 'utf8')

  assert.ok(indexSource.includes("type === 'comment_audit_fail'"))
  assert.ok(indexSource.includes('draftText=${encodeURIComponent(draftText)}'))
  // 确认已无冗余 modal 弹窗
  assert.ok(!indexSource.includes("content: `原因：${reason}\\n是否立即打开帖子编辑草稿？`"), 'index.js should not show confirmation modal')

  assert.ok(xiaoxiSource.includes("type === 'comment_audit_fail'"))
  assert.ok(xiaoxiSource.includes('draftText=${encodeURIComponent(draftText)}'))
  assert.ok(!xiaoxiSource.includes("content: `原因：${reason}\\n是否立即打开帖子编辑草稿？`"), 'xiaoxi.js should not show confirmation modal')

  // 验证 WXML 正确渲染极简通栏卡片、违规提示、草稿文本及原帖信息（无需头像/大铃铛硬占位）
  assert.ok(xiaoxiWxml.includes("item0.type==='comment_audit_fail'"), 'Must have comment_audit_fail branches')
  assert.ok(xiaoxiWxml.includes('item0.draftText || item0.plnr || item0.content'), 'Must show draft text')
  assert.ok(xiaoxiWxml.includes('item0.postTitle || item0.ywnr || \'原帖内容\''), 'Must show post title')
})

test('5. Entering a post automatically marks all notifications for that post as read', () => {
  const user = {
    message: [
      { id: 'm1', postId: 'post_100', type: 'comment_audit_fail', read: false },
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
  assert.equal(user.message[0].read, true, 'comment_audit_fail for post_100 must be read')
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


