const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')
const { newUserId, newUserDocumentId, reserveUserId, isUserId } = require('../cloudfunctions/login/identity')

function loadLogin(records, getOpenid, config = {}) {
  const originalLoad = Module._load
  const users = new Map(records.map(user => [user._id, { ...user }]))
  const signals = new Map()
  const collection = name => ({
    where(query) {
      return {
        limit() { return this },
        async get() {
          return { data: [...users.values()].filter(user => Object.keys(query).every(key => user[key] === query[key])) }
        }
      }
    },
    doc(id) {
      return {
        async get() {
          if (name === 'system') return { data: config[id] || {} }
          const records = name === 'user_notification_signals' ? signals : users
          if (!records.has(id)) throw new Error('NOT_FOUND')
          return { data: { ...records.get(id) } }
        },
        async update({ data }) {
          const records = name === 'user_notification_signals' ? signals : users
          if (!records.has(id)) throw new Error('NOT_FOUND')
          records.set(id, { ...records.get(id), ...data })
        }
      }
    },
    async add({ data }) {
      const records = name === 'user_notification_signals' ? signals : users
      if (records.has(data._id)) throw new Error('DUPLICATE_ID')
      records.set(data._id, { ...data })
      return { _id: data._id }
    }
  })
  const db = {
    command: {},
    collection,
    async runTransaction(fn) { return fn({ collection }) }
  }
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return { init() {}, DYNAMIC_CURRENT_ENV: 'test', database: () => db, getWXContext: () => ({ OPENID: getOpenid() }) }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  const file = path.resolve(__dirname, '../cloudfunctions/login/index.js')
  delete require.cache[file]
  try { const login = require(file); return { main: login.main, privateApi: login._private, users } } finally { Module._load = originalLoad }
}

test('userId is independent of document ID and OpenID', () => {
  const id = newUserId()
  assert.ok(isUserId(id))
  assert.notEqual(id, newUserDocumentId('openid-a'))
  assert.notEqual(newUserDocumentId('openid-a'), newUserDocumentId('openid-b'))
})

test('silent creation is stable and ignores a forged actor userId', async () => {
  const { main, users } = loadLogin([], () => 'openid-a')
  const first = await main({ action: 'ensureUser', userId: 'forged' })
  const second = await main({ action: 'getCurrentUser', userId: 'other' })
  assert.equal(first.user.userId, second.user.userId)
  assert.ok(isUserId(first.user.userId))
  assert.equal(first.user._openid, undefined)
  assert.equal(users.get(first.user._id)._openid, 'openid-a')
  assert.equal(users.size, 1)
})

test('existing test user receives userId without replacing legacy ID', async () => {
  const { main, users } = loadLogin([{ _id: 'legacy-doc', _openid: 'openid-a', phone: 'test', userinfo: { login: true } }], () => 'openid-a')
  const result = await main({ action: 'ensureUser' })
  assert.equal(result.user._id, 'legacy-doc')
  assert.equal(result.user.phone, undefined)
  assert.equal(users.get('legacy-doc').phone, 'test')
  assert.ok(isUserId(result.user.userId))
  assert.equal(users.size, 1)
})

test('concurrent first visits keep one document and one business identity', async () => {
  const { main, users } = loadLogin([], () => 'openid-c')
  const results = await Promise.all([main({ action: 'ensureUser' }), main({ action: 'ensureUser' })])
  assert.equal(results[0].user.userId, results[1].user.userId)
  assert.equal(users.size, 1)
})

test('ID reservation retries an occupied random candidate', async () => {
  const crypto = require('node:crypto')
  const original = crypto.randomBytes
  let calls = 0
  crypto.randomBytes = () => Buffer.alloc(16, calls++ === 0 ? 1 : 2)
  const user = { _id: 'legacy', _openid: 'openid-d' }
  let firstCandidate = ''
  const db = {
    collection() {
      return {
        where({ userId }) {
          if (!firstCandidate) firstCandidate = userId
          return { limit() { return this }, async get() { return { data: userId === firstCandidate ? [{ _id: 'other' }] : [] } } }
        },
        doc() { return { async get() { return { data: user } }, async update({ data }) { Object.assign(user, data) } } }
      }
    },
    async runTransaction(fn) { return fn(this) }
  }
  try {
    const result = await reserveUserId(db, 'legacy')
    assert.ok(isUserId(result))
    assert.match(result, /^\d{8}$/)
    assert.notEqual(result, firstCandidate)
    assert.equal(user.userId, result)
  } finally { crypto.randomBytes = original }
})

test('current-user response uses an explicit whitelist', async () => {
  const { main, privateApi } = loadLogin([{
    _id: 'doc-a', _openid: 'openid-a', userId: 'usr_a', phone: '123', secret: 'hidden',
    homeSchoolId: 'a', schoolId: 'a', userinfo: { login: true, username: 'A', userphone: 'secret' }
  }], () => 'openid-a')
  const response = await main({ action: 'getCurrentUser', userId: 'forged' })
  assert.equal(response.user._id, 'doc-a')
  assert.equal(response.user.userId, 'usr_a')
  assert.equal(response.user.homeSchoolId, 'a')
  assert.equal(response.user._openid, undefined)
  assert.equal(response.user.phone, undefined)
  assert.equal(response.user.secret, undefined)
  assert.equal(response.user.userinfo.userphone, undefined)
  const updates = await main({ action: 'getUserUpdates', userId: 'forged' })
  assert.equal(updates.user.userId, 'usr_a')
  assert.equal(updates.user.phone, undefined)
  assert.equal(updates.user.wenzhang, undefined)
  const config = privateApi.configView({ glid: 'admin', glids_openid: ['private'], system: { glids: ['doc-a', 'doc-b'], about: 'hello', secret: 'hidden' } }, 'doc-b')
  assert.equal(config.system.glids, undefined)
  assert.equal(config.system.about, 'hello')
  assert.equal(config.system.secret, undefined)
  assert.equal(config.glids_openid, undefined)
})

test('private contact resolves only the WeChat actor despite forged IDs', async () => {
  const { main } = loadLogin([
    { _id: 'doc-a', _openid: 'openid-a', phone: '111' },
    { _id: 'doc-b', _openid: 'openid-b', phone: '222' }
  ], () => 'openid-a')
  const response = await main({ action: 'getSelfContact', userId: 'doc-b', _id: 'doc-b' })
  assert.equal(response.phone, '111')
})

test('client config does not expose legacy admin identity fields', async () => {
  const { main } = loadLogin([
    { _id: 'doc-a', _openid: 'openid-a', userinfo: { login: true } },
    { _id: 'doc-b', _openid: 'openid-b', userinfo: { login: true } }
  ], () => 'openid-a', {
    system01: { system: { glids: ['doc-b'], about: '校园说明', tpcheck: true, privateKey: 'hidden' }, glids_openid: ['secret'] },
    '001': { glid: 'doc-b' }
  })
  const response = await main({ action: 'getClientConfig', _id: 'doc-b' })
  assert.equal(response.config.system.about, '校园说明')
  assert.equal(response.config.system.glids, undefined)
  assert.equal(response.config.system.privateKey, undefined)
  assert.equal(response.config.glid, undefined)
})
