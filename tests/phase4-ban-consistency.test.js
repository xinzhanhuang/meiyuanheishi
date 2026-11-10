const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')
const fs = require('node:fs')

function createCloudFixture(initialRows = {}) {
  const rows = {
    users: {
      'doc-actor-1': { _id: 'doc-actor-1', userId: 'user-actor-1', _openid: 'actor-openid', userinfo: { username: '测试接单者', userphoto: '/avatar.png', userphone: '13800000001' }, message: [] },
      'doc-owner-1': { _id: 'doc-owner-1', userId: 'user-owner-1', _openid: 'owner-openid', userinfo: { username: '测试发单者', userphoto: '/owner.png' }, online: true, msgnb: [0, 0], message: [] },
      'doc-banned-actor': { _id: 'doc-banned-actor', userId: 'user-banned-actor', _openid: 'banned-actor-openid', ban: true, userinfo: { username: '被封禁用户' }, message: [] },
      'doc-banned-owner': { _id: 'doc-banned-owner', userId: 'user-banned-owner', _openid: 'banned-owner-openid', ban: true, userinfo: { username: '被封发单人' }, online: true, message: [] },
      'doc-restricted-actor': { _id: 'doc-restricted-actor', userId: 'user-restricted-actor', _openid: 'restricted-actor-openid', userinfo: { username: '被限制用户' }, message: [] },
      ...initialRows.users
    },
    ss: {
      order_post_1: {
        _id: 'order_post_1',
        schoolId: 'school-A',
        postType: 'order',
        status: 'published',
        moderationStatus: 'approved',
        ss_xx: {
          lzid: 'user-owner-1',
          orderdetail: { openlocationtitle: '天津美院南门', ordertitle: '代取快递', takeorder: false }
        }
      },
      order_post_banned_owner: {
        _id: 'order_post_banned_owner',
        schoolId: 'school-A',
        postType: 'order',
        status: 'published',
        moderationStatus: 'approved',
        ss_xx: {
          lzid: 'user-banned-owner',
          orderdetail: { openlocationtitle: '北院食堂', ordertitle: '代买午餐', takeorder: false }
        }
      },
      normal_post_1: {
        _id: 'normal_post_1',
        schoolId: 'school-A',
        status: 'published',
        moderationStatus: 'approved',
        ss_xx: {
          lzid: 'user-owner-1',
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: []
        }
      },
      ...initialRows.ss
    },
    tianmeizhoubian: {
      zb_post_a: {
        _id: 'zb_post_a',
        schoolId: 'school-A',
        status: 'published',
        moderationStatus: 'approved',
        ss_xx: {
          lzid: 'user-owner-1',
          remark_num: 4.0,
          percent: 0,
          int: 4,
          huifunr: [
            { plrid: 'doc-owner-1', time: 1000, pinglunID: 'zb_post_a1000', wbnr: '欢迎大家来评价', huifu: [] }
          ],
          huifunb: 1
        }
      },
      zb_post_b: {
        _id: 'zb_post_b',
        schoolId: 'school-B',
        status: 'published',
        moderationStatus: 'approved',
        ss_xx: {
          lzid: 'user-owner-1',
          remark_num: 5.0,
          percent: 0,
          int: 5,
          huifunr: [],
          huifunb: 0
        }
      },
      ...initialRows.tianmeizhoubian
    },
    tj: { ...initialRows.tj },
    user_restrictions: { ...initialRows.user_restrictions },
    schools: {
      'school-A': { _id: 'school-A', id: 'school-A', status: 'active' },
      'school-B': { _id: 'school-B', id: 'school-B', status: 'active' },
      tjarts: { _id: 'tjarts', id: 'tjarts', status: 'active' },
      ...initialRows.schools
    }
  }

  let currentOpenid = 'actor-openid'

  const command = {
    push: value => ({ operation: 'push', value }),
    pull: value => ({ operation: 'pull', value }),
    inc: value => ({ operation: 'inc', value })
  }

  const applyUpdate = (target, updateData) => {
    for (const [key, value] of Object.entries(updateData)) {
      if (key === 'ss_xx' && value && typeof value === 'object' && !value.operation) {
        target.ss_xx = target.ss_xx || {}
        applyUpdate(target.ss_xx, value)
        continue
      }
      if (key.includes('.$.')) {
        // 数组元素更新处理，如 'ss_xx.huifunr.$.huifu'
        const [arrayPath, field] = key.split('.$.')
        const parts = arrayPath.split('.')
        let curr = target
        for (const p of parts) curr = curr && curr[p]
        if (Array.isArray(curr) && curr.length > 0) {
          const item = curr[0]
          if (value && value.operation === 'push') {
            item[field] = Array.isArray(item[field]) ? [...item[field], value.value] : [value.value]
          } else if (value && value.operation === 'inc') {
            item[field] = (item[field] || 0) + value.value
          } else {
            item[field] = value
          }
        }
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
      } else if (value && value.operation === 'pull') {
        curr[field] = (curr[field] || []).filter(item => item !== value.value)
      } else if (value && value.operation === 'inc') {
        curr[field] = (curr[field] || 0) + value.value
      } else {
        curr[field] = value
      }
    }
  }

  function findDoc(name, id) {
    if (rows[name][id]) return rows[name][id]
    return Object.values(rows[name]).find(r => r._id === id) || null
  }

  const db = {
    command,
    collection(name) {
      assert.ok(rows[name], `Collection ${name} does not exist in mock`)
      return {
        where(query) {
          return {
            limit(size) {
              return {
                async get() {
                  const filtered = Object.values(rows[name]).filter(row => {
                    return Object.entries(query).every(([k, v]) => {
                      if (k.includes('.')) {
                        const parts = k.split('.')
                        let curr = row
                        for (const p of parts) curr = curr && curr[p]
                        return curr === v || String(curr) === String(v)
                      }
                      return row[k] === v || String(row[k]) === String(v)
                    })
                  })
                  return { data: filtered.slice(0, size) }
                }
              }
            },
            async get() {
              const filtered = Object.values(rows[name]).filter(row => {
                return Object.entries(query).every(([k, v]) => {
                  if (k.includes('.')) {
                    const parts = k.split('.')
                    let curr = row
                    for (const p of parts) curr = curr && curr[p]
                    return curr === v || String(curr) === String(v)
                  }
                  return row[k] === v || String(row[k]) === String(v)
                })
              })
              return { data: filtered }
            },
            async update({ data }) {
              const matched = Object.values(rows[name]).filter(row => {
                return Object.entries(query).every(([k, v]) => {
                  if (k === '_id') return row._id === v
                  if (k === 'ss_xx.huifunr.plrid') {
                    return Array.isArray(row.ss_xx && row.ss_xx.huifunr) && row.ss_xx.huifunr.some(h => String(h.plrid) === String(v))
                  }
                  if (k === 'ss_xx.huifunr.time') {
                    return Array.isArray(row.ss_xx && row.ss_xx.huifunr) && row.ss_xx.huifunr.some(h => String(h.time) === String(v))
                  }
                  if (k.includes('.')) {
                    const parts = k.split('.')
                    let curr = row
                    for (const p of parts) curr = curr && curr[p]
                    return curr === v || String(curr) === String(v)
                  }
                  return row[k] === v || String(row[k]) === String(v)
                })
              })
              matched.forEach(item => applyUpdate(item, data))
              return { stats: { updated: matched.length } }
            }
          }
        },
        doc(id) {
          return {
            async get() {
              const doc = findDoc(name, id)
              return { data: doc ? JSON.parse(JSON.stringify(doc)) : null }
            },
            async update({ data }) {
              const doc = findDoc(name, id)
              assert.ok(doc, `Document ${id} in ${name} not found for update`)
              applyUpdate(doc, data)
              return { stats: { updated: 1 } }
            }
          }
        }
      }
    },
    async runTransaction(handler) {
      const transactionDb = {
        collection(name) {
          return {
            doc(id) {
              return {
                async get() {
                  const doc = findDoc(name, id)
                  return { data: doc ? JSON.parse(JSON.stringify(doc)) : null }
                },
                async update({ data }) {
                  const doc = findDoc(name, id)
                  assert.ok(doc, `Transaction document ${id} not found`)
                  applyUpdate(doc, data)
                  return { stats: { updated: 1 } }
                }
              }
            }
          }
        }
      }
      return handler(transactionDb)
    }
  }

  const cloud = {
    DYNAMIC_CURRENT_ENV: 'mock-env',
    init() {},
    getWXContext() {
      return { OPENID: currentOpenid }
    },
    database() {
      return db
    },
    openapi: {
      subscribeMessage: {
        async send() { return { errCode: 0 } }
      }
    }
  }

  return {
    rows,
    setOpenid(openid) {
      currentOpenid = openid
    },
    loadFunction(relPath) {
      const targetPath = path.resolve(__dirname, '..', relPath)
      const originalLoad = Module._load
      Module._load = function (request, parent, isMain) {
        if (request === 'wx-server-sdk') return cloud
        if (request === './notification-signal') {
          return { bumpForDocumentId: async () => {}, bumpForOpenId: async () => {} }
        }
        return originalLoad.call(this, request, parent, isMain)
      }
      try {
        delete require.cache[require.resolve(targetPath)]
        return require(targetPath)
      } finally {
        Module._load = originalLoad
      }
    }
  }
}

