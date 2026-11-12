const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ADMIN_ACTION_FILES = ['index', 'base', 'shared', 'host', 'moderation', 'user', 'ops']
function readAdminAction(dir) {
  return ADMIN_ACTION_FILES.map(name => fs.readFileSync(path.join(dir, name + '.js'), 'utf8')).join('\n')
}


const root = path.join(__dirname, '..')

test('pin management displays quota rules and restricts history list to HQ view only', () => {
  const wxml = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
  const js = [
    'miniprogram/package-admin/pages/admin-governance/admin-governance.js',
    'miniprogram/package-admin/pages/admin-governance/governance-moderation.js'
  ].map(rel => fs.readFileSync(path.join(root, rel), 'utf8')).join('\n')
  const wxss = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8')
  const cfIndex = readAdminAction(path.join(root, 'cloudfunctions/adminAction'))

  // 1. WXML 包含置顶权限与额度卡片
  assert.ok(wxml.includes('pin-quota-card'))
  assert.ok(wxml.includes('置顶权限与本周额度'))
  assert.ok(wxml.includes('大主持 · 每周2次'))
  assert.ok(wxml.includes('小主持 · 每周1次'))
  assert.ok(wxml.includes('quota-remaining-pill'))

  // 2. 历史置顶记录仅限总部视角渲染，主持人不展示
  assert.match(wxml, /class="pin-history-section" wx:if="\{\{isHq\}\}"/)

  // 3. WXSS 样式定义完整
  assert.ok(wxss.includes('.pin-quota-card'))
  assert.ok(wxss.includes('.quota-role-pill'))
  assert.ok(wxss.includes('.quota-remaining-pill'))

  // 4. JS 维护 pinQuota 状态
  assert.ok(js.includes('pinQuota: null'))
  assert.ok(js.includes('pinQuota = {'))
  assert.ok(js.includes('pinHistory: history'))
  assert.ok(js.includes('pinQuota'))

  // 5. 云函数 listHostPinHistory 返回 weeklyLimit, weeklyUsed, weeklyRemaining
  assert.ok(cfIndex.includes('weeklyLimit: limit, weeklyUsed: used, weeklyRemaining: remaining'))
})
