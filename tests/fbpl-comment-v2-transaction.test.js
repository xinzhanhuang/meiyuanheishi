const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

function createInMemoryCloud(initialData = {}, openid = 'user-openid-1') {
  const dbData = {
    ss: (initialData.ss || []).map(d => JSON.parse(JSON.stringify(d))),
    schools: (initialData.schools || []).map(d => JSON.parse(JSON.stringify(d))),
    users: (initialData.users || []).map(d => JSON.parse(JSON.stringify(d))),
    user_restrictions: (initialData.user_restrictions || []).map(d => JSON.parse(JSON.stringify(d))),
    post_comments: (initialData.post_comments || []).map(d => JSON.parse(JSON.stringify(d))),
    comment_likes: (initialData.comment_likes || []).map(d => JSON.parse(JSON.stringify(d)))
  }

  let simulateMissingCollection = initialData.simulateMissingCollection || false
  let simulateTxUpdateFailure = initialData.simulateTxUpdateFailure || false

  const db = {
    command: {
      inc: (n) => ({ $type: 'inc', value: n }),
      push: (obj) => ({ $type: 'push', value: obj }),
      pull: (val) => ({ $type: 'pull', value: val }),
      in: (arr) => ({ $type: 'in', values: arr }),
      gt: (val) => ({ $type: 'gt', value: val }),
      gte: (val) => ({ $type: 'gte', value: val }),
      lt: (val) => ({ $type: 'lt', value: val }),
      and: (arr) => ({ $type: 'and', values: arr }),
      or: (arr) => ({ $type: 'or', values: arr }),
      eq: (val) => ({ $type: 'eq', value: val })
    },
    collection(name) {
      if (name === 'post_comments' && simulateMissingCollection) {
        throw new Error('[-502005 database collection not exists] collection post_comments does not exist')
      }
      if (!dbData[name]) dbData[name] = []
      const list = dbData[name]
      return {
        doc(id) {
          return {
            async get() {
              const found = list.find(r => r._id === id)
              return { data: found ? JSON.parse(JSON.stringify(found)) : null }
            },
            async update({ data }) {
              let item = list.find(r => r._id === id)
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
            },
            async remove() {
              const idx = list.findIndex(r => r._id === id)
              if (idx >= 0) list.splice(idx, 1)
              return { stats: { removed: idx >= 0 ? 1 : 0 } }
            }
          }
        },
        where(criteria) {
          return createQueryChain(list, criteria)
        }
      }
    },
    runTransaction: async (handler) => {
      // 真实事务隔离：仅跟踪本事务自身产生的修改（undo log），回滚时只撤销本事务改动，绝不重置其他并发事务的已提交数据
      const undoLog = []
      const tx = {
        collection: (name) => {
          if (name === 'post_comments' && simulateMissingCollection) {
            throw new Error('[-502005 database collection not exists] collection post_comments does not exist')
          }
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
              return {
                async get() {
                  const found = list.find(r => r._id === id)
                  // 模拟真实微信云开发底层事务铁律：对不存在的记录调用 transaction.get 直接抛错导致事务中断
                  if (!found) {
                    throw new Error(`[-502001 database document not exists] document ${id} does not exist in ${name}`)
                  }
                  return { data: JSON.parse(JSON.stringify(found)) }
                },
                async set({ data }) {
                  // 真实 CloudBase set 语义：upsert: true，覆盖已有记录且不报错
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
                },
                async update({ data }) {
                  if (simulateTxUpdateFailure) {
                    throw new Error('SIMULATED_TX_WRITE_FAILURE: network timeout during update')
                  }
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
                },
                async remove() {
                  const idx = list.findIndex(r => r._id === id)
                  if (idx >= 0) {
                    const removed = list.splice(idx, 1)[0]
                    undoLog.push(() => list.push(removed))
                    return { stats: { removed: 1 } }
                  }
                  return { stats: { removed: 0 } }
                }
              }
            }
          }
        }
      }

      try {
        const res = await handler(tx)
        return res
      } catch (txErr) {
        // 发生异常时，逆序执行本事务专有的撤销动作
        while (undoLog.length > 0) {
          const undo = undoLog.pop()
          try { undo() } catch (_) {}
        }
        throw txErr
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
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init() {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => db,
        getWXContext: () => ({ OPENID: activeOpenid })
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
  }

  return {
    db,
    dbData,
    fbplApi,
    setOpenid(newOpenid) { activeOpenid = newOpenid },
    setSimulateMissingCollection(val) { simulateMissingCollection = val },
    setSimulateTxUpdateFailure(val) { simulateTxUpdateFailure = val },
    restore
  }
}

function baseData() {
  return {
    schools: [
      { _id: 'tjarts', schoolId: 'tjarts', status: 'active', name: '天津美术学院' },
      { _id: 'other', schoolId: 'other', status: 'active', name: '其他学院' }
    ],
    users: [
      {
        _id: 'user_doc_author',
        _openid: 'author-openid',
        userId: 'u_author',
        homeSchoolId: 'tjarts',
        phone: '13800138001',
        userinfo: { username: '发评人', userphoto: 'https://img.com/avatar.png' }
      },
      {
        _id: 'user_doc_owner',
        _openid: 'owner-openid',
        userId: 'u_owner',
        homeSchoolId: 'tjarts',
        phone: '13800138002',
        userinfo: { username: '帖子楼主', userphoto: 'https://img.com/owner.png' }
      }
    ],
    ss: [
      {
        _id: 'post_100',
        schoolId: 'tjarts',
        userId: 'u_owner',
        status: 'active',
        moderationStatus: 'active',
        ss_xx: {
          lzid: 'u_owner',
          schoolId: 'tjarts',
          huifunb: 0,
          nr: '测试主帖内容'
        }
      }
    ],
    post_comments: []
  }
}

// 场景 1：无图片一级评论发表
test('场景 1: 无图片一级评论发表成功，生成 post_comments 文档且帖子 huifunb 正确自增', async () => {
  const env = createInMemoryCloud(baseData(), 'author-openid')
  try {
    const res = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      content: '这是一条纯文本一级评论',
      images: [],
      clientToken: 'token_c1'
    })

    assert.equal(res.success, true, '一级评论应发表成功')
    assert.equal(res.level, 1)
    assert.ok(res.commentId)

    // 检查 post_comments 集合
    const comments = env.dbData.post_comments
    assert.equal(comments.length, 1)
    const c = comments[0]
    assert.equal(c.postId, 'post_100')
    assert.equal(c.authorUserId, 'u_author')
    assert.equal(c.level, 1)
    assert.equal(c.content, '这是一条纯文本一级评论')
    assert.deepEqual(c.images, [])
    assert.equal(c.status, 'normal')
    assert.equal(c.likeCount, 0)
    assert.equal(c.replyCount, 0)

    // 检查帖子 huifunb 计数正确自增到 1
    const post = env.dbData.ss.find(p => p._id === 'post_100')
    assert.equal(post.ss_xx.huifunb, 1)
  } finally {
    env.restore()
  }
})

