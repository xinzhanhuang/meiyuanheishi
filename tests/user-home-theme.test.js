const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('UserHome Navigation: config strictly sets #6c7381 grey and empty title text', () => {
  const jsonPath = path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.json')
  const jsonContent = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))

  assert.equal(jsonContent.navigationBarBackgroundColor, '#6c7381', 'navigationBarBackgroundColor must match profile card grey #6c7381')
  assert.equal(jsonContent.navigationBarTitleText, '', 'navigationBarTitleText must be empty to remove title text')
  assert.equal(jsonContent.navigationBarTextStyle, 'white', 'navigationBarTextStyle must be white')
})

test('UserHome Navigation: applyUserHomeNavStyle sets grey background and clears title text', () => {
  let navColorArgs = null
  let navTitleArgs = null

  global.wx = global.wx || {}
  global.wx.cloud = global.wx.cloud || {
    database: () => ({
      collection: () => ({
        where: () => ({
          get: async () => ({ data: [] })
        })
      })
    })
  }
  global.wx.setNavigationBarColor = (args) => {
    navColorArgs = args
  }
  global.wx.setNavigationBarTitle = (args) => {
    navTitleArgs = args
  }

  // 读取 user-home.js 逻辑
  let pageConfig = null
  global.Page = (cfg) => {
    pageConfig = cfg
  }
  global.getApp = () => ({ userInfo: { userId: 'u1' } })

  require('../miniprogram/pages/user-home/user-home.js')

  assert.ok(pageConfig, 'Page config must be exported')
  assert.equal(typeof pageConfig.applyUserHomeNavStyle, 'function', 'applyUserHomeNavStyle must be defined')

  // 执行 applyUserHomeNavStyle
  pageConfig.applyUserHomeNavStyle()

  assert.deepEqual(navColorArgs, {
    frontColor: '#ffffff',
    backgroundColor: '#6c7381'
  }, 'wx.setNavigationBarColor must be called with white front and #6c7381 grey background')

  assert.deepEqual(navTitleArgs, {
    title: ''
  }, 'wx.setNavigationBarTitle must be called with empty title')
})

test('UserHome Navigation: wxml binds themeStyle and wxss matches #6c7381 header gradient', () => {
  const wxmlPath = path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxml')
  const wxml = fs.readFileSync(wxmlPath, 'utf8')
  assert.ok(wxml.includes('style="{{themeStyle}}"'), 'user-home.wxml must bind themeStyle')

  const wxssPath = path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxss')
  const wxss = fs.readFileSync(wxssPath, 'utf8')
  assert.ok(wxss.includes('#6c7381'), 'user-home.wxss profile-card must include #6c7381 gradient start')

  // 验证用户主页浅色通透风格
  assert.ok(wxml.includes('style="{{themeStyle}}"'), 'user-home.wxml must bind themeStyle')
})