// -------------------------------------------------------------
// 一、fbzbpj 测试用例
// -------------------------------------------------------------
test('fbzbpj: 旧版 ban: true 用户打分或发表评价被拦截', async (t) => {
  if (!fs.existsSync(path.resolve(__dirname, '../cloudfunctions/fbzbpj/index.js'))) {
    t.skip('周边专属云函数 fbzbpj 已按指令彻底剥离');
    return;
  }
  const fixture = createCloudFixture()
  fixture.setOpenid('banned-actor-openid')
  const fbzbpj = fixture.loadFunction('cloudfunctions/fbzbpj/index.js')

  // 1. 测试打分
  const rateRes = await fbzbpj.main({
    action: 'ratePost',
    id: 'zb_post_a',
    schoolId: 'school-A',
    rating: 5
  })
  assert.equal(rateRes.success, false)
  assert.equal(rateRes.errCode, 'ACCOUNT_BANNED')
  assert.equal(rateRes.code, 'ACCOUNT_BANNED')

  // 2. 测试发评
  const commentRes = await fbzbpj.main({
    schoolId: 'school-A',
    pinglunnr: {
      ssid: 'zb_post_a',
      schoolId: 'school-A',
      wbnr: '封禁用户试图评价'
    },
    pd: ['', '']
  })
  assert.equal(commentRes.success, false)
  assert.equal(commentRes.errCode, 'ACCOUNT_BANNED')
})

