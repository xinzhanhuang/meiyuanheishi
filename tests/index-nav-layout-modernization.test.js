const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('首页顶部双层导航：第一行院校胶囊+搜索框（严格对齐胶囊高度）+ 第二行全部派单组件', () => {
  const root = path.resolve(__dirname, '..')
  const indexWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/index/index.wxml'), 'utf8')
  const indexWxss = fs.readFileSync(path.join(root, 'miniprogram/pages/index/index.wxss'), 'utf8')
  const tabsWxss = fs.readFileSync(path.join(root, 'miniprogram/zujian/Tabs/Tabs.wxss'), 'utf8')
  const wdWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/my/wd/wd.wxml'), 'utf8')
  const wdJs = fs.readFileSync(path.join(root, 'miniprogram/pages/my/wd/wd.js'), 'utf8')

  // 1. 验证首页第一行结构：nav-top-row 内部包含轻量院校胶囊按钮 school-capsule-pill 与自适应搜索框 search-bar
  assert.ok(indexWxml.includes('class="nav-top-row"'), 'index.wxml 应包含第一行容器 nav-top-row')
  const navTopRowStart = indexWxml.indexOf('class="nav-top-row"')
  const navSecondRowStart = indexWxml.indexOf('class="nav-second-row"')
  const navTopRowContent = indexWxml.slice(navTopRowStart, navSecondRowStart)
  assert.ok(navTopRowContent.includes('school-capsule-pill'), '第一行应包含院校胶囊切换按钮')
  assert.ok(navTopRowContent.includes('openSchoolHome'), '院校胶囊按钮应绑定 openSchoolHome 跳转院校详情页')
  assert.ok(navTopRowContent.includes('icon_switch_school.png'), '院校胶囊应包含切换转换图标')
  assert.ok(navTopRowContent.includes('search-bar'), '搜索框应置于第一行自适应充满')
  assert.ok(navTopRowContent.includes('height:{{searchHeight}}px;'), '第一行搜索框与院校胶囊必须严格对齐胶囊高度')

  // 2. 验证首页第二行结构：nav-second-row 内部包含 tabs-container 全部/派单
  assert.ok(indexWxml.includes('class="nav-second-row"'), 'index.wxml 应包含第二行容器 nav-second-row')
  const navSecondRowContent = indexWxml.slice(navSecondRowStart)
  assert.ok(navSecondRowContent.includes('tabs-container'), '第二行应包含 Tabs 全部/派单组件')
  
  // 首页彻底移出旧版大卡片 school-header-entry
  assert.ok(!indexWxml.includes('school-header-entry'), '首页顶栏不应再展示旧版大卡片院校入口')

  // 3. 验证 search-bar 与 tabs 布局样式
  assert.ok(indexWxss.includes('flex: 1;'), 'search-bar 在第一行应使用 flex: 1 自适应充满剩余宽度')
  assert.ok(indexWxss.includes('.tabs-container {') && indexWxss.includes('flex-shrink: 0;'), 'tabs-container 应作为弹性子项')
  assert.ok(indexWxss.includes('.school-capsule-pill {'), 'index.wxss 应定义 school-capsule-pill 胶囊样式')

  // 4. 验证 Tabs 组件高度对齐与极简无下划线纯颜色高亮
  assert.ok(tabsWxss.includes('height: 100%;'), 'Tabs 组件高度应为 100% 保持与胶囊严格高度对齐')
  assert.ok(tabsWxss.includes('.active'), 'Tabs 组件应包含 active 样式')
  assert.ok(!tabsWxss.includes('::after'), 'Tabs 组件已去掉底部蓝色小条')
  assert.ok(tabsWxss.includes('color: #2563eb;'), 'Tabs 组件选中项通过颜色区分选中')

  // 5. 验证“我的”界面顶部已精简去除院校主页标签（保留学籍认证与公开主页入口）
  assert.ok(!wdWxml.includes('school-home-pill'), '“我的”页面个人标签附近已去除院校主页入口以精简界面')
  assert.ok(!wdWxml.includes('院校主页 ›'), '“我的”页面已不再冗余展示院校主页标识')
  assert.ok(wdJs.includes('toSchoolHome()'), 'wd.js 保留 toSchoolHome 方法')
})
