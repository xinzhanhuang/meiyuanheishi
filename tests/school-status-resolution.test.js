const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

function createFixture(initialRows = {}) {
  const rows = {
    users: {
      'user_normal_doc': {
        _id: 'user_normal_doc',
        userId: 'user_normal',
        _openid: 'openid_normal',
        homeSchoolId: 'tjarts',
        phone: '13800000001',
        userinfo: { username: '普通学生', userphoto: '/avatar.png' },
        message: [],
        dzmessage: []
      },
      ...initialRows.users
    },
    schools: {
      'tjarts': { _id: 'tjarts', id: 'tjarts', schoolId: 'tjarts', status: 'active' },
      ...initialRows.schools
    },
    ss: {
      'post_active': {
        _id: 'post_active',
        schoolId: 'tjarts',
        status: 'active',
        moderationStatus: 'active',
        ss_xx: {
          lzid: 'user_normal',
          nr: '天美正常帖子',
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: [],
          huifunb: 0
        }
      },
      ...initialRows.ss
    },
    user_restrictions: {}
  }

  let currentOpenid = 'openid_normal'

  const command = {
    push: value => ({ operation: 'push', value }),
    pull: value => ({ operation: 'pull', value }),
    inc: value => ({ operation: 'inc', value }),
    in: val => ({ operation: 'in', val })
  }

  const applyUpdate = (target, updateData) => {
    for (const [key, value] of Object.entries(updateData)) {
      if (key === 'ss_xx' && value && typeof value === 'object' && !value.operation) {
        target.ss_xx = target.ss_xx || {}
        applyUpdate(target.ss_xx, value)
        continue
      }
      const parts = key.split('.')
      let curr = target
      for (let i = 0; i < parts.length - 1; i++) {
        curr = curr[parts[i]] = curr[parts[i]] || {}
      }
      const field = parts[parts.length - 1]
      if (value && value.operation === 'push') {
        const toPush = value.value && value.value.each ? value.value.each : [value.value]
        const nextList = Array.isArray(curr[field]) ? [...curr[field], ...toPush] : [...toPush]
        curr[field] = value.value && typeof value.value.slice === 'number' ? nextList.slice(value.value.slice) : nextList
      } else if (value && value.operation === 'inc') {
        curr[field] = (curr[field] || 0) + value.value
      } else {
        curr[field] = value
      }
    }
  }

  function findDoc(name, id) {
    if (rows[name] && rows[name][id]) return rows[name][id]
    if (rows[name]) return Object.values(rows[name]).find(r => r._id === id) || null
    return null
  }

  const db = {
    command,
    collection(name) {
      if (!rows[name]) rows[name] = {}
      return {
        async add({ data }) {
          const id = (data && data._id) || `auto_${Date.now()}_${Math.random().toString(36).slice(2)}`
          rows[name][id] = Object.assign({ _id: id }, data)
          return { id, _id: id, inserted: 1 }
        },
        where(query) {
          const chain = {
            field() { return chain },
            limit() { return chain },
            skip() { return chain },
            orderBy() { return chain },
            async get() {
              const allRows = Object.values(rows[name])
              const filtered = allRows.filter(row => {
                if (query && query.schoolId && row.schoolId !== query.schoolId) return false
                if (query && query.id && row.id !== query.id) return false
                if (query && query.userId && row.userId !== query.userId) return false
                if (query && query._openid && row._openid !== query._openid) return false
                return true
              })
              return { data: filtered }
            },
            async update({ data }) {
              const allRows = Object.values(rows[name])
              const filtered = allRows.filter(row => {
                if (query && query._id && row._id !== query._id) return false
                return true
              })
              filtered.forEach(row => applyUpdate(row, data))
              return { stats: { updated: filtered.length } }
            }
          }
          return chain
        },
        doc(id) {
          return {
            async get() {
              const doc = findDoc(name, id)
              if (!doc) {
                const err = new Error(`Document ${id} not found`)
                err.errCode = -1
                throw err
              }
              return { data: JSON.parse(JSON.stringify(doc)) }
            },
            async update({ data }) {
              const doc = findDoc(name, id)
              if (doc) applyUpdate(doc, data)
              return { stats: { updated: doc ? 1 : 0 } }
            }
          }
        }
      }
    }
  }

  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => db,
    getWXContext: () => ({ OPENID: currentOpenid }),
    openapi: {
      subscribeMessage: {
        send: async () => ({ errCode: 0 })
      }
    }
  }

  return {
    rows,
    setOpenid(openid) { currentOpenid = openid },
    loadFunction(relPath) {
      const fullPath = path.resolve(__dirname, '..', relPath)
      delete require.cache[fullPath]
      const origLoad = Module._load
      Module._load = function (req, parent, isMain) {
        if (req === 'wx-server-sdk') return cloud
        return origLoad.apply(this, arguments)
      }
      try {
        return require(fullPath)
      } finally {
        Module._load = origLoad
      }
    }
  }
}

