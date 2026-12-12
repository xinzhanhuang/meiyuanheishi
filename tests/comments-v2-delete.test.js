const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

function createInMemoryCloud(initialData = {}, openid = 'user-openid-1') {
  const dbData = {
    ss: (initialData.ss || []).map(d => JSON.parse(JSON.stringify(d))),
    schools: (initialData.schools || [{ _id: 'tjarts', id: 'tjarts', schoolId: 'tjarts', status: 'active' }]).map(d => JSON.parse(JSON.stringify(d))),
    users: (initialData.users || []).map(d => JSON.parse(JSON.stringify(d))),
    user_restrictions: (initialData.user_restrictions || []).map(d => JSON.parse(JSON.stringify(d))),
    post_comments: (initialData.post_comments || []).map(d => JSON.parse(JSON.stringify(d))),
    comment_likes: (initialData.comment_likes || []).map(d => JSON.parse(JSON.stringify(d))),
    system: (initialData.system || []).map(d => JSON.parse(JSON.stringify(d)))
  }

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
      const tx = {
        collection: (name) => {
          if (!dbData[name]) dbData[name] = []
          const list = dbData[name]
          return {
            doc(id) {
              return {
                async get() {
                  const found = list.find(r => r._id === id)
                  return { data: found ? JSON.parse(JSON.stringify(found)) : null }
                },
                async set({ data }) {
                  const idx = list.findIndex(r => r._id === id)
                  const docToSet = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
                  if (idx >= 0) list[idx] = docToSet
                  else list.push(docToSet)
                },
                async update({ data }) {
                  const item = list.find(r => r._id === id)
                  if (!item) throw new Error('DOC_NOT_FOUND')
                  applyUpdates(item, data)
                },
                async remove() {
                  const idx = list.findIndex(r => r._id === id)
                  if (idx >= 0) list.splice(idx, 1)
                  return { stats: { removed: idx >= 0 ? 1 : 0 } }
                }
              }
            }
          }
        }
      }
      return await handler(tx)
    }
  }

  function createQueryChain(list, criteria) {
    let orderFields = []
    let limitCount = null

    const chain = {
      orderBy(field, direction) {
        orderFields.push({ field, direction })
        return chain
      },
      limit(count) {
        limitCount = count
        return chain
      },
      async get() {
        let filtered = list.filter(r => matchCriteria(r, criteria))
        if (orderFields.length > 0) {
          filtered.sort((a, b) => {
            for (const { field, direction } of orderFields) {
              const valA = a[field] !== undefined ? a[field] : ''
              const valB = b[field] !== undefined ? b[field] : ''
              if (valA !== valB) {
                if (direction === 'desc') return valA < valB ? 1 : -1
                return valA > valB ? 1 : -1
              }
            }
            return 0
          })
        }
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
    } else if (val && val.$type === 'pull') {
      const parts = key.split('.')
      let curr = target
      for (let i = 0; i < parts.length - 1; i++) {
        if (!curr[parts[i]]) curr[parts[i]] = {}
        curr = curr[parts[i]]
      }
      const last = parts[parts.length - 1]
      if (Array.isArray(curr[last])) {
        curr[last] = curr[last].filter(item => item !== val.value)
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
    if (criteria.$type === 'and' && Array.isArray(criteria.values)) {
      return criteria.values.every(subCriteria => matchCriteria(record, subCriteria))
    }
    if (criteria.$type === 'or' && Array.isArray(criteria.values)) {
      return criteria.values.some(subCriteria => matchCriteria(record, subCriteria))
    }
    if (criteria.$or && Array.isArray(criteria.$or)) {
      const orMatched = criteria.$or.some(subCriteria => matchCriteria(record, subCriteria))
      if (!orMatched) return false
    }
    for (const k of Object.keys(criteria)) {
      if (k === '$or' || k === '$and') continue
      const c = criteria[k]
      if (c && c.$type === 'in') {
        if (!c.values.includes(record[k])) return false
      } else if (c && c.$type === 'gt') {
        if (!(record[k] > c.value)) return false
      } else if (c && c.$type === 'gte') {
        if (!(record[k] >= c.value)) return false
      } else if (c && c.$type === 'lt') {
        if (!(record[k] < c.value)) return false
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

  const deletePath = path.resolve(__dirname, '../cloudfunctions/delete/index.js')
  const fbplPath = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
  const getCommentsPath = path.resolve(__dirname, '../cloudfunctions/getComments/index.js')

  delete require.cache[deletePath]
  delete require.cache[fbplPath]
  delete require.cache[getCommentsPath]

  const deleteApi = require(deletePath)
  const fbplApi = require(fbplPath)
  const getCommentsApi = require(getCommentsPath)

  Module._load = originalLoad

  return {
    deleteApi,
    fbplApi,
    getCommentsApi,
    dbData,
    db,
    setOpenid: (id) => { activeOpenid = id }
  }
}

const mockPost = {
  _id: 'post_100',
  schoolId: 'tjarts',
  status: 'active',
  moderationStatus: 'active',
  commentStorageVersion: 2,
  ss_xx: {
    lzid: 'user_author_1',
    schoolId: 'tjarts',
    nr: '帖子正文',
    huifunb: 2,
    commentStorageVersion: 2,
    huifunr: [
      {
        pinglunID: 'pl_legacy_1',
        plrid: 'user_commenter_1',
        time: 123456,
        wbnr: '旧版评论',
        huifu: []
      }
    ]
  }
}

const mockComment1 = {
  _id: 'c_comment_1',
  postId: 'post_100',
  schoolId: 'tjarts',
  authorUserId: 'user_commenter_1',
  authorSchoolId: 'tianmei',
  identityId: 'user_commenter_1',
  isMask: false,
  authorSnapshot: { nickname: '小明', avatar: '/avatar1.png' },
  level: 1,
  content: '一级评论内容',
  likeCount: 5,
  replyCount: 1,
  status: 'normal',
  createdAt: 1000
}

const mockReply1 = {
  _id: 'r_reply_1',
  postId: 'post_100',
  schoolId: 'tjarts',
  authorUserId: 'user_commenter_2',
  authorSchoolId: 'tjarts',
  identityId: 'user_commenter_2',
  isMask: false,
  authorSnapshot: { nickname: '小红', avatar: '/avatar2.png' },
  level: 2,
  rootCommentId: 'c_comment_1',
  content: '二级回复内容',
  likeCount: 2,
  status: 'normal',
  createdAt: 2000
}

const mockUsers = [
  {
    _id: 'u_doc_author',
    userId: 'user_author_1',
    _openid: 'openid_author',
    homeSchoolId: 'tjarts',
    phone: '13800138001',
    userinfo: { username: '帖主', userphoto: '/avatar.png' }
  },
  {
    _id: 'u_doc_commenter_1',
    userId: 'user_commenter_1',
    _openid: 'openid_commenter_1',
    homeSchoolId: 'tianmei',
    phone: '13800138002',
    masks: [
      { identityId: 'mask_art_duck', nickname: '画画鸭', avatar: '/duck.png' }
    ],
    userinfo: { username: '发评人小明', userphoto: '/avatar.png' }
  },
  {
    _id: 'u_doc_commenter_2',
    userId: 'user_commenter_2',
    _openid: 'openid_commenter_2',
    homeSchoolId: 'tjarts',
    phone: '13800138003',
    userinfo: { username: '发评人小红', userphoto: '/avatar.png' }
  }
]

test('0. 统一 V2 校验：缺少必要参数（如缺少 commentId 或 postId）被安全拦截', async () => {
  const { deleteApi } = createInMemoryCloud({
    ss: [mockPost],
    users: mockUsers
  }, 'openid_commenter_1')

  const res = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_100'
  })

  assert.equal(res.errCode, 'INVALID_ARGUMENT')
})

test('1. 一级评论删除（有二级回复保留占位，帖子 huifunb 原子减 1，删除占位严格脱敏）', async () => {
  const { deleteApi, getCommentsApi, dbData } = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [mockComment1, mockReply1],
    users: mockUsers
  }, 'openid_commenter_1')

  deleteApi._private._setTrustedConfig({ commentsV2: true })

  // 1. 小明删除自己的一级评论
  const delRes = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_100',
    commentId: 'c_comment_1'
  })

  assert.equal(delRes.success, true)
  assert.equal(delRes.status, 'deleted_by_user')
  assert.equal(delRes.level, 1)

  // 验证数据库状态：status 变更为 deleted_by_user，huifunb 从 2 减为 1，replyCount 仍为 1
  const cDoc = dbData.post_comments.find(c => c._id === 'c_comment_1')
  assert.equal(cDoc.status, 'deleted_by_user')
  assert.equal(cDoc.replyCount, 1)
  assert.equal(dbData.ss[0].ss_xx.huifunb, 1)

  // 2. 调用 getComments 读取，验证占位与隐私保护
  const readRes = await getCommentsApi.main({ postId: 'post_100' })
  assert.equal(readRes.success, true)
  assert.equal(readRes.comments.length, 1)

  const placeholder = readRes.comments[0]
  assert.equal(placeholder.commentId, 'c_comment_1')
  assert.ok(placeholder.content === '* 该回复已被本人删除 *' || placeholder.content === '* 该回复已被作者删除 *' || placeholder.content === '该评论已删除')
  assert.equal(placeholder.canReply, false, '占位不可继续回复')
  assert.equal(placeholder.pllove, false, '占位不可点赞/点赞状态不亮起')
  assert.equal(placeholder.likeCount, 0, '占位点赞数强置为 0')
  assert.equal(placeholder.authorUserId, undefined, '白名单脱敏，不泄露 authorUserId')
  assert.equal(placeholder.publicAuthorId, 'user_commenter_1', '保留公开作者ID以支持跳转个人主页')
  assert.equal(placeholder.authorSnapshot.nickname, '小明', '对齐朵朵：软删除保留原作者昵称')
  assert.equal(placeholder.authorSnapshot.avatar, '/avatar1.png', '对齐朵朵：软删除保留原作者头像')

  // 验证正常二级回复依然可见
  assert.equal(placeholder.previewReplies.length, 1)
  assert.equal(placeholder.previewReplies[0].content, '二级回复内容')
})

