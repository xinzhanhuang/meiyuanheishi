const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

function fixture() {
  const users = [
    { _id: 'owner-doc', userId: 'owner-id', _openid: 'owner-openid', ban: false,
      weiguinb: 6, wenzhang: [], message: [] },
    ...['a', 'b', 'c'].map(id => ({ _id: `reporter-${id}`, userId: `user-${id}`, _openid: `openid-${id}` })),
    { _id: 'hq-doc', userId: 'hq-id', _openid: 'hq-openid' }
  ]
  const posts = [
    { _id: 'post-1', schoolId: 'A', postType: 'post', status: 'active',
      ss_xx: { schoolId: 'A', lzid: 'owner-id', nr: '普通帖', jubao: [[], 8] } },
    { _id: 'post-2', schoolId: 'A', postType: 'post', status: 'active',
      ss_xx: { schoolId: 'A', lzid: 'owner-id', nr: '另一普通帖', jubao: [[], 9] } },
    { _id: 'order-1', schoolId: 'A', postType: 'order', status: 'active',
      ss_xx: { schoolId: 'A', lzid: 'owner-id', jubao: [[], 9], orderdetail: { openlocationtitle: '取件' } } }
  ]
  const around = [{ _id: 'around-1', schoolId: 'A', ss_xx: { schoolId: 'A', lzid: 'owner-doc', jubao: [[], 9] } }]
  const logs = []
  const writes = []
  let openid = 'openid-a'
  let queue = Promise.resolve()
  const copy = value => value == null ? value : JSON.parse(JSON.stringify(value))
  const apply = (row, data, name) => {
    writes.push({ name, fields: Object.keys(data) })
    for (const [key, value] of Object.entries(data)) {
      if (key === 'ss_xx.jubao') row.ss_xx.jubao = copy(value)
      else row[key] = copy(value)
    }
  }
  const db = {
    collection(name) {
      if (name === 'user_restrictions') return { where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }
      if (name === 'system') return { doc: () => ({ get: async () => ({ data: { system: { glids: ['hq-doc'] } } }) }) }
      if (name === 'admin_roles') return { where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }
      if (name === 'admin_logs') return { add: async ({ data }) => { logs.push(copy(data)); writes.push({ name, fields: Object.keys(data) }) } }
      const rows = name === 'users' ? users : name === 'ss' ? posts : name === 'tianmeizhoubian' ? around : null
      if (!rows) throw new Error(`unexpected collection: ${name}`)
      return {
        where: query => ({ limit: () => ({ get: async () => ({ data: rows.filter(row =>
          Object.entries(query).every(([key, value]) => row[key] === value)).map(copy) }) }) }),
        doc(id) { return {
          get: async () => ({ data: copy(rows.find(row => row._id === id) || null) }),
          update: async ({ data }) => {
            const row = rows.find(item => item._id === id)
            if (!row) throw new Error('missing document')
            apply(row, data, name)
          }
        } }
      }
    },
    command: { inc: number => number },
    runTransaction(fn) {
      const current = queue.then(() => fn({ collection: name => db.collection(name) }))
      queue = current.catch(() => {})
      return current
    }
  }
  const cloud = { DYNAMIC_CURRENT_ENV: 'memory', init() {}, database: () => db,
    getWXContext: () => ({ OPENID: openid }) }
  function load(name) {
    const original = Module._load
    Module._load = function (request, parent, main) {
      if (request === 'wx-server-sdk') return cloud
      if (request === './notification-signal') return { bumpForDocumentId: async () => {} }
      return original.call(this, request, parent, main)
    }
    const file = path.resolve(__dirname, `../cloudfunctions/${name}/index.js`)
    delete require.cache[file]
    try { return require(file) } finally { Module._load = original }
  }
  return { users, posts, around, logs, writes, load, setActor: id => { openid = id } }
}

const report = (api, id = 'post-1', type = 'ss') => api.main({ id, type, schoolId: 'A' })

test('第9次不隐藏；第10次隐藏、通知、历史计数同步，但不会自动封禁高违规作者', async () => {
  const f = fixture()
  f.users[0].wenzhang = [{ id: 'post-1', weigui: false }]
  const api = f.load('jubao')
  const ninth = await report(api)
  assert.equal(ninth.total, 9)
  assert.equal(f.posts[0].status, 'active')
  assert.equal(f.users[0].message.length, 0)
  assert.equal(f.users[0].ban, false)
  f.setActor('openid-b')
  const tenth = await report(api)
  assert.equal(tenth.total, 10)
  assert.equal(f.posts[0].status, 'hidden')
  assert.equal(f.posts[0].moderationStatus, 'hidden')
  assert.equal(f.posts[0].moderationSource, 'report_threshold')
  assert.equal(f.users[0].message.length, 1)
  assert.match(f.users[0].message[0].moderationReason, /10次/)
  assert.equal(f.users[0].wenzhang[0].weigui, true)
  assert.equal(f.users[0].weiguinb, 7)
  assert.equal(f.users[0].ban, false)
  assert.equal(f.writes.filter(w => w.name === 'users').every(w => !w.fields.includes('ban')), true)
})

test('重复举报拒绝且不新增通知或违规计数；跨帖子累计不触发封号', async () => {
  const f = fixture()
  const api = f.load('jubao')
  await report(api)
  const before = f.writes.length
  assert.equal((await report(api)).code, 'ALREADY_REPORTED')
  assert.equal(f.writes.length, before)
  f.setActor('openid-b')
  await report(api)
  f.setActor('openid-c')
  await report(api, 'post-2')
  assert.equal(f.users[0].weiguinb, 8)
  assert.equal(f.users[0].ban, false)
  assert.equal(f.users[0].message.length, 2)
  assert.equal(f.posts[1].status, 'hidden')
})

test('同帖并发有效举报在事务序列化下只触发一次阈值通知', async () => {
  const f = fixture()
  const api = f.load('jubao')
  const first = report(api)
  f.setActor('openid-b')
  const second = report(api)
  const results = await Promise.all([first, second])
  assert.deepEqual(results.map(r => r.total).sort((a, b) => a - b), [9, 10])
  assert.equal(f.posts[0].ss_xx.jubao[1], 10)
  assert.equal(f.posts[0].status, 'hidden')
  assert.equal(f.users[0].message.length, 1)
  assert.equal(f.users[0].weiguinb, 7)
  assert.equal(f.users[0].ban, false)
})

test('退役的 jubaoplus 对帖子和账号均不产生写入', async () => {
  const f = fixture()
  f.setActor('hq-openid')
  f.users[0].ban = true
  const result = await report(f.load('jubaoplus'))
  assert.equal(result.code, 'FEATURE_NOT_AVAILABLE')
  assert.equal(f.posts[0].status, 'active')
  assert.equal(f.users[0].ban, true)
  assert.equal(f.logs.length, 0)
  assert.equal(f.writes.length, 0)
})

test('派单和周边仍在第10次保留旧标记通知行为，不自动改变帖子状态或封禁账号', async () => {
  const f = fixture()
  const api = f.load('jubao')
  const order = await report(api, 'order-1')
  assert.equal(order.total, 10)
  assert.equal(f.posts[2].status, 'active')
  assert.equal(f.users[0].message.length, 1)
  f.setActor('openid-b')
  const around = await report(api, 'around-1', 'tianmeizhoubian')
  assert.equal(around.total, 10)
  assert.equal(f.around[0].status, undefined)
  assert.equal(f.users[0].message.length, 2)
  assert.equal(f.users[0].ban, false)
  assert.equal(f.writes.filter(w => w.name === 'users').every(w => !w.fields.includes('ban')), true)
})