test('fbpl: 只接受规范学校状态 active', async () => {
  const fixture = createFixture({
    schools: {
      tjarts: { _id: 'tjarts', id: 'tjarts', status: 'active' }
    }
  })
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')
  const res = await fbpl.main({
    postId: 'post_active',
    content: '评论测试',
    schoolId: 'tjarts',
    pinglunnr: { ssid: 'post_active', schoolId: 'tjarts', wbnr: '评论测试' },
    pd: ['', '']
  })
  assert.ok(!res || res.success !== false)
})

test('fbpl: 拒绝旧状态别名、大小写变体和旧 state 字段', async () => {
  for (const school of [
    { status: 'open' },
    { status: 'opened' },
    { status: 'enabled' },
    { status: 'normal' },
    { status: 'online' },
    { status: 'Active ' },
    { status: 'ACTIVE' },
    { status: true },
    { status: 1 },
    { state: 'active' }
  ]) {
    const fixture = createFixture({
      schools: {
        tjarts: { _id: 'tjarts', id: 'tjarts', ...school }
      }
    })
    const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')
    const res = await fbpl.main({
      postId: 'post_active',
      content: '评论测试',
      schoolId: 'tjarts',
      pinglunnr: { ssid: 'post_active', schoolId: 'tjarts', wbnr: '评论测试' },
      pd: ['', '']
    })
    assert.equal(res.success, false)
    assert.equal(res.errCode, 'SCHOOL_NOT_ACTIVE')
  }
})

test('ordernotice: 旧学校状态别名不能开放接单', async () => {
  const fixture = createFixture({
    schools: { tjarts: { _id: 'tjarts', id: 'tjarts', status: 'opened' } }
  })
  const ordernotice = fixture.loadFunction('cloudfunctions/ordernotice/index.js')
  const res = await ordernotice.main({ orderid: 'post_active', schoolId: 'tjarts' })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'SCHOOL_NOT_ACTIVE')
})

test('fbpl: 学校文档 ID 不匹配时拒绝按 id / schoolId 字段回退查询', async () => {
  const fixture = createFixture({
    schools: {
      'uuid-school-123': { _id: 'uuid-school-123', id: 'tjarts', schoolId: 'tjarts', status: 'active' }
    }
  })
  delete fixture.rows.schools['tjarts']
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')
  const res = await fbpl.main({
    postId: 'post_active',
    content: '评论测试',
    schoolId: 'tjarts',
    pinglunnr: { ssid: 'post_active', schoolId: 'tjarts', wbnr: '评论测试' },
    pd: ['', '']
  })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'SCHOOL_NOT_ACTIVE')
})

test('fbpl 和 ordernotice: 学校记录缺失时拒绝操作', async () => {
  const commentFixture = createFixture()
  delete commentFixture.rows.schools.tjarts
  const fbpl = commentFixture.loadFunction('cloudfunctions/fbpl/index.js')
  const commentRes = await fbpl.main({
    postId: 'post_active',
    content: '评论测试',
    schoolId: 'tjarts'
  })
  assert.equal(commentRes.success, false)
  assert.equal(commentRes.errCode, 'SCHOOL_NOT_ACTIVE')

  const orderFixture = createFixture()
  delete orderFixture.rows.schools.tjarts
  const ordernotice = orderFixture.loadFunction('cloudfunctions/ordernotice/index.js')
  const orderRes = await ordernotice.main({ orderid: 'post_active', schoolId: 'tjarts' })
  assert.equal(orderRes.success, false)
  assert.equal(orderRes.errCode, 'SCHOOL_NOT_ACTIVE')
})

test('fbpl: preparing / paused / closed 仍严格拦截并返回 SCHOOL_NOT_ACTIVE', async () => {
  for (const nonActiveStatus of ['preparing', 'paused', 'closed', false]) {
    const fixture = createFixture({
      schools: {
        tjarts: { _id: 'tjarts', id: 'tjarts', status: nonActiveStatus }
      }
    })
    const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')
    const res = await fbpl.main({
      postId: 'post_active',
      content: '评论测试',
      schoolId: 'tjarts',
      pinglunnr: { ssid: 'post_active', schoolId: 'tjarts', wbnr: '评论测试' },
      pd: ['', '']
    })
    assert.equal(res.success, false)
    assert.equal(res.errCode, 'SCHOOL_NOT_ACTIVE')
    assert.equal(res.errMsg, '该校区尚未开放或已暂停运营，无法发表评论')
  }
})

test('plate2: 加载帖子后校准页面的 schoolId', () => {
  const utils = require('../miniprogram/utils/util')
  const post = {
    _id: 'post-1',
    schoolId: 'tjarts',
    ss_xx: { nr: '天美帖子' }
  }
  const normalized = utils.normalizePost(post)
  const postSchoolId = utils.getPostSchoolId(normalized)
  assert.equal(postSchoolId, 'tjarts')
})