test('2. 一级评论删除（无存活二级回复时，完全对齐朵朵软删除占位留痕）', async () => {
  const soloComment = Object.assign({}, mockComment1, { _id: 'c_solo', replyCount: 0 })
  const { deleteApi, getCommentsApi, dbData } = createInMemoryCloud({
    ss: [{ _id: 'post_100', schoolId: 'tjarts', status: 'active', moderationStatus: 'active', commentStorageVersion: 2, ss_xx: { huifunb: 1, commentStorageVersion: 2 } }],
    post_comments: [soloComment],
    users: mockUsers
  }, 'openid_commenter_1')

  deleteApi._private._setTrustedConfig({ commentsV2: true })

  // 删除无回复的一级评论
  const delRes = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_100',
    commentId: 'c_solo'
  })
  assert.equal(delRes.success, true)
  assert.equal(dbData.ss[0].ss_xx.huifunb, 0)

  // getComments 读取：1:1 对齐朵朵，无回复的一级评论同样输出安全脱敏占位
  const readRes = await getCommentsApi.main({ postId: 'post_100' })
  assert.equal(readRes.success, true)
  assert.equal(readRes.comments.length, 1, '无回复的已删除评论依然输出占位')
  assert.ok(readRes.comments[0].content === '* 该回复已被本人删除 *' || readRes.comments[0].content === '* 该回复已被作者删除 *')
  assert.equal(readRes.comments[0].authorSnapshot.nickname, '小明', '对齐朵朵：软删除保留原作者昵称')
  assert.equal(readRes.comments[0].authorSnapshot.avatar, '/avatar1.png', '对齐朵朵：软删除保留原作者头像')
})

