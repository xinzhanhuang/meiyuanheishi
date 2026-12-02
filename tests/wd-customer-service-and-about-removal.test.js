const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')

test('我的页面移除关于集美Hi市并内嵌联系客服能力全链路测试', async (t) => {
  const rootDir = path.resolve(__dirname, '..')
  const wxmlPath = path.join(rootDir, 'miniprogram/pages/my/wd/wd.wxml')
  const wxssPath = path.join(rootDir, 'miniprogram/pages/my/wd/wd.wxss')
  const appJsonPath = path.join(rootDir, 'miniprogram/app.json')
  const aboutDirPath = path.join(rootDir, 'miniprogram/pages/my/about')
  const aboutConfigPath = path.join(rootDir, 'miniprogram/config/about.js')

  await t.test('1. 关于页面及关于配置文件已彻底移除', () => {
    assert.strictEqual(fs.existsSync(aboutDirPath), false, 'miniprogram/pages/my/about 目录必须已被彻底删除')
    assert.strictEqual(fs.existsSync(aboutConfigPath), false, 'miniprogram/config/about.js 必须已被彻底删除')
  })

  await t.test('2. app.json 页面路由中已清理关于页面', () => {
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'))
    assert.strictEqual(appJson.pages.includes('pages/my/about/about'), false, 'app.json pages 中不应存在 pages/my/about/about')
  })

  await t.test('3. wd.wxml 必须移除关于集美Hi市，并补齐原生 open-type="contact" 联系我们', () => {
    const wxml = fs.readFileSync(wxmlPath, 'utf8')
    assert.strictEqual(wxml.includes('关于集美Hi市'), false, 'wd.wxml 不得再包含关于集美Hi市')
    assert.strictEqual(wxml.includes('../about/about'), false, 'wd.wxml 不得再跳转 about 页面')
    assert.ok(wxml.includes('open-type="contact"'), 'wd.wxml 必须包含 open-type="contact" 原生微信客服')
    assert.ok(wxml.includes('联系我们'), 'wd.wxml 必须展示联系我们菜单文案')
    assert.ok(wxml.includes('/images/menu/menu_contact.png'), 'wd.wxml 必须引用专属客服图标')
  })

  await t.test('4. wd.wxss 必须对客服 button 样式进行原生 reset', () => {
    const wxss = fs.readFileSync(wxssPath, 'utf8')
    assert.ok(wxss.includes('.menu-btn-item'), 'wd.wxss 必须包含 .menu-btn-item 类')
    assert.ok(wxss.includes('.menu-btn-item::after'), 'wd.wxss 必须重置 ::after 伪类')
    assert.ok(wxss.includes('background-color: transparent'), 'wd.wxss 必须重置按钮背景透明')
  })
})
