const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = p => fs.readFileSync(path.join(root, p), 'utf8')

test('按钮统一规范：五档尺寸 token 与公共类', () => {
  const tokens = read('miniprogram/styles/tokens.wxss')
  for (const token of ['--ui-btn-height-xs: 44rpx', '--ui-btn-height-sm: 56rpx', '--ui-btn-height-card: 64rpx', '--ui-btn-height-md: 80rpx', '--ui-btn-height-lg: 88rpx']) {
    assert.ok(tokens.includes(token), `缺少 ${token}`)
  }
  const common = read('miniprogram/styles/common.wxss')
  for (const cls of ['.ui-btn-xs', '.ui-btn-sm', '.ui-btn-md', '.ui-btn-lg']) {
    assert.ok(common.includes(cls), `缺少 ${cls}`)
  }
  assert.ok(/\.ui-btn-xs[\s\S]*?height: var\(--ui-btn-height-xs/.test(common), 'XS 应使用 token')
  assert.ok(/\.ui-btn-md[\s\S]*?height: var\(--ui-btn-height-card/.test(common), 'M 应使用卡片 token')
  assert.ok(/\.ui-btn-xs,[\s\S]*?justify-content: center/.test(common), '尺寸类应统一 flex 居中')
})

test('按钮统一规范：弹窗底部 80rpx 且文字居中', () => {
  const common = read('miniprogram/styles/common.wxss')
  assert.ok(/\.ui-sheet-btn-confirm[\s\S]*?height: var\(--ui-btn-height-md, 80rpx\)/.test(common), '弹窗主按钮应为 80rpx')
  assert.ok(/\.ui-sheet-btn-cancel[\s\S]*?height: var\(--ui-btn-height-md, 80rpx\)/.test(common), '弹窗取消按钮应为 80rpx')
  assert.ok(/\.ui-sheet-btn-confirm[\s\S]*?justify-content: center/.test(common), '弹窗主按钮应居中')
  assert.ok(/\.ui-sheet-btn-cancel[\s\S]*?justify-content: center/.test(common), '弹窗取消按钮应居中')
})

test('按钮统一规范：已写入 UI 文档并标注执行记录', () => {
  const guide = read('docs/UI_STYLE_GUIDE.md')
  assert.ok(guide.includes('统一尺寸（2026-11 审计定稿）'))
  assert.ok(guide.includes('居中与盒模型（强制）'))
  assert.ok(guide.includes('位置与边距'))
  const audit = read('docs/BUTTON_STYLE_AUDIT.md')
  assert.ok(audit.includes('执行记录（2026-11-14）'))
  assert.ok(audit.includes('P0 + P1'))
})
