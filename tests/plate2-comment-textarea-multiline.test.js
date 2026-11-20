const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('【评论多行输入对齐朵朵】1. 静态结构检查：使用自适应 textarea，右下角为换行，左侧马甲与右侧发送吸底对齐', () => {
  const wxmlPath = path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.wxml')
  const wxmlContent = fs.readFileSync(wxmlPath, 'utf8')

  // 1.1 必须是 textarea，具有 auto-height, show-confirm-bar=false, disable-default-padding
  assert.ok(wxmlContent.includes('<textarea class="comment-real-input"'), '评论输入框必须升级为 <textarea>')
  assert.ok(wxmlContent.includes('auto-height="{{true}}"'), '必须具备 auto-height 属性')
  assert.ok(wxmlContent.includes('show-confirm-bar="{{false}}"'), '必须隐藏 iOS 完成条')
  assert.ok(wxmlContent.includes('disable-default-padding="{{true}}"'), '必须去除默认额外内边距')
  assert.ok(!wxmlContent.includes('confirm-type="send"'), '必须移除 confirm-type="send"，使键盘右下角恢复为回车换行')

  // 1.2 检查样式
  const wxssPath = path.resolve(__dirname, '../miniprogram/styles/common.wxss')
  const wxssContent = fs.readFileSync(wxssPath, 'utf8')
  assert.ok(wxssContent.includes('align-items: flex-end !important;'), '主输入行必须底部吸底对齐，保证马甲头像和发送按钮底边平齐')
  assert.ok(wxssContent.includes('max-height: 168rpx !important;'), '自适应撑高必须最大限制为 4 行 (168rpx)')
  assert.ok(wxssContent.includes('width: 0 !important;'), 'textarea 必须设置 width: 0 强行覆盖微信原生 300px 宽度限制')
  assert.ok(wxssContent.includes('min-width: 0 !important;'), '输入卡片必须具备 min-width: 0 杜绝撑破')
  assert.ok(wxmlContent.includes('class="send-container'), '发送按钮容器必须使用 1:1 朵朵常驻 send-container 结构')

  // 1.3 检查评论正文换行样式
  const plate2Wxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.wxss'), 'utf8')
  assert.ok(plate2Wxss.includes('white-space: pre-line;'), '评论正文与二级回复必须支持 pre-line 换行排版')
})

test('【评论多行输入对齐朵朵】2. 动态逻辑测试：多行输入、行数变化与收起复位', () => {
  global.getApp = () => ({
    userInfo: { userId: 'u1' }
  })
  global.wx = {
    getStorageSync: () => 0,
    setStorageSync: () => {},
    hideKeyboard: () => {}
  }

  let capturedPlate2 = null
  const originalPage = global.Page
  global.Page = (cfg) => { capturedPlate2 = cfg }
  delete require.cache[require.resolve('../miniprogram/pages/plate2/plate2.js')]
  require('../miniprogram/pages/plate2/plate2.js')
  global.Page = originalPage

  const page = {
    ...capturedPlate2,
    data: {
      ...capturedPlate2.data,
      wbnr: '',
      focus: false,
      keyboardHeight: 0,
      showKeyboardMask: false,
      input: '留下你的评论吧'
    },
    setData(updates, cb) {
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    }
  }

  // 2.1 模拟换行输入
  const multilineText = '第一行内容\n第二行内容\n第三行内容'
  page.wbnr({ detail: { value: multilineText, cursor: multilineText.length } })
  assert.equal(page.data.wbnr, multilineText, '多行换行文本必须完整记录在 wbnr 中')

  // 2.2 模拟行数监听（对齐朵朵最多撑高4行）
  page.onCommentLineChange({ detail: { lineCount: 3 } })
  assert.equal(page._commentInputLineCount, 3, '正确捕获为 3 行')

  page.onCommentLineChange({ detail: { lineCount: 8 } })
  assert.equal(page._commentInputLineCount, 4, '行数超过 4 行时必须被 Math.min 限制在最大 4 行')

  // 2.3 模拟真机失焦 (onCommentInputBlur)，对齐朵朵：只更新 focus 为 false，绝不关闭展开态与遮罩！
  page.data.isInputExpanded = true
  page.data.showKeyboardMask = true
  page.onCommentInputBlur({ detail: { cursor: 5 } })
  assert.equal(page.data.focus, false, 'focus 正确变为 false')
  assert.equal(page.data.isInputExpanded, true, '失焦时绝对不能关闭 isInputExpanded，杜绝反复开闭死循环！')
  assert.equal(page.data.showKeyboardMask, true, '失焦时遮罩保持打开')

  // 2.4 模拟用户显式点击遮罩收起键盘，行数与展开态正确复位
  page.hideKeyboard()
  assert.equal(page._commentInputLineCount, 1, '收起键盘后行数必须复位为 1')
  assert.equal(page.data.isInputExpanded, false, '点击遮罩后 isInputExpanded 必须关闭')
  assert.equal(page.data.showKeyboardMask, false, '点击遮罩后遮罩关闭')
})