test('fbzbpj: 新版 global_ban 与 emergency_freeze 全局拦截', async (t) => {
  if (!fs.existsSync(path.resolve(__dirname, '../cloudfunctions/fbzbpj/index.js'))) {
    t.skip('周边专属云函数 fbzbpj 已按指令彻底剥离');
    return;
  }
  const fixture = createCloudFixture()
  fixture.setOpenid('restricted-actor-openid')
  const fbzbpj = fixture.loadFunction('cloudfunctions/fbzbpj/index.js')

  // 1. global_ban
  fixture.rows.user_restrictions.r1 = {
    userId: 'user-restricted-actor',
    scopeSchoolId: '*',
    type: 'global_ban',
    active: true
  }
  let res = await fbzbpj.main({
    action: 'ratePost',
    id: 'zb_post_a',
    schoolId: 'school-A',
    rating: 4
  })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'ACCOUNT_RESTRICTED')

  // 2. emergency_freeze
  fixture.rows.user_restrictions.r1 = {
    userId: 'user-restricted-actor',
    scopeSchoolId: '*',
    type: 'emergency_freeze',
    active: true
  }
  res = await fbzbpj.main({
    schoolId: 'school-A',
    pinglunnr: { ssid: 'zb_post_a', schoolId: 'school-A', wbnr: '冻结用户' },
    pd: ['', '']
  })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'ACCOUNT_RESTRICTED')
})

