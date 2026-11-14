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

test('管理端 P2 页面按钮统一到 XS / S / M', () => {
  const workbench = read('miniprogram/package-admin/pages/admin-workbench/admin-workbench.wxss')
  assert.ok(/\.wb-retry[^}]*height: 64rpx/.test(workbench) && /\.wb-retry[^}]*font-size: 26rpx/.test(workbench), '工作台重试应为 M 64/26')
  assert.ok(/\.wb-more[^}]*height: 56rpx/.test(workbench) && /\.wb-more[^}]*border-radius: 12rpx/.test(workbench), '加载更多应为 S 56/12')
  const schools = read('miniprogram/package-admin/pages/admin-schools/admin-schools.wxss')
  assert.ok(/\.sc-create[^}]*height: 56rpx/.test(schools) && /\.sc-btn[^}]*height: 56rpx/.test(schools), '校区按钮应为 S 56')
  assert.ok(/\.sc-btn[^}]*justify-content: center/.test(schools), '校区按钮文字应居中')
  const operation = read('miniprogram/package-admin/pages/admin-operation/admin-operation.wxss')
  assert.ok(/\.op-action[^}]*height: 44rpx/.test(operation), '申请卡按钮应为 XS 44')
  assert.ok(/\.op-primary[\s\S]*?height: 56rpx/.test(operation), '运营页主按钮应为 S 56')
  assert.ok(/\.op-primary[\s\S]*?justify-content: center/.test(operation), '运营页按钮文字应居中')
  const home = read('miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxss')
  assert.ok(/\.sh-ann-create[^}]*height: var\(--ui-btn-height-xs, 44rpx\)/.test(home), '院校首页标题旁应为 XS')
  const audit = read('miniprogram/package-admin/pages/admin-audit/admin-audit.wxss')
  assert.ok(/\.au-retry[^}]*height: 64rpx/.test(audit) && /\.au-retry[^}]*font-size: 26rpx/.test(audit), '审计重试应为 M 64/26')
})

test('校区管理新建/编辑/暂停按钮文字居中且尺寸统一', () => {
  const wxml = read('miniprogram/package-admin/pages/admin-schools/admin-schools.wxml')
  const wxss = read('miniprogram/package-admin/pages/admin-schools/admin-schools.wxss')
  assert.equal(wxml.includes('<button class="sc-create"'), false, '新建校区不再使用原生 button')
  assert.ok(wxml.includes('<view class="sc-create"') && wxml.includes('sc-btn-text'), '新建校区应使用 view 与独立文字节点')
  assert.ok(wxml.includes("sc-btn {{item.status === 'active' ? 'danger' : 'success'}}"), '暂停/恢复应有状态色')
  assert.ok(/\.sc-create[^}]*height: 56rpx/.test(wxss), '新建按钮高度应为 56rpx')
  assert.ok(/\.sc-btn[^}]*height: 56rpx/.test(wxss), '编辑/暂停按钮高度应为 56rpx')
  assert.ok(/\.sc-btn[^}]*justify-content: center/.test(wxss), '按钮文字应水平居中')
  assert.ok(/\.sc-btn-text[^}]*line-height: 1/.test(wxss), '文字应垂直居中')
})

test('新建/编辑校区使用半屏抽屉并自带表单样式', () => {
  const wxml = read('miniprogram/components/admin-school-sheet/admin-school-sheet.wxml')
  const wxss = read('miniprogram/components/admin-school-sheet/admin-school-sheet.wxss')
  assert.ok(wxml.includes('ui-sheet-mask') && wxml.includes('ui-sheet-body'), '应使用全局半屏抽屉结构')
  assert.equal(wxml.includes('ui-sheet-header'), false, '弹窗顶部标题和关闭按钮应去除')
  assert.equal(wxml.includes('ui-sheet-close'), false, '不再显示弹窗关闭按钮')
  assert.equal(wxml.includes('ui-dialog'), false, '不再使用居中整块弹窗')
  assert.ok(wxml.includes('modal.form.name') && wxml.includes('modal.form.contact'), '保留学校表单字段')
  assert.ok(wxss.includes('.school-sheet') && wxss.includes('.ss-input'), '组件应自带半屏与表单样式')
  assert.ok(/\.school-sheet-body[^}]*padding: 16rpx 28rpx 20rpx/.test(wxss), '去除标题后表单顶部间距应补齐')
  for (const page of ['admin-schools', 'admin-governance']) {
    const pageWxss = read(`miniprogram/package-admin/pages/${page}/${page}.wxss`)
    assert.ok(pageWxss.includes('admin-school-sheet/admin-school-sheet.wxss'), `${page} 应引入校区弹窗样式`)
  }
})