test('3. 二级回复删除：更新 replyCount，当最后一条有效回复被删后一级评论依然稳定占位', async () => {
  const deletedParent = Object.assign({}, mockComment1, { status: 'deleted_by_user', replyCount: 1 })
  const { deleteApi, getCommentsApi, dbData } = createInMemoryCloud({
    ss: [{ _id: 'post_100', schoolId: 'tjarts', status: 'active', moderationStatus: 'active', commentStorageVersion: 2, ss_xx: { huifunb: 1, commentStorageVersion: 2 } }],
    post_comments: [deletedParent, mockReply1],
    users: mockUsers
  }, 'openid_commenter_2') // 小红登录

  deleteApi._private._setTrustedConfig({ commentsV2: true })

  // 1. 删除前读取：此时一级评论仍有 1 条有效回复，呈现占位
  const readBefore = await getCommentsApi.main({ postId: 'post_100' })
  assert.equal(readBefore.comments.length, 1)
  assert.ok(readBefore.comments[0].content === '* 该回复已被本人删除 *' || readBefore.comments[0].content === '* 该回复已被作者删除 *' || readBefore.comments[0].content === '该评论已删除')

  // 2. 小红删除其二级回复
  const delRes = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_100',
    commentId: 'r_reply_1'
  })
  assert.equal(delRes.success, true)
  assert.equal(delRes.level, 2)
  assert.equal(delRes.remainingReplies, 0)

  // 验证一级评论 replyCount 归 0，帖子 huifunb 归 0
  assert.equal(dbData.post_comments.find(c => c._id === 'c_comment_1').replyCount, 0)
  assert.equal(dbData.ss[0].ss_xx.huifunb, 0)

  // 3. 删除后读取：对齐朵朵，一级评论占位与二级回复占位依然稳定保留
  const readAfter = await getCommentsApi.main({ postId: 'post_100' })
  assert.equal(readAfter.comments.length, 1, '最后一条回复被删后，一级评论依然保留作者删除占位')
  assert.ok(readAfter.comments[0].content === '* 该回复已被本人删除 *' || readAfter.comments[0].content === '* 该回复已被作者删除 *')
  assert.equal(readAfter.comments[0].previewReplies.length, 1, '对齐朵朵：二级回复被删除后，刷新页面依然保留二级占位')
  assert.equal(readAfter.comments[0].previewReplies[0].commentId, 'r_reply_1')
  assert.equal(readAfter.comments[0].previewReplies[0].status, 'deleted_by_user')
  assert.ok(readAfter.comments[0].previewReplies[0].content === '* 该回复已被本人删除 *' || readAfter.comments[0].previewReplies[0].content === '* 该回复已被作者删除 *')
  assert.equal(readAfter.comments[0].previewReplies[0].authorSnapshot.nickname, '小红', '二级删除保留真实昵称')
})

