const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

test('governance tab contents are cleanly gated under !loading to avoid showing stale data while loading', () => {
  const wxml = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')

  // 1. 存在 loading-state 指示器
  assert.ok(wxml.includes('class="loading-state" wx:if="{{loading}}"'))

  // 2. tab 业务内容区被 tab-content-container 且 wx:if="{{!loading}}" 保护
  assert.match(wxml, /class="tab-content-container"\s+wx:if="\{\{!loading\}\}"/)

  // 3. 原有的性能测试断言保持成立（tab-pane 本身不写 !loading && currentTab）
  assert.strictEqual(wxml.includes('!loading && currentTab'), false)
})
