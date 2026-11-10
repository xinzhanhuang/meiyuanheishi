const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('导航栏胶囊中轴像素级对齐、发布页内容不遮挡及帖子详情小蓝条吸顶测试', () => {
  const root = path.resolve(__dirname, '..')

  // 1. 验证 NavigationBar 组件胶囊精准对齐算法与绝对居中样式
  const navJsPath = path.join(root, 'miniprogram/components/navigation-bar/navigation-bar.js')
  const navWxmlPath = path.join(root, 'miniprogram/components/navigation-bar/navigation-bar.wxml')
  const navWxssPath = path.join(root, 'miniprogram/components/navigation-bar/navigation-bar.wxss')

  const navJs = fs.readFileSync(navJsPath, 'utf8')
  const navWxml = fs.readFileSync(navWxmlPath, 'utf8')
  const navWxss = fs.readFileSync(navWxssPath, 'utf8')

  assert.ok(navJs.includes('rect.height + (margin * 2)'), '导航行高必须动态基于胶囊高度加上下对称边距计算')
  assert.ok(navJs.includes('menuHeight'), '应计算并导出 menuHeight 胶囊高度')
  assert.ok(navWxml.includes('style="height: {{navigationBarHeight}}px; line-height: {{navigationBarHeight}}px;"'), '导航内容主行必须应用动态对齐高度')
  assert.ok(navWxss.includes('position: absolute;'), '标题区域必须绝对居中于屏幕正中央')
  assert.ok(navWxss.includes('width: 60%;'), '标题区域应在中间 60% 保持绝对水平居中')

  // 2. 验证 post 发布页面结构修复（flex-direction: column，杜绝遮挡顶部提示与表单）
  const postWxssPath = path.join(root, 'miniprogram/package-post/pages/post/post.wxss')
  const postWxmlPath = path.join(root, 'miniprogram/package-post/pages/post/post.wxml')

  const postWxss = fs.readFileSync(postWxssPath, 'utf8')
  const postWxml = fs.readFileSync(postWxmlPath, 'utf8')

  assert.ok(postWxss.includes('flex-direction: column;'), 'post 页面 page 必须包含 flex-direction: column 纵向排布')
  assert.ok(postWxss.includes('.post-scroll-view'), '必须包含 post-scroll-view 样式定义')
  assert.ok(postWxss.includes('flex: 1;'), '滚动容器必须作为 flex: 1 撑满剩余屏幕空间')
  assert.ok(postWxml.includes('class="post-scroll-view"'), 'WXML 必须使用 .post-scroll-view 容器')
  assert.ok(postWxml.includes('notice-bar-warning') && postWxml.includes('notice-bar-default'), '页面顶部必须保留发帖注意提示条')

  // 3. 验证 plate2 帖子详情页恢复官方原生导航栏，且小蓝条吸附在原生导航栏正下方并兜底防消失与防遮挡
  const plate2JsonPath = path.join(root, 'miniprogram/pages/plate2/plate2.json')
  const plate2WxmlPath = path.join(root, 'miniprogram/pages/plate2/plate2.wxml')
  const plate2WxssPath = path.join(root, 'miniprogram/pages/plate2/plate2.wxss')
  const plate2LifecyclePath = path.join(root, 'miniprogram/utils/plate2-lifecycle.js')

  const plate2Json = JSON.parse(fs.readFileSync(plate2JsonPath, 'utf8'))
  const plate2Wxml = fs.readFileSync(plate2WxmlPath, 'utf8')
  const plate2Wxss = fs.readFileSync(plate2WxssPath, 'utf8')
  const plate2Lifecycle = fs.readFileSync(plate2LifecyclePath, 'utf8')

  assert.ok(!plate2Json.navigationStyle || plate2Json.navigationStyle !== 'custom', 'plate2 必须遵从用户要求恢复微信官方原生导航栏')
  assert.ok(plate2Wxml.includes('class="detail-hot-strip-bar"'), 'WXML 必须包含专属热帖小蓝条吸顶容器')
  assert.ok(plate2Wxml.includes('class="detail-hot-strip-placeholder"'), '小蓝条必须包含占位块，杜绝遮挡正文与作者头像')
  assert.ok(plate2Wxss.includes('.detail-hot-strip-bar'), 'WXSS 必须定义小蓝条吸顶样式')
  assert.ok(plate2Lifecycle.includes('getPinnedPosts'), '冷启动/单页直达时必须支持异步拉取置顶热帖兜底')
})
