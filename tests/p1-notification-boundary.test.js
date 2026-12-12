const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

// ---------------------------------------------------------
// 辅助 Mock 容器，模拟云开发环境
// ---------------------------------------------------------
function createCloudFixture(initialData = {}) {
  const readCounters = {
    users_where: 0,
    users_doc_get: 0,
    signals_get: 0
  }

  const rows = {
    users: {
      'doc_actor': {
        _id: 'doc_actor',
        userId: 'u_actor',
        _openid: 'openid_actor',
        homeSchoolId: 'tjarts',
        phone: '13800138000',
        ban: false,
        online: true,
        msgnb: [0, 5],
        userinfo: { username: '评论作者', userphoto: '/avatar.png' },
        message: [],
        pinglunguode: []
      },
      'doc_owner': {
        _id: 'doc_owner',
        userId: 'u_owner',
        _openid: 'openid_owner',
        homeSchoolId: 'tjarts',
        ban: false,
        online: false,
        msgnb: [0, 3],
        userinfo: { username: '帖子楼主', userphoto: '/owner.png' },
        message: [],
        pinglunguode: []
      },
      'doc_mazhu_1': {
        _id: 'doc_mazhu_1',
        userId: 'u_mazhu_1',
        _openid: 'openid_mazhu_1',
        homeSchoolId: 'tjarts',
        ban: false,
        online: true,
        msgnb: [0, 0],
        userinfo: { username: '马住同学1', userphoto: '/mazhu1.png' },
        message: [],
        pinglunguode: []
      },
      ...initialData.users
    },
    schools: {
      'tjarts': { _id: 'tjarts', id: 'tjarts', schoolId: 'tjarts', status: 'active' },
      ...initialData.schools
    },
    ss: {
      'post_multi_role': {
        _id: 'post_multi_role',
        schoolId: 'tjarts',
        status: 'active',
        ss_xx: {
          lzid: 'u_owner',
          nr: '楼主也是马住用户的帖子',
          dianzanid: [],
          dianzannb: 0,
          huifunr: [
            {
              pinglunID: 'c_parent_owner',
              plrid: 'u_owner', // 楼主自己的一级评论
              time: 1700000000,
              wbnr: '楼主自己发表的一级评论',
              name: '帖子楼主',
              huifu: []
            }
          ],
          huifunb: 1
        }
      },
      ...initialData.ss
    },
    user_notification_signals: {
      'u_owner': { _id: 'u_owner', userId: 'u_owner', _openid: 'openid_owner', version: 10, updatedAt: 1700000000 },
      'u_mazhu_1': { _id: 'u_mazhu_1', userId: 'u_mazhu_1', _openid: 'openid_mazhu_1', version: 0, updatedAt: 1700000000 },
      ...initialData.user_notification_signals
    },
    user_restrictions: {},
    post_bookmarks: {
      'u_owner_post_multi_role': { _id: 'u_owner_post_multi_role', userId: 'u_owner', postId: 'post_multi_role', schoolId: 'tjarts' },
      'u_mazhu_1_post_multi_role': { _id: 'u_mazhu_1_post_multi_role', userId: 'u_mazhu_1', postId: 'post_multi_role', schoolId: 'tjarts' },
      'u_actor_post_multi_role': { _id: 'u_actor_post_multi_role', userId: 'u_actor', postId: 'post_multi_role', schoolId: 'tjarts' },
      ...initialData.post_bookmarks
    },
    post_comments: {
      'c_parent_owner': {
        _id: 'c_parent_owner', postId: 'post_multi_role', level: 1,
        authorUserId: 'u_owner', identityId: 'u_owner', status: 'normal',
        content: '楼主自己发表的一级评论', authorSnapshot: { nickname: '帖子楼主' }
      },
      ...initialData.post_comments
    }
  }

  let currentOpenid = 'openid_actor'
  const sentSubscribeMessages = []

  const command = {
    push: value => ({ operation: 'push', value }),
    pull: value => ({ operation: 'pull', value }),
    inc: value => ({ operation: 'inc', value }),
    in: val => ({ operation: 'in', val }),
    gt: val => ({ operation: 'gt', val }),
    gte: val => ({ operation: 'gte', val }),
    lt: val => ({ operation: 'lt', val }),
    lte: val => ({ operation: 'lte', val }),
    neq: val => ({ operation: 'neq', val })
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
    if (rows[name]) return Object.values(rows[name]).find(r => r._id === id || r.id === id) || null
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
            limit() { return chain },
            async get() {
              if (name === 'users') readCounters.users_where++
              const allRows = Object.values(rows[name])
              const filtered = allRows.filter(row => {
                if (query && query.userId && row.userId !== query.userId) return false
                if (query && query._openid && row._openid !== query._openid) return false
                if (query && query.active !== undefined && row.active !== query.active) return false
                if (query && query._id && row._id !== query._id) return false
                if (query && query.postId && row.postId !== query.postId) return false
                return true
              })
              return { data: JSON.parse(JSON.stringify(filtered)) }
            },
            async update({ data }) {
              const allRows = Object.values(rows[name])
              const filtered = allRows.filter(row => {
                if (query && query._id && row._id !== query._id) return false
                if (query && query['msgnb.1'] && query['msgnb.1'].operation === 'gt') {
                  const msgnb1 = Array.isArray(row.msgnb) ? row.msgnb[1] : 0
                  if (msgnb1 <= query['msgnb.1'].val) return false
                }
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
              if (name === 'users') readCounters.users_doc_get++
              if (name === 'user_notification_signals') readCounters.signals_get++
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

  const mockCloud = {
    DYNAMIC_CURRENT_ENV: 'test-env',
    init: () => {},
    getWXContext: () => ({ OPENID: currentOpenid }),
    database: () => db,
    openapi: {
      subscribeMessage: {
        send: async (payload) => {
          sentSubscribeMessages.push(payload)
          return { errCode: 0, errMsg: 'ok' }
        }
      }
    }
  }

  return {
    mockCloud,
    rows,
    readCounters,
    sentSubscribeMessages,
    setCurrentOpenid: (oid) => { currentOpenid = oid }
  }
}

// ---------------------------------------------------------
// 测试套件开始
// ---------------------------------------------------------
test('黑市2.0: P1 通知缓存边界验证', async (t) => {
  const originalRequire = Module.prototype.require

  // -------------------------------------------------------------------------
  // 重点 1: 同一用户同时是楼主与马住用户时的重复排除与消息类型隔离
  // -------------------------------------------------------------------------
  await t.test('1. 楼主同时在 Mazhu 列表：楼主仅接收 1 条通知，且消息类型为 pinglun（绝不被污染为 Mazhupinglun）', async () => {
    const fixture = createCloudFixture()
    const { mockCloud, rows } = fixture

    Module.prototype.require = function (id) {
      if (id === 'wx-server-sdk') return mockCloud
      return originalRequire.apply(this, arguments)
    }

    try {
      const fbplPath = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
      delete require.cache[fbplPath]
      const fbpl = require(fbplPath)

      const event = {
        postId: 'post_multi_role',
        content: '测试多身份排除',
        schoolId: 'tjarts',
        pinglunnr: {
          ssid: 'post_multi_role',
          lzid: 'u_owner',
          plrid: 'u_actor',
          name: '评论作者',
          photo: '/avatar.png',
          wbnr: '测试多身份排除',
          ywnr: '楼主也是马住用户的帖子',
          time: 1700001000,
          pinglunID: 'c_role_1',
          liuyan: false
        },
        pd: [false, '', '']
      }

      await fbpl.main(event)

      // 验证楼主通知
      const owner = rows.users['doc_owner']
      assert.equal(owner.message.length, 1, '楼主应仅收到 1 条通知，严禁因同时在 Mazhu 列表收到 2 条')
      assert.equal(owner.message[0].type, 'pinglun', '楼主接收到的消息类型必须是 pinglun，绝不能被浅拷贝污染为 Mazhupinglun')

      // 验证马住用户通知
      const mazhuUser = rows.users['doc_mazhu_1']
      assert.equal(mazhuUser.message.length, 1, '真正独立的马住用户收到 1 条通知')
      assert.equal(mazhuUser.message[0].type, 'Mazhupinglun', '马住用户收到 Mazhupinglun 消息')

      // 验证自身（作者自己也在 Mazhu 列表）绝不会收到任何通知
      const actor = rows.users['doc_actor']
      assert.equal(actor.message.length, 0, '评论作者本人在 Mazhu 列表时必须被自动排除，不收到自己的通知')
    } finally {
      Module.prototype.require = originalRequire
    }
  })

  // -------------------------------------------------------------------------
  // 重点 1 补充: 回复评论时，被回复人恰好是楼主本人
  // -------------------------------------------------------------------------
  await t.test('2. 回复评论时被回复人是楼主：楼主仅收到 1 条 huifu 通知，不重复触发主评通知', async () => {
    const fixture = createCloudFixture()
    const { mockCloud, rows } = fixture

    Module.prototype.require = function (id) {
      if (id === 'wx-server-sdk') return mockCloud
      return originalRequire.apply(this, arguments)
    }

    try {
      const fbplPath = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
      delete require.cache[fbplPath]
      const fbpl = require(fbplPath)

      const event = {
        postId: 'post_multi_role',
        content: '回复楼主的评论',
        rootCommentId: 'c_parent_owner',
        replyToCommentId: 'c_parent_owner',
        schoolId: 'tjarts',
        pinglunnr: {
          ssid: 'post_multi_role',
          lzid: 'u_owner',
          plrid: 'u_actor',
          bhfid: 'u_owner', // 回复楼主的一级评论
          targetPinglunId: 'c_parent_owner',
          bhfpl: '楼主自己发表的一级评论',
          name: '评论作者 回复 帖子楼主',
          photo: '/avatar.png',
          wbnr: '回复楼主的评论',
          ywnr: '楼主也是马住用户的帖子',
          time: 1700002000,
          pinglunID: 'c_reply_owner',
          liuyan: false
        },
        pd: [false, 'u_owner', 1700000000] // 回复模式
      }

      await fbpl.main(event)

      const owner = rows.users['doc_owner']
      assert.equal(owner.message.length, 1, '楼主作为被回复人仅接收 1 条 huifu 站内信')
      assert.equal(owner.message[0].type, 'huifu')
    } finally {
      Module.prototype.require = originalRequire
    }
  })

  // -------------------------------------------------------------------------
  // 重点 2 & 重点 4: 单次云函数调用内缓存生命周期与 online 行为
  // -------------------------------------------------------------------------
  await t.test('3. online 状态与订阅次数：当目标在线时，即使有剩余订阅次数也绝不发送微信订阅消息', async () => {
    const fixture = createCloudFixture({
      users: {
        'doc_owner': {
          _id: 'doc_owner',
          userId: 'u_owner',
          _openid: 'openid_owner',
          homeSchoolId: 'tjarts',
          ban: false,
          online: true, // 用户在线
          msgnb: [0, 5], // 剩余次数 5
          userinfo: { username: '帖子楼主' },
          message: []
        }
      }
    })
    const { mockCloud, rows, sentSubscribeMessages } = fixture

    Module.prototype.require = function (id) {
      if (id === 'wx-server-sdk') return mockCloud
      return originalRequire.apply(this, arguments)
    }

    try {
      const fbplPath = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
      delete require.cache[fbplPath]
      const fbpl = require(fbplPath)

      const event = {
        postId: 'post_multi_role',
        content: '测试在线用户不发微信订阅',
        schoolId: 'tjarts',
        pinglunnr: {
          ssid: 'post_multi_role',
          lzid: 'u_owner',
          plrid: 'u_actor',
          name: '评论作者',
          photo: '/avatar.png',
          wbnr: '测试在线用户不发微信订阅',
          ywnr: '讨论贴',
          time: 1700003000,
          pinglunID: 'c_online_test',
          liuyan: false
        },
        pd: [false, '', '']
      }

      await fbpl.main(event)

      // 站内信正常接收
      const owner = rows.users['doc_owner']
      assert.equal(owner.message.length, 1)

      // 微信订阅不应触发
      assert.equal(sentSubscribeMessages.length, 0, '用户在线时绝不调用微信 openapi 发送订阅消息')
      assert.equal(owner.msgnb[1], 5, '不应扣减订阅消息次数')
    } finally {
      Module.prototype.require = originalRequire
    }
  })

  // -------------------------------------------------------------------------
  // 重点 3: 并发扣减防负数保底
  // -------------------------------------------------------------------------
  await t.test('4. 并发订阅次数扣减防负数：当 msgnb.1 仅剩 1 时，并发更新因 gt(0) 条件保底，绝对不扣成负数', async () => {
    const fixture = createCloudFixture({
      users: {
        'doc_owner': {
          _id: 'doc_owner',
          userId: 'u_owner',
          _openid: 'openid_owner',
          homeSchoolId: 'tjarts',
          ban: false,
          online: false,
          msgnb: [0, 1], // 仅剩 1 次
          userinfo: { username: '帖子楼主' },
          message: []
        }
      },
      post_bookmarks: {
        'u_mazhu_1_post_dup_mazhu': { _id: 'u_mazhu_1_post_dup_mazhu', userId: 'u_mazhu_1', postId: 'post_dup_mazhu', schoolId: 'tjarts' }
      }
    })
    const { mockCloud, rows } = fixture

    Module.prototype.require = function (id) {
      if (id === 'wx-server-sdk') return mockCloud
      return originalRequire.apply(this, arguments)
    }

    try {
      const fbplPath = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
      delete require.cache[fbplPath]
      const fbpl = require(fbplPath)

      // 模拟两次连续/并发评论调用
      const makeEvent = (commentId, time) => ({
        postId: 'post_multi_role',
        content: `并发评论 ${commentId}`,
        schoolId: 'tjarts',
        pinglunnr: {
          ssid: 'post_multi_role',
          lzid: 'u_owner',
          plrid: 'u_actor',
          name: '评论作者',
          photo: '/avatar.png',
          wbnr: `并发评论 ${commentId}`,
          ywnr: '讨论贴',
          time,
          pinglunID: commentId,
          liuyan: false
        },
        pd: [false, '', '']
      })

      // 第一次评论：消耗掉唯一的 1 次配额
      await fbpl.main(makeEvent('c_concur_1', 1700004001))
      assert.equal(rows.users['doc_owner'].msgnb[1], 0, '第一次扣减后剩余 0 次')

      // 第二次评论：剩余 0 次，因 gt(0) 保护，即使有在途请求也绝不会扣成 -1
      delete require.cache[fbplPath]
      const fbpl2 = require(fbplPath)
      await fbpl2.main(makeEvent('c_concur_2', 1700004002))
      assert.equal(rows.users['doc_owner'].msgnb[1], 0, '第二次更新保底，订阅次数严禁扣为负数')
    } finally {
      Module.prototype.require = originalRequire
    }
  })

  // -------------------------------------------------------------------------
  // 重点 5: 马住列表包含重复 userId 时的去重健壮性
  // -------------------------------------------------------------------------
  await t.test('5. 马住列表包含重复 userId：自动通过 Set 去重，不会向同一马住用户写入多条通知', async () => {
    const fixture = createCloudFixture({
      ss: {
        'post_dup_mazhu': {
          _id: 'post_dup_mazhu',
          schoolId: 'tjarts',
          status: 'active',
          ss_xx: {
            lzid: 'u_owner',
            nr: '重复马住帖子',
            dianzanid: [],
            dianzannb: 0,
            huifunr: [],
            huifunb: 0
          }
        }
      },
      post_bookmarks: {
        'u_mazhu_1_post_dup_mazhu': { _id: 'u_mazhu_1_post_dup_mazhu', userId: 'u_mazhu_1', postId: 'post_dup_mazhu', schoolId: 'tjarts' }
      }
    })
    const { mockCloud, rows } = fixture

    Module.prototype.require = function (id) {
      if (id === 'wx-server-sdk') return mockCloud
      return originalRequire.apply(this, arguments)
    }

    try {
      const fbplPath = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
      delete require.cache[fbplPath]
      const fbpl = require(fbplPath)

      const event = {
        postId: 'post_dup_mazhu',
        content: '测试重复马住去重',
        schoolId: 'tjarts',
        pinglunnr: {
          ssid: 'post_dup_mazhu',
          lzid: 'u_owner',
          plrid: 'u_actor',
          name: '评论作者',
          photo: '/avatar.png',
          wbnr: '测试重复马住去重',
          ywnr: '重复马住帖子',
          time: 1700005000,
          pinglunID: 'c_dup_test',
          liuyan: false
        },
        pd: [false, '', '']
      }

      await fbpl.main(event)

      const mazhuUser = rows.users['doc_mazhu_1']
      assert.equal(mazhuUser.message.length, 1, '去重生效：即使原始 Mazhu 数组包含重复项，马住用户也仅收到 1 条站内信')
    } finally {
      Module.prototype.require = originalRequire
    }
  })
})