test('4. 重复删除幂等性与计数防负数强校验', async () => {
  const { deleteApi, dbData } = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [mockComment1],
    users: mockUsers
  }, 'openid_commenter_1')

  deleteApi._private._setTrustedConfig({ commentsV2: true })

  // 首次删除
  const res1 = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_100',
    commentId: 'c_comment_1'
  })
  assert.equal(res1.success, true)
  assert.equal(res1.idempotent, false)
  assert.equal(dbData.ss[0].ss_xx.huifunb, 1)

  // 重复删除
  const res2 = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_100',
    commentId: 'c_comment_1'
  })
  assert.equal(res2.success, true)
  assert.equal(res2.idempotent, true, '命中幂等标记')
  assert.equal(dbData.ss[0].ss_xx.huifunb, 1, '重复删除绝不重复扣减计数')

  // 模拟异常脏数据：normal 评论但帖子 huifunb 已经是 0，必须明确报错，不得静默掩盖
  dbData.post_comments[0].status = 'normal'
  dbData.ss[0].ss_xx.huifunb = 0

  const errRes = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_100',
    commentId: 'c_comment_1'
  })
  assert.equal(errRes.errCode, 'COUNTER_INCONSISTENT')
})

test('5. 并发交错安全：删除一级评论与并发新增二级回复在事务中严格排他', async () => {
  const { deleteApi, fbplApi, setOpenid } = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [mockComment1],
    users: mockUsers
  }, 'openid_commenter_1')

  deleteApi._private._setTrustedConfig({ commentsV2: true })
  fbplApi._private._setTrustedConfig({ commentsV2: true })

  // 用户 A 删除一级评论
  const delRes = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_100',
    commentId: 'c_comment_1'
  })
  assert.equal(delRes.success, true)

  // 用户 B 几乎同时发起二级回复
  setOpenid('openid_commenter_2')
  const replyRes = await fbplApi.main({
    postId: 'post_100',
    rootCommentId: 'c_comment_1',
    content: '尝试给已删除评论回复'
  })

  // fbpl 事务检查根评论状态并安全拦截
  assert.equal(replyRes.errCode, 'COMMENT_DELETED_CANNOT_REPLY', '已删除的一级评论绝不允许并发新增回复')
})

