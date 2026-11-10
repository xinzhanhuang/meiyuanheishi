const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const Module = require('node:module')

const originalLoad = Module._load
const bannerCalls = []
let bannerBySchool = {}
Module._load = function (request, parent, isMain) {
  if (request === './home-service' && parent && parent.filename.endsWith('school-home-service.js')) {
    return { getBannerConfig: name => { bannerCalls.push(name); return Promise.resolve(bannerBySchool[name] || null) } }
  }
  return originalLoad.call(this, request, parent, isMain)
}
let homeService
try { homeService = require('../miniprogram/services/school-home-service') } finally { Module._load = originalLoad }
const schools = require('../miniprogram/config/schools')

function app(catalog, schoolId = 'a') {
  return { homeSchoolId: 'a', currentSchoolId: schoolId, schoolConfigReady: true,
    getCurrentSchoolId() { return this.currentSchoolId }, getSchools() { return catalog } }
}

test('active school shows its real profile and legacy school announcements/group only', async () => {
  bannerCalls.length = 0
  bannerBySchool = { 甲校: { lunbotu: [{}, {}, {}, {}, { gonggao: '甲校公告', cover: 'a-qr' }] },
    乙校: { lunbotu: [{}, {}, {}, {}, { gonggao: '乙校公告', cover: 'b-qr' }] } }
  const catalog = schools.setSchoolCatalog([
    { id: 'a', name: '甲校', status: 'active', description: '甲校简介', logo: 'a-logo' },
    { id: 'b', name: '乙校', status: 'preparing', description: '乙校简介' }
  ])
  const session = app(catalog)
  const a = await homeService.load(session)
  assert.equal(a.school.description, '甲校简介')
  assert.equal(a.school.logo, 'a-logo')
  assert.deepEqual(a.announcements, ['甲校公告'])
  assert.equal(a.communityQrCode, 'a-qr')
  session.currentSchoolId = 'b'
  const b = await homeService.load(session)
  assert.equal(b.school.status, 'preparing')
  assert.deepEqual(b.announcements, ['乙校公告'])
  assert.equal(b.communityQrCode, 'b-qr')
  assert.equal(session.homeSchoolId, 'a')
  assert.deepEqual(bannerCalls, ['甲校', '乙校'])
})

test('missing optional config and unknown school return empty values without guessed school', async () => {
  bannerBySchool = {}
  const catalog = schools.setSchoolCatalog([{ id: 'a', name: '甲校', status: 'active' }])
  const empty = await homeService.load(app(catalog))
  assert.equal(empty.school.id, 'a')
  assert.deepEqual(empty.announcements, [])
  assert.equal(empty.communityQrCode, '')
  const missing = await homeService.load(app(catalog, 'missing'))
  assert.equal(missing.school, null)
  assert.equal(schools.normalizeSchool({ id: 'closed', name: '停用校', status: 'inactive' }), null)
})

test('page only navigates; opening, browsing, and switching never change homeSchoolId', async () => {
  const catalog = schools.setSchoolCatalog([{ id: 'a', name: '甲校', status: 'active' }])
  const session = app(catalog)
  const routes = []
  const wx = { navigateTo({ url }) { routes.push(url) }, switchTab({ url }) { routes.push(url) },
    navigateBack() {}, previewImage() {}, showToast() {} }
  let definition
  const source = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/school-home/school-home.js'), 'utf8')
  vm.runInNewContext(source, { getApp: () => session, Page: value => { definition = value },
    require: () => homeService, wx, console, Promise })
  const page = { ...definition, data: { ...definition.data }, setData(data) { Object.assign(this.data, data) } }
  await page.loadSchool()
  assert.equal(page.data.school.id, 'a')
  page.browsePosts(); page.chooseSchool()
  assert.deepEqual(routes, ['/pages/index/index', '/pages/school-selector/school-selector?returnUrl=pages/school-home/school-home'])
  assert.equal(session.homeSchoolId, 'a')
  assert.equal(session.currentSchoolId, 'a')
  session.currentSchoolId = 'missing'
  await page.loadSchool()
  assert.equal(page.data.error, '当前学校不存在或未开放')
})

test('home entry and selector remain separate routes', () => {
  const wdJs = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/my/wd/wd.js'), 'utf8')
  assert.match(wdJs, /toSchoolHome\(\)/)
  // 首页顶栏单行极简，去除切换按钮与院校入口，统一在院校主页提供切换能力
  const indexSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxml'), 'utf8')
  assert.doesNotMatch(indexSource, /catchtap="openSchoolSelector"/)
  const schoolHomeSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/school-home/school-home.wxml'), 'utf8')
  assert.match(schoolHomeSource, /bindtap="chooseSchool"/)
  const routes = require('../miniprogram/app.json').pages
  assert.ok(routes.includes('pages/school-home/school-home'))
  assert.ok(routes.includes('pages/school-selector/school-selector'))
})

test('preparing school uses only its own public contact and group; active school has no preparation area', async () => {
  bannerBySchool = { 甲校: { lunbotu: [{}, {}, {}, {}, { cover: 'a-group' }] },
    乙校: { lunbotu: [{}, {}, {}, {}, { cover: 'b-group' }] } }
  const catalog = schools.setSchoolCatalog([
    { id: 'a', name: '甲校', status: 'active', contact: '甲校联系人' },
    { id: 'b', name: '乙校', status: 'preparing', contact: '乙校联系人' },
    { id: 'c', name: '丙校', status: 'preparing' }
  ])
  const session = app(catalog, 'b')
  const copied = []
  const previews = []
  const wx = { showToast() {}, setClipboardData({ data, success }) { copied.push(data); success() },
    previewImage({ urls }) { previews.push(...urls) } }
  let definition
  const source = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/school-home/school-home.js'), 'utf8')
  vm.runInNewContext(source, { getApp: () => session, Page: value => { definition = value },
    require: () => homeService, wx, console, Promise })
  const page = { ...definition, data: { ...definition.data }, setData(data) { Object.assign(this.data, data) } }
  await page.loadSchool()
  assert.equal(page.data.school.status, 'preparing')
  assert.equal(page.data.communityQrCode, 'b-group')
  page.copySchoolContact(); page.previewCommunity()
  assert.deepEqual(copied, ['乙校联系人'])
  assert.deepEqual(previews, ['b-group'])
  session.currentSchoolId = 'c'
  await page.loadSchool()
  assert.equal(page.data.school.contact, '')
  assert.equal(page.data.communityQrCode, '')
  page.copySchoolContact(); page.previewCommunity()
  assert.deepEqual(copied, ['乙校联系人'])
  assert.deepEqual(previews, ['b-group'])
  session.currentSchoolId = 'a'
  await page.loadSchool()
  page.copySchoolContact()
  assert.deepEqual(copied, ['乙校联系人'])
  assert.equal(session.homeSchoolId, 'a')
  const template = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/school-home/school-home.wxml'), 'utf8')
  assert.match(template, /wx:if="{{school.status === 'preparing'}}" class="card preparing-panel"/)
  assert.match(template, /wx:if="{{school.status === 'active'}}" class="card"/)
  assert.match(template, /筹备群暂未开放/)
  assert.match(template, /联系方式暂未开放/)
})
