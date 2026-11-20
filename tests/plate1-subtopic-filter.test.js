const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')

const contentListService = require('../miniprogram/services/content-list-service')

test('朵朵 1:1 plate1 二级子分类胶囊筛选栏全链路测试', async (t) => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate1/plate1.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate1/plate1.wxss'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate1/plate1.js'), 'utf8')
  const cloudJs = fs.readFileSync(path.join(__dirname, '../cloudfunctions/getPublicContent/index.js'), 'utf8')

  await t.test('1. plate1.wxml 必须包含朵朵 1:1 二级分类胶囊条与绑定事件', () => {
    assert.ok(wxml.includes('plate-subcategories-bar'), 'WXML 必须包含 plate-subcategories-bar 容器')
    assert.ok(wxml.includes('plate-sub-capsule'), 'WXML 必须包含 plate-sub-capsule 胶囊结构')
    assert.ok(wxml.includes('currentSubCategory === \'全部\''), 'WXML 必须支持“全部”胶囊的高亮判断')
    assert.ok(wxml.includes('onSelectSubCategory'), 'WXML 必须绑定 onSelectSubCategory 点击事件')
    assert.ok(wxml.includes('wx:if="{{sectionSubCategories && sectionSubCategories.length > 0}}"'), '仅当板块配置子分类时才展示二级分类条')
  })

  await t.test('2. plate1.wxss 必须符合设计规范并支持暗色模式', () => {
    assert.ok(wxss.includes('.plate-subcategories-bar'), 'WXSS 必须定义 .plate-subcategories-bar 布局')
    assert.ok(wxss.includes('.plate-sub-capsule'), 'WXSS 必须定义 .plate-sub-capsule 样式')
    assert.ok(wxss.includes('.capsule-active'), 'WXSS 必须定义 .capsule-active 选中态')
    assert.ok(wxss.includes('theme-dark .plate-sub-capsule.capsule-active'), 'WXSS 必须覆盖暗色模式下的激活背景')
  })

  await t.test('3. plate1.js 必须具备正确的初始数据与切换加载逻辑', () => {
    assert.ok(js.includes('currentSubCategory: \'全部\''), '初始数据与加载时必须默认 currentSubCategory 为“全部”')
    assert.ok(js.includes('onSelectSubCategory'), '必须实现 onSelectSubCategory 方法')
    assert.ok(js.includes('subTopic: (this.data.currentSubCategory && this.data.currentSubCategory !== \'全部\') ? this.data.currentSubCategory : \'\''), 'jiazai 必须将非“全部”的 subTopic 透传至 queryPosts')
  })

  await t.test('4. content-list-service.js 的 queryPosts 必须支持 subTopic 参数', () => {
    const fnStr = contentListService.queryPosts.toString()
    assert.ok(fnStr.includes('subTopic'), 'queryPosts 签名与调用中必须解构并传递 subTopic')
  })

  await t.test('5. 云函数 getPublicContent 的 scope: board 查询必须支持 subTopic 过滤', () => {
    assert.ok(cloudJs.includes("if (event.subTopic && event.subTopic !== '全部')"), '云函数必须在 board 模式下判断 subTopic')
    assert.ok(cloudJs.includes("where['ss_xx.subTopic'] = event.subTopic"), '云函数必须精确按 ss_xx.subTopic 构造查询条件')
  })
})
