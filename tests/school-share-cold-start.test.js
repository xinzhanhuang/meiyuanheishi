const test = require('node:test')
const assert = require('node:assert/strict')

const storage = new Map()
const catalogReads = []
const detailReads = []
const app = { homeSchoolId: 'A', schoolConfigReady: false }

global.getApp = () => app
global.wx = {
  getStorageSync: key => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: key => storage.delete(key),
  cloud: {
    database: () => ({
      command: { in: values => values },
      collection(name) {
        assert.equal(name, 'schools')
        return { where() { return { get: () => new Promise(resolve => catalogReads.push(resolve)) } } }
      }
    }),
    callFunction({ name, data }) {
      assert.equal(name, 'getPublicContent')
      detailReads.push(data)
      return Promise.resolve({ result: { success: true, post: { _id: data.contentId, schoolId: data.schoolId } } })
    }
  }
}

const schools = require('../miniprogram/config/schools')
const context = require('../miniprogram/services/school-context-service')
const selector = require('../miniprogram/services/school-selector-service')
const postService = require('../miniprogram/services/post-service')
const util = require('../miniprogram/utils/util')
const catalog = [
  { id: 'A', name: 'A校', status: 'active' },
  { id: 'B', name: 'B校', status: 'active' },
  { id: 'P', name: '筹备校', status: 'preparing' }
]

function reset() {
  storage.clear()
  catalogReads.length = 0
  detailReads.length = 0
  app.schools = schools.SCHOOLS
  app.currentSchool = null
  app.currentSchoolId = ''
  app.schoolConfigReady = false
  app.homeSchoolId = 'A'
}

test('normal detail uses its explicit current school without catalog requests', async () => {
  reset()
  app.schools = schools.setSchoolCatalog(catalog)
  app.schoolConfigReady = true
  selector.selectBrowseSchool(app, 'A')
  const target = util.getPostTarget({ id: 'post-a', source: 'home', schoolId: 'A' }, 'ss')
  await postService.getPost('ss', target.postId, target.schoolId)
  assert.equal(detailReads[0].schoolId, 'A')
  assert.equal(catalogReads.length, 0)
  assert.equal(app.homeSchoolId, 'A')
})

test('cold share keeps B pending and reads B once before catalog confirms it', async () => {
  reset()
  const firstRefresh = context.refresh(app)
  const secondRefresh = context.refresh(app)
  assert.strictEqual(firstRefresh, secondRefresh)
  const target = util.getPostTarget({ id: 'post-b', source: 'share', schoolId: 'B' }, 'ss')
  context.set(app, target.schoolId, { reason: 'share' })
  assert.equal(context.get(app).id, 'B')
  assert.equal(context.get(app).status, 'pending')
  await postService.getPost('ss', target.postId, target.schoolId)
  assert.equal(detailReads.length, 1)
  assert.equal(detailReads[0].schoolId, 'B')
  assert.equal(catalogReads.length, 1)
  catalogReads.shift()({ data: catalog })
  await firstRefresh
  assert.equal(context.get(app).id, 'B')
  assert.equal(context.get(app).status, 'active')
  assert.equal(app.homeSchoolId, 'A')
  assert.equal(detailReads.length, 1)
  assert.equal(catalogReads.length, 0)
})

test('confirmed catalog rejects an unknown share school and clears pending choice', async () => {
  reset()
  const refresh = context.refresh(app)
  context.set(app, 'unknown', { reason: 'share' })
  assert.equal(context.get(app).id, 'unknown')
  catalogReads.shift()({ data: catalog })
  await refresh
  assert.equal(context.get(app), null)
  assert.equal(app.currentSchoolId, '')
  assert.equal(storage.get('currentSchoolId'), '')
  assert.equal(app.homeSchoolId, 'A')
})

test('unavailable catalog does not replace an explicit share school with the local school', async () => {
  reset()
  const refresh = context.refresh(app)
  context.set(app, 'B', { reason: 'share' })
  catalogReads.shift()({ data: [] })
  await refresh
  assert.equal(app.schoolConfigReady, false)
  assert.equal(context.get(app).id, 'B')
  assert.equal(storage.get('currentSchoolId'), 'B')
  assert.equal(app.homeSchoolId, 'A')
})

test('preparing school remains selectable and a missing share school never falls back', async () => {
  reset()
  app.schools = schools.setSchoolCatalog(catalog)
  app.schoolConfigReady = true
  assert.equal(context.set(app, 'P', { reason: 'share' }).status, 'preparing')
  assert.equal(context.get(app).id, 'P')
  const missing = util.getPostTarget({ id: 'old-link', source: 'share' }, 'ss')
  assert.equal(missing.schoolId, '')
  assert.equal(await postService.getPost('ss', missing.postId, missing.schoolId), null)
  assert.equal(detailReads.length, 0)
  selector.selectBrowseSchool(app, 'B')
  assert.equal(context.get(app).id, 'B')
  assert.equal(app.homeSchoolId, 'A')
  assert.equal(catalogReads.length, 0)
})
