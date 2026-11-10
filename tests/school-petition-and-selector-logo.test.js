const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

test('1. school-selector.wxml 具备校徽/Logo 槽位及首字降级渲染', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/school-selector/school-selector.wxml'), 'utf8')
  assert.ok(wxml.includes('school-logo-slot'), '必须包含校徽槽位 school-logo-slot')
  assert.ok(wxml.includes('school-logo-img'), '必须包含校徽图片渲染标签')
  assert.ok(wxml.includes('school-logo-fallback'), '必须包含无图片时的首字降级容器')
})

test('2. school-selector 点击筹备中院校时无缝跳转至众筹开校页面', () => {
  let pageDef
  const navigations = []
  const wx = {
    showToast() {},
    showActionSheet() {},
    showLoading() {},
    hideLoading() {},
    navigateTo({ url }) { navigations.push(url) },
    reLaunch() {}
  }
  const app = {
    getCurrentSchoolId: () => 'A',
    getSchools: () => [{ id: 'prep_school', name: '筹备大学', status: 'preparing' }]
  }

  const jsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/school-selector/school-selector.js'), 'utf8')
  vm.runInNewContext(jsSource, {
    Page(def) { pageDef = def },
    getApp() { return app },
    wx,
    console,
    setTimeout() {},
    Promise,
    require(moduleName) {
      if (moduleName.includes('feature')) return { isEnabled: () => true }
      if (moduleName.includes('school-selector-service')) return { getActiveSchools: () => [{ id: 'prep_school', name: '筹备大学', status: 'preparing' }] }
      return {}
    }
  })

  const instance = { ...pageDef, data: { ...pageDef.data, schools: [{ id: 'prep_school', name: '筹备大学', status: 'preparing' }] } }
  instance.onSchoolTap({ currentTarget: { dataset: { schoolId: 'prep_school' } } })

  assert.equal(navigations.length, 1)
  assert.equal(navigations[0], '/pages/school-petition/school-petition?schoolId=prep_school', '点击筹备中高校应直接跳转至众筹开校页面')
})

test('3. school-petition 众筹页面生命周期、助力计算与微信分享卡片', () => {
  let pageDef
  const storage = {}
  const toasts = []
  const wx = {
    getStorageSync(key) { return storage[key] },
    setStorageSync(key, val) { storage[key] = val },
    showToast({ title }) { toasts.push(title) },
    navigateBack() {}
  }
  const app = {
    getSchools: () => [{ id: 'cfa', name: '中央美术学院', city: '北京市', status: 'preparing' }]
  }

  const mockRequire = id => {
    if (id.includes('theme')) {
      return require('../miniprogram/utils/theme')
    }
    return {}
  }

  const jsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/school-petition/school-petition.js'), 'utf8')
  vm.runInNewContext(jsSource, {
    Page(def) { pageDef = def },
    getApp() { return app },
    wx,
    console,
    require: mockRequire,
    setTimeout() {},
    Promise
  })

  const instance = { ...pageDef, data: { ...pageDef.data }, setData(update) { Object.assign(this.data, update) } }
  instance.onLoad({ schoolId: 'cfa' })

  assert.equal(instance.data.schoolName, '中央美术学院')
  assert.equal(instance.data.city, '北京市')
  assert.equal(instance.data.targetCount, 100)
  assert.ok(instance.data.currentCount >= 25 && instance.data.currentCount <= 50, '初始集结人数在合理种子区间')
  assert.equal(instance.data.hasSupported, false)

  // 模拟助力
  const prevCount = instance.data.currentCount
  instance.supportPetition()
  assert.equal(instance.data.currentCount, prevCount + 1, '助力后当前集结人数应 +1')
  assert.equal(instance.data.hasSupported, true, '助力后标记已支持')
  assert.ok(storage['supported_school_petitions']['cfa'], '本地存储标记已助力')

  // 重复助力拦截
  instance.supportPetition()
  assert.equal(instance.data.currentCount, prevCount + 1, '重复助力不会增加人数')

  // 微信分享卡片定制
  const share = instance.onShareAppMessage()
  assert.match(share.title, /中央美术学院.*众筹开校/)
  assert.equal(share.path, '/pages/school-petition/school-petition?schoolId=cfa')
})
