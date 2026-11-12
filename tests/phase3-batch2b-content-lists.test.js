const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')
const fs = require('node:fs')

function loadCloudFunction(rows, schoolStatus = 'active', relations = {}) {
  const originalLoad = Module._load
  const calls = []
  const command = {
    nin: value => ({ op: 'nin', value }), in: value => ({ op: 'in', value }),
    lte: value => ({ op: 'lte', value }), gt: value => ({ op: 'gt', value }),
    neq: value => ({ op: 'neq', value }), eq: value => ({ op: 'eq', value }),
    and: value => ({ op: 'and', value }), or: value => ({ op: 'or', value }),
    elemMatch: value => ({ op: 'elemMatch', value })
  }
  const db = {
    command,
    RegExp: value => value,
    collection(name) {
      calls.push(['collection', name])
      return {
        doc(id) { return { async get() {
          if (name === 'schools') return { data: { _id: id, id, status: schoolStatus } }
          throw new Error('unexpected doc read')
        } } },
        where(query) {
          calls.push(['where', name, query])
          let offset = 0
          let pageSize = Infinity
          const chain = {
            field() { return chain }, limit(value) { pageSize = value; calls.push(['limit', value]); return chain },
            skip(value) { offset = value; calls.push(['skip', value]); return chain },
            orderBy(field) { calls.push(['orderBy', field]); return chain },
            async get() {
              if (name === 'users') return { data: [{ _id: 'actor-document', userId: 'legacy-actor' }] }
              if (name === 'post_likes' || name === 'post_bookmarks') {
                const seed = name === 'post_likes' ? (relations.likes || {}) : (relations.bookmarks || {})
                const idFilter = query.postId && query.postId.value
                const postIds = Array.isArray(idFilter) ? idFilter : Object.keys(seed)
                return {
                  data: postIds.filter(postId => seed[postId]).map(postId => ({ userId: query.userId, postId }))
                }
              }
              return { data: rows.filter(row => row.schoolId === query.schoolId).slice(offset, offset + pageSize) }
            }
          }
          return chain
        }
      }
    }
  }
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return {
      init() {}, DYNAMIC_CURRENT_ENV: 'test', database: () => db,
      getWXContext: () => ({ OPENID: 'actor-openid' })
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  const file = path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js')
  delete require.cache[file]
  try { return { api: require(file), calls } } finally { Module._load = originalLoad }
}

test('one list read returns public cards and actor flags without private fields', async () => {
  const row = {
    _id: 'p1', schoolId: 'a', time: 10, postType: 'order', _openid: 'owner-secret',
    ss_xx: {
      nr: '公开正文', tp: ['image'],
      jubao: [['reporter'], 1], huifunr: [{ name: '评论者', wbnr: '公开评论', pldianzannb: 1, plrid: 'internal' }],
      orderdetail: { openlocationtitle: '帮取件', ordertitle: '取件', jg: '5', takeorder: false,
        lianxi: 'private-phone', weixin: 'private-wechat', starPOINT: 'private-start',
        endPOINT: 'private-end', takeorderphone: 'private-taker', takeorderid: 'internal-taker' }
    }
  }
  const { api, calls } = loadCloudFunction([row, { ...row, _id: 'p2', schoolId: 'b' }], 'active', { likes: { p1: true }, bookmarks: { p1: true } })
  const response = await api.main({ action: 'list', scope: 'home', schoolId: 'a',
    contentType: 'all', sort: 'time', since: 0, skip: 0, limit: 20 })
  assert.equal(response.success, true)
  assert.equal(response.list.length, 1)
  assert.equal(response.list[0].love, true)
  assert.equal(response.list[0].bookmarked, true)
  assert.equal(response.list[0].ss_xx.huifunr.length, 0, '旧帖子无 V2 评论时必须显示空预览')
  const serialized = JSON.stringify(response)
  for (const secret of ['private-phone', 'private-wechat', 'private-start', 'private-end',
    'private-taker', 'owner-secret', 'reporter', 'internal-taker', 'dianzanid', 'Mazhu']) {
    assert.equal(serialized.includes(secret), false, secret)
  }
  assert.equal(calls.filter(call => call[0] === 'where' && call[1] === 'users').length, 1)
  assert.equal(calls.filter(call => call[0] === 'where' && call[1] === 'ss').length, 1)
  assert.equal(calls.find(call => call[0] === 'skip')[1], 0)
  assert.equal(calls.find(call => call[0] === 'limit' && call[1] === 20)[1], 20)
})

test('invalid school, sort and pagination fail before content query', async () => {
  const { api, calls } = loadCloudFunction([], 'preparing')
  const base = { action: 'list', scope: 'home', schoolId: 'a', contentType: 'all', sort: 'time' }
  assert.equal((await api.main({ ...base, limit: 100 })).errCode, 'INVALID_PAGINATION')
  assert.equal((await api.main({ ...base, sort: 'rating' })).errCode, 'INVALID_SORT')
  assert.equal((await api.main({ ...base, schoolId: '' })).errCode, 'INVALID_ARGUMENT')
  assert.equal(calls.filter(call => call[0] === 'where' && call[1] === 'ss').length, 0)
  assert.equal((await api.main({ ...base, limit: 20 })).success, true)
})

test('twenty cards still use one user lookup and one content query', async () => {
  const rows = Array.from({ length: 20 }, (_, index) => ({
    _id: `p${index}`, schoolId: 'a', time: 100 - index,
    ss_xx: { nr: `post ${index}` }
  }))
  const likes = {}
  rows.forEach((row, index) => { if (index % 2 === 0) likes[row._id] = true })
  const { api, calls } = loadCloudFunction(rows, 'active', { likes })
  const response = await api.main({ action: 'list', scope: 'board', schoolId: 'a',
    board: '校园', sort: 'time', since: 0, skip: 0, limit: 20 })
  assert.equal(response.list.length, 20)
  assert.equal(response.list[0].love, true)
  assert.equal(response.list[1].love, false)
  assert.equal(calls.filter(call => call[0] === 'where' && call[1] === 'users').length, 1)
  assert.equal(calls.filter(call => call[0] === 'where' && call[1] === 'ss').length, 1)
})

test('stable offset pages do not repeat or omit cards', async () => {
  const rows = Array.from({ length: 25 }, (_, index) => ({
    _id: `p${index}`, schoolId: 'a', time: 100 - index,
    ss_xx: { nr: `post ${index}` }
  }))
  const { api } = loadCloudFunction(rows)
  const args = { action: 'list', scope: 'board', schoolId: 'a', board: '校园',
    sort: 'time', since: 0, limit: 20 }
  const first = await api.main({ ...args, skip: 0 })
  const second = await api.main({ ...args, skip: 20 })
  const ids = first.list.concat(second.list).map(row => row._id)
  assert.equal(ids.length, 25)
  assert.equal(new Set(ids).size, 25)
})

test('client list paths use Services while detail and edit reads remain for Batch 2-C', () => {
  const root = path.resolve(__dirname, '../miniprogram')
  for (const file of ['services/home-service.js', 'services/content-list-service.js']) {
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    assert.doesNotMatch(source, /collection\(['"](?:ss|tianmeizhoubian)['"]\)/, file)
  }
  assert.match(fs.readFileSync(path.join(root, 'services/post-service.js'), 'utf8'), /function getPost\(/)
})
