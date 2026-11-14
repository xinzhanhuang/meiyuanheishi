const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

function readAdminAction(dir) {
  return fs.readdirSync(dir).filter(name => name.endsWith('.js')).sort()
    .map(name => fs.readFileSync(path.join(dir, name), 'utf8')).join('\n')
}

const root = path.join(__dirname, '..')

test('pin management reuses school home and backend quota/history', () => {
  const homeWxml = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  const homeJs = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-school-home/admin-school-home.js'), 'utf8')
  const governanceWxml = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
  const cfIndex = readAdminAction(path.join(root, 'cloudfunctions/adminAction'))

  // 1. 院校首页承载置顶卡片、额度和历史
  assert.ok(homeWxml.includes('sh-pin-section'), '院校首页应包含置顶区')
  assert.ok(homeWxml.includes('本周剩余'), '应展示主持额度')
  assert.ok(homeWxml.includes('sh-history-sheet') && homeWxml.includes('pinHistory'), '应提供历史置顶弹窗')
  assert.ok(homeWxml.includes('class="sh-ann-history" wx:if="{{roleInfo.isHq}}"'), '历史置顶仅总部可查看')
  assert.ok(homeJs.includes('listHostPinHistory') && homeJs.includes('cancelHostPin'), '院校首页应加载/取消置顶')

  // 2. 治理页不再重复渲染置顶组件
  assert.equal(governanceWxml.includes('<admin-pin-panel'), false, '治理页不再使用重复置顶面板')

  // 3. 云函数 listHostPinHistory 返回额度
  assert.ok(cfIndex.includes('weeklyLimit: limit, weeklyUsed: used, weeklyRemaining: remaining'))
})
