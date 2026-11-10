const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('朵朵 1:1 通用导航栏组件 NavigationBar 与首页顶栏质感测试', () => {
  const root = path.resolve(__dirname, '..')
  const navJsonPath = path.join(root, 'miniprogram/components/navigation-bar/navigation-bar.json')
  const navWxmlPath = path.join(root, 'miniprogram/components/navigation-bar/navigation-bar.wxml')
  const navJsPath = path.join(root, 'miniprogram/components/navigation-bar/navigation-bar.js')
  const navWxssPath = path.join(root, 'miniprogram/components/navigation-bar/navigation-bar.wxss')
  const indexWxssPath = path.join(root, 'miniprogram/pages/index/index.wxss')

  // 1. 验证组件文件完整存在
  assert.ok(fs.existsSync(navJsonPath), 'navigation-bar.json 应存在')
  assert.ok(fs.existsSync(navWxmlPath), 'navigation-bar.wxml 应存在')
  assert.ok(fs.existsSync(navJsPath), 'navigation-bar.js 应存在')
  assert.ok(fs.existsSync(navWxssPath), 'navigation-bar.wxss 应存在')

  const navWxml = fs.readFileSync(navWxmlPath, 'utf8')
  const navJs = fs.readFileSync(navJsPath, 'utf8')
  const navWxss = fs.readFileSync(navWxssPath, 'utf8')
  const indexWxss = fs.readFileSync(indexWxssPath, 'utf8')

  // 2. 验证朵朵 1:1 核心结构与特性
  // 占位功能
  assert.ok(navWxml.includes('class="nav-placeholder"'), 'NavigationBar 应支持文档流占位块')
  assert.ok(navWxml.includes('showPlaceholder'), 'NavigationBar 应受 showPlaceholder 属性控制')
  
  // 状态栏与导航行
  assert.ok(navWxml.includes('class="status-bar"'), 'NavigationBar 应包含独立状态栏容器')
  assert.ok(navWxml.includes('class="navigation-bar-row"'), 'NavigationBar 应包含 44px 导航内容行')
  
  // 智能返回与 Home 图标
  assert.ok(navWxml.includes('nav-back-btn'), '应支持常规返回按钮')
  assert.ok(navWxml.includes('nav-home-btn'), '栈深度为 1 时应支持 Home 图标')
  assert.ok(navJs.includes('handleBack'), '应实现 handleBack 返回逻辑')
  assert.ok(navJs.includes('handleHome'), '应实现 handleHome 回首页逻辑')

  // 朵朵 0.5px 极细微分割线
  assert.ok(navWxss.includes('scaleY(0.5)'), 'NavigationBar 应包含 0.5px 分割线变换')
  assert.ok(navWxss.includes('division-bottom'), 'NavigationBar 应包含 division-bottom 样式')

  // 3. 验证默认色彩与字体标准（对齐朵朵）
  assert.ok(navJs.includes('#ffffff'), '默认背景色应为朵朵纯白 #ffffff')
  assert.ok(navJs.includes('#111827'), '默认标题字色应为朵朵深黑 #111827')
  assert.ok(navWxss.includes('font-size: 34rpx;'), '默认标题字号应为 34rpx (17px)')
  assert.ok(navWxss.includes('font-weight: 700;'), '默认标题字重应为 700')

  // 4. 验证首页顶栏对齐朵朵 0.5px 分割线与浅灰胶囊搜索框
  assert.ok(indexWxss.includes('border-bottom: 1rpx solid rgba(0, 0, 0, 0.05);'), '首页顶栏底部应包含 0.5px 极细底边线')
  assert.ok(indexWxss.includes('background-color: #f1f5f9;'), '首页搜索框应使用朵朵温润浅灰 #f1f5f9')

  // 5. 验证特定页面保持自定义导航，其余页面全量恢复微信官方原生导航（零错位，性能最稳定）
  const customNavPages = [
    'miniprogram/pages/index/index.json',
    'miniprogram/pages/plate4/plate4.json',
    'miniprogram/pages/plate1/plate1.json',
    'miniprogram/pages/search-result/search-result.json'
  ]
  customNavPages.forEach(json => {
    const jsonContent = JSON.parse(fs.readFileSync(path.join(root, json), 'utf8'))
    assert.equal(jsonContent.navigationStyle, 'custom', `${json} 应保持自定义导航栏`)
  })

  const restoredOfficialPages = [
    'miniprogram/pages/plate2/plate2.json',
    'miniprogram/package-post/pages/post/post.json',
    'miniprogram/pages/zuiretiezi/zuiretiezi.json',
    'miniprogram/pages/school-home/school-home.json',
    'miniprogram/pages/user-home/user-home.json',
    'miniprogram/pages/message/xiaoxi/xiaoxi.json',
    'miniprogram/pages/message/index/index.json',
    'miniprogram/pages/my/wd/wd.json',
    'miniprogram/pages/plate3/plate3.json',
    'miniprogram/pages/my/set/set.json',
    'miniprogram/pages/my/about/about.json',
    'miniprogram/pages/my/appeal/appeal.json',
    'miniprogram/pages/school-selector/school-selector.json',
    'miniprogram/pages/school-petition/school-petition.json',
    'miniprogram/package-post/pages/post/select-topic/select-topic.json',
    'miniprogram/package-post/pages/post/audit-detail/audit-detail.json',
    'miniprogram/package-admin/pages/admin-governance/admin-governance.json',
    'miniprogram/package-admin/pages/ai-operations/ai-operations.json',
    'miniprogram/package-admin/pages/audit-list/audit-list.json'
  ]

  restoredOfficialPages.forEach(json => {
    const jsonContent = JSON.parse(fs.readFileSync(path.join(root, json), 'utf8'))
    assert.notEqual(jsonContent.navigationStyle, 'custom', `${json} 必须恢复官方原生导航栏`)
  })

  // 6. 验证搜索主页 plate4 也对齐统一纯白底色与浅灰胶囊搜索框
  const plate4Wxss = fs.readFileSync(path.join(root, 'miniprogram/pages/plate4/plate4.wxss'), 'utf8')
  assert.ok(plate4Wxss.includes('background-color: #ffffff;'), 'plate4 顶栏应为统一白底')
  assert.ok(plate4Wxss.includes('border-bottom: 1rpx solid rgba(0, 0, 0, 0.05);'), 'plate4 应有 0.5px 分割线')
  assert.ok(plate4Wxss.includes('background-color: #f1f5f9;'), 'plate4 搜索框应为统一浅灰胶囊')
})
