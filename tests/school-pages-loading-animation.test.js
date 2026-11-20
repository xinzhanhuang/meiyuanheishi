const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('学校主页与院校选择器统一加载动图测试', async (t) => {
  const root = path.resolve(__dirname, '..')

  await t.test('1. school-home 页面加载状态采用统一动图 loading2.gif (36rpx)', () => {
    const wxml = fs.readFileSync(path.join(root, 'miniprogram/pages/school-home/school-home.wxml'), 'utf8')
    const wxss = fs.readFileSync(path.join(root, 'miniprogram/pages/school-home/school-home.wxss'), 'utf8')

    assert.ok(wxml.includes('<image class="loading-img" src="/images/loading2.gif" mode="aspectFit" />'), 'school-home 必须采用统一动图 loading2.gif')
    assert.ok(!wxml.includes('正在加载学校信息…'), '已去除原本生硬的正在加载学校信息文字')
    assert.ok(wxss.includes('.loading-img'), 'school-home.wxss 包含 .loading-img 样式')
    assert.ok(wxss.includes('width: 36rpx') && wxss.includes('height: 36rpx'), '尺寸统一为 36rpx')
  })

  await t.test('2. school-selector 页面加载状态采用统一动图 loading2.gif (36rpx)', () => {
    const wxml = fs.readFileSync(path.join(root, 'miniprogram/pages/school-selector/school-selector.wxml'), 'utf8')
    const wxss = fs.readFileSync(path.join(root, 'miniprogram/pages/school-selector/school-selector.wxss'), 'utf8')

    assert.ok(wxml.includes('<image class="loading-img" src="/images/loading2.gif" mode="aspectFit" />'), 'school-selector 必须采用统一动图 loading2.gif')
    assert.ok(!wxml.includes('正在加载高校列表…'), '已去除原本生硬的正在加载高校列表文字')
    assert.ok(wxss.includes('.loading-img'), 'school-selector.wxss 包含 .loading-img 样式')
    assert.ok(wxss.includes('width: 36rpx') && wxss.includes('height: 36rpx'), '尺寸统一为 36rpx')
  })
})
