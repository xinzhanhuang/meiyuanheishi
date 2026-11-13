const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const wxs = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/admin-filter.wxs'), 'utf8')
const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')

test('管理端其余列表支持本地关键词过滤', () => {
  assert.ok(wxs.includes('filterList'), 'WXS 应提供 filterList')
  assert.ok(wxs.includes('isEmpty'), 'WXS 应提供 isEmpty')
  assert.ok(wxml.includes('module="adminFilter"'), '页面应引入 adminFilter WXS')
  for (const key of ['spamSamples', 'aiSuggestions', 'adminSchools', 'banRequests', 'hostGrants', 'hostApplications', 'campusAuthTodos', 'adminAnnouncements']) {
    assert.ok(wxml.includes(`adminFilter.filterList(${key}`), `${key} 应使用本地过滤`)
    assert.ok(wxml.includes(`adminFilter.isEmpty(${key}`), `${key} 的空状态应基于过滤结果`)
  }
  assert.ok(wxml.includes("scope: 'sample'"), '样本库搜索应绑定 sample scope')
  assert.ok(wxml.includes("scope: 'suggestion'"), '举报待办搜索应绑定 suggestion scope')
  assert.ok(wxml.includes("scope: 'team'"), '团队与公告搜索应绑定 team scope')
  assert.ok(wxml.includes('inputAdminListSearch'), '应复用通用搜索输入方法')
  assert.ok(wxml.includes('clearAdminListSearch'), '应支持清空搜索')
})

test('管理端搜索统一为同一模板与交互', () => {
  assert.ok((wxml.match(/is="adminSearchBar"/g) || []).length >= 7, '所有列表使用统一搜索模板')
  assert.ok(wxml.includes('class="admin-search-bar"'), '统一搜索容器')
  assert.ok(wxml.includes('school-picker-search'), '院校抽屉搜索样式与列表一致')
  assert.ok(wxml.includes('clearSchoolPicker'), '院校搜索支持一键清空')
})
