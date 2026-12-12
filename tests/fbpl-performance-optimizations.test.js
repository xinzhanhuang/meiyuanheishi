// ==============================================================================
// 【性能与事务测试套件声明】
// 本套件使用单机内存版 CloudBase SDK 事务 Mock，专门用于验证事务内部的状态守卫（软删除/
// 隐藏拦截）、异常回滚 undo log、原子自增调用及幂等链路。
// 【重要边界】：本地 Mock 运行于单进程单线程 Node.js 内存中，不能等同于腾讯云真实分布式数据库
// 下的多实例并发、快照隔离冲突（Write Conflict）或行锁重试行为。真实云端并发表现需在真实云环境中
// 进行多并发压测验证。
// ==============================================================================
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

function createInMemoryCloud(initialData = {}, openid = 'test-openid') {
  const dbData = JSON.parse(JSON.stringify(initialData))
  let simulateTxFail = false
  let simulateTxNoGet = false
  let simulatePostGetError = null
  let simulateRootGetError = null

  const collectionInstances = {}
  const db = {
    command: {
      inc: (val) => ({ $type: 'inc', value: val }),
      push: (val) => ({ $type: 'push', value: val }),
      gt: (val) => ({ $type: 'gt', value: val }),
      in: (arr) => ({ $type: 'in', values: arr })
    },
    collection(name) {
      if (collectionInstances[name]) return collectionInstances[name]
      if (!dbData[name]) dbData[name] = []
      const list = dbData[name]
      const col = {
        async add({ data }) {
          const id = data._id || `auto_${Date.now()}_${Math.random().toString(36).slice(2)}`
          const docToAdd = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
          list.push(docToAdd)
          return { _id: id }
        },
        doc(id) {
          return {
            async get() {
              const found = list.find(r => r._id === id)
              if (!found) throw new Error('DOC_NOT_FOUND')
              return { data: JSON.parse(JSON.stringify(found)) }
            },
            async update({ data }) {
              const item = list.find(r => r._id === id)
              if (!item) throw new Error('DOC_NOT_FOUND')
              applyUpdates(item, data)
              return { stats: { updated: 1 } }
            },
            async set({ data }) {
              const idx = list.findIndex(r => r._id === id)
              const docToSet = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
              if (idx >= 0) list[idx] = docToSet
              else list.push(docToSet)
              return { _id: id }
            }
          }
        },
        where(criteria) {
          return createQueryChain(list, criteria)
        }
      }
      collectionInstances[name] = col
      return col
    },
    runTransaction: async (handler) => {
      if (simulateTxFail) {
        throw new Error('SIMULATED_TRANSACTION_FAILURE')
      }
      const undoLog = []
      const tx = {
        collection: (name) => {
          if (!dbData[name]) dbData[name] = []
          const list = dbData[name]
          return {
            async add({ data }) {
              const id = data._id || `auto_${Date.now()}_${Math.random().toString(36).slice(2)}`
              const exists = list.some(r => r._id === id)
              if (exists) {
                const err = new Error(`E11000 duplicate key error collection: ${name} index: _id_ dup key: { _id: "${id}" }`)
                err.code = 11000
                throw err
              }
              const docToAdd = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
              list.push(docToAdd)
              undoLog.push(() => {
                const idx = list.findIndex(r => r._id === id)
                if (idx >= 0) list.splice(idx, 1)
              })
              return { _id: id, inserted: 1 }
            },
            doc(id) {
              const docObj = {
                async get() {
                  if (name === 'ss' && simulatePostGetError) {
                    throw simulatePostGetError
                  }
                  if (name === 'post_comments' && simulateRootGetError) {
                    throw simulateRootGetError
                  }
                  const found = list.find(r => r._id === id)
                  if (!found) throw new Error(`[-502001 document not exists] document ${id} does not exist in ${name}`)
                  return { data: JSON.parse(JSON.stringify(found)) }
                },
                async update({ data }) {
                  const item = list.find(r => r._id === id)
                  if (!item) throw new Error('DOC_NOT_FOUND')
                  const beforeUpdate = JSON.parse(JSON.stringify(item))
                  applyUpdates(item, data)
                  undoLog.push(() => {
                    const cur = list.find(r => r._id === id)
                    if (cur) {
                      for (const k of Object.keys(cur)) delete cur[k]
                      Object.assign(cur, beforeUpdate)
                    }
                  })
                  return { stats: { updated: 1 } }
                },
                async set({ data }) {
                  const idx = list.findIndex(r => r._id === id)
                  const oldDoc = idx >= 0 ? JSON.parse(JSON.stringify(list[idx])) : null
                  const docToSet = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
                  if (idx >= 0) list[idx] = docToSet
                  else list.push(docToSet)
                  undoLog.push(() => {
                    const curIdx = list.findIndex(r => r._id === id)
                    if (oldDoc) {
                      if (curIdx >= 0) list[curIdx] = oldDoc
                    } else if (curIdx >= 0) {
                      list.splice(curIdx, 1)
                    }
                  })
                  return { _id: id }
                }
              }
              if (simulateTxNoGet) {
                delete docObj.get
              }
              return docObj
            }
          }
        }
      }

      try {
        const res = await handler(tx)
        return res
      } catch (err) {
        while (undoLog.length > 0) {
          const undo = undoLog.pop()
          try { undo() } catch (_) {}
        }
        throw err
      }
    }
  }

  function createQueryChain(list, criteria) {
    let limitCount = null
    const chain = {
      limit(count) {
        limitCount = count
        return chain
      },
      async get() {
        let filtered = list.filter(r => matchCriteria(r, criteria))
        if (limitCount !== null) {
          filtered = filtered.slice(0, limitCount)
        }
        return { data: filtered.map(r => JSON.parse(JSON.stringify(r))) }
      },
      async update({ data }) {
        let updatedCount = 0
        list.forEach(r => {
          if (matchCriteria(r, criteria)) {
            applyUpdates(r, data)
            updatedCount++
          }
        })
        return { stats: { updated: updatedCount } }
      }
    }
    return chain
  }

  function applyFieldUpdate(target, key, val) {
    if (val && val.$type === 'inc') {
      const parts = key.split('.')
      let curr = target
      for (let i = 0; i < parts.length - 1; i++) {
        if (!curr[parts[i]]) curr[parts[i]] = {}
        curr = curr[parts[i]]
      }
      const last = parts[parts.length - 1]
      curr[last] = Number(curr[last] || 0) + val.value
    } else if (val && val.$type === 'push') {
      const parts = key.split('.')
      let curr = target
      for (let i = 0; i < parts.length - 1; i++) {
        if (!curr[parts[i]]) curr[parts[i]] = {}
        curr = curr[parts[i]]
      }
      const last = parts[parts.length - 1]
      if (!Array.isArray(curr[last])) curr[last] = []
      if (val.value && val.value.each) {
        curr[last].push(...val.value.each)
      } else {
        curr[last].push(val.value)
      }
    } else {
      const parts = key.split('.')
      let curr = target
      for (let i = 0; i < parts.length - 1; i++) {
        if (!curr[parts[i]]) curr[parts[i]] = {}
        curr = curr[parts[i]]
      }
      const last = parts[parts.length - 1]
      curr[last] = val
    }
  }

  function applyUpdates(target, updates) {
    for (const key of Object.keys(updates)) {
      applyFieldUpdate(target, key, updates[key])
    }
  }

  function matchCriteria(record, criteria) {
    if (!criteria) return true
    for (const k of Object.keys(criteria)) {
      const c = criteria[k]
      if (c && c.$type === 'in') {
        if (!c.values.includes(record[k])) return false
      } else if (c && c.$type === 'gt') {
        if (!(record[k] > c.value)) return false
      } else if (record[k] !== c) {
        return false
      }
    }
    return true
  }

  let activeOpenid = openid
  let subscribeSentList = []
  let simulateSubscribeError = false

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init() {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => db,
        getWXContext: () => ({ OPENID: activeOpenid }),
        openapi: {
          subscribeMessage: {
            send: async (options) => {
              if (simulateSubscribeError) {
                throw new Error('SIMULATED_SUBSCRIBE_MESSAGE_ERROR')
              }
              subscribeSentList.push(options)
              return { errCode: 0 }
            }
          }
        }
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const fbplPath = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
  delete require.cache[fbplPath]
  const fbplApi = require(fbplPath)

  function restore() {
    Module._load = originalLoad
    delete require.cache[fbplPath]
    if (fbplApi._private && fbplApi._private._clearSchoolCache) {
      fbplApi._private._clearSchoolCache()
    }
  }

  return {
    db,
    dbData,
    fbplApi,
    setOpenid(newOpenid) { activeOpenid = newOpenid },
    setSimulateTxFail(val) { simulateTxFail = val },
    setSimulateTxNoGet(val) { simulateTxNoGet = val },
    setSimulatePostGetError(err) { simulatePostGetError = err },
    setSimulateRootGetError(err) { simulateRootGetError = err },
    setSimulateSubscribeError(val) { simulateSubscribeError = val },
    getSubscribeSentList() { return subscribeSentList },
    restore
  }
}

function getTestFixture() {
  return {
    schools: [
      { _id: 'tjarts', schoolId: 'tjarts', status: 'active', name: '天津美术学院' }
    ],
    users: [
      {
        _id: 'user_doc_author',
        _openid: 'author-openid',
        userId: 'u_author',
        homeSchoolId: 'tjarts',
        phone: '13800138000',
        userinfo: { username: '主号昵称', userphoto: 'https://img.com/author.png' },
        masks: [
          {
            identityId: 'mask_avatar_painter',
            nickname: '美院画画的猫',
            avatar: 'https://img.com/cat.png',
            gender: '保密'
          }
        ]
      },
      {
        _id: 'user_doc_owner',
        _openid: 'owner-openid',
        userId: 'u_owner',
        homeSchoolId: 'tjarts',
        userinfo: { username: '楼主学长', userphoto: 'https://img.com/owner.png' }
      }
    ],
    ss: [
      {
        _id: 'post_perf_01',
        schoolId: 'tjarts',
        userId: 'u_owner',
        status: 'active',
        moderationStatus: 'active',
        ss_xx: {
          lzid: 'u_owner',
          schoolId: 'tjarts',
          huifunb: 0,
          nr: '性能优化专项测试主帖'
        }
      }
    ],
    post_comments: []
  }
}

test('【性能优化验证 1】入口并行前置查询与分段耗时打点（timing）', async () => {
  const env = createInMemoryCloud(getTestFixture(), 'author-openid')
  try {
    const res = await env.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      content: '测试并行准备与耗时打点',
      clientToken: 'token_timing_01'
    })

    assert.equal(res.success, true)
    assert.ok(res.commentId)
    assert.ok(res.timing, '响应中必须包含 timing 分段耗时指标')
    assert.equal(typeof res.timing.t_parallel_prep_ms, 'number')
    assert.equal(typeof res.timing.t_school_check_ms, 'number')
    assert.equal(typeof res.timing.t_target_lookup_ms, 'number')
    assert.equal(typeof res.timing.t_tx_ms, 'number')
    assert.equal(typeof res.timing.t_notices_ms, 'number')
    assert.equal(typeof res.timing.t_total_ms, 'number')
  } finally {
    env.restore()
  }
})

