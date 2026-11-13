const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8')
const moderationJs = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-moderation.js'), 'utf8')
const hostJs = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/host.js'), 'utf8')
const userJs = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/user.js'), 'utf8')

test('内容治理与申诉列表提供搜索和筛选工具栏', () => {
  assert.ok(wxml.includes('list-toolbar'), '应存在统一列表工具栏')
  assert.ok(wxml.includes('inputContentSearch'), '内容列表应支持关键词搜索')
  assert.ok(wxml.includes('selectContentPostType'), '内容列表应支持类型筛选')
  assert.ok(wxml.includes('inputAppealSearch'), '申诉列表应支持关键词搜索')
  assert.ok(wxml.includes('filter-chip'), '应提供筛选胶囊')
  assert.ok(wxss.includes('.list-search-box'), '应定义搜索框样式')
  assert.ok(wxss.includes('.filter-chip.active'), '应定义筛选选中态样式')
})

test('搜索走防抖并透传到服务端', () => {
  assert.ok(moderationJs.includes('inputContentSearch('), '应实现内容搜索输入处理')
  assert.ok(moderationJs.includes('_contentSearchTimer'), '搜索应做防抖')
  assert.ok(moderationJs.includes('clearContentSearch('), '应支持清空内容搜索')
  assert.ok(moderationJs.includes('clearAppealSearch('), '应支持清空申诉搜索')
  assert.ok(hostJs.includes('event.keyword'), '服务端应接收内容关键词')
  assert.ok(hostJs.includes('postTypeFilter'), '服务端应支持普通帖/派单筛选')
  assert.ok(hostJs.includes('db.RegExp'), '服务端应按正文正则匹配关键词')
  assert.ok(userJs.includes('event.keyword'), '服务端应接收申诉关键词')
})

test('筛选结果为空时展示与筛选相关的提示', () => {
  assert.ok(wxml.includes("contentSearchKeyword || contentPostType !== 'all' ? '没有匹配的内容'"), '内容筛选为空应提示无匹配')
  assert.ok(wxml.includes("appealSearchKeyword ? '没有匹配的申诉'"), '申诉筛选为空应提示无匹配')
})

test('管理端样式收敛为统一 token，卡片与状态色不再散落魔法值', () => {
  assert.ok(wxss.includes('--admin-radius:'), '应定义统一卡片圆角 token')
  assert.ok(wxss.includes('--admin-surface:'), '应定义统一卡片底色 token')
  assert.ok(wxss.includes('--admin-danger:'), '应定义危险色 token')
  assert.ok(wxss.includes('--admin-warn-strong:'), '应定义警示文本次色 token')
  assert.ok(/\.post-card-v2\s*\{[^}]*var\(--admin-surface\)/.test(wxss), '帖子卡片应使用统一底色 token')
  assert.ok(/\.post-card-v2\s*\{[^}]*var\(--admin-radius\)/.test(wxss), '帖子卡片应使用统一圆角 token')
  assert.ok(/\.todo-card-v2\s*\{[^}]*var\(--admin-surface\)/.test(wxss), '待办卡片应使用统一底色 token')
  assert.ok(/\.appeal-card-v2\s*\{[^}]*var\(--admin-surface\)/.test(wxss), '申诉卡片应使用统一底色 token')
  assert.ok(wxss.includes('var(--admin-warn-soft)'), '警示徽标应使用统一色 token')
  assert.ok(wxss.includes('var(--admin-danger-text)'), '危险文本应使用统一色 token')
})

test('管理端空状态收敛为统一模板', () => {
  assert.ok(wxml.includes('<template name="adminEmptyState">'), '应定义统一空状态模板')
  const calls = (wxml.match(/is="adminEmptyState"/g) || []).length
  assert.ok(calls >= 8, '主要空状态应复用统一模板，实际 ' + calls + ' 处')
  assert.ok(wxml.indexOf('<template name="adminEmptyState">') < wxml.indexOf('is="adminEmptyState"'), '模板定义应先于使用')
  assert.ok(wxss.includes('.empty-state'), '空状态样式仍由页面样式提供')
})

test('举报数字与列表对齐：普通举报有待办列表、红点与下钻落点一致', () => {
  const service = require('node:fs').readFileSync(require('node:path').join(__dirname, '../miniprogram/services/admin-service.js'), 'utf8')
  const moderation = require('node:fs').readFileSync(require('node:path').join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-moderation.js'), 'utf8')
  const hq = require('node:fs').readFileSync(require('node:path').join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-hq.js'), 'utf8')
  assert.ok(service.includes("adminAction('listReports'"), '服务层应提供 listReports')
  assert.ok(moderation.includes('loadPendingReports'), '页面应加载普通举报列表')
  assert.ok(wxml.includes('普通举报（'), '待办页应展示普通举报区块')
  assert.ok(wxml.includes('report-card-v2'), '普通举报应有独立卡片样式')
  assert.ok(wxml.includes('reports.length > 0 || aiSuggestions.length > 0'), '举报 Tab 红点应同时包含举报与吹哨')
  assert.ok(hq.includes('_preferredTabForSchool'), '从平台进入院校时应优先落到有待办的 Tab')
  assert.ok(hq.includes('_rememberScope(schoolId, tab)'), '卡片下钻也应写入现场记忆')
  assert.ok(hq.includes('_rememberScope(\'platform\', 5)'), '返回平台应更新现场记忆')
})
