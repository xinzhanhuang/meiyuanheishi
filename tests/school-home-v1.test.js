const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const schools = require('../miniprogram/config/schools')

let publicAnnouncements = []
let publicHosts = []
const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === './admin-service' && parent && parent.filename.endsWith('school-home-service.js')) {
    return {
      listPublicHosts: async () => publicHosts,
      listPublicAnnouncements: async () => ({ enabledV2: true, announcements: publicAnnouncements })
    }
  }
  return originalLoad.call(this, request, parent, isMain)
}
let schoolHome
try { schoolHome = require('../miniprogram/services/school-home-service') } finally { Module._load = originalLoad }

function app(catalog, schoolId) {
  return { schoolConfigReady: true, getCurrentSchoolId: () => schoolId, getSchools: () => catalog }
}

test('学校主页只读当前 schools 资料、V2 公告和有效主持人，不回退旧轮播公告', async () => {
  publicAnnouncements = [{ _id: 'a1', content: '新公告', createdAt: Date.UTC(2026, 0, 1), publisherRole: 'hq_admin' }]
  publicHosts = [{ userId: 'h1', role: 'big_host' }]
  const catalog = schools.setSchoolCatalog([
    { id: 'a', name: '甲校', status: 'active', communityQrCode: 'qr-a' },
    { id: 'b', name: '乙校', status: 'preparing', communityQrCode: 'qr-b' }
  ])
  const a = await schoolHome.load(app(catalog, 'a'))
  assert.deepEqual(a.announcements.map(x => x.content), ['新公告'])
  assert.equal(a.communityQrCode, 'qr-a')
  assert.equal(a.hosts.length, 1)
  const b = await schoolHome.load(app(catalog, 'b'))
  assert.equal(b.communityQrCode, 'qr-b')
  assert.deepEqual(b.announcements.map(x => x.content), ['新公告'])
})

test('无学校或无公告时安全返回空值；学校二维码仍按学校隔离', async () => {
  publicAnnouncements = []
  const catalog = schools.setSchoolCatalog([{ id: 'a', name: '甲校', status: 'active', communityQrCode: 'only-a' }])
  const result = await schoolHome.load(app(catalog, 'a'))
  assert.deepEqual(result.announcements, [])
  assert.equal(result.communityQrCode, 'only-a')
  const missing = await schoolHome.load(app(catalog, 'missing'))
  assert.equal(missing.school, null)
  assert.equal(schools.normalizeSchool({ id: 'closed', name: '停用校', status: 'inactive' }), null)
})

test('学校主页路由保留，旧轮播兼容读取从 service 移除', () => {
  const manifest = require('../miniprogram/app.json')
  assert.ok(manifest.pages.includes('pages/school-home/school-home'))
  const fs = require('node:fs')
  const source = fs.readFileSync(require('node:path').join(__dirname, '../miniprogram/services/school-home-service.js'), 'utf8')
  assert.doesNotMatch(source, /getBannerConfig|legacyOperations|lunbotu/)
})
