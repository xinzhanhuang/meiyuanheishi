const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('旧独立审核列表页已移除，帖子治理入口收敛到管理中心', () => {
  const root = path.resolve(__dirname, '..')
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'miniprogram/app.json'), 'utf8'))
  assert.equal(manifest.subpackages.some(item => item.pages.some(page => page.includes('audit-list'))), false)
  assert.equal(fs.existsSync(path.join(root, 'miniprogram/package-admin/pages/audit-list')), false)
  const governance = fs.readFileSync(path.join(root, 'miniprogram/package-admin/pages/admin-governance/governance-moderation.js'), 'utf8')
  assert.match(governance, /adminService\.listHostPosts/)
})
