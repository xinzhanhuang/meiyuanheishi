const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

test('governance tab contents are cleanly gated under !loading to avoid showing stale data while loading', () => {
  const wxml = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')

  // 1. 存在 loading-state 指示器
  assert.ok(wxml.includes('<admin-loading wx:if="{{loading}}"'))

  // 2. tab 业务内容区被 tab-content-container 且 wx:if="{{!loading}}" 保护
  assert.match(wxml, /class="tab-content-container"\s+wx:if="\{\{!loading\}\}"/)

  // 3. 原有的性能测试断言保持成立（tab-pane 本身不写 !loading && currentTab）
  assert.strictEqual(wxml.includes('!loading && currentTab'), false)
})

test('治理页历史 HQ 样式已清理，活跃治理样式保留', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8')
  for (const dead of ['.hq-pin-school-card', '.ban-req-card', '.admin-school-card', '.school-modal-dialog', '.log-item']) {
    assert.equal(wxss.includes(dead), false, `${dead} 应已随旧 UI 删除`)
  }
  assert.ok(wxss.includes('.appeal-card-v2') || wxss.includes('.appeal-card'), '申诉卡片活跃样式应保留')
  assert.ok(wxss.includes('.btn-cancel-pin'), '小主持置顶样式应保留')
})
