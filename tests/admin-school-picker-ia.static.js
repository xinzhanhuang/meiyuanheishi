const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8')
const pageJs = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js'), 'utf8')
const hqJs = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-hq.js'), 'utf8')

test('管理中心院校切换改为搜索抽屉，不再横滑铺满全部院校', () => {
  assert.equal(wxml.includes('primary-scope-scroll'), false, '不再渲染全量院校横滑条')
  assert.ok(wxml.includes('school-scope-bar'), '应保留简洁的院校切换条')
  assert.ok(wxml.includes('openSchoolPicker'), '切换条应打开院校搜索抽屉')
  assert.ok(wxml.includes('school-picker-mask'), '应包含搜索抽屉遮罩')
  assert.ok(wxml.includes('school-picker-input'), '搜索抽屉应包含搜索框')
  assert.ok(wxml.includes('schoolPickerList'), '抽屉列表应绑定过滤后的院校列表')
  assert.ok(wxml.includes('loadMoreSchoolsInPicker'), '院校较多时应支持继续加载')
})

test('院校搜索抽屉的交互与状态由页面数据驱动', () => {
  assert.ok(pageJs.includes('schoolPickerOpen'), '页面 data 应维护抽屉开关')
  assert.ok(pageJs.includes('schoolPickerKeyword'), '页面 data 应维护搜索关键词')
  assert.ok(pageJs.includes('schoolPickerList'), '页面 data 应维护过滤后的院校列表')
  assert.ok(pageJs.includes('hqTodoSchools'), '页面 data 应维护待办最多的院校子集')
  assert.ok(hqJs.includes('openSchoolPicker()'), '应提供打开抽屉方法')
  assert.ok(hqJs.includes('refreshSchoolPickerList('), '应提供关键词过滤方法')
  assert.ok(hqJs.includes('pickSchoolFromPicker('), '应提供选择院校方法')
  assert.ok(hqJs.includes('loadMoreSchoolsInPicker('), '应提供抽屉内加载更多方法')
  assert.ok(hqJs.includes('.slice(0, 6)'), '平台总览只渲染待办最多的前 6 所院校')
})

test('院校搜索抽屉具备完整的半屏样式', () => {
  assert.ok(wxss.includes('.school-scope-bar'), '应定义院校切换条样式')
  assert.ok(wxss.includes('.school-picker-mask'), '应定义抽屉遮罩样式')
  assert.ok(wxss.includes('.school-picker-panel'), '应定义半屏面板样式')
  assert.ok(wxss.includes('.school-picker-input'), '应定义搜索框样式')
  assert.ok(wxss.includes('.school-picker-item'), '应定义院校行样式')
  assert.ok(wxss.includes('.school-picker-item.active'), '应定义当前院校高亮样式')
})

test('待办按严重程度排序，并支持只看有未处理的院校', () => {
  const reportChip = wxml.indexOf('data-type="reports"')
  const suggestionChip = wxml.indexOf('data-type="suggestions"')
  const appealChip = wxml.indexOf('data-type="appeals"')
  assert.ok(reportChip > -1 && suggestionChip > -1 && appealChip > -1, '三类待办胶囊都应存在')
  assert.ok(reportChip < suggestionChip, '举报待办应排在小主持吹哨之前')
  assert.ok(suggestionChip < appealChip, '吹哨应排在申诉之前')

  const reportRow = wxml.indexOf('未处理举报 ·')
  const suggestionRow = wxml.indexOf('违规内容待复核 ·')
  const appealRow = wxml.indexOf('申诉待复议 ·')
  assert.ok(reportRow > -1 && suggestionRow > -1 && appealRow > -1, '每校待办行应包含举报/复核/申诉')
  assert.ok(reportRow < suggestionRow && suggestionRow < appealRow, '每校待办行按严重程度排序')

  assert.ok(wxml.includes('toggleSchoolPickerOnlyTodo'), '院校抽屉应支持只看有未处理')
  assert.ok(pageJs.includes('schoolPickerOnlyTodo'), '页面应维护只看有未处理开关')
  assert.ok(hqJs.includes('item.unhandledCount > 0'), '过滤逻辑应按未处理数筛选')
})

test('总部会记住上次访问的院校与 tab', () => {
  assert.ok(pageJs.includes('admin_governance_scope'), '应持久化上次院校')
  assert.ok(pageJs.includes('admin_governance_tab'), '应持久化上次 tab')
  assert.ok(pageJs.includes('hasScopeMemory'), '加载时应尝试恢复上次院校')
  assert.ok(hqJs.includes('_rememberScope(scope, tab)'), '必须定义 _rememberScope 方法本体')
  assert.equal((hqJs.match(/this\._rememberScope\(/g) || []).length >= 1, true, '切换院校/ tab 时应写入记忆')
  assert.ok(hqJs.includes('pendingReports'), '院校未处理数应计入普通举报')
})
