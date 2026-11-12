const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')

test('1. messageService and index.js recognize comment_moderation as system notice', () => {
  const messageService = require('../miniprogram/services/message-service')
  const indexSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.js'), 'utf8')
  const xiaoxiSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')
  const xiaoxiWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml'), 'utf8')

  const msg = {
    id: 'test_cmod_1',
    type: 'comment_moderation',
    commentId: 'c_100',
    postId: 'p_200',
    schoolId: 'tianmei',
    reason: '含有违规引流内容',
    content: '这是被下架的评论原文'
  }

  // 验证 messageService 把它作为系统消息接受
  assert.ok(messageService.SYSTEM_TYPES.has('comment_moderation'))
  assert.equal(messageService.filterMessages([msg]).length, 1)

  // 验证 index.js 与 xiaoxi.js 包含 comment_moderation 的跳转与渲染
  assert.ok(indexSource.includes("'comment_moderation'"))
  assert.ok(indexSource.includes('targetType'))
  assert.ok(xiaoxiSource.includes("type === 'comment_moderation'"))
  assert.ok(xiaoxiWxml.includes("item0.type==='comment_moderation'"))
})

test('2. audit-detail handles targetType comment and submits comment appeal', () => {
  const auditDetailSource = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/audit-detail/audit-detail.js'), 'utf8')
  const auditDetailWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/audit-detail/audit-detail.wxml'), 'utf8')
  const adminServiceSource = fs.readFileSync(path.join(__dirname, '../miniprogram/services/admin-service.js'), 'utf8')

  assert.ok(auditDetailSource.includes('targetType'))
  assert.ok(auditDetailSource.includes('createCommentAppeal'))
  assert.ok(auditDetailWxml.includes('targetType === \'comment\''))
  assert.ok(adminServiceSource.includes('createCommentAppeal'))
})

test('3. cloudfunctions adminAction supports createAppeal and processAppeal for comments', () => {
  const adminActionDir = path.join(__dirname, '../cloudfunctions/adminAction')
  const adminActionSource = fs.readdirSync(adminActionDir).filter(name => name.endsWith('.js')).sort()
    .map(name => fs.readFileSync(path.join(adminActionDir, name), 'utf8')).join('\n')

  assert.ok(adminActionSource.includes('notifyCommentAuthorModerated'), 'Must define notifyCommentAuthorModerated')
  assert.ok(adminActionSource.includes('notifyUserCommentAppealResult'), 'Must define notifyUserCommentAppealResult')
  assert.ok(adminActionSource.includes('commentId'), 'Must handle commentId in appeals')
  assert.ok(adminActionSource.includes("type: 'comment_moderation'"), 'Must dispatch comment_moderation notification')
})