test('fbzbpj: 校级 mute 的正确作用范围 (本校禁言拦截，跨校不受影响)', async (t) => {
  if (!fs.existsSync(path.resolve(__dirname, '../cloudfunctions/fbzbpj/index.js'))) {
    t.skip('周边专属云函数 fbzbpj 已按指令彻底剥离');
    return;
  }
  const fixture = createCloudFixture()
  fixture.setOpenid('restricted-actor-openid')
  const fbzbpj = fixture.loadFunction('cloudfunctions/fbzbpj/index.js')

  // 用户仅在 school-A 被禁言评论
  fixture.rows.user_restrictions.r_mute = {
    userId: 'user-restricted-actor',
    scopeSchoolId: 'school-A',
    type: 'comment',
    active: true
  }

  // 1. 在受限学校 school-A 发表评价 -> 拦截
  const resSchoolA = await fbzbpj.main({
    schoolId: 'school-A',
    pinglunnr: { ssid: 'zb_post_a', schoolId: 'school-A', wbnr: 'A校违规评价' },
    pd: ['', '']
  })
  assert.equal(resSchoolA.success, false)
  assert.equal(resSchoolA.errCode, 'ACCOUNT_RESTRICTED')
  assert.equal(resSchoolA.message, '当前账号暂时禁止评论')

  // 2. 在受限学校 school-A 打分 -> 拦截
  const rateSchoolA = await fbzbpj.main({
    action: 'ratePost',
    id: 'zb_post_a',
    schoolId: 'school-A',
    rating: 5
  })
  assert.equal(rateSchoolA.success, false)
  assert.equal(rateSchoolA.errCode, 'ACCOUNT_RESTRICTED')

  // 3. 在未受限的 school-B 发表评价 -> 正常通过
  const resSchoolB = await fbzbpj.main({
    schoolId: 'school-B',
    pinglunnr: { ssid: 'zb_post_b', schoolId: 'school-B', wbnr: 'B校正常评价' },
    pd: ['', '']
  })
  assert.ok(!resSchoolB || resSchoolB.success !== false)
  assert.equal(fixture.rows.tianmeizhoubian.zb_post_b.ss_xx.huifunr.length, 1)
})

test('fbzbpj: actor._id 与 actor.userId 不相同时按 userId 准确拦截', async (t) => {
  if (!fs.existsSync(path.resolve(__dirname, '../cloudfunctions/fbzbpj/index.js'))) {
    t.skip('周边专属云函数 fbzbpj 已按指令彻底剥离');
    return;
  }
  const fixture = createCloudFixture()
  // actor 的 _id 为 'doc-actor-1'，userId 为 'user-actor-1'
  assert.notEqual(fixture.rows.users['doc-actor-1']._id, fixture.rows.users['doc-actor-1'].userId)
  fixture.setOpenid('actor-openid')
  const fbzbpj = fixture.loadFunction('cloudfunctions/fbzbpj/index.js')

  // 将封禁限制绑定在稳定的业务 userId ('user-actor-1') 上
  fixture.rows.user_restrictions.r_uid = {
    userId: 'user-actor-1',
    scopeSchoolId: '*',
    type: 'global_ban',
    active: true
  }

  const res = await fbzbpj.main({
    schoolId: 'school-A',
    pinglunnr: { ssid: 'zb_post_a', schoolId: 'school-A', wbnr: '按userId封禁' },
    pd: ['', '']
  })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'ACCOUNT_RESTRICTED')
})

test('fbzbpj: 正常用户操作不受影响，评分计算与二级回复保持一致', async (t) => {
  if (!fs.existsSync(path.resolve(__dirname, '../cloudfunctions/fbzbpj/index.js'))) {
    t.skip('周边专属云函数 fbzbpj 已按指令彻底剥离');
    return;
  }
  const fixture = createCloudFixture()
  fixture.setOpenid('actor-openid')
  const fbzbpj = fixture.loadFunction('cloudfunctions/fbzbpj/index.js')

  // 1. 正常打分
  const rateRes = await fbzbpj.main({
    action: 'ratePost',
    id: 'zb_post_a',
    schoolId: 'school-A',
    rating: 5
  })
  assert.equal(rateRes.success, true)
  assert.ok(typeof rateRes.remark_num === 'number')

  // 2. 正常二级回复
  const replyRes = await fbzbpj.main({
    schoolId: 'school-A',
    pinglunnr: {
      ssid: 'zb_post_a',
      schoolId: 'school-A',
      wbnr: '回复楼主的文字',
      lzid: 'doc-owner-1',
      bhfid: 'doc-owner-1'
    },
    pd: ['zb_post_a', 'doc-owner-1', '1000']
  })
  assert.ok(!replyRes || replyRes.success !== false)
  const post = fixture.rows.tianmeizhoubian.zb_post_a
  assert.equal(post.ss_xx.huifunb, 2)
  assert.equal(post.ss_xx.huifunr[0].huifu.length, 1)
  assert.equal(post.ss_xx.huifunr[0].huifu[0].wbnr, '回复楼主的文字')
})