test('【性能优化验证 2】学校运营状态 60s 内存缓存与查询精简', async () => {
  const env = createInMemoryCloud(getTestFixture(), 'author-openid')
  try {
    if (env.fbplApi._private && env.fbplApi._private._clearSchoolCache) {
      env.fbplApi._private._clearSchoolCache()
    }
    let schoolReadCount = 0
    const origSchoolsDoc = env.db.collection('schools').doc
    env.db.collection('schools').doc = (id) => {
      const ret = origSchoolsDoc(id)
      return {
        async get() {
          schoolReadCount++
          return ret.get()
        }
      }
    }

    // 连续发表 3 条评论
    await env.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      content: '第一条发评',
      clientToken: 'token_cache_1'
    })
    await env.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      content: '第二条发评',
      clientToken: 'token_cache_2'
    })
    await env.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      content: '第三条发评',
      clientToken: 'token_cache_3'
    })

    // 验证在 60s 缓存 TTL 内，对 schools 集合只发起了一次读取
    assert.equal(schoolReadCount, 1, '在 60s 短时缓存周期内，高频评论应仅读取 1 次学校状态')
  } finally {
    env.restore()
  }
})

test('【性能优化验证 3】马甲归属服务端强校验：合法马甲直接解析，非法马甲严密拦截', async () => {
  const env = createInMemoryCloud(getTestFixture(), 'author-openid')
  try {
    // 1. 使用属于该用户的合法马甲
    const validRes = await env.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      identityId: 'mask_avatar_painter',
      content: '以画画的猫身份发表评论',
      clientToken: 'token_mask_valid'
    })
    assert.equal(validRes.success, true)
    assert.equal(validRes.comment.isMask, true)
    assert.equal(validRes.comment.authorSnapshot.nickname, '美院画画的猫')
    assert.equal(validRes.comment.authorSnapshot.avatar, 'https://img.com/cat.png')

    // 2. 伪造或未绑定的马甲 ID（客户端篡改攻击）
    const fakeRes = await env.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      identityId: 'hacker_forged_mask_id',
      content: '尝试以他人马甲发评',
      clientToken: 'token_mask_fake'
    })
    assert.equal(fakeRes.success, false)
    assert.equal(fakeRes.errCode, 'IDENTITY_NOT_FOUND', '未归属当前用户的马甲必须被拒绝')
  } finally {
    env.restore()
  }
})

