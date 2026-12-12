const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

// All cloud calls below use an in-memory SDK. This file never connects to CloudBase.
function createCloudFixture() {
  const rows = {
    users: {
      actor: { _id: 'actor', userId: 'actor-user', _openid: 'trusted-openid', homeSchoolId: 'B', phone: '13800000001', userinfo: { username: '接单者', userphoto: 'avatar', userphone: 'actor-phone' } },
      owner: { _id: 'owner', userId: 'owner-user', _openid: 'owner-openid', homeSchoolId: 'B', phone: '13800000002', online: true, msgnb: [0, 0] }
    },
    ss: {
      post: { _id: 'post', schoolId: 'B', ss_xx: { lzid: 'owner-user', dianzanid: [], dianzannb: 0, Mazhu: [], huifunr: [] } },
      own: { _id: 'own', schoolId: 'B', ss_xx: { lzid: 'actor-user', Mazhu: [] } },
      order: { _id: 'order', schoolId: 'B', postType: 'order', ss_xx: { lzid: 'owner-user', orderdetail: { openlocationtitle: '取件', ordertitle: '帮取件', takeorder: false } } }
    },
    schools: {
      B: { _id: 'B', id: 'B', schoolId: 'B', status: 'active' }
    },
    tj: {
      'tj-own': { _id: 'tj-own', schoolId: 'B', ss_xx: { lzid: 'actor', huifunr: [], huifunb: 0, Mazhu: [] } },
      'tj-other': { _id: 'tj-other', schoolId: 'B', ss_xx: { lzid: 'owner', huifunr: [], huifunb: 0, Mazhu: [] } }
    },
    user_restrictions: {}
  }
  const calls = []
  const command = {
    push: value => ({ operation: 'push', value }),
    pull: value => ({ operation: 'pull', value }),
    inc: value => ({ operation: 'inc', value })
  }
  const update = (row, data) => {
    for (const [key, value] of Object.entries(data)) {
      if (key === 'ss_xx' && value && typeof value === 'object') {
        update(row.ss_xx, value)
        continue
      }
      const parts = key.split('.')
      let target = row
      for (const part of parts.slice(0, -1)) {
        if (!target[part] || typeof target[part] !== 'object') target[part] = {}
        target = target[part]
      }
      const field = parts[parts.length - 1]
      if (value && value.operation === 'push') {
        const toPush = value.value && value.value.each ? value.value.each : [value.value]
        const nextList = [...(target[field] || []), ...toPush]
        target[field] = value.value && typeof value.value.slice === 'number' ? nextList.slice(value.value.slice) : nextList
      }
      else if (value && value.operation === 'pull') target[field] = (target[field] || []).filter(item => item !== value.value)
      else if (value && value.operation === 'inc') target[field] = (target[field] || 0) + value.value
      else target[field] = value
    }
  }
  const db = {
    command,
    collection(name) {
      calls.push(['collection', name])
      if (!rows[name]) rows[name] = {}
      return {
        where(query) {
          return { limit() { return { async get() { return { data: Object.values(rows[name]).filter(row => Object.entries(query).every(([key, value]) => row[key] === value)) } } } } }
        },
        doc(id) {
          return {
            async get() { return { data: rows[name][id] || null } },
            async set({ data }) { rows[name][id] = Object.assign({ _id: id }, data); calls.push(['set', name, id]) },
            async update({ data }) { if (!rows[name][id]) rows[name][id] = { _id: id }; update(rows[name][id], data); calls.push(['update', name, id, Object.keys(data)]) },
            async remove() { delete rows[name][id]; calls.push(['remove', name, id]) }
          }
        }
      }
    },
    runTransaction(fn) { return fn(db) }
  }
  const cloud = {
    DYNAMIC_CURRENT_ENV: 'memory', init() {}, database: () => db,
    getWXContext: () => ({ OPENID: 'trusted-openid' }),
    openapi: { subscribeMessage: { send: async () => { throw new Error('offline fixture must not send') } } }
  }
  function load(functionName) {
    const originalLoad = Module._load
    Module._load = function (request, parent, isMain) {
      if (request === 'wx-server-sdk') return cloud
      if (request === './notification-signal') return { bumpForDocumentId: async () => {}, bumpForOpenId: async () => {} }
      return originalLoad.call(this, request, parent, isMain)
    }
    const file = path.resolve(__dirname, `../cloudfunctions/${functionName}/index.js`)
    delete require.cache[file]
    try { return require(file) } finally { Module._load = originalLoad }
  }
  return { rows, calls, load }
}

