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
      'doc_reply_target': {
        _id: 'doc_reply_target',
        userId: 'u_target',
        _openid: 'openid_target',
        homeSchoolId: 'tjarts',
        ban: false,
        online: false,
        msgnb: [0, 2],
        userinfo: { username: '被回复人', userphoto: '/target.png' },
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
      'post_1': {
        _id: 'post_1',
        schoolId: 'tjarts',
        status: 'active',
        ss_xx: {
          lzid: 'u_owner',
          nr: '楼主发表的讨论贴',
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: [
            {
              pinglunID: 'c_parent_1',
              plrid: 'u_target',
              time: 1700000000,
              wbnr: '被回复的父评论',
              name: '被回复人',
              huifu: []
            }
          ],
          huifunb: 1
        }
      },
      'post_with_mazhu': {
        _id: 'post_with_mazhu',
        schoolId: 'tjarts',
        status: 'active',
        ss_xx: {
          lzid: 'u_owner',
          nr: '带有马住的讨论贴',
          dianzanid: [],
          dianzannb: 0,
          huifunr: [],
          huifunb: 0
        }
      },
      ...initialData.ss
    },
    post_bookmarks: {
      'u_mazhu_1_post_with_mazhu': { _id: 'u_mazhu_1_post_with_mazhu', userId: 'u_mazhu_1', postId: 'post_with_mazhu', schoolId: 'tjarts' },
      ...initialData.post_bookmarks
    },
    user_notification_signals: {
      'u_owner': { _id: 'u_owner', userId: 'u_owner', _openid: 'openid_owner', version: 10, updatedAt: 1700000000 },
      'u_target': { _id: 'u_target', userId: 'u_target', _openid: 'openid_target', version: 5, updatedAt: 1700000000 },
      'u_mazhu_1': { _id: 'u_mazhu_1', userId: 'u_mazhu_1', _openid: 'openid_mazhu_1', version: 0, updatedAt: 1700000000 },
      ...initialData.user_notification_signals
    },
    user_restrictions: {},
    post_comments: {
      'c_parent_1': {
        _id: 'c_parent_1', postId: 'post_1', level: 1,
        authorUserId: 'u_target', identityId: 'u_target', status: 'normal',
        content: '被回复的父评论', authorSnapshot: { nickname: '被回复人' }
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
            },
            async set({ data }) {
              rows[name][id] = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
              return { _id: id }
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
test('黑市2.0: P1 (fbpl通知链路去重优化) 与 P4 (postService客户端分段耗时)', async (t) => {
  const originalRequire = Module.prototype.require

  // =========================================================================
  // P1 测试: fbpl 评论通知链路优化
  // =========================================================================
  await t.test('1. 普通评论通知：针对楼主的 users 读查询仅执行 1 次，站内信与信号递增成功，订阅消息正确扣减', async () => {
    const fixture = createCloudFixture()
    const { mockCloud, rows, readCounters, sentSubscribeMessages } = fixture

    Module.prototype.require = function (id) {
      if (id === 'wx-server-sdk') return mockCloud
      return originalRequire.apply(this, arguments)
    }

    try {
      const fbplPath = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
      delete require.cache[fbplPath]
      const fbpl = require(fbplPath)

      const event = {
        postId: 'post_1',
        content: '一条全新的一级评论',
        schoolId: 'tjarts',
        pinglunnr: {
          ssid: 'post_1',
          lzid: 'u_owner',
          plrid: 'u_actor',
          name: '评论作者',
          photo: '/avatar.png',
          wbnr: '一条全新的一级评论',
          ywnr: '楼主发表的讨论贴',
          time: 1700001000,
          pinglunID: 'c_new_1',
          liuyan: false
        },
        pd: [false, '', ''] // 首发，非回复
      }

      // 执行评论云函数
      const result = await fbpl.main(event)
      assert.equal(Boolean(result && (result === true || result.success)), true, '评论应发表成功')

      // 验证站内信写入
      const owner = rows.users['doc_owner']
      assert.equal(owner.message.length, 1, '楼主应收到 1 条站内信')
      assert.equal(owner.message[0].type, 'pinglun')
      assert.equal(owner.message[0].plnr, '一条全新的一级评论')

      // 验证通知信号原子的递增（10 -> 11）
      const signal = rows.user_notification_signals['u_owner']
      assert.equal(signal.version, 11, '通知信号应递增为 11')

      // 验证微信订阅消息推送及次数扣减（3 -> 2）
      assert.equal(sentSubscribeMessages.length, 1, '应发送 1 条订阅消息')
      assert.equal(sentSubscribeMessages[0].touser, 'openid_owner')
      assert.equal(owner.msgnb[1], 2, '楼主订阅次数应由 3 扣减为 2')

      // 验证作者自己的 pinglunguode 记录追加
      const actor = rows.users['doc_actor']
      assert.equal(actor.pinglunguode.length, 1, '评论人自身评论记录应追加')

      // 【核心断言】：查询去重验证！
      // 针对楼主用户，只通过 users_where 查了 1 次（获取 recipientUser），
      // 绝不再通过 users_doc_get 重复去查楼主的用户记录！
      // (除帖子 post_1 和 schools 文档外，users 集合中仅有 actor 登录 1 次 + 楼主 1 次 = 共 2 次 where，0 次 users_doc_get！)
      assert.equal(readCounters.users_where, 2, 'users 集合 where 查询应只有 actor(1) + owner(1) 共 2 次')
      assert.equal(readCounters.users_doc_get, 0, '不应对 users 执行冗余的 doc.get 查询')
    } finally {
      Module.prototype.require = originalRequire
    }
  })

  await t.test('2. 回复评论通知：针对被回复人的 users 读取仅 1 次，被回复人收到 huifu 消息，信号与订阅正确更新', async () => {
    const fixture = createCloudFixture()
    const { mockCloud, rows, readCounters, sentSubscribeMessages } = fixture

    Module.prototype.require = function (id) {
      if (id === 'wx-server-sdk') return mockCloud
      return originalRequire.apply(this, arguments)
    }

    try {
      const fbplPath = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
      delete require.cache[fbplPath]
      const fbpl = require(fbplPath)

      const event = {
        postId: 'post_1',
        content: '回复父评论的内容',
        rootCommentId: 'c_parent_1',
        replyToCommentId: 'c_parent_1',
        schoolId: 'tjarts',
        pinglunnr: {
          ssid: 'post_1',
          lzid: 'u_owner',
          plrid: 'u_actor',
          bhfid: 'u_target',
          targetPinglunId: 'c_parent_1',
          bhfpl: '被回复的父评论',
          name: '评论作者 回复 被回复人',
          photo: '/avatar.png',
          wbnr: '回复父评论的内容',
          ywnr: '楼主发表的讨论贴',
          time: 1700002000,
          pinglunID: 'c_reply_1',
          liuyan: false
        },
        pd: [false, 'u_target', 1700000000] // 回复模式
      }

      const result = await fbpl.main(event)
      assert.equal(Boolean(result && (result === true || result.success)), true, '楼中楼回复应发表成功')

      // 验证被回复人收到站内信
      const targetUser = rows.users['doc_reply_target']
      assert.equal(targetUser.message.length, 1)
      assert.equal(targetUser.message[0].type, 'huifu')
      assert.equal(targetUser.message[0].bhfpl, '被回复的父评论')

      // 验证信号递增（5 -> 6）
      const signal = rows.user_notification_signals['u_target']
      assert.equal(signal.version, 6, '被回复人信号应递增为 6')

      // 验证订阅消息推送及次数扣减（2 -> 1）
      assert.equal(sentSubscribeMessages.length, 1)
      assert.equal(sentSubscribeMessages[0].touser, 'openid_target')
      assert.equal(targetUser.msgnb[1], 1, '剩余订阅次数应扣减为 1')

      // 验证查询去重：users 集合中仅查了 actor(1) + target(1) = 2 次 where，0 次冗余 doc_get
      assert.equal(readCounters.users_where, 2)
      assert.equal(readCounters.users_doc_get, 0)
    } finally {
      Module.prototype.require = originalRequire
    }
  })

  await t.test('3. 马住用户通知：马住列表用户接收 Mazhupinglun 站内信且信号原子递增', async () => {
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
        postId: 'post_with_mazhu',
        content: '带有马住的评论',
        schoolId: 'tjarts',
        pinglunnr: {
          ssid: 'post_with_mazhu',
          lzid: 'u_owner',
          plrid: 'u_actor',
          name: '评论作者',
          photo: '/avatar.png',
          wbnr: '带有马住的评论',
          ywnr: '楼主发表的讨论贴',
          time: 1700003000,
          pinglunID: 'c_new_3',
          liuyan: false
        },
        pd: [false, '', '']
      }

      await fbpl.main(event)

      // 马住用户收到通知
      const mazhuUser = rows.users['doc_mazhu_1']
      assert.equal(mazhuUser.message.length, 1)
      assert.equal(mazhuUser.message[0].type, 'Mazhupinglun')

      // 马住用户信号递增（0 -> 1）
      const mazhuSignal = rows.user_notification_signals['u_mazhu_1']
      assert.equal(mazhuSignal.version, 1)
    } finally {
      Module.prototype.require = originalRequire
    }
  })

  await t.test('4. 订阅消息异常容错：外部微信推送失败时，不阻塞评论落库与站内信，主流程正常返回 true', async () => {
    const fixture = createCloudFixture()
    const { mockCloud, rows } = fixture

    // 模拟订阅消息推送网络异常
    mockCloud.openapi.subscribeMessage.send = async () => {
      throw new Error('微信接口繁忙 43101')
    }

    Module.prototype.require = function (id) {
      if (id === 'wx-server-sdk') return mockCloud
      return originalRequire.apply(this, arguments)
    }

    try {
      const fbplPath = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
      delete require.cache[fbplPath]
      const fbpl = require(fbplPath)

      const event = {
        postId: 'post_1',
        content: '测试推送容错',
        schoolId: 'tjarts',
        pinglunnr: {
          ssid: 'post_1',
          lzid: 'u_owner',
          plrid: 'u_actor',
          name: '评论作者',
          photo: '/avatar.png',
          wbnr: '测试推送容错',
          ywnr: '楼主发表的讨论贴',
          time: 1700004000,
          pinglunID: 'c_new_4',
          liuyan: false
        },
        pd: [false, '', '']
      }

      const result = await fbpl.main(event)
      assert.equal(Boolean(result && (result === true || result.success)), true, '推送报错不应导致评论失败')

      // 站内信依然成功写入
      const owner = rows.users['doc_owner']
      assert.equal(owner.message.length, 1)
      // 订阅失败时不扣减次数
      assert.equal(owner.msgnb[1], 3, '发送失败时不应扣减次数')
    } finally {
      Module.prototype.require = originalRequire
    }
  })

  // =========================================================================
  // P4 测试: postService 发帖客户端分段耗时打点
  // =========================================================================
  await t.test('5. 发帖客户端性能打点：覆盖纯文字、图片、派单，输出完整结构化指标且不包含敏感信息', async () => {
    const loggedMetrics = []
    const originalConsoleLog = console.log
    console.log = (...args) => {
      if (typeof args[0] === 'string' && args[0].includes('[PERF_METRICS] post_publish:')) {
        loggedMetrics.push(args[1])
      }
      originalConsoleLog.apply(console, args)
    }

    const originalWx = global.wx
    global.wx = {
      getFileSystemManager: () => ({
        readFile: ({ success }) => success({ data: Buffer.from('mock_image_buffer') })
      }),
      cloud: {
        callFunction: async ({ name, data }) => {
          if (name === 'checkStr') return { result: { errCode: 0 } }
          if (name === 'checkImg') return { result: { errCode: 0 } }
          if (name === 'publishPost') return { result: { success: true, id: 'post_new_999' } }
          return { result: { success: true } }
        },
        uploadFile: ({ success }) => success({ fileID: 'cloud://img_mock_1' })
      }
    }

    try {
      const postServicePath = path.resolve(__dirname, '../miniprogram/services/post-service.js')
      delete require.cache[postServicePath]
      const postService = require(postServicePath)

      // 用例 5.1: 纯文字帖
      const textSnapshot = {
        schoolId: 'tjarts',
        form: { wbnr: '纯文字分享内容' },
        pageData: { mode: 'post', choosetitle111: '校园日常' },
        imgs: [],
        imageCheckEnabled: true,
        userInfo: { userId: 'u_actor', userinfo: { username: '作者' } },
        requestId: 'req_1'
      }

      await postService.runPublishTask(textSnapshot)
      assert.equal(loggedMetrics.length, 1)
      const m1 = loggedMetrics[0]
      assert.equal(m1.mode, 'post')
      assert.equal(m1.has_image, false)
      assert.equal(m1.image_count, 0)
      assert.equal(m1.has_text, true)
      assert.equal(typeof m1.text_check_ms, 'number')
      assert.equal(m1.img_upload_ms, 0)
      assert.equal(typeof m1.publishPost_client_ms, 'number')
      assert.equal(typeof m1.total_client_ms, 'number')
      assert.equal(m1.success, true)
      // 确认不含正文、联系方式等隐私
      assert.equal(m1.wbnr, undefined)
      assert.equal(m1.text, undefined)

      // 用例 5.2: 图片帖
      const imgSnapshot = {
        schoolId: 'tjarts',
        form: { wbnr: '带图帖子' },
        pageData: { mode: 'post', choosetitle111: '二手' },
        imgs: ['/tmp/1.png', '/tmp/2.png'],
        imageCheckEnabled: true,
        userInfo: { userId: 'u_actor', userinfo: { username: '作者' } },
        requestId: 'req_2'
      }

      await postService.runPublishTask(imgSnapshot)
      assert.equal(loggedMetrics.length, 2)
      const m2 = loggedMetrics[1]
      assert.equal(m2.has_image, true)
      assert.equal(m2.image_count, 2)
      assert.equal(typeof m2.img_check_ms, 'number')
      assert.equal(typeof m2.img_upload_ms, 'number')
      assert.equal(m2.success, true)

      // 用例 5.3: 派单帖
      const orderSnapshot = {
        schoolId: 'tjarts',
        form: { ordertitle: '帮取快递', lianxi: '13800000000', jg: '5' },
        pageData: { mode: 'order', openlocationtitle: '取件' },
        imgs: [],
        userInfo: { userId: 'u_actor', userinfo: { username: '派单人' } },
        requestId: 'req_3'
      }

      await postService.runPublishTask(orderSnapshot)
      assert.equal(loggedMetrics.length, 3)
      const m3 = loggedMetrics[2]
      assert.equal(m3.mode, 'order')
      assert.equal(m3.success, true)
      assert.equal(m3.lianxi, undefined, '派单手机号严禁输出至打点日志')

      // 用例 5.4: 审核失败路径（失败时依然保留耗时打点且 success=false）
      const origCheckText = require('../miniprogram/services/comment-service').checkText
      require('../miniprogram/services/comment-service').checkText = async () => false

      try {
        await postService.runPublishTask(textSnapshot)
        assert.fail('应当抛出文字审核失败异常')
      } catch (err) {
        assert.match(err.message, /文字审核失败/)
      }

      assert.equal(loggedMetrics.length, 4)
      const m4 = loggedMetrics[3]
      assert.equal(m4.success, false, '失败路径必须准确记录 success=false')
      assert.equal(typeof m4.text_check_ms, 'number')
      assert.equal(typeof m4.total_client_ms, 'number')
    } finally {
      console.log = originalConsoleLog
      global.wx = originalWx
    }
  })
})
