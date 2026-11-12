const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('1. 评论输入框防竞态回流与清空保护验证', () => {
  const commentsJsPath = path.join(__dirname, '../miniprogram/utils/plate2-comments.js')
  const commentsJs = fs.readFileSync(commentsJsPath, 'utf8')

  assert.ok(commentsJs.includes('this._fasongSubmitting || this._isClearingWbnr'), 'wbnr 事件必须拦截发送中与清空保护期内的延迟输入')
  assert.ok(commentsJs.includes("return ''"), '拦截竞态回流时必须返回空字符串强制 Native Input 维持清空')
  assert.ok(commentsJs.includes('this._lastSentText'), '必须校验刚发送文本防 Native 输入法残余流')

  const plate2Js = [
    '../miniprogram/pages/plate2/plate2.js',
    '../miniprogram/utils/plate2-comment-send.js',
    '../miniprogram/utils/plate2-comment-manage.js',
    '../miniprogram/utils/plate2-comment-recovery.js'
  ].map(rel => fs.readFileSync(path.join(__dirname, rel), 'utf8')).join('\n')

  assert.ok(plate2Js.includes('this._isClearingWbnr = true'), 'fasong 发送时必须同步立即可靠设置清空锁')
  assert.ok(plate2Js.includes('this._lastSentText = text'), 'fasong 发送时必须记录已发送文本')
  assert.ok(plate2Js.includes('this.setData({\n        wbnr: "",\n        currentCursor: 0'), 'fasong 触发第一时间必须独立优先清空输入框')
})

test('2. 发帖草稿继承 requestId 与 task.then 防空容错验证', () => {
  const postJs = [
    '../miniprogram/package-post/pages/post/post.js',
    '../miniprogram/utils/post-submit-flow.js',
    '../miniprogram/utils/post-image-flow.js'
  ].map(rel => fs.readFileSync(path.join(__dirname, rel), 'utf8')).join('\n')

  // 验证草稿保存与恢复继承 requestId
  assert.ok(postJs.includes('postService.saveDraft(\'post\', { mode: pageData.mode, form, pageData, requestId })'), '保存草稿时必须持久化 requestId')
  assert.ok(postJs.includes('this._publishRequestId = draft.requestId'), '从草稿恢复发帖时必须继承 requestId 保持幂等凭据')

  // 验证 task.then 对 app.userInfo 的安全判空，彻底杜绝 TypeError 误入 catch
  assert.ok(postJs.includes('if (result && result.record && app && app.userInfo)'), '发帖成功回调必须安全校验 app 及 app.userInfo')
  assert.ok(postJs.includes('Array.isArray(app.userInfo.wenzhang)'), '必须安全检查 wenzhang 数组结构')

  // 验证精准区分审核失败与网络异常
  assert.ok(postJs.includes('isReviewFailed = err && (err.code === \'TEXT_REVIEW_FAILED\' || err.code === \'IMAGE_REVIEW_FAILED\')'), '必须基于审核错误码精准判断审核失败')
  assert.ok(postJs.includes('isReviewFailed: Boolean(isReviewFailed)'), 'failNotice 必须携带精准审核失败标识')
})

test('3. 云端 publishPost 幂等查重与 60 秒二级内容指纹防重验证', () => {
  const cloudJsPath = path.join(__dirname, '../cloudfunctions/publishPost/index.js')
  const cloudJs = fs.readFileSync(cloudJsPath, 'utf8')

  assert.ok(cloudJs.includes('where({ authorId: businessAuthorId, requestId })'), '云函数必须按 authorId 与 requestId 查重')
  assert.ok(cloudJs.includes('windowStart = now - 60 * 1000'), '必须设置 60 秒时间窗口')
  assert.ok(cloudJs.includes('cText === incomingText && cImgs === incomingImgs && cOrderTitle === incomingOrderTitle'), '必须具备内容指纹比对机制')
  assert.ok(cloudJs.includes('duplicate: true'), '命中查重时必须返回已有 postId 且 duplicate 标识为 true，杜绝重复新增')
})
