const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

test('assessment rules modal layout and styles are robustly defined', () => {
  const wxml = fs.readFileSync(path.join(root, 'miniprogram/components/admin-assessment-rules/admin-assessment-rules.wxml'), 'utf8')
  const pageWxml = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8')
  const commonWxss = fs.readFileSync(path.join(root, 'miniprogram/styles/common.wxss'), 'utf8')

  assert.ok(pageWxml.includes('<admin-assessment-rules'), '页面应使用考核细则组件')

  // 1. WXML 结构具备完整的半屏抽屉与考核细则规范类
  assert.ok(wxml.includes('校园主持人月度考核细则'))
  assert.ok(wxml.includes('ui-sheet-mask'))
  assert.ok(wxml.includes('rules-sheet-dialog'))
  assert.ok(wxml.includes('ui-sheet-handle'))
  assert.ok(wxml.includes('ui-sheet-header'))
  assert.strictEqual(wxml.includes('ui-sheet-close'), false, '抽屉已统一移除右上角关闭按钮')
  assert.ok(wxml.includes('ui-sheet-footer'))
  assert.ok(wxml.includes('ui-sheet-btn-confirm'))
  assert.ok(wxml.includes('rule-section-item'))
  assert.ok(wxml.includes('rule-title-row'))
  assert.ok(wxml.includes('rule-num-badge'))
  assert.ok(wxml.includes('rule-item-title'))
  assert.ok(wxml.includes('rule-item-desc'))
  assert.ok(wxml.includes('rule-detail-card'))
  assert.ok(wxml.includes('rule-sub-row'))
  assert.ok(wxml.includes('rule-point-list'))

  // 2. common.wxss 支持 .ui-sheet-mask 具有 fixed 遮罩和微信原生色值
  assert.ok(commonWxss.includes('.ui-sheet-mask'))
  assert.ok(commonWxss.includes('--weui-OVERLAY'))
  assert.ok(commonWxss.includes('border-top-left-radius: 36rpx'))

  // 3. admin-governance.wxss 包含规范且正确的纵向排版声明，杜绝横向挤压
  assert.ok(wxss.includes('.rules-sheet-dialog'))
  assert.ok(wxss.includes('display: flex;\n  flex-direction: column;\n  margin-bottom: 28rpx;'))
  assert.ok(wxss.includes('.rule-title-row'))
  assert.ok(wxss.includes('.rule-num-badge'))
  assert.ok(wxss.includes('.rule-item-title'))
  assert.ok(wxss.includes('.rule-item-desc'))
  assert.ok(wxss.includes('.rule-detail-card'))
  assert.ok(wxss.includes('.rule-sub-row'))
  assert.ok(wxss.includes('.rule-point-list'))
  // 4. 隐藏多余双滚动条 + 按钮文字 100% 垂直居中
  assert.ok(wxml.includes('show-scrollbar="{{false}}"'))
  assert.ok(commonWxss.includes('.ui-sheet-body::-webkit-scrollbar'))
  assert.ok(commonWxss.includes('align-items: center;\n  justify-content: center;'))
  assert.ok(wxss.includes('.rules-dialog-body::-webkit-scrollbar'))
})