test('6. 马甲评论作者删除权限（以真实 userId 为准认证通过）', async () => {
  const maskComment = {
    _id: 'c_mask_comment',
    postId: 'post_100',
    schoolId: 'tjarts',
    authorUserId: 'user_commenter_1', // 真实业务 ID 依然为小明
    authorSchoolId: 'tianmei',
    identityId: 'mask_art_duck',      // 公开展示为画画鸭
    isMask: true,
    authorSnapshot: { nickname: '画画鸭', avatar: '/duck.png' },
    level: 1,
    content: '马甲评论',
    likeCount: 0,
    replyCount: 0,
    status: 'normal',
    createdAt: 3000
  }

  const { deleteApi, dbData } = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [maskComment],
    users: mockUsers
  }, 'openid_commenter_1') // 小明真身登录

  deleteApi._private._setTrustedConfig({ commentsV2: true })

  // 小明删除该马甲评论
  const res = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_100',
    commentId: 'c_mask_comment'
  })
  assert.equal(res.success, true)
  assert.equal(dbData.post_comments.find(c => c._id === 'c_mask_comment').status, 'deleted_by_user')
})

test('7. 越权拦截：非本人删除他人评论与跨帖子删除非法拦截', async () => {
  const { deleteApi } = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [mockComment1],
    users: mockUsers
  }, 'openid_commenter_2') // 小红尝试删除小明的评论

  deleteApi._private._setTrustedConfig({ commentsV2: true })

  // 1. 跨用户越权删除拦截
  const res1 = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_100',
    commentId: 'c_comment_1'
  })
  assert.equal(res1.errCode, 'PERMISSION_DENIED', '无权删除他人评论')

  // 2. 跨帖子非法删除拦截
  const res2 = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_wrong_999',
    commentId: 'c_comment_1'
  })
  assert.ok(res2.errCode === 'POST_MISMATCH' || res2.errCode === 'POST_NOT_FOUND', '评论与帖子不匹配')
})

test('8. 停运学校与下架帖子的作者历史言论合法自删', async () => {
  const unavailablePost = {
    _id: 'post_hidden_1',
    schoolId: 'closed_school',
    status: 'hidden',
    moderationStatus: 'hidden',
    commentStorageVersion: 2,
    ss_xx: { lzid: 'other', schoolId: 'closed_school', huifunb: 1, commentStorageVersion: 2 }
  }
  const commentOnHidden = {
    _id: 'c_hidden_comment',
    postId: 'post_hidden_1',
    schoolId: 'closed_school',
    authorUserId: 'user_commenter_1',
    level: 1,
    content: '下架帖子上的历史发言',
    replyCount: 0,
    status: 'normal'
  }

  const { deleteApi, dbData } = createInMemoryCloud({
    ss: [unavailablePost],
    post_comments: [commentOnHidden],
    users: mockUsers
  }, 'openid_commenter_1')

  deleteApi._private._setTrustedConfig({ commentsV2: true })

  // 作者自删本人历史评论
  const res = await deleteApi.main({
    action: 'deleteCommentV2',
    postId: 'post_hidden_1',
    commentId: 'c_hidden_comment'
  })
  assert.equal(res.success, true, '下架帖子与停运学校下作者合法自删不被禁止新互动阻断')
  assert.equal(dbData.post_comments[0].status, 'deleted_by_user')
  assert.equal(dbData.ss[0].ss_xx.huifunb, 0)
})

