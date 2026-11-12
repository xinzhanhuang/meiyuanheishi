const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const actorId = 'legacy-actor'
const rows = [
  { _id: 'a-post', schoolId: 'A', postType: 'post', time: 10, authorSchoolId: 'A', votepeopleNumber: 2, isEnd: false,
    status: 'active', moderationStatus: 'active', _openid: 'secret',
    ss_xx: { nr: '普通置顶', look: 20, orderdetail: { openlocationtitle: '' }, jubao: [[], 0], tp: ['photo.jpg', 'animation.gif'], huifunr: [{ wbnr: '评论预览' }] } },
  { _id: 'a-legacy', schoolId: 'A', time: 11,
    ss_xx: { look: 20, orderdetail: { openlocationtitle: '' }, jubao: [[], 0], tp: ['old.gif'], huifunr: [{ wbnr: '旧评论' }] } },
  { _id: 'a-reported', schoolId: 'A', postType: 'post', time: 11,
    ss_xx: { look: 1, orderdetail: { openlocationtitle: '' }, jubao: [[], 10] } },
  { _id: 'a-order', schoolId: 'A', postType: 'order', time: 12,
    ss_xx: { nr: '派单', look: 100, orderdetail: { openlocationtitle: '帮取件', lianxi: 'private-phone' }, jubao: [[], 0] } },
  { _id: 'b-post', schoolId: 'B', postType: 'post', time: 13,
    ss_xx: { nr: 'B校置顶', look: 30, orderdetail: { openlocationtitle: '' }, jubao: [[], 0] } },
  { _id: 'p-post', schoolId: 'P', postType: 'post', time: 14,
    ss_xx: { nr: '筹备校置顶', look: 5, orderdetail: { openlocationtitle: '' }, jubao: [[], 0] } }
]

function getPath(value, path) {
  return path.split('.').reduce((item, key) => item == null ? undefined : item[key], value)
}
function setPath(value, path, item) {
  const keys = path.split('.')
  let target = value
  for (const key of keys.slice(0, -1)) target = target[key] || (target[key] = {})
  target[keys[keys.length - 1]] = item
}
function project(row, fields) {
  if (!fields) return row
  const result = {}
  for (const [path, enabled] of Object.entries(fields)) {
    if (!enabled) continue
    const value = getPath(row, path)
    if (value !== undefined) setPath(result, path, value)
  }
  return result
}

function loadCloudFunction(openid) {
  const calls = []
  const command = {
    in: value => ({ op: 'in', value }), nin: value => ({ op: 'nin', value }),
    lte: value => ({ op: 'lte', value }), gt: value => ({ op: 'gt', value }),
    eq: value => ({ op: 'eq', value }), neq: value => ({ op: 'neq', value })
  }
  const db = {
    command,
    collection(name) {
      return {
        doc(id) { return { async get() {
          calls.push(['get', name])
          if (name === 'schools') return { data: { _id: id, id, status: id === 'P' ? 'preparing' : 'active' } }
          throw new Error('unexpected doc read')
        } } },
        where(where) {
          calls.push(['where', name, where])
          let fields = null
          let skip = 0
          let limit = 20
          const order = []
          const query = {
            field(value) { fields = value; calls.push(['field', name, value]); return query },
            limit(value) { limit = value; return query },
            skip(value) { skip = value; return query },
            orderBy(key, direction) { order.push([key, direction]); calls.push(['orderBy', name, key, direction]); return query },
            async get() {
              calls.push(['get', name])
              if (name === 'users') return { data: [{ _id: 'actor-document', userId: actorId }] }
              if (name === 'post_likes' || name === 'post_bookmarks') {
                const ids = (where.postId && where.postId.value) || []
                const seeded = ['a-post', 'b-post']
                return { data: ids.filter(id => seeded.includes(id)).map(id => ({ userId: where.userId, postId: id })) }
              }
              assert.equal(name, 'ss')
              const filtered = rows.filter(row => row.schoolId === where.schoolId &&
                row.time > where.time.value && row.ss_xx.orderdetail.openlocationtitle === '' &&
                row.ss_xx.jubao[1] <= where['ss_xx.jubao.1'].value)
              filtered.sort((a, b) => {
                for (const [key, direction] of order) {
                  const left = getPath(a, key)
                  const right = getPath(b, key)
                  if (left !== right) return (left < right ? -1 : 1) * (direction === 'desc' ? -1 : 1)
                }
                return 0
              })
              return { data: filtered.slice(skip, skip + limit).map(row => project(row, fields)) }
            }
          }
          return query
        }
      }
    }
  }
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return { init() {}, DYNAMIC_CURRENT_ENV: 'test', database: () => db, getWXContext: () => ({ OPENID: openid }) }
    return originalLoad.call(this, request, parent, isMain)
  }
  const file = require.resolve('../cloudfunctions/getPublicContent/index.js')
  delete require.cache[file]
  try { return { api: require(file), calls } } finally { Module._load = originalLoad }
}