test('publish record keeps initialized interaction and order fields with permanent user ID', () => {
  global.wx = { cloud: { callFunction: async () => ({ result: { success: true } }) } }
  global.getApp = () => ({ getCurrentSchoolId: () => 'A' })
  const service = require('../miniprogram/services/post-service')
  const record = service.buildPublishRecord({
    form: { wbnr: '正文', ordertitle: '帮取件', jg: 5 },
    pageData: { choosetitle111: '闲聊', openlocationtitle: '取件' },
    userInfo: { _id: 'legacy-document-id', userId: 'permanent-id', userinfo: { username: '用户', userphoto: 'avatar' } }
  })
  assert.equal(record.lzid, 'permanent-id')
  assert.equal(record.orderdetail.takeorder, false)
  assert.deepEqual(record.huifunr, [])
  assert.deepEqual(record.dianzanid, [])
  assert.deepEqual(record.Mazhu, [])
  assert.deepEqual(record.jubao, [[], 0])
})

test('post service passes explicit B content school to publish, like, bookmark and take order', async () => {
  const calls = []
  global.getApp = () => ({ getCurrentSchoolId: () => 'A' })
  global.wx = { cloud: { callFunction: async ({ name, data }) => { calls.push({ name, data }); return { result: { success: true } } } } }
  const service = require('../miniprogram/services/post-service')
  await service.publishPost({ schoolId: 'B', ss_xx: { nr: '正文' }, requestId: 'publish-1' })
  await service.toggleLike({ id: 'post', schoolId: 'B' })
  await service.bookmarkPost('post', 'B')
  await service.takeOrder({ orderid: 'order', schoolId: 'B' })
  assert.deepEqual(calls.map(item => item.name), ['publishPost', 'dianzan', 'dianzan', 'ordernotice'])
  assert.deepEqual(calls.map(item => item.data.schoolId), ['B', 'B', 'B', 'B'])
  await assert.rejects(service.publishPost({ ss_xx: { nr: '正文' } }), /发布学校未确定/)
  assert.equal(calls.length, 4)
})

test('content operations reject missing school instead of using the browsing school', async () => {
  const calls = []
  global.getApp = () => ({ getCurrentSchoolId: () => 'A' })
  global.wx = { cloud: { callFunction: async args => { calls.push(args); return { result: { success: true } } } } }
  const service = require('../miniprogram/services/post-service')
  await assert.rejects(service.toggleLike({ id: 'post' }), /内容学校无法确定/)
  await assert.rejects(service.bookmarkPost('post'), /内容学校无法确定/)
  await assert.rejects(service.takeOrder({ orderid: 'order' }), /内容学校无法确定/)
  await assert.rejects(service.reportPost({ id: 'post' }), /内容学校无法确定/)
  await assert.rejects(service.managePost('deletePost', { postId: 'post' }), /内容学校无法确定/)
  assert.equal(calls.length, 0)
})

test('post like toggles count, bookmark toggles relation, and self bookmark is rejected', async () => {
  const fixture = createCloudFixture()
  const like = fixture.load('dianzan')
  const event = { id: 'post', type: 'ss', schoolId: 'B', userId: 'forged', name: '用户' }
  const first = await like.main(event)
  assert.equal(first.liked, true)
  assert.ok(fixture.rows.post_likes['actor-user_post'], '点赞关系写入 post_likes')
  assert.equal(fixture.rows.ss.post.ss_xx.dianzannb, 1)
  assert.equal(fixture.rows.users.owner.dzmessage.length, 1)
  assert.equal(fixture.rows.users.owner.dzmessage[0].name, '接单者')
  const second = await like.main(event)
  assert.equal(second.liked, false)
  assert.equal(fixture.rows.post_likes['actor-user_post'], undefined, '取消点赞移除关系')
  assert.equal(fixture.rows.ss.post.ss_xx.dianzannb, 0)
  assert.equal(fixture.rows.users.owner.dzmessage.length, 1)
  assert.equal((await like.main({ id: 'post', type: 'ss', schoolId: 'A' })).errCode, 'SCHOOL_MISMATCH')
  assert.equal((await like.main({ id: 'post', type: 'mazhu', schoolId: 'B' })).bookmarked, true)
  assert.ok(fixture.rows.post_bookmarks['actor-user_post'], '马住关系写入 post_bookmarks')
  assert.equal((await like.main({ id: 'post', type: 'mazhu', schoolId: 'B' })).bookmarked, false)
  assert.equal(fixture.rows.post_bookmarks['actor-user_post'], undefined, '弃坑移除关系')
  assert.equal((await like.main({ id: 'own', type: 'mazhu', schoolId: 'B' })).errCode, 'SELF_POST')
})

test('comment cloud entry rejects a cross-school request before changing post or notifications', async () => {
  const fixture = createCloudFixture()
  const comment = fixture.load('fbpl')
  const result = await comment.main({
    schoolId: 'A',
    postId: 'post',
    content: '回复',
    pinglunnr: { ssid: 'post', schoolId: 'A', wbnr: '回复', lzid: 'forged-owner' },
    pd: ['', '']
  })
  assert.equal(result.errCode, 'SCHOOL_MISMATCH')
  assert.deepEqual(fixture.rows.ss.post.ss_xx.huifunr, [])
  assert.equal(fixture.rows.users.owner.message, undefined)
  assert.equal(fixture.calls.filter(call => call[0] === 'update').length, 0)
})