// 场景 2：一级评论下的二级回复
test('场景 2: 一级评论下的二级回复发表成功，父级 replyCount +1，帖子 huifunb +1', async () => {
  const data = baseData()
  data.post_comments.push({
    _id: 'c_root_1',
    postId: 'post_100',
    schoolId: 'tjarts',
    authorUserId: 'u_owner',
    level: 1,
    content: '第一条根评论',
    status: 'normal',
    replyCount: 0
  })
  data.ss[0].ss_xx.huifunb = 1

  const env = createInMemoryCloud(data, 'author-openid')
  try {
    const res = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      rootCommentId: 'c_root_1',
      replyToCommentId: 'c_root_1',
      content: '回复楼主的评论',
      clientToken: 'token_r1'
    })

    assert.equal(res.success, true, '二级回复发表应成功')
    assert.equal(res.level, 2)

    // 检查子回复文档
    const reply = env.dbData.post_comments.find(c => c._id === res.commentId)
    assert.ok(reply)
    assert.equal(reply.level, 2)
    assert.equal(reply.rootCommentId, 'c_root_1')
    assert.equal(reply.content, '回复楼主的评论')

    // 检查父级评论 replyCount 递增为 1
    const root = env.dbData.post_comments.find(c => c._id === 'c_root_1')
    assert.equal(root.replyCount, 1)

    // 检查帖子 huifunb 递增为 2
    const post = env.dbData.ss.find(p => p._id === 'post_100')
    assert.equal(post.ss_xx.huifunb, 2)
  } finally {
    env.restore()
  }
})

// 场景 3：楼主置顶评论下的回复
test('场景 3: 楼主置顶评论下的二级回复发表成功，父级 replyCount 正确自增', async () => {
  const data = baseData()
  data.ss[0].pinnedCommentId = 'c_pinned_1'
  data.ss[0].ss_xx.huifunb = 1
  data.post_comments.push({
    _id: 'c_pinned_1',
    postId: 'post_100',
    schoolId: 'tjarts',
    authorUserId: 'u_owner',
    level: 1,
    content: '楼主置顶的一级评论',
    status: 'normal',
    replyCount: 0
  })

  const env = createInMemoryCloud(data, 'author-openid')
  try {
    const res = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      rootCommentId: 'c_pinned_1',
      replyToCommentId: 'c_pinned_1',
      content: '在置顶评论下的互动回复',
      clientToken: 'token_pinned_reply'
    })

    assert.equal(res.success, true)
    assert.equal(res.level, 2)

    const pinnedRoot = env.dbData.post_comments.find(c => c._id === 'c_pinned_1')
    assert.equal(pinnedRoot.replyCount, 1, '置顶评论的 replyCount 应从 0 变为 1')

    const post = env.dbData.ss.find(p => p._id === 'post_100')
    assert.equal(post.ss_xx.huifunb, 2, '帖子评论总数应从 1 变为 2')
  } finally {
    env.restore()
  }
})

