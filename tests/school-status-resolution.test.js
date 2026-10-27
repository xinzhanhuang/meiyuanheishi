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
        curr[field] = Array.isArray(curr[field]) ? [...curr[field], value.value] : [value.value]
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

test('fbpl: 兼容 active、大小写与首尾空格 (Active )', async () => {
  const fixture = createFixture({
    schools: {
      tjarts: { _id: 'tjarts', id: 'tjarts', status: 'Active ' }
    }
  })
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')
  const res = await fbpl.main({
    id: 'post_active',
    schoolId: 'tjarts',
    pinglunnr: { ssid: 'post_active', schoolId: 'tjarts', wbnr: '评论测试' },
    pd: ['', '']
  })
  assert.ok(!res || res.success !== false)
})

test('fbpl: 兼容历史开放字段值 (open / opened / true / 1)', async () => {
  for (const legacyValue of ['open', 'opened', 'enabled', true, 1]) {
    const fixture = createFixture({
      schools: {
        tjarts: { _id: 'tjarts', id: 'tjarts', status: legacyValue }
      }
    })
    const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')
    const res = await fbpl.main({
      id: 'post_active',
      schoolId: 'tjarts',
      pinglunnr: { ssid: 'post_active', schoolId: 'tjarts', wbnr: '评论测试' },
      pd: ['', '']
    })
    assert.ok(!res || res.success !== false, `legacy value [${legacyValue}] should be allowed`)
  }
})

test('fbpl: 兼容文档 _id 为 UUID 但 id / schoolId 字段为 tjarts 的多键查询', async () => {
  const fixture = createFixture({
    schools: {
      'uuid-school-123': { _id: 'uuid-school-123', id: 'tjarts', schoolId: 'tjarts', status: 'active' }
    }
  })
  delete fixture.rows.schools['tjarts']
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')
  const res = await fbpl.main({
    id: 'post_active',
    schoolId: 'tjarts',
    pinglunnr: { ssid: 'post_active', schoolId: 'tjarts', wbnr: '评论测试' },
    pd: ['', '']
  })
  assert.ok(!res || res.success !== false)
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
      id: 'post_active',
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