// -------------------------------------------------------------
// 二、ordernotice 测试用例
// -------------------------------------------------------------
test('ordernotice: 接单人旧版 ban: true 时拒绝接单', async () => {
  const fixture = createCloudFixture()
  fixture.setOpenid('banned-actor-openid')
  const ordernotice = fixture.loadFunction('cloudfunctions/ordernotice/index.js')

  const res = await ordernotice.main({
    orderid: 'order_post_1',
    schoolId: 'school-A'
  })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'ACCOUNT_BANNED')
  assert.equal(res.code, 'ACCOUNT_BANNED')
  assert.equal(fixture.rows.ss.order_post_1.ss_xx.orderdetail.takeorder, false)
})

test('ordernotice: 发单人旧版 ban: true 时拒绝新的接单', async () => {
  const fixture = createCloudFixture()
  fixture.setOpenid('actor-openid')
  const ordernotice = fixture.loadFunction('cloudfunctions/ordernotice/index.js')

  const res = await ordernotice.main({
    orderid: 'order_post_banned_owner',
    schoolId: 'school-A'
  })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'OWNER_RESTRICTED')
  assert.equal(res.code, 'OWNER_RESTRICTED')
  assert.equal(fixture.rows.ss.order_post_banned_owner.ss_xx.orderdetail.takeorder, false)
})

test('ordernotice: 接单人与发单人新版全局封禁/冻结拦截', async () => {
  const fixture = createCloudFixture()
  const ordernotice = fixture.loadFunction('cloudfunctions/ordernotice/index.js')

  // 1. 接单人受限
  fixture.setOpenid('restricted-actor-openid')
  fixture.rows.user_restrictions.r_actor = {
    userId: 'user-restricted-actor',
    scopeSchoolId: '*',
    type: 'global_ban',
    active: true
  }
  let res = await ordernotice.main({
    orderid: 'order_post_1',
    schoolId: 'school-A'
  })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'ACCOUNT_RESTRICTED')

  // 2. 发单人受限
  fixture.setOpenid('actor-openid')
  fixture.rows.user_restrictions.r_owner = {
    userId: 'user-owner-1',
    scopeSchoolId: '*',
    type: 'emergency_freeze',
    active: true
  }
  res = await ordernotice.main({
    orderid: 'order_post_1',
    schoolId: 'school-A'
  })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'OWNER_RESTRICTED')
})

test('ordernotice: 接单事务与并发互斥不退化，正常接单生成凭证', async () => {
  const fixture = createCloudFixture()
  fixture.setOpenid('actor-openid')
  const ordernotice = fixture.loadFunction('cloudfunctions/ordernotice/index.js')

  // 首次接单成功
  const res1 = await ordernotice.main({
    orderid: 'order_post_1',
    schoolId: 'school-A',
    takeorderphone: '13812345678'
  })
  assert.equal(res1.success, true)
  assert.equal(fixture.rows.ss.order_post_1.ss_xx.orderdetail.takeorder, true)
  assert.equal(fixture.rows.ss.order_post_1.ss_xx.orderdetail.takeorderid, 'user-actor-1')
  assert.equal(fixture.rows.ss.order_post_1.ss_xx.orderdetail.takeorderphone, '13812345678')

  // 再次接单返回已接单互斥拦截
  const res2 = await ordernotice.main({
    orderid: 'order_post_1',
    schoolId: 'school-A'
  })
  assert.equal(res2.success, false)
  assert.equal(res2.errCode, 'ORDER_ALREADY_TAKEN')
})

