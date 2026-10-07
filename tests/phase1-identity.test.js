const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')
const { newUserId, newUserDocumentId, reserveUserId, isUserId } = require('../cloudfunctions/login/identity')

function loadLogin(records, getOpenid) {
  const originalLoad = Module._load
  const users = new Map(records.map(user => [user._id, { ...user }]))
  const collection = () => ({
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
          if (!users.has(id)) throw new Error('NOT_FOUND')
          return { data: { ...users.get(id) } }
        },
        async update({ data }) {
          if (!users.has(id)) throw new Error('NOT_FOUND')
          users.set(id, { ...users.get(id), ...data })
        }
      }
    },
    async add({ data }) {
      if (users.has(data._id)) throw new Error('DUPLICATE_ID')
      users.set(data._id, { ...data })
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
  try { return { main: require(file).main, users } } finally { Module._load = originalLoad }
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
  assert.equal(first.user._openid, 'openid-a')
  assert.equal(users.size, 1)
})

test('existing test user receives userId without replacing legacy ID', async () => {
  const { main, users } = loadLogin([{ _id: 'legacy-doc', _openid: 'openid-a', phone: 'test', userinfo: { login: true } }], () => 'openid-a')
  const result = await main({ action: 'ensureUser' })
  assert.equal(result.user._id, 'legacy-doc')
  assert.equal(result.user.phone, 'test')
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
  const db = {
    collection() {
      return {
        where({ userId }) { return { limit() { return this }, async get() { return { data: userId.endsWith('01'.repeat(16)) ? [{ _id: 'other' }] : [] } } } },
        doc() { return { async get() { return { data: user } }, async update({ data }) { Object.assign(user, data) } } }
      }
    },
    async runTransaction(fn) { return fn(this) }
  }
  try {
    const result = await reserveUserId(db, 'legacy')
    assert.equal(result, 'usr_' + '02'.repeat(16))
    assert.equal(user.userId, result)
  } finally { crypto.randomBytes = original }
})
