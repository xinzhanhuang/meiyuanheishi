const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

function loadLogin(records, roles, referralEvents, getOpenid) {
  const originalLoad = Module._load
  const users = new Map(records.map(user => [user._id, { ...user }]))
  const referrals = new Map(referralEvents.map(r => [r._id, { ...r }]))
  const adminRoles = roles.slice()

  const collection = name => ({
    where(query) {
      return {
        limit() { return this },
        async get() {
          if (name === 'admin_roles') {
            const matched = adminRoles.filter(r => Object.keys(query).every(k => r[k] === query[k]))
            return { data: matched }
          }
          if (name === 'users') {
            return { data: [...users.values()].filter(u => Object.keys(query).every(k => u[k] === query[k])) }
          }
          return { data: [] }
        }
      }
    },
    doc(id) {
      return {
        async get() {
          if (name === 'system') {
            return { data: { open_schools: ['A', 'B'] } }
          }
          if (name === 'schools') {
            return { data: { _id: id, status: 'active' } }
          }
          if (name === 'users') {
            if (!users.has(id)) throw new Error('USER_NOT_FOUND')
            return { data: { ...users.get(id) } }
          }
          if (name === 'host_referral_events') {
            return { data: referrals.get(id) || null }
          }
          throw new Error(`collection not found: ${name}`)
        },
        async update({ data }) {
          if (name === 'users') {
            if (!users.has(id)) throw new Error('USER_NOT_FOUND')
            const row = users.get(id)
            for (const [k, v] of Object.entries(data)) {
              if (k.includes('.')) {
                const [p1, p2] = k.split('.')
                row[p1] = row[p1] || {}
                row[p1][p2] = v
              } else {
                row[k] = v
              }
            }
            users.set(id, row)
            return
          }
          throw new Error(`doc update unexpected: ${name}`)
        },
        async set({ data }) {
          if (name === 'host_referral_events') {
            referrals.set(id, { _id: id, ...data })
            return
          }
          throw new Error(`doc set unexpected: ${name}`)
        }
      }
    },
    async add({ data }) {
      if (name === 'host_referral_events') {
        referrals.set(data._id, { ...data })
        return { _id: data._id }
      }
      throw new Error(`collection add unexpected: ${name}`)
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
  try {
    const login = require(file)
    return { main: login.main, users, referrals }
  } finally {
    Module._load = originalLoad
  }
}

test('P1-2 新用户首次完成注册成功归因给本校有效小主持，以 ref_${userId} 幂等防重', async () => {
  const users = [
    { _id: 'doc-new', userId: 'user-new', _openid: 'openid-new', registrationCompleted: false, schoolId: '' },
    { _id: 'doc-host-a', userId: 'host-user-a', _openid: 'openid-host-a', registrationCompleted: true, schoolId: 'A' }
  ]
  const roles = [
    { _id: 'grant-host-a', userId: 'host-user-a', schoolId: 'A', role: 'small_host', active: true, schemaVersion: 2 }
  ]
  const referrals = []
  let openid = 'openid-new'

  const { main, users: userMap, referrals: refMap } = loadLogin(users, roles, referrals, () => openid)

  // 1. 新用户首次注册，带入 host-user-a 的邀请
  const regRes = await main({
    action: 'updateProfile',
    schoolId: 'A',
    registrationCompleted: true,
    inviterUserId: 'host-user-a',
    sourcePostId: 'post-123',
    profile: { username: '新同学' }
  })
  assert.equal(regRes.success, true)
  assert.equal(userMap.get('doc-new').registrationCompleted, true)
  assert.equal(userMap.get('doc-new').schoolId, 'A')

  // 验证归因事件已生成
  assert.equal(refMap.size, 1)
  const event = refMap.get('ref_user-new')
  assert.ok(event)
  assert.equal(event.inviteeUserId, 'user-new')
  assert.equal(event.inviterUserId, 'host-user-a')
  assert.equal(event.schoolId, 'A')
  assert.equal(event.sourcePostId, 'post-123')

  // 2. 已经完成注册的用户重复提交注册信息或不同邀请者 -> 不会再次记录归因
  await main({
    action: 'updateProfile',
    schoolId: 'A',
    registrationCompleted: true,
    inviterUserId: 'other-user',
    profile: { username: '改名字' }
  })
  assert.equal(refMap.size, 1) // 依然只有 1 条
  assert.equal(refMap.get('ref_user-new').inviterUserId, 'host-user-a') // 未被篡改
})

test('P1-2 防自邀、防跨校邀请与非主持人伪造', async () => {
  const users = [
    { _id: 'doc-user-1', userId: 'user-1', _openid: 'openid-1', registrationCompleted: false, schoolId: '' },
    { _id: 'doc-user-2', userId: 'user-2', _openid: 'openid-2', registrationCompleted: false, schoolId: '' },
    { _id: 'doc-user-3', userId: 'user-3', _openid: 'openid-3', registrationCompleted: false, schoolId: '' }
  ]
  const roles = [
    // 只有 host-b 在 B 校有小主持权限
    { _id: 'grant-host-b', userId: 'host-user-b', schoolId: 'B', role: 'small_host', active: true, schemaVersion: 2 }
  ]
  const referrals = []
  let openid = 'openid-1'

  const { main, referrals: refMap } = loadLogin(users, roles, referrals, () => openid)

  // 1. 自邀（邀请人填自己本人） -> 注册成功，但忽略归因
  openid = 'openid-1'
  const selfRes = await main({
    action: 'updateProfile',
    schoolId: 'A',
    registrationCompleted: true,
    inviterUserId: 'user-1'
  })
  assert.equal(selfRes.success, true)
  assert.equal(refMap.size, 0)

  // 2. 跨校小主持（B 校小主持不能在 A 校拉新计分） -> 注册成功，但忽略归因
  openid = 'openid-2'
  const crossRes = await main({
    action: 'updateProfile',
    schoolId: 'A',
    registrationCompleted: true,
    inviterUserId: 'host-user-b'
  })
  assert.equal(crossRes.success, true)
  assert.equal(refMap.size, 0)

  // 3. 非主持人普通用户邀请 -> 注册成功，但忽略归因
  openid = 'openid-3'
  const regularRes = await main({
    action: 'updateProfile',
    schoolId: 'A',
    registrationCompleted: true,
    inviterUserId: 'ordinary-user-xyz'
  })
  assert.equal(regularRes.success, true)
  assert.equal(refMap.size, 0)
})
