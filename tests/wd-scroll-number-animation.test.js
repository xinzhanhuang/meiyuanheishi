const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('我的页面（wd）数据资产统计数字滚轮翻滚动效专项', async (t) => {
  const root = path.resolve(__dirname, '..')

  await t.test('1. wd.wxml 结构具备滚动数字视口与 0-9 垂直排布', () => {
    const wxml = fs.readFileSync(path.join(root, 'miniprogram/pages/my/wd/wd.wxml'), 'utf8')
    assert.ok(wxml.includes('scroll-num-wrap'), '必须包含 scroll-num-wrap 视口容器')
    assert.ok(wxml.includes('scroll-num-list'), '必须包含 scroll-num-list 滚动列表')
    assert.ok(wxml.includes('scroll-num-digit'), '必须包含 scroll-num-digit 每一位数字')
    assert.ok(wxml.includes('transform: translateY(-{{digit * 40}}rpx);'), '样式位移对齐 40rpx (20px)')
  })

  await t.test('2. wd.wxss 包含朵朵 1:1 视口截断、DIN 字体与平滑过渡动画', () => {
    const wxss = fs.readFileSync(path.join(root, 'miniprogram/pages/my/wd/wd.wxss'), 'utf8')
    assert.ok(wxss.includes('overflow: hidden'), '必须包含 overflow: hidden 视口截断')
    assert.ok(wxss.includes('transition: all 0.5s ease-in-out'), '必须包含朵朵同款 0.5s ease-in-out 丝滑过渡')
    assert.ok(wxss.includes('DINAlternate-Bold'), '必须指定朵朵经典 DINAlternate-Bold 字体')
    assert.ok(wxss.includes('height: 40rpx'), '高度统一规整为 40rpx (20px)')
  })

  await t.test('3. wd.js 正确格式化数字拆解与响应式动效驱动', async () => {
    let pageDef = null
    const origPage = global.Page
    const origGetApp = global.getApp
    const origWx = global.wx

    global.wx = {
      vibrateShort: () => {},
      setStorageSync: () => {},
      getStorageSync: () => null
    }

    const appInstance = {
      getMainSchoolId: () => 'tjarts',
      getSchools: () => ({ tjarts: { name: '天津美术学院' } }),
      userInfo: { homeSchoolId: 'tjarts' }
    }

    global.getApp = () => appInstance
    global.Page = def => { pageDef = def }

    try {
      require('../miniprogram/pages/my/wd/wd.js')
      assert.ok(pageDef, 'wd.js 必须成功导出 Page 定义')
      assert.ok(typeof pageDef.formatNumberArr === 'function', '必须包含 formatNumberArr 函数')

      // 测试格式化数字拆解
      assert.deepEqual(pageDef.formatNumberArr(0), [0])
      assert.deepEqual(pageDef.formatNumberArr(8), [8])
      assert.deepEqual(pageDef.formatNumberArr(128), [1, 2, 8])
      assert.deepEqual(pageDef.formatNumberArr('56'), [5, 6])
    } finally {
      global.Page = origPage
      global.getApp = origGetApp
      global.wx = origWx
    }
  })
})