test('legacy tj message comment payload is rejected without writing', async () => {
  const fixture = createCloudFixture()
  const comment = fixture.load('fbpl')
  const result = await comment.main({
    schoolId: 'B',
    pinglunnr: { ssid: 'tj-own', schoolId: 'B', liuyan: true, wbnr: '留言', title: '旧留言', plrid: 'forged' },
    pd: ['', '']
  })
  assert.equal(result.errCode, 'INVALID_ARGUMENT')
  const commentsOwn = Object.values(fixture.rows.post_comments || {}).filter(c => c.postId === 'tj-own')
  assert.equal(commentsOwn.length, 0)
  const toOther = await comment.main({
    schoolId: 'B',
    pinglunnr: { ssid: 'tj-other', schoolId: 'B', liuyan: true, wbnr: '给旧楼主留言', title: '旧留言' },
    pd: ['', '']
  })
  assert.equal(toOther.errCode, 'INVALID_ARGUMENT')
  const commentsOther = Object.values(fixture.rows.post_comments || {}).filter(c => c.postId === 'tj-other')
  assert.equal(commentsOther.length, 0)
  assert.equal(fixture.rows.users.owner.message, undefined)
})

test('legacy tj comment payload is rejected before any restriction side effect', async () => {
  const fixture = createCloudFixture()
  fixture.rows.user_restrictions.restricted = { userId: 'actor-user', active: true, scopeSchoolId: 'B', type: 'comment' }
  const result = await fixture.load('fbpl').main({
    schoolId: 'B', pinglunnr: { ssid: 'tj-own', schoolId: 'B', liuyan: true, wbnr: '受限留言' }, pd: ['', '']
  })
  assert.equal(result.errCode, 'INVALID_ARGUMENT')
  assert.deepEqual(fixture.rows.tj['tj-own'].ss_xx.huifunr, [])
})

test('obsolete vote counting protocol cannot increment without a stable-user transaction', async () => {
  const fixture = createCloudFixture()
  const vote = fixture.load('VoteOption')
  const result = await vote.main({ id: 'forged-option', itemid: 'post', schoolId: 'B' })
  assert.equal(result.errCode, 'VOTE_CLIENT_UPGRADE_REQUIRED')
  assert.equal(fixture.calls.filter(call => call[0] === 'update').length, 0)
})

test('legacy order accepts once, notifies owner and rejects second taker or wrong school', async () => {
  const fixture = createCloudFixture()
  const order = fixture.load('ordernotice')
  const event = { orderid: 'order', schoolId: 'B', userId: 'forged', takeorderphone: 'contact-phone' }
  assert.equal((await order.main({ ...event, schoolId: 'A' })).errCode, 'SCHOOL_MISMATCH')
  assert.equal(fixture.rows.ss.order.ss_xx.orderdetail.takeorder, false)
  assert.equal((await order.main(event)).success, true)
  assert.equal(fixture.rows.ss.order.ss_xx.orderdetail.takeorder, true)
  assert.equal(fixture.rows.ss.order.ss_xx.orderdetail.takeorderid, 'actor-user')
  assert.equal(fixture.rows.users.owner.message.length, 1)
  assert.equal(fixture.rows.users.owner.message[0].schoolId, 'B')
  assert.equal((await order.main(event)).errCode, 'ORDER_ALREADY_TAKEN')
  assert.equal(fixture.rows.users.owner.message.length, 1)
})

test('ordinary post reports notify and hide only on the tenth report', async () => {
  for (const [before, expectedHidden] of [[8, false], [9, true]]) {
    const fixture = createCloudFixture()
    fixture.rows.ss.post.ss_xx.jubao = [[], before]
    fixture.rows.users.owner.wenzhang = [{ id: 'post', schoolId: 'B', weigui: false }]
    const report = fixture.load('jubao')
    const result = await report.main({ id: 'post', type: 'ss', schoolId: 'B' })
    assert.equal(result.success, true)
    assert.equal(result.total, before + 1)
    assert.equal(fixture.rows.ss.post.status === 'hidden', expectedHidden)
    assert.equal((fixture.rows.users.owner.message || []).length, expectedHidden ? 1 : 0)
    if (expectedHidden) assert.equal(fixture.rows.users.owner.message[0].moderationReason.includes('10次'), true)
  }
})

test('order reporting retains its existing ten-report threshold', async () => {
  const fixture = createCloudFixture()
  fixture.rows.ss.order.ss_xx.jubao = [[], 9]
  fixture.rows.users.owner.wenzhang = [{ id: 'order', schoolId: 'B', weigui: false }]
  const report = fixture.load('jubao')
  const result = await report.main({ id: 'order', type: 'ss', schoolId: 'B' })
  assert.equal(result.success, true)
  assert.equal(result.total, 10)
  assert.equal(fixture.rows.ss.order.status, undefined)
  assert.equal(fixture.rows.users.owner.message.length, 1)
})
