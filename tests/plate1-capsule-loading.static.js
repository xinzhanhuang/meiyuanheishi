const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.join(__dirname, '..')
const read = p => fs.readFileSync(path.join(root, p), 'utf8')

test('plate1 悬浮胶囊从下往上滑入且首帧不上下跳动', () => {
  const js = read('miniprogram/pages/plate1/plate1.js')
  const wxml = read('miniprogram/pages/plate1/plate1.wxml')
  const wxss = read('miniprogram/pages/plate1/plate1.wxss')
  assert.ok(js.includes('fabReady: false'), '首帧应等待位置计算')
  assert.ok(js.includes('fabReady: true'), '位置计算完成后再显示胶囊')
  assert.ok(wxml.includes('wx:if="{{fabReady}}"'), '胶囊仅在右下角坐标就绪后挂载，避免从左上角漂移')
  assert.ok(wxml.includes('animation="{{false}}"'), '关闭 movable-view 坐标变更过渡动画，彻底消除左上角漂移')
  assert.ok(wxml.includes('hidden="{{!fabReady}}"'), '胶囊首帧隐藏')
  assert.ok(wxml.includes('class="fab-shell"'), '胶囊外壳独立承载背景')
  assert.ok(wxss.includes('@keyframes fabShellSlideIn'), '应有上滑入场动画')
  assert.ok(/from\s*\{[^}]*translateY\(28rpx\)/.test(wxss), '动画应在右下角原地短距 (28rpx) 轻柔上浮')
})

test('plate1 列表与底部加载图标与首页同为 36rpx', () => {
  const wxss = read('miniprogram/pages/plate1/plate1.wxss')
  const homepage = read('miniprogram/pages/index/index.wxss')
  assert.ok(/\.plate-list-loading \.loading-img\s*\{[^}]*width: 36rpx;[^}]*height: 36rpx;/.test(wxss), '列表加载图为 36rpx')
  assert.ok(/\.bottom-loading-img\s*\{[^}]*width: 36rpx;[^}]*height: 36rpx;/.test(wxss), '底部加载图为 36rpx')
  assert.ok(/\.loading-img\s*\{[^}]*width: 36rpx;[^}]*height: 36rpx;/.test(homepage), '首页加载图基准为 36rpx')
})

test('plate1 首次进入展示加载图，胶囊按屏幕宽度定位不溢出', () => {
  const js = read('miniprogram/pages/plate1/plate1.js')
  const wxml = read('miniprogram/pages/plate1/plate1.wxml')
  assert.ok(js.includes('isListLoading: true'), '首次加载应打开列表 loading')
  assert.ok(js.includes('fabX: Math.max(0, Math.round(systeminfo.windowWidth * 620 / 750))'), '胶囊 x 应按屏幕宽度计算')
  assert.ok(wxml.includes('x="{{fabX}}"'), '胶囊应绑定动态 x')
  assert.equal(wxml.includes('x="500"'), false, '不再使用会导致右侧溢出的固定 x=500')
})

test('首页胶囊同样按屏幕宽度定位', () => {
  const js = read('miniprogram/pages/index/index.js')
  const wxml = read('miniprogram/pages/index/index.wxml')
  assert.ok(js.includes('fabX: Math.max(0, Math.round(systeminfo.windowWidth * 620 / 750))'), '首页胶囊 x 应按屏幕宽度计算')
  assert.ok(wxml.includes('x="{{fabX}}"'), '首页胶囊应绑定动态 x')
})