// 场景 4：正确学校与错误学校
test('场景 4: 正确学校正常通过，错误学校严格拦截返回 SCHOOL_MISMATCH', async () => {
  const env = createInMemoryCloud(baseData(), 'author-openid')
  try {
    // 错误学校
    const failRes = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'other',
      content: '跨校发表评论测试'
    })
    assert.equal(failRes.success, false)
    assert.equal(failRes.errCode, 'SCHOOL_MISMATCH')

    // 正确学校
    const successRes = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      content: '本校正常评论'
    })
    assert.equal(successRes.success, true)
  } finally {
    env.restore()
  }
})

// 场景 5：帖子不存在拦截
test('场景 5: 帖子不存在严格拦截并返回 POST_NOT_FOUND', async () => {
  const env = createInMemoryCloud(baseData(), 'author-openid')
  try {
    const res = await env.fbplApi.main({
      postId: 'post_non_existent',
      schoolId: 'tjarts',
      content: '向不存在的帖子发评论'
    })
    assert.equal(res.success, false)
    assert.equal(res.errCode, 'POST_NOT_FOUND')
  } finally {
    env.restore()
  }
})

// 场景 6：数据库事务失败与容错回滚
test('场景 6: 数据库事务更新失败时完整回滚，不残留未完成评论，客户端不泄露底层数据库错误', async () => {
  const env = createInMemoryCloud(baseData(), 'author-openid')
  env.setSimulateTxUpdateFailure(true)
  try {
    const res = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      content: '测试事务失败回滚的评论',
      clientToken: 'token_fail_tx'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'TRANSACTION_FAILED')
    assert.equal(res.errMsg, '评论发表失败，请稍后重试')
    assert.equal(res.errorDetail, undefined, '严禁向客户端泄露底层数据库错误对象')

    // 验证事务完整回滚：集合中没有任何残留新增记录
    assert.equal(env.dbData.post_comments.length, 0, '失败的事务不应在 post_comments 产生残留数据')
    const post = env.dbData.ss.find(p => p._id === 'post_100')
    assert.equal(post.ss_xx.huifunb, 0, '帖子的 huifunb 计数不得被错误增加')
  } finally {
    env.restore()
  }
})

// 场景 7：评论成功后帖子 ss_xx.huifunb 及父级 replyCount 计数自增正确性
test('场景 7: 连续发表一级评论与二级回复，帖子 huifunb 及父级 replyCount 严格一致累加', async () => {
  const env = createInMemoryCloud(baseData(), 'author-openid')
  try {
    // 发表第 1 条一级评论
    const c1 = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      content: '评论 1',
      clientToken: 't_c1'
    })
    assert.equal(c1.success, true)

    // 发表第 2 条一级评论
    const c2 = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      content: '评论 2',
      clientToken: 't_c2'
    })
    assert.equal(c2.success, true)

    // 在评论 1 下发表 2 条回复
    const r1 = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      rootCommentId: c1.commentId,
      content: '回复 1-1',
      clientToken: 't_r1'
    })
    assert.equal(r1.success, true)

    const r2 = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      rootCommentId: c1.commentId,
      content: '回复 1-2',
      clientToken: 't_r2'
    })
    assert.equal(r2.success, true)

    // 校验计数结果
    const post = env.dbData.ss.find(p => p._id === 'post_100')
    assert.equal(post.ss_xx.huifunb, 4, '总评论回复计数应为 4 (2一级 + 2二级)')

    const rootDoc1 = env.dbData.post_comments.find(c => c._id === c1.commentId)
    assert.equal(rootDoc1.replyCount, 2, '评论 1 的 replyCount 应为 2')

    const rootDoc2 = env.dbData.post_comments.find(c => c._id === c2.commentId)
    assert.equal(rootDoc2.replyCount, 0, '评论 2 的 replyCount 应保持为 0')
  } finally {
    env.restore()
  }
})

// 补充场景 8：集合不存在时的环境错误防御（-502005）
test('场景 8: 当云端未创建 post_comments 集合时，精确拦截并提示 COLLECTION_NOT_FOUND，不泄露底层堆栈', async () => {
  const env = createInMemoryCloud(baseData(), 'author-openid')
  env.setSimulateMissingCollection(true)
  try {
    const res = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      content: '测试集合不存在场景',
      clientToken: 'token_no_col'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'COLLECTION_NOT_FOUND', '应准确识别集合不存在错误')
    assert.equal(res.errMsg, '系统服务暂时不可用，请稍后重试', '对客户端展示安全提示')
    assert.equal(res.errorDetail, undefined, '严禁向客户端泄露底层错误堆栈与表名')
  } finally {
    env.restore()
  }
})