test('【性能优化验证 4】事务内原子守卫主帖状态：并发软删除与下架时严格中止，正常时原子自增', async () => {
  // 4.1 帖子在事务内已为软删除状态时，必须抛出 POST_UNAVAILABLE 并回滚，不能写入评论或增加计数
  const deletedData = getTestFixture()
  deletedData.ss[0].status = 'deleted'
  const envDeleted = createInMemoryCloud(deletedData, 'author-openid')
  try {
    const res = await envDeleted.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      content: '试图向已删除帖子发评',
      clientToken: 'token_post_deleted'
    })
    assert.equal(res.success, false)
    assert.equal(res.errCode, 'POST_UNAVAILABLE')
    assert.equal(envDeleted.dbData.post_comments.length, 0, '已删除帖子的评论绝不能写入')
    assert.equal(envDeleted.dbData.ss[0].ss_xx.huifunb, 0, '已删除帖子的计数绝不能增加')
  } finally {
    envDeleted.restore()
  }

  // 4.2 帖子在事务内已为隐藏/下架状态时，必须严格拦截
  const hiddenData = getTestFixture()
  hiddenData.ss[0].status = 'hidden'
  const envHidden = createInMemoryCloud(hiddenData, 'author-openid')
  try {
    const res = await envHidden.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      content: '试图向已隐藏帖子发评',
      clientToken: 'token_post_hidden'
    })
    assert.equal(res.success, false)
    assert.equal(res.errCode, 'POST_UNAVAILABLE')
    assert.equal(envHidden.dbData.post_comments.length, 0)
    assert.equal(envHidden.dbData.ss[0].ss_xx.huifunb, 0)
  } finally {
    envHidden.restore()
  }

  // 4.3 正常状态帖子通过原子自增 _.inc(1) 递增计数
  const normalEnv = createInMemoryCloud(getTestFixture(), 'author-openid')
  try {
    const res = await normalEnv.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      content: '正常状态原子发评',
      clientToken: 'token_post_normal'
    })
    assert.equal(res.success, true)
    assert.equal(normalEnv.dbData.ss[0].ss_xx.huifunb, 1)
  } finally {
    normalEnv.restore()
  }
})

