const test = require('node:test')
const assert = require('node:assert')

test('TabBar 所有页面点击图标均应触发微震动反馈 (wx.vibrateShort)', async (t) => {
  let vibrateCount = 0

  const mockWx = {
    vibrateShort: () => {
      vibrateCount++
    },
    getStorageSync: () => null,
    setStorageSync: () => {},
    pageScrollTo: () => {},
    stopPullDownRefresh: () => {},
    showToast: () => {},
    hideToast: () => {},
    cloud: {
      database: () => ({
        collection: () => ({
          where: () => ({
            watch: () => ({ close: () => {} }),
            get: () => Promise.resolve({ data: [] })
          })
        })
      })
    }
  }

  const origWx = global.wx
  const origPage = global.Page
  const origGetApp = global.getApp

  global.wx = mockWx
  global.getApp = () => ({
    userInfo: null,
    subscribeEvent: () => () => {},
    ensureCurrentUser: () => Promise.resolve()
  })

  try {
    // 1. 验证 首页 (pages/index/index.js)
    let indexPageDef = null
    global.Page = (def) => { indexPageDef = def }
    require('../miniprogram/pages/index/index.js')
    assert.ok(typeof indexPageDef.onTabItemTap === 'function', '首页必须实现 onTabItemTap')
    
    vibrateCount = 0
    indexPageDef.data = indexPageDef.data || {}
    indexPageDef.goTop = () => {}
    indexPageDef.onTabItemTap({})
    assert.strictEqual(vibrateCount, 1, '首页点击 Tab 图标必须触发 wx.vibrateShort')

    // 2. 验证 消息页 (pages/message/index/index.js)
    let messagePageDef = null
    global.Page = (def) => { messagePageDef = def }
    require('../miniprogram/pages/message/index/index.js')
    assert.ok(typeof messagePageDef.onTabItemTap === 'function', '消息页必须实现 onTabItemTap')

    vibrateCount = 0
    messagePageDef.onTabItemTap({})
    assert.strictEqual(vibrateCount, 1, '消息页点击 Tab 图标必须触发 wx.vibrateShort')

    // 3. 验证 我的页 (pages/my/wd/wd.js)
    let wdPageDef = null
    global.Page = (def) => { wdPageDef = def }
    require('../miniprogram/pages/my/wd/wd.js')
    assert.ok(typeof wdPageDef.onTabItemTap === 'function', '我的页必须实现 onTabItemTap')

    vibrateCount = 0
    wdPageDef.onTabItemTap({})
    assert.strictEqual(vibrateCount, 1, '我的页点击 Tab 图标必须触发 wx.vibrateShort')

  } finally {
    global.wx = origWx
    global.Page = origPage
    global.getApp = origGetApp
  }
})
