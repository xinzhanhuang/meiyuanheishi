const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const plate1Wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate1/plate1.wxml'), 'utf8')
const plate1Wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate1/plate1.wxss'), 'utf8')
const plate1Js = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate1/plate1.js'), 'utf8')

test('1. plate1.wxml 必须包含顶部自定义导航栏（左上角返回+转发双按钮胶囊与点击跳转搜索胶囊）', () => {
  // 必须包含沉浸式导航栏结构
  assert.ok(plate1Wxml.includes('custom-navbar'), '必须包含沉浸式导航栏结构')
  // 左上角必须为朵朵 1:1 返回 + 转发双按钮胶囊
  assert.ok(plate1Wxml.includes('top-back-container'), '必须包含左上角双按钮胶囊容器')
  assert.ok(plate1Wxml.includes('onNavBack'), '必须包含返回事件')
  assert.ok(plate1Wxml.includes('icon_back'), '必须包含朵朵原版返回图标')
  assert.ok(plate1Wxml.includes('nav-capsule-divider'), '双按钮胶囊中间必须包含竖向分割线')
  assert.ok(plate1Wxml.includes('open-type="share"'), '双按钮胶囊右侧必须为原生转发按钮')
  assert.ok(plate1Wxml.includes('icon_share_white.png'), '双按钮胶囊右侧必须使用朵朵原版转发图标')

  // 必须包含顶部搜索框，点击跳转 plate4，不保留本页 input
  assert.ok(plate1Wxml.includes('nav-search-capsule'), '必须包含胶囊状搜索框')
  assert.ok(plate1Wxml.includes('onTapSearch'), '搜索胶囊必须绑定点击跳转事件 onTapSearch')
  assert.ok(!plate1Wxml.includes('<input'), 'plate1 顶部搜索框不再保留本页直接输入 input')
  assert.ok(plate1Wxml.includes('icon_search_1.png'), '搜索框必须内置放大镜图标')
  assert.ok(plate1Wxml.includes('搜索{{choosetitle}}'), '搜索占位文本必须动态带上板块名称')
})

test('2. plate1.wxml 必须包含背景超大浅灰色板块水印大字', () => {
  assert.ok(plate1Wxml.includes('header-watermark-text'), '必须包含背景水印大字容器')
  assert.ok(plate1Wxml.includes('{{choosetitle}}'), '水印大字必须绑定板块标题')
})

test('3. plate1.wxml 必须包含左图右文板块英雄卡片（圆形头像、统计数、点击原地展开完整介绍与详情入口）', () => {
  // 圆形头像
  assert.ok(plate1Wxml.includes('plate-hero-avatar'), '必须包含板块头像容器')
  // 统计数
  assert.ok(plate1Wxml.includes('帖子'), '必须包含帖子数统计标签')
  // 简介行点击原地展开/收起
  assert.ok(plate1Wxml.includes('bindtap="toggleDescExpand"'), '简介行必须绑定 toggleDescExpand 实现原地展开与收起')
  assert.ok(plate1Wxml.includes('class="desc-toggle-btn">展开</text>'), '收起态右侧必须显示“展开”按钮')
  assert.ok(plate1Wxml.includes('desc-expanded'), '展开态必须应用 desc-expanded 多段落样式展示完整 sectionIntroduction')
  assert.ok(!plate1Wxml.includes('openPlateDetail'), '板块标题不再弹窗，已彻底移除 openPlateDetail')
})

test('4. plate1.wxml 必须包含热门/最新双层 Tab 且不含只看本校按钮', () => {
  // 热门与最新 Tab
  assert.ok(plate1Wxml.includes('热门'), '必须提供热门选项')
  assert.ok(plate1Wxml.includes('最新'), '必须提供最新选项')
  // 按照用户需求移除只看本校
  assert.ok(!plate1Wxml.includes('只看本校'), '必须移除只看本校按钮')
})

test('5. plate1.wxss 样式规约必须符合视觉标准', () => {
  // 单一返回按钮与搜索框高度对齐微信胶囊标准 32px
  assert.ok(plate1Wxss.includes('height: 32px') || plate1Wxss.includes('height:32px'), '搜索框高度必须对齐微信胶囊标准 32px')
  // 水印大字样式
  assert.ok(plate1Wxss.includes('header-watermark-text'), '必须定义水印文字样式')
  assert.ok(plate1Wxss.includes('pointer-events: none'), '水印大字不得拦截手势')
  // 圆形头像
  assert.ok(plate1Wxss.includes('border-radius: 50%'), '板块头像必须为纯圆形')
  // 展开收起按钮颜色
  assert.ok(plate1Wxss.includes('#5076E8') || plate1Wxss.includes('#5076e8'), '展开收起文字必须符合蓝紫色调')
})

test('6. plate1.js 逻辑必须支持 1:1 交互并向下兼容', () => {
  assert.ok(plate1Js.includes('onNavBack'), '必须实现返回逻辑')
  assert.ok(plate1Js.includes('onTapSearch'), '必须实现点击搜索框跳转逻辑')
  assert.ok(plate1Js.includes("url: '/pages/plate4/plate4'"), '点击搜索框必须跳转至 /pages/plate4/plate4')
  assert.ok(!plate1Js.includes('boardSearch'), 'plate1 原有页内搜索逻辑必须清理干净')
  assert.doesNotMatch(plate1Js, /\bsearch\s*\(\s*e\s*\)/, 'plate1 原有 search(e) 方法必须清理干净')
  assert.ok(plate1Js.includes('toggleDescExpand'), '必须实现简介折叠展开逻辑')
  assert.ok(plate1Js.includes('onSelectTab'), '必须实现热门/最新Tab切换逻辑')
  assert.ok(plate1Js.includes('isDescExpanded'), '初始数据必须声明 isDescExpanded')
  assert.ok(plate1Wxml.includes('loading2.gif'), '切换热门/最新或加载时必须展示首页统一 loading2.gif 动图')
  assert.ok(plate1Js.includes('isListLoading'), 'plate1.js 必须管理 isListLoading 状态')
  assert.ok(!plate1Js.includes('linear-gradient('), '板块顶栏背景色不得使用渐变，必须为纯色')
})

test('7. 板块介绍详情抽屉已彻底下线移除', () => {
  assert.ok(!plate1Wxml.includes('plate-detail-mask'), 'plate1.wxml 不得再包含板块详情抽屉遮罩')
  assert.ok(!plate1Wxml.includes('plate-detail-container'), 'plate1.wxml 不得再包含板块详情抽屉容器')
  assert.ok(!plate1Js.includes('openPlateDetail'), 'plate1.js 必须彻底清理 openPlateDetail')
  assert.ok(!plate1Js.includes('closePlateDetail'), 'plate1.js 必须彻底清理 closePlateDetail')
  assert.ok(!plate1Wxss.includes('.plate-detail-container'), 'plate1.wxss 必须清理详情抽屉样式')
})