test('【性能优化验证 5】二级回复时事务内原子守卫根评论状态：防回复被删除或屏蔽的评论', async () => {
  // 5.1 根评论被用户删除（deleted_by_user），事务中止并回滚
  const dataDeletedRoot = getTestFixture()
  dataDeletedRoot.ss[0].ss_xx.huifunb = 1
  dataDeletedRoot.post_comments.push({
    _id: 'c_root_deleted',
    postId: 'post_perf_01',
    schoolId: 'tjarts',
    authorUserId: 'u_owner',
    level: 1,
    content: '已被用户删除的一级评论',
    status: 'deleted_by_user',
    replyCount: 0
  })

  const envDelRoot = createInMemoryCloud(dataDeletedRoot, 'author-openid')
  try {
    const res = await envDelRoot.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      rootCommentId: 'c_root_deleted',
      replyToCommentId: 'c_root_deleted',
      content: '试图回复已删除的一级评论',
      clientToken: 'token_reply_del_root'
    })
    assert.equal(res.success, false)
    assert.equal(res.errCode, 'COMMENT_DELETED_CANNOT_REPLY')
    assert.equal(envDelRoot.dbData.post_comments.length, 1, '二级回复不应写入')
    assert.equal(envDelRoot.dbData.post_comments[0].replyCount, 0, '父评论计数不能增加')
    assert.equal(envDelRoot.dbData.ss[0].ss_xx.huifunb, 1, '主帖计数不能增加')
  } finally {
    envDelRoot.restore()
  }

  // 5.2 根评论被管理员屏蔽（banned_by_admin / hidden），事务中止并回滚
  const dataBannedRoot = getTestFixture()
  dataBannedRoot.ss[0].ss_xx.huifunb = 1
  dataBannedRoot.post_comments.push({
    _id: 'c_root_banned',
    postId: 'post_perf_01',
    schoolId: 'tjarts',
    authorUserId: 'u_owner',
    level: 1,
    content: '违规已被屏蔽的一级评论',
    status: 'banned_by_admin',
    replyCount: 0
  })

  const envBannedRoot = createInMemoryCloud(dataBannedRoot, 'author-openid')
  try {
    const res = await envBannedRoot.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      rootCommentId: 'c_root_banned',
      replyToCommentId: 'c_root_banned',
      content: '试图回复被屏蔽的一级评论',
      clientToken: 'token_reply_banned_root'
    })
    assert.equal(res.success, false)
    assert.equal(res.errCode, 'PARENT_COMMENT_UNAVAILABLE')
    assert.equal(envBannedRoot.dbData.post_comments.length, 1)
    assert.equal(envBannedRoot.dbData.post_comments[0].replyCount, 0)
    assert.equal(envBannedRoot.dbData.ss[0].ss_xx.huifunb, 1)
  } finally {
    envBannedRoot.restore()
  }

  // 5.3 正常根评论二级回复通过，replyCount 与 huifunb 原子递增
  const dataNormalRoot = getTestFixture()
  dataNormalRoot.ss[0].ss_xx.huifunb = 1
  dataNormalRoot.post_comments.push({
    _id: 'c_root_normal',
    postId: 'post_perf_01',
    schoolId: 'tjarts',
    authorUserId: 'u_owner',
    level: 1,
    content: '正常一级评论',
    status: 'normal',
    replyCount: 0
  })
  const envNormalRoot = createInMemoryCloud(dataNormalRoot, 'author-openid')
  try {
    const res = await envNormalRoot.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      rootCommentId: 'c_root_normal',
      replyToCommentId: 'c_root_normal',
      content: '正常二级回复',
      clientToken: 'token_reply_normal_root'
    })
    assert.equal(res.success, true)
    assert.equal(res.level, 2)
    const rootInDb = envNormalRoot.dbData.post_comments.find(c => c._id === 'c_root_normal')
    assert.equal(rootInDb.replyCount, 1, '根评论 replyCount 原子递增为 1')
    assert.equal(envNormalRoot.dbData.ss[0].ss_xx.huifunb, 2, '主帖 huifunb 原子递增为 2')
  } finally {
    envNormalRoot.restore()
  }
})