// 补充场景 9：幂等校验测试
test('场景 9: 幂等 Token 重试保护，相同内容返回幂等成功，冲突内容拦截', async () => {
  const env = createInMemoryCloud(baseData(), 'author-openid')
  try {
    const res1 = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      content: '幂等测试内容',
      clientToken: 'stable_token_1'
    })
    assert.equal(res1.success, true)
    assert.equal(res1.idempotent, undefined)

    // 再次以相同 token 和相同内容调用（网络重试）
    const res2 = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      content: '幂等测试内容',
      clientToken: 'stable_token_1'
    })
    assert.equal(res2.success, true)
    assert.equal(res2.idempotent, true, '应命中幂等成功')

    // 计数保持为 1，不重复增加
    const post = env.dbData.ss.find(p => p._id === 'post_100')
    assert.equal(post.ss_xx.huifunb, 1)

    // 以相同 token 发送不同内容（Token 篡改冲突）
    const res3 = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      content: '篡改后的不同内容',
      clientToken: 'stable_token_1'
    })
    assert.equal(res3.success, false)
    assert.equal(res3.errCode, 'CLIENT_TOKEN_CONFLICT')
  } finally {
    env.restore()
  }
})

// 场景 10：真正并发的 Promise.all 测试（相同 Token、相同内容）
test('场景 10: 真正并发的 Promise.all 调用，相同 Token 相同内容只产生 1 条评论且帖子 huifunb 仅 +1', async () => {
  const env = createInMemoryCloud(baseData(), 'author-openid')
  try {
    const [resA, resB] = await Promise.all([
      env.fbplApi.main({
        postId: 'post_100',
        schoolId: 'tjarts',
        content: '并发发表相同内容',
        clientToken: 'concurrent_token_same'
      }),
      env.fbplApi.main({
        postId: 'post_100',
        schoolId: 'tjarts',
        content: '并发发表相同内容',
        clientToken: 'concurrent_token_same'
      })
    ])

    // 验证两次调用均平稳返回（一个直接新增成功，另一个命中并发幂等返回成功）
    assert.equal(resA.success, true, '请求 A 应成功')
    assert.equal(resB.success, true, '请求 B 应成功')

    const idempotentCount = (resA.idempotent ? 1 : 0) + (resB.idempotent ? 1 : 0)
    assert.equal(idempotentCount, 1, '应恰好有 1 个请求被标记为并发幂等命中')

    // 核心安全保证 1：post_comments 集合中严格只有 1 条记录，严禁重复插入或覆盖
    assert.equal(env.dbData.post_comments.length, 1, '数据库中只能有 1 条落盘评论')
    assert.equal(env.dbData.post_comments[0].content, '并发发表相同内容')

    // 核心安全保证 2：帖子 ss_xx.huifunb 严格只自增了 1 次（从 0 变为 1，严禁变为 2）
    const post = env.dbData.ss.find(p => p._id === 'post_100')
    assert.equal(post.ss_xx.huifunb, 1, '帖子回复总数只能精确自增 1 次')
  } finally {
    env.restore()
  }
})

// 场景 11：并发但内容篡改冲突测试（相同 Token、不同内容）
test('场景 11: 真正并发的 Promise.all 调用，相同 Token 不同内容发生冲突时严格拦截且不重复加计数', async () => {
  const env = createInMemoryCloud(baseData(), 'author-openid')
  try {
    const results = await Promise.all([
      env.fbplApi.main({
        postId: 'post_100',
        schoolId: 'tjarts',
        content: '合法内容',
        clientToken: 'concurrent_token_conflict'
      }),
      env.fbplApi.main({
        postId: 'post_100',
        schoolId: 'tjarts',
        content: '篡改后的冲突内容',
        clientToken: 'concurrent_token_conflict'
      })
    ])

    // 一个成功，另一个因 clientToken 冲突被拦截
    const successes = results.filter(r => r.success === true)
    const conflicts = results.filter(r => r.success === false && r.errCode === 'CLIENT_TOKEN_CONFLICT')

    assert.equal(successes.length, 1, '应恰好有 1 个请求写入成功')
    assert.equal(conflicts.length, 1, '应恰好有 1 个请求被判定为 CLIENT_TOKEN_CONFLICT 拦截')

    // 帖子 huifunb 计数精确为 1
    const post = env.dbData.ss.find(p => p._id === 'post_100')
    assert.equal(post.ss_xx.huifunb, 1, '发生冲突时，帖子计数严格只能为 1')
    assert.equal(env.dbData.post_comments.length, 1)
  } finally {
    env.restore()
  }
})
