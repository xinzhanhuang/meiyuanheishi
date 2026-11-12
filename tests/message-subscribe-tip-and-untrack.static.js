const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('消息页面：订阅权限悬浮提示条与马住帖子取消追踪/继续追踪测试', async (t) => {
  await t.test('1. 验证 untrack.svg 和 track.svg 矢量图标文件存在且内容有效', () => {
    const untrackPath = path.join(__dirname, '../miniprogram/images/icon/untrack.svg')
    const trackPath = path.join(__dirname, '../miniprogram/images/icon/track.svg')
    assert.equal(fs.existsSync(untrackPath), true, 'untrack.svg 应存在')
    assert.equal(fs.existsSync(trackPath), true, 'track.svg 应存在')
    const untrackContent = fs.readFileSync(untrackPath, 'utf8')
    const trackContent = fs.readFileSync(trackPath, 'utf8')
    assert.match(untrackContent, /<svg/i, 'untrack 必须是有效 SVG')
    assert.match(trackContent, /<svg/i, 'track 必须是有效 SVG')
  })

  await t.test('2. 验证 message/index 与 message/xiaoxi 视图模板与样式包含取消追踪与继续追踪', () => {
    const indexWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.wxml'), 'utf8')
    const indexWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.wxss'), 'utf8')
    const xiaoxiWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml'), 'utf8')
    const xiaoxiWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxss'), 'utf8')

    // 订阅提示条
    assert.match(indexWxml, /subscribe-tip-bar/, 'index.wxml 应包含订阅提示条容器')
    assert.match(indexWxml, /openSubscribeSetting/, 'index.wxml 应绑定打开设置方法')
    assert.match(indexWxml, /closeSubscribeTip/, 'index.wxml 应绑定关闭提示条方法')
    assert.match(indexWxss, /\.subscribe-tip-bar/, 'index.wxss 应定义提示条样式')

    // 取消/继续追踪按钮
    assert.match(indexWxml, /onCancelTrack/, 'index.wxml 应绑定 onCancelTrack 事件')
    assert.match(indexWxml, /继续追踪/, 'index.wxml 应包含继续追踪文案分支')
    assert.match(indexWxml, /取消追踪/, 'index.wxml 应包含取消追踪文案分支')
    assert.match(indexWxml, /track\.svg/, 'index.wxml 应引用 track.svg 图标')
    assert.match(indexWxss, /\.track-action-bar/, 'index.wxss 应定义 track-action-bar 样式')
    assert.match(indexWxss, /\.cancel-track-btn/, 'index.wxss 应定义 cancel-track-btn 样式')
    assert.match(indexWxss, /\.cancel-track-btn\.is-untracked/, 'index.wxss 应定义 is-untracked 样式')

    assert.match(xiaoxiWxml, /onCancelTrack/, 'xiaoxi.wxml 应绑定 onCancelTrack 事件')
    assert.match(xiaoxiWxml, /继续追踪/, 'xiaoxi.wxml 应包含继续追踪文案分支')
    assert.match(xiaoxiWxml, /取消追踪/, 'xiaoxi.wxml 应包含取消追踪文案分支')
    assert.match(xiaoxiWxml, /track\.svg/, 'xiaoxi.wxml 应引用 track.svg 图标')
    assert.match(xiaoxiWxss, /\.track-action-bar/, 'xiaoxi.wxss 应定义 track-action-bar 样式')
    assert.match(xiaoxiWxss, /\.cancel-track-btn/, 'xiaoxi.wxss 应定义 cancel-track-btn 样式')
    assert.match(xiaoxiWxss, /\.cancel-track-btn\.is-untracked/, 'xiaoxi.wxss 应定义 is-untracked 样式')
  })

  await t.test('3. 验证 message/index.js 和 xiaoxi.js 脚本中具备完整的双向切换逻辑', () => {
    const indexJs = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.js'), 'utf8')
    const xiaoxiJs = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')

    // untrackedPostMap
    assert.match(indexJs, /untrackedPostMap:\s*\{/, 'index.js 应维护 untrackedPostMap')
    assert.match(xiaoxiJs, /untrackedPostMap:\s*\{/, 'xiaoxi.js 应维护 untrackedPostMap')

    // 取消与继续追踪切换分支
    assert.match(indexJs, /已继续追踪/, 'index.js 应包含已继续追踪提示')
    assert.match(indexJs, /已取消追踪/, 'index.js 应包含已取消追踪提示')

    assert.match(xiaoxiJs, /已继续追踪/, 'xiaoxi.js 应包含已继续追踪提示')
    assert.match(xiaoxiJs, /已取消追踪/, 'xiaoxi.js 应包含已取消追踪提示')
  })
})
