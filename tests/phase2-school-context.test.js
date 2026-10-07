const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

const storage = new Map()
global.wx = {
  getStorageSync: key => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: key => storage.delete(key)
}

const schools = require('../miniprogram/config/schools')
const context = require('../miniprogram/services/school-context-service')
const selector = require('../miniprogram/services/school-selector-service')
const policy = require('../miniprogram/services/school-query-policy')
const messageService = require('../miniprogram/services/message-service')

const catalog = [
  { id: 'a', name: 'A校', status: 'active' },
  { id: 'b', name: 'B校', status: 'active' },
  { id: 'p', name: '筹备校', status: 'preparing' }
]

test('A/B/preparing catalog preserves status and has no implicit school', () => {
  storage.clear()
  const app = { schools: schools.setSchoolCatalog(catalog), schoolConfigReady: true, homeSchoolId: 'a' }
  assert.equal(context.get(app), null)
  assert.equal(selector.getActiveSchools(app).length, 3)
  assert.equal(app.schools.p.status, 'preparing')
  assert.equal(selector.validateSchoolSelection(app, 'p').valid, true)
  assert.equal(selector.validateSchoolSelection(app, 'unknown').valid, false)
  assert.equal(schools.normalizeSchool({ id: 'x', name: '停用', status: 'inactive' }), null)
})

test('switching browse school leaves home school unchanged and persists choice', () => {
  storage.clear()
  const app = { schools: schools.getSchools(), schoolConfigReady: true, homeSchoolId: 'a' }
  selector.selectBrowseSchool(app, 'b')
  assert.equal(context.get(app).id, 'b')
  assert.equal(storage.get('currentSchoolId'), 'b')
  assert.equal(app.homeSchoolId, 'a')
  selector.selectBrowseSchool(app, 'p')
  assert.equal(context.get(app).status, 'preparing')
  assert.equal(app.homeSchoolId, 'a')
})

test('missing content school never belongs to tjarts or another school', () => {
  assert.equal(policy.matchesSchoolRecord({}, 'tjarts'), false)
  assert.equal(policy.matchesSchoolRecord({ schoolId: 'b' }, 'a'), false)
  assert.equal(policy.matchesSchoolRecord({ schoolId: 'b' }, 'b'), true)
  assert.equal(policy.matchesSchoolRecord({ schoolId: 'b' }, ''), false)
})

test('B-school messages remain visible while browsing A without changing current school', () => {
  const app = { currentSchoolId: 'a' }
  const messages = [{ id: 'm1', schoolId: 'b' }, { id: 'm2', schoolId: 'a' }]
  assert.deepEqual(messageService.getVisibleUserMessages({ message: messages }, app).message, messages)
  assert.deepEqual(messageService.removeMessage(messages, 'm1', app), [messages[1]])
  assert.equal(app.currentSchoolId, 'a')
})

test('publish target validation accepts active/preparing and rejects missing/unknown', async () => {
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return { init() {}, DYNAMIC_CURRENT_ENV: 'test' }
    return originalLoad.call(this, request, parent, isMain)
  }
  const file = path.resolve(__dirname, '../cloudfunctions/publishPost/index.js')
  delete require.cache[file]
  let resolve
  try { resolve = require(file)._private.resolveActiveSchoolId } finally { Module._load = originalLoad }
  const db = {
    collection() {
      return {
        doc(id) { return { async get() { const school = catalog.find(item => item.id === id); if (!school) throw new Error('missing'); return { data: school } } } },
        where({ id }) { return { limit() { return this }, async get() { return { data: catalog.filter(item => item.id === id) } } } }
      }
    }
  }
  assert.equal(await resolve(db, 'a'), 'a')
  assert.equal(await resolve(db, 'b'), 'b')
  assert.equal(await resolve(db, 'p'), 'p')
  assert.equal(await resolve(db, ''), '')
  assert.equal(await resolve(db, 'unknown'), '')
})
