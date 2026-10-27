const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

const ID = letter => `usr_${letter.repeat(32)}`

function loadLogin(records, posts, getOpenid, options = {}) {
  const originalLoad = Module._load
  const users = new Map(records.map(user => [user._id, { ...user }]))
  const referrals = new Map()
  const collection = name => ({
    where(query) {
      return { limit() { return this }, async get() {
        if (name === 'users') return { data: [...users.values()].filter(row =>
          Object.entries(query).every(([key, value]) => row[key] === value)) }
        return { data: [] }
      } }
    },
    doc(id) {
      return {
        async get() {
          if (name === 'schools') return { data: { _id: id, status: 'active' } }
          if (name === 'users') return { data: { ...users.get(id) } }
          if (name === 'ss') {
            const post = posts[id]
            if (!post) throw Object.assign(new Error('not found'), { code: 'DOCUMENT_NOT_FOUND' })
            return { data: post }
          }
          if (name === 'host_referral_events') return { data: referrals.get(id) || null }
          throw new Error(`unexpected read: ${name}`)
        },
        async update({ data }) {
          if (name !== 'users') throw new Error(`unexpected update: ${name}`)
          const row = users.get(id)
          for (const [key, value] of Object.entries(data)) {
            if (key.includes('.')) {
              const [parent, child] = key.split('.')
              row[parent] = row[parent] || {}
              row[parent][child] = value
            } else row[key] = value
          }
        },
        async set({ data }) {
          if (name !== 'host_referral_events') throw new Error(`unexpected set: ${name}`)
          referrals.set(id, { _id: id, ...data })
        }
      }
    }
  })
  const db = { command: { in: values => ({ $in: values }) }, collection,
    async runTransaction(callback) {
      if (options.failNextTransaction) {
        options.failNextTransaction = false
        throw new Error('transient transaction error')
      }
      return callback({ collection })
    } }
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return {
      init() {}, DYNAMIC_CURRENT_ENV: 'test', database: () => db,
      getWXContext: () => ({ OPENID: getOpenid() })
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  const file = path.resolve(__dirname, '../cloudfunctions/login/index.js')
  delete require.cache[file]
  try { return { main: require(file).main, users, referrals } }
  finally { Module._load = originalLoad }
}

test('首次注册可归因给普通已注册分享者，重复提交不覆盖第一次归因', async () => {
  const inviter = ID('a'), newcomer = ID('b'), other = ID('c')
  const { main, users, referrals } = loadLogin([
    { _id: 'new', userId: newcomer, _openid: 'new-openid', registrationCompleted: false },
    { _id: 'inviter', userId: inviter, _openid: 'inviter-openid', registrationCompleted: true },
    { _id: 'other', userId: other, _openid: 'other-openid', registrationCompleted: true }
  ], { 'post-123': { schoolId: 'A', status: 'active' } }, () => 'new-openid')
  const first = await main({ action: 'updateProfile', schoolId: 'A', registrationCompleted: true,
    inviterUserId: inviter, sourcePostId: 'post-123', profile: { username: '新同学' } })
  assert.equal(first.success, true)
  assert.equal(users.get('new').registrationCompleted, true)
  assert.equal(referrals.size, 1)
  assert.equal(referrals.get(`ref_${newcomer}`).inviterUserId, inviter)
  assert.equal(referrals.get(`ref_${newcomer}`).schoolId, 'A')
  await main({ action: 'updateProfile', schoolId: 'A', registrationCompleted: true,
    inviterUserId: other, sourcePostId: 'post-123', profile: { username: '改名' } })
  assert.equal(referrals.size, 1)
  assert.equal(referrals.get(`ref_${newcomer}`).inviterUserId, inviter)
})

test('自邀、无效分享帖和未注册分享者不产生贡献，注册仍成功', async () => {
  const own = ID('d'), invalid = ID('e'), unregistered = ID('f')
  let openid = 'own'
  const { main, referrals } = loadLogin([
    { _id: 'own', userId: own, _openid: 'own', registrationCompleted: false },
    { _id: 'invalid', userId: invalid, _openid: 'invalid', registrationCompleted: false },
    { _id: 'unregistered', userId: unregistered, _openid: 'unregistered', registrationCompleted: false }
  ], { 'post-hidden': { schoolId: 'A', status: 'hidden' } }, () => openid)
  assert.equal((await main({ action: 'updateProfile', schoolId: 'A', registrationCompleted: true,
    inviterUserId: own, sourcePostId: 'post-hidden' })).success, true)
  openid = 'invalid'
  assert.equal((await main({ action: 'updateProfile', schoolId: 'A', registrationCompleted: true,
    inviterUserId: own, sourcePostId: 'post-missing' })).success, true)
  openid = 'unregistered'
  assert.equal((await main({ action: 'updateProfile', schoolId: 'A', registrationCompleted: true,
    inviterUserId: invalid, sourcePostId: 'post-hidden' })).success, true)
  assert.equal(referrals.size, 0)
})

test('归因事务暂时失败不阻断注册，下次读取本人资料时补偿且只记一次', async () => {
  const inviter = ID('a'), newcomer = ID('b')
  const options = { failNextTransaction: true }
  const { main, users, referrals } = loadLogin([
    { _id: 'new', userId: newcomer, _openid: 'new-openid', registrationCompleted: false, userinfo: { login: true } },
    { _id: 'inviter', userId: inviter, _openid: 'inviter-openid', registrationCompleted: true }
  ], { 'post-123': { schoolId: 'A', status: 'active' } }, () => 'new-openid', options)
  const first = await main({ action: 'updateProfile', schoolId: 'A', registrationCompleted: true,
    inviterUserId: inviter, sourcePostId: 'post-123' })
  assert.equal(first.success, true)
  assert.equal(referrals.size, 0)
  assert.ok(users.get('new').pendingReferral)
  await main({ action: 'getUserUpdates' })
  assert.equal(referrals.size, 1)
  assert.equal(users.get('new').pendingReferral, null)
  await main({ action: 'getUserUpdates' })
  assert.equal(referrals.size, 1)
})
