const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

test('governance secondary nav adheres to top:0 in host view and top:88rpx only under HQ', () => {
  const wxml = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8')

  // 1. WXML 必须根据 isHq 动态配置 has-primary-scope 类
  assert.match(wxml, /class="nav-tabs-scroll secondary-nav-scroll \{\{isHq \? 'has-primary-scope' : ''\}\}"/)

  // 2. WXSS 中 .secondary-nav-scroll 默认顶端吸顶 top: 0
  assert.ok(wxss.includes('.secondary-nav-scroll {'))
  assert.ok(wxss.includes('position: sticky;\n  top: 0;'))

  // 3. 仅在 .has-primary-scope 时吸顶在 top: 88rpx
  assert.ok(wxss.includes('.secondary-nav-scroll.has-primary-scope {\n  top: 88rpx;\n}'))
})