test('【性能优化验证 6】事务执行失败时数据完全原子回滚，无残留垃圾评论与错误计数', async () => {
  const env = createInMemoryCloud(getTestFixture(), 'author-openid')
  try {
    env.setSimulateTxFail(true)
    const res = await env.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      content: '测试事务失败原子回滚',
      clientToken: 'token_tx_rollback'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'TRANSACTION_FAILED')
    assert.equal(env.dbData.post_comments.length, 0, '事务回滚后 post_comments 必须无残留评论')
    assert.equal(env.dbData.ss[0].ss_xx.huifunb, 0, '事务回滚后帖子计数必须保持 0')
  } finally {
    env.restore()
  }
})

test('【性能优化验证 7】并发场景（Promise.all）计数严格一致性，彻底免疫 Lost Update', async () => {
  const env = createInMemoryCloud(getTestFixture(), 'author-openid')
  try {
    // 同时并发发起两个不同的发评请求
    const [res1, res2] = await Promise.all([
      env.fbplApi.main({
        postId: 'post_perf_01',
        schoolId: 'tjarts',
        content: '并发评论 A',
        clientToken: 'token_concurrent_a'
      }),
      env.fbplApi.main({
        postId: 'post_perf_01',
        schoolId: 'tjarts',
        content: '并发评论 B',
        clientToken: 'token_concurrent_b'
      })
    ])

    assert.equal(res1.success, true)
    assert.equal(res2.success, true)

    // 检查集合中确有 2 条独立评论
    assert.equal(env.dbData.post_comments.length, 2)

    // 关键断言：帖子 huifunb 必须严格自增到 2，绝不能因为并发读取原值导致相互覆盖变成 1
    const postInDb = env.dbData.ss.find(p => p._id === 'post_perf_01')
    assert.equal(postInDb.ss_xx.huifunb, 2, '并发评论通过 _.inc(1) 原子自增后，计数必须准确为 2')
  } finally {
    env.restore()
  }
})