test('9. fbpl 中 clientToken 格式校验与请求指纹冲突拦截', async () => {
  const { fbplApi } = createInMemoryCloud({
    ss: [mockPost],
    users: mockUsers
  }, 'openid_commenter_1')

  fbplApi._private._setTrustedConfig({ commentsV2: true })

  // 1. 非法字符 clientToken 拦截
  const badTokenRes = await fbplApi.main({
    postId: 'post_100',
    clientToken: 'bad token with spaces!',
    content: '测试非法字符'
  })
  assert.equal(badTokenRes.errCode, 'INVALID_CLIENT_TOKEN')

  // 2. 超长 65 位 clientToken 拦截
  const tooLongTokenRes = await fbplApi.main({
    postId: 'post_100',
    clientToken: 'a'.repeat(65),
    content: '超长token'
  })
  assert.equal(tooLongTokenRes.errCode, 'INVALID_CLIENT_TOKEN')

  // 3. 正常发表
  const goodToken = 'token_safe_123'
  const postRes1 = await fbplApi.main({
    postId: 'post_100',
    clientToken: goodToken,
    content: '第一条评论'
  })
  assert.equal(postRes1.success, true)

  // 4. 使用完全相同的 token 尝试发表完全不同的评论内容 -> 冲突拦截！
  const conflictRes = await fbplApi.main({
    postId: 'post_100',
    clientToken: goodToken,
    content: '完全不同的第二条评论内容'
  })
  assert.equal(conflictRes.errCode, 'CLIENT_TOKEN_CONFLICT', '相同 token 复用于不同内容时被安全拦截')
})

test('10. 统一 V2 架构：评论删除统一通过 commentId 执行 V2 删除并扣减 huifunb', async () => {
  const { deleteApi, dbData } = createInMemoryCloud({
    ss: [{ ...mockPost, ss_xx: { ...mockPost.ss_xx, huifunb: 1 } }],
    post_comments: [mockComment1],
    users: mockUsers
  }, 'openid_commenter_1')

  const res = await deleteApi.main({
    commentId: 'c_comment_1',
    postId: 'post_100'
  })

  assert.equal(res.success, true)
  assert.equal(res.status, 'deleted_by_user')
  assert.equal(dbData.post_comments[0].status, 'deleted_by_user')
  assert.equal(dbData.ss[0].ss_xx.huifunb, 0)
})

test('11. 楼主置顶评论被用户自删时，帖子的 pinnedCommentId 同步自动失效并清空', async () => {
  const postWithPin = {
    ...mockPost,
    pinnedCommentId: 'c_comment_1',
    ss_xx: { ...mockPost.ss_xx, huifunb: 1, pinnedCommentId: 'c_comment_1' }
  }

  const { deleteApi, dbData } = createInMemoryCloud({
    ss: [postWithPin],
    post_comments: [mockComment1],
    users: mockUsers
  }, 'openid_commenter_1')

  const res = await deleteApi.main({
    commentId: 'c_comment_1',
    postId: 'post_100'
  })

  assert.equal(res.success, true)
  assert.equal(res.status, 'deleted_by_user')
  assert.equal(dbData.post_comments[0].status, 'deleted_by_user')
  // 关键断言：pinnedCommentId 自动被清空为 null
  assert.equal(dbData.ss[0].pinnedCommentId, null)
})