const request = schoolId => ({ action: 'list', scope: 'pinned', schoolId, sort: 'likes', since: 0, skip: 0, limit: 5 })

test('pre-change snapshot: A-school pinned response excludes dispatch, media and comments', async () => {
  const { api, calls } = loadCloudFunction('trusted-openid')
  const result = await api.main(request('A'))
  assert.deepEqual(result, { success: true, hasMore: false, list: [
    { _id: 'a-post', schoolId: 'A', postType: 'post', time: 10, authorSchoolId: 'A', votepeopleNumber: 2, isEnd: false,
      ss_xx: { nr: '普通置顶', look: 20, orderdetail: { openlocationtitle: '' } }, love: true, bookmarked: true },
    { _id: 'a-legacy', schoolId: 'A', time: 11,
      ss_xx: { look: 20, orderdetail: { openlocationtitle: '' } }, love: false, bookmarked: false }
  ] })
  assert.deepEqual(result.list.map(item => item._id), ['a-post', 'a-legacy'])
  assert.equal(JSON.stringify(result).includes('private-phone'), false)
  assert.equal(JSON.stringify(result).includes('animation.gif'), false)
  assert.equal(JSON.stringify(result).includes('评论预览'), false)
  assert.equal(calls.filter(call => call[0] === 'get' && call[1] === 'ss').length, 1)
  assert.equal(calls.filter(call => call[0] === 'get' && call[1] === 'users').length, 1)
  assert.equal(calls.filter(call => call[0] === 'get' && call[1] === 'schools').length, 1)
  const projection = calls.find(call => call[0] === 'field' && call[1] === 'ss')
  assert.ok(projection, '置顶查询应使用数据库字段投影')
  assert.deepEqual(Object.keys(projection[2]).sort(), [
    '_id', 'schoolId', 'postType', 'time', 'authorSchoolId', 'authorType', 'votepeopleNumber', 'isEnd',
    'ss_xx.nr', 'ss_xx.look'
  ].sort())
  assert.deepEqual(calls.filter(call => call[0] === 'orderBy' && call[1] === 'ss').map(call => [call[2], call[3]]),
    [['ss_xx.look', 'desc'], ['_id', 'desc']])
})

test('pre-change snapshot: anonymous, B-school and preparing-school pinned responses', async () => {
  const anonymous = loadCloudFunction('')
  const a = await anonymous.api.main(request('A'))
  assert.equal(a.list[0].love, false)
  assert.equal(a.list[0].bookmarked, false)
  assert.equal(anonymous.calls.filter(call => call[1] === 'users').length, 0)
  const b = await loadCloudFunction('trusted-openid').api.main(request('B'))
  assert.deepEqual(b.list.map(item => item._id), ['b-post'])
  assert.equal(b.list[0].love, true)
  const preparing = await loadCloudFunction('trusted-openid').api.main(request('P'))
  assert.deepEqual(preparing.list.map(item => item._id), ['p-post'])
})

test('pre-change snapshot: pagination and invalid request behavior', async () => {
  const { api } = loadCloudFunction('trusted-openid')
  const page = await api.main({ ...request('A'), limit: 1, skip: 1 })
  assert.deepEqual(page.list.map(item => item._id), ['a-legacy'])
  assert.equal(page.hasMore, true)
  assert.equal((await api.main({ ...request('A'), limit: 21 })).errCode, 'INVALID_PAGINATION')
})