// -------------------------------------------------------------
// 三、dianzan 测试用例
// -------------------------------------------------------------
test('dianzan: 用户旧版 ban: true 时点赞与收藏均被拒绝', async () => {
  const fixture = createCloudFixture()
  fixture.setOpenid('banned-actor-openid')
  const dianzan = fixture.loadFunction('cloudfunctions/dianzan/index.js')

  // 1. 点赞
  const likeRes = await dianzan.main({
    type: 'ss',
    id: 'normal_post_1',
    schoolId: 'school-A'
  })
  assert.equal(likeRes.success, false)
  assert.equal(likeRes.errCode, 'ACCOUNT_BANNED')
  assert.equal(likeRes.code, 'ACCOUNT_BANNED')

  // 2. 收藏
  const bookmarkRes = await dianzan.main({
    type: 'mazhu',
    id: 'normal_post_1',
    schoolId: 'school-A'
  })
  assert.equal(bookmarkRes.success, false)
  assert.equal(bookmarkRes.errCode, 'ACCOUNT_BANNED')
})

test('dianzan: 新版全局封禁/冻结拦截，但校级 mute 用户仍可点赞收藏', async () => {
  const fixture = createCloudFixture()
  fixture.setOpenid('restricted-actor-openid')
  const dianzan = fixture.loadFunction('cloudfunctions/dianzan/index.js')

  // 1. 全局限制时被拦截
  fixture.rows.user_restrictions.r_global = {
    userId: 'user-restricted-actor',
    scopeSchoolId: '*',
    type: 'global_ban',
    active: true
  }
  let res = await dianzan.main({
    type: 'ss',
    id: 'normal_post_1',
    schoolId: 'school-A'
  })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'ACCOUNT_RESTRICTED')

  // 2. 仅校级发言禁言 (type: comment / mute) 时，不擅自扩大限制，点赞与收藏正常允许
  fixture.rows.user_restrictions.r_global = {
    userId: 'user-restricted-actor',
    scopeSchoolId: 'school-A',
    type: 'comment',
    active: true
  }
  res = await dianzan.main({
    type: 'ss',
    id: 'normal_post_1',
    schoolId: 'school-A'
  })
  assert.equal(res.success, true)
  assert.equal(res.liked, true)
  assert.equal(fixture.rows.ss.normal_post_1.ss_xx.dianzannb, 1)

  // 收藏也正常允许
  const bookmarkRes = await dianzan.main({
    type: 'mazhu',
    id: 'normal_post_1',
    schoolId: 'school-A'
  })
  assert.equal(bookmarkRes.success, true)
  assert.equal(bookmarkRes.bookmarked, true)
  assert.deepEqual(fixture.rows.ss.normal_post_1.ss_xx.Mazhu, ['user-restricted-actor'])
})

test('dianzan: 点赞幂等去重与取消点赞逻辑不退化', async () => {
  const fixture = createCloudFixture()
  fixture.setOpenid('actor-openid')
  const dianzan = fixture.loadFunction('cloudfunctions/dianzan/index.js')

  // 1. 首次点赞 (+1)
  const res1 = await dianzan.main({
    type: 'ss',
    id: 'normal_post_1',
    schoolId: 'school-A'
  })
  assert.equal(res1.success, true)
  assert.equal(res1.liked, true)
  assert.equal(fixture.rows.ss.normal_post_1.ss_xx.dianzannb, 1)
  assert.deepEqual(fixture.rows.ss.normal_post_1.ss_xx.dianzanid, ['user-actor-1'])

  // 2. 再次调用取消点赞 (-1)
  const res2 = await dianzan.main({
    type: 'ss',
    id: 'normal_post_1',
    schoolId: 'school-A'
  })
  assert.equal(res2.success, true)
  assert.equal(res2.liked, false)
  assert.equal(fixture.rows.ss.normal_post_1.ss_xx.dianzannb, 0)
  assert.deepEqual(fixture.rows.ss.normal_post_1.ss_xx.dianzanid, [])
})