test('【性能优化验证 8】通知派发内部并行与 openapi 订阅消息容错', async () => {
  const env = createInMemoryCloud(getTestFixture(), 'author-openid')
  try {
    // 模拟订阅消息网络报错
    env.setSimulateSubscribeError(true)

    const res = await env.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      content: '通知降级容错测试',
      clientToken: 'token_notice_fault_tolerance'
    })

    // 即使订阅消息调用失败，主发评业务仍然必须成功
    assert.equal(res.success, true)
    assert.ok(res.commentId)

    // 站内信成功入库
    const ownerUser = env.dbData.users.find(u => u._id === 'user_doc_owner')
    assert.ok(ownerUser.message && ownerUser.message.length > 0)
    assert.equal(ownerUser.message[0].type, 'pinglun')
  } finally {
    env.restore()
  }
})

test('【性能与可靠性验证 9】事务内读检查失败即中止且严格区分底层系统异常与数据不存在', async () => {
  // 9.1 事务不支持 doc.get() 时必须明确报错中止，绝不降级复用外层缓存写入
  const envNoGet = createInMemoryCloud(getTestFixture(), 'author-openid')
  try {
    envNoGet.setSimulateTxNoGet(true)
    const res = await envNoGet.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      content: '测试事务不支持get降级拦截',
      clientToken: 'token_no_get_fail'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'TRANSACTION_UNSUPPORTED', '不支持事务读必须返回 TRANSACTION_UNSUPPORTED')
    assert.equal(res.errMsg, '系统服务暂时不可用，请稍后重试', '对客户端脱敏提示')
    assert.equal(envNoGet.dbData.post_comments.length, 0, '评论绝未写入')
    assert.equal(envNoGet.dbData.ss[0].ss_xx.huifunb, 0, '主帖计数绝未增加')
  } finally {
    envNoGet.restore()
  }

  // 9.2 主帖 doc.get() 发生数据库系统/网络异常时，中止并返回 TRANSACTION_FAILED，绝不误报 POST_UNAVAILABLE
  const envPostErr = createInMemoryCloud(getTestFixture(), 'author-openid')
  try {
    envPostErr.setSimulatePostGetError(new Error('ETIMEDOUT: database connection timed out'))
    const res = await envPostErr.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      content: '测试主帖读取网络异常',
      clientToken: 'token_post_get_timeout'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'TRANSACTION_FAILED', '底层系统异常必须返回 TRANSACTION_FAILED 而非 POST_UNAVAILABLE')
    assert.notEqual(res.errCode, 'POST_UNAVAILABLE', '绝不得将系统读取超时误判为帖子下架或不存在')
    assert.equal(res.errMsg, '评论发表失败，请稍后重试', '客户端提示脱敏')
    assert.equal(envPostErr.dbData.post_comments.length, 0, '评论未写入')
    assert.equal(envPostErr.dbData.ss[0].ss_xx.huifunb, 0, '计数未增加')
  } finally {
    envPostErr.restore()
  }

  // 9.3 二级回复根评论 doc.get() 发生数据库系统异常时，中止并返回 TRANSACTION_FAILED，绝不误报 PARENT_COMMENT_NOT_FOUND
  const fixtureWithRoot = getTestFixture()
  fixtureWithRoot.ss[0].ss_xx.huifunb = 1
  fixtureWithRoot.post_comments.push({
    _id: 'c_root_test_err',
    postId: 'post_perf_01',
    schoolId: 'tjarts',
    authorUserId: 'u_owner',
    level: 1,
    content: '测试根评论',
    status: 'normal',
    replyCount: 0
  })
  const envRootErr = createInMemoryCloud(fixtureWithRoot, 'author-openid')
  try {
    envRootErr.setSimulateRootGetError(new Error('ECONNRESET: connection reset by peer'))
    const res = await envRootErr.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      rootCommentId: 'c_root_test_err',
      replyToCommentId: 'c_root_test_err',
      content: '测试根评论读取异常',
      clientToken: 'token_root_get_connreset'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'TRANSACTION_FAILED', '根评论读取系统异常必须返回 TRANSACTION_FAILED')
    assert.notEqual(res.errCode, 'PARENT_COMMENT_NOT_FOUND', '绝不得将连接断开误判为一级评论不存在')
    assert.equal(res.errMsg, '评论发表失败，请稍后重试', '客户端提示脱敏')
    const rootInDb = envRootErr.dbData.post_comments.find(c => c._id === 'c_root_test_err')
    assert.equal(rootInDb.replyCount, 0, '根评论回复计数不变')
    assert.equal(envRootErr.dbData.ss[0].ss_xx.huifunb, 1, '主帖计数不变')
  } finally {
    envRootErr.restore()
  }

  // 9.4 二级回复时事务不支持 doc.get() 同样中止并返回 TRANSACTION_UNSUPPORTED
  const envSubNoGet = createInMemoryCloud(fixtureWithRoot, 'author-openid')
  try {
    envSubNoGet.setSimulateTxNoGet(true)
    const res = await envSubNoGet.fbplApi.main({
      postId: 'post_perf_01',
      schoolId: 'tjarts',
      rootCommentId: 'c_root_test_err',
      replyToCommentId: 'c_root_test_err',
      content: '二级回复事务不支持读',
      clientToken: 'token_sub_no_get'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'TRANSACTION_UNSUPPORTED', '二级回复事务不支持读必须返回 TRANSACTION_UNSUPPORTED')
    const rootInDb = envSubNoGet.dbData.post_comments.find(c => c._id === 'c_root_test_err')
    assert.equal(rootInDb.replyCount, 0, '根评论回复计数不变')
    assert.equal(envSubNoGet.dbData.ss[0].ss_xx.huifunb, 1, '主帖计数不变')
  } finally {
    envSubNoGet.restore()
  }
})
