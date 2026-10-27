const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')
const fs = require('node:fs')

function loadDetail(row, actorId) {
  const originalLoad = Module._load
  const calls = []
  const db = {
    command: { in: value => value, nin: value => value },
    collection(name) {
      calls.push(name)
      return {
        doc(id) { return { async get() {
          if (name === 'schools') return { data: { _id: id, status: 'preparing' } }
          return { data: row && row._id === id ? row : null }
        } } },
        where() { return { field() { return this }, limit() { return this }, async get() {
          return { data: actorId ? [{ _id: actorId, userId: actorId }] : [] }
        } } }
      }
    }
  }
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return {
      init() {}, DYNAMIC_CURRENT_ENV: 'test', database: () => db,
      getWXContext: () => ({ OPENID: actorId ? 'trusted-openid' : '' })
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  const file = path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js')
  delete require.cache[file]
  try { return { api: require(file), calls } } finally { Module._load = originalLoad }
}

const order = {
  _id: 'p1', schoolId: 'a', postType: 'order', _openid: 'secret-openid',
  ss_xx: {
    lzid: 'owner', nr: '公开正文', dianzanid: ['visitor'], Mazhu: ['visitor'],
    jubao: [['reporter'], 1], huifunr: [{ plrid: 'commenter', name: '评论者', wbnr: '评论',
      dianzhanID: ['visitor'], huifu: [{ plrid: 'replyer', wbnr: '回复' }] }],
    orderdetail: { openlocationtitle: '帮取件', ordertitle: '取件', jg: 5, takeorder: true,
      takeorderid: 'taker', takeorderphone: 'taker-phone', takeordername: '接单者',
      lianxi: 'owner-phone', weixin: 'owner-wechat', starPOINT: 'start-address', endPOINT: 'end-address' }
  }
}

function args(action = 'detail') { return { action, collection: 'ss', contentId: 'p1', schoolId: 'a' } }

test('visitor receives display and own flags without private dispatch fields or participant arrays', async () => {
  const { api } = loadDetail(order, 'visitor')
  const result = await api.main({ ...args(), userId: 'owner', lzid: 'owner', takeorderid: 'taker' })
  assert.equal(result.success, true)
  assert.equal(result.post.love, true)
  assert.equal(result.post.bookmarked, true)
  // 黑市 2.0 评论统一由 getComments (post_comments) 独立加载，详情接口不再返回旧版内嵌评论
  assert.deepEqual(result.post.ss_xx.huifunr, [], 'detailPost huifunr 恒为空数组')
  assert.equal(result.post.isOwner, false)
  for (const value of ['owner-phone', 'owner-wechat', 'start-address', 'end-address', 'taker-phone',
    'secret-openid', 'reporter', 'dianzanid', 'Mazhu', 'dianzhanID', 'takeorderid']) {
    assert.equal(JSON.stringify(result).includes(value), false, value)
  }
})

test('owner and current taker receive permitted fields; reopened order revokes old taker', async () => {
  const ownerResult = await loadDetail(order, 'owner').api.main(args())
  assert.equal(ownerResult.post.ss_xx.orderdetail.takeorderphone, 'taker-phone')
  assert.equal(ownerResult.post.ss_xx.orderdetail.starPOINT, 'start-address')
  const takerResult = await loadDetail(order, 'taker').api.main(args())
  assert.equal(takerResult.post.ss_xx.orderdetail.lianxi, 'owner-phone')
  assert.equal(takerResult.post.ss_xx.orderdetail.takeorderphone, undefined)
  const reopened = { ...order, ss_xx: { ...order.ss_xx,
    orderdetail: { ...order.ss_xx.orderdetail, takeorder: false, takeorderid: '' } } }
  const formerResult = await loadDetail(reopened, 'taker').api.main(args())
  assert.equal(formerResult.post.isCurrentTaker, false)
  assert.equal(formerResult.post.ss_xx.orderdetail.lianxi, undefined)
  assert.equal(formerResult.post.ss_xx.orderdetail.starPOINT, undefined)
})

test('edit requires server resolved owner and school match', async () => {
  assert.equal((await loadDetail(order, 'visitor').api.main(args('edit'))).errCode, 'PERMISSION_DENIED')
  assert.equal((await loadDetail(order, 'owner').api.main(args('edit'))).success, true)
  assert.equal((await loadDetail(order, 'owner').api.main({ ...args(), schoolId: 'b' })).errCode, 'CONTENT_NOT_FOUND')
})

test('ordinary ten-report post is not exposed through public detail, but author can view with isModeratedHidden for appeal', async () => {
  const reported = { ...order, postType: 'post', ss_xx: { ...order.ss_xx, orderdetail: { openlocationtitle: '' }, jubao: [[], 10] } }
  assert.equal((await loadDetail(reported, 'visitor').api.main(args())).errCode, 'CONTENT_NOT_FOUND')
  const ownerResult = await loadDetail(reported, 'owner').api.main(args())
  assert.equal(ownerResult.success, true)
  assert.equal(ownerResult.post.isModeratedHidden, true)
})

test('around editable fields are owner only and public listing fields keep distinct meaning', async () => {
  const nearby = { _id: 'p1', schoolId: 'a', ss_xx: { lzid: 'owner', zilei: 0,
    nr: '店铺', lianxi: 'business-contact', weizhi: 'business-address', latitude: 1.2, longitude: 2.3,
    fujian: [{ name: 'private', fileID: 'file-secret' }] } }
  const query = { ...args(), collection: 'tianmeizhoubian' }
  const publicResult = await loadDetail(nearby, 'visitor').api.main(query)
  assert.equal(publicResult.post.ss_xx.lianxi, 'business-contact')
  assert.equal(publicResult.post.ss_xx.weizhi, 'business-address')
  assert.equal(publicResult.post.ss_xx.fujian[0].fileID, 'file-secret')
  assert.equal((await loadDetail(nearby, 'visitor').api.main({ ...query, action: 'edit' })).errCode, 'PERMISSION_DENIED')
  assert.equal((await loadDetail(nearby, 'owner').api.main({ ...query, action: 'edit' })).post.ss_xx.fujian[0].fileID, 'file-secret')
})

test('around dispatch contact remains restricted despite a public listing contact field', async () => {
  const nearbyOrder = { _id: 'p1', schoolId: 'a', ss_xx: { lzid: 'owner', zilei: 0,
    lianxi: 'listing-contact', weizhi: 'listing-place',
    orderdetail: { openlocationtitle: '派单', takeorder: true, takeorderid: 'taker',
      lianxi: 'private-phone', starPOINT: 'private-place' } } }
  const query = { ...args(), collection: 'tianmeizhoubian' }
  const visitor = await loadDetail(nearbyOrder, 'visitor').api.main(query)
  assert.equal(JSON.stringify(visitor).includes('private-phone'), false)
  assert.equal(JSON.stringify(visitor).includes('listing-contact'), false)
  const taker = await loadDetail(nearbyOrder, 'taker').api.main(query)
  assert.equal(taker.post.ss_xx.orderdetail.lianxi, 'private-phone')
})

test('Mazhu notification recipients come from server post and exclude duplicates and actor', () => {
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return { init() {}, DYNAMIC_CURRENT_ENV: 'test' }
    return originalLoad.call(this, request, parent, isMain)
  }
  const file = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
  delete require.cache[file]
  let api
  try { api = require(file) } finally { Module._load = originalLoad }
  assert.deepEqual(api._private.mazhuRecipients({ Mazhu: ['actor', 'owner', 'saved', 'saved', 'other'] }, 'actor', 'owner'), ['saved', 'other'])
  const source = fs.readFileSync(file, 'utf8')
  assert.doesNotMatch(source, /event\.Mazhu/)
})

test('detail and edit client paths no longer read complete content collections', () => {
  const root = path.resolve(__dirname, '../miniprogram')
  const service = fs.readFileSync(path.join(root, 'services/post-service.js'), 'utf8')
  const editPage = fs.readFileSync(path.join(root, 'pages/post-zhoubian/post-zhoubian.js'), 'utf8')
  assert.match(service, /action: 'detail'/)
  assert.match(service, /action: 'edit'/)
  assert.match(editPage, /getEditablePost\('tianmeizhoubian'/)
  assert.doesNotMatch(service, /db\.collection\(/)
  assert.doesNotMatch(editPage, /db\.collection\('tianmeizhoubian'\)/)
})
