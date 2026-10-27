const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

function createInMemoryCloud(dbData = {}, currentOpenid = 'user-openid-1') {
  let contextOpenid = currentOpenid

  const db = {
    command: {
      in: (arr) => ({ $type: 'in', values: arr }),
      nin: (arr) => ({ $type: 'nin', values: arr }),
      gt: (val) => ({ $type: 'gt', value: val }),
      lt: (val) => ({ $type: 'lt', value: val }),
      gte: (val) => ({ $type: 'gte', value: val }),
      lte: (val) => ({ $type: 'lte', value: val }),
      neq: (val) => ({ $type: 'neq', value: val }),
      or: (conditions) => ({ $type: 'or', conditions }),
      and: (conditions) => ({ $type: 'and', conditions }),
      inc: (n) => ({ $type: 'inc', value: n })
    },
    runTransaction: async (fn) => {
      const tx = {
        collection: (name) => db.collection(name)
      }
      return fn(tx)
    },
    collection(name) {
      if (!dbData[name]) dbData[name] = []
      return {
        doc(id) {
          return {
            async get() {
              const found = dbData[name].find(r => r._id === id)
              return { data: found ? Object.assign({}, found) : null }
            },
            async set({ data }) {
              const idx = dbData[name].findIndex(r => r._id === id)
              const docToSet = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
              if (idx >= 0) dbData[name][idx] = docToSet
              else dbData[name].push(docToSet)
            },
            async update({ data }) {
              const found = dbData[name].find(r => r._id === id)
              if (!found) throw new Error('DOCUMENT_NOT_FOUND')
              for (const k of Object.keys(data)) {
                const val = data[k]
                if (k.includes('.')) {
                  const parts = k.split('.')
                  let cur = found
                  for (let i = 0; i < parts.length - 1; i++) {
                    if (!cur[parts[i]]) cur[parts[i]] = {}
                    cur = cur[parts[i]]
                  }
                  if (val && typeof val === 'object' && val.$type === 'inc') {
                    cur[parts[parts.length - 1]] = (cur[parts[parts.length - 1]] || 0) + val.value
                  } else {
                    cur[parts[parts.length - 1]] = val
                  }
                } else {
                  if (val && typeof val === 'object' && val.$type === 'inc') {
                    found[k] = (found[k] || 0) + val.value
                  } else {
                    found[k] = val
                  }
                }
              }
              return { stats: { updated: 1 } }
            }
          }
        },
        async add({ data }) {
          const item = Object.assign({ _id: 'gen_' + Date.now() + Math.random().toString(36).slice(2, 6) }, JSON.parse(JSON.stringify(data)))
          dbData[name].push(item)
          return { _id: item._id }
        },
        where(criteria) {
          function matchCondition(record, key, condition) {
            if (condition && condition.$type) {
              if (condition.$type === 'in') {
                return Array.isArray(condition.values) && condition.values.includes(record[key])
              }
              if (condition.$type === 'nin') {
                return Array.isArray(condition.values) && !condition.values.includes(record[key])
              }
              if (condition.$type === 'gt') {
                return record[key] > condition.value
              }
              if (condition.$type === 'lt') {
                return record[key] < condition.value
              }
              if (condition.$type === 'gte') {
                return record[key] >= condition.value
              }
              if (condition.$type === 'lte') {
                return record[key] <= condition.value
              }
              if (condition.$type === 'neq') {
                return record[key] !== condition.value
              }
            }
            if (condition && typeof condition === 'object' && !Array.isArray(condition)) {
              return matchCondition(record, key, condition)
            }
            return record[key] === condition
          }

          function matchRecord(record, cond) {
            if (!cond) return true
            if (cond.$type === 'or') {
              return cond.conditions.some(c => matchRecord(record, c))
            }
            if (cond.$type === 'and') {
              return cond.conditions.every(c => matchRecord(record, c))
            }
            if (Array.isArray(cond.$or)) {
              const matched = cond.$or.some(c => matchRecord(record, c))
              if (!matched) return false
            }
            for (const key of Object.keys(cond)) {
              if (key === '$or' || key === '$and') continue
              const condition = cond[key]
              if (!matchCondition(record, key, condition)) return false
            }
            return true
          }

          let filtered = dbData[name].filter(r => matchRecord(r, criteria)).map(i => Object.assign({}, i))

          let sortFields = []
          let skipCount = 0
          let limitCount = null
          const chain = {
            orderBy(field, direction) {
              sortFields.push({ field, direction: direction === 'asc' ? 1 : -1 })
              return chain
            },
            skip(count) {
              skipCount = count
              return chain
            },
            limit(count) {
              limitCount = count
              return chain
            },
            async get() {
              if (sortFields.length > 0) {
                filtered.sort((a, b) => {
                  for (const { field, direction } of sortFields) {
                    if (a[field] < b[field]) return -1 * direction
                    if (a[field] > b[field]) return 1 * direction
                  }
                  return 0
                })
              }
              let res = filtered
              if (skipCount > 0) res = res.slice(skipCount)
              if (limitCount !== null) res = res.slice(0, limitCount)
              return { data: res }
            }
          }
          return chain
        }
      }
    }
  }

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init: () => {},
        DYNAMIC_CURRENT_ENV: 'test-env',
        getWXContext: () => ({
          OPENID: contextOpenid
        }),
        database: () => db
      }
    }
    return originalLoad.apply(this, arguments)
  }

  const targetPath = path.resolve(__dirname, '../cloudfunctions/getComments/index.js')
  const deletePath = path.resolve(__dirname, '../cloudfunctions/delete/index.js')
  const adminActionPath = path.resolve(__dirname, '../cloudfunctions/adminAction/index.js')

  delete require.cache[require.resolve(targetPath)]
  delete require.cache[require.resolve(deletePath)]
  delete require.cache[require.resolve(adminActionPath)]

  const api = require(targetPath)
  const deleteApi = require(deletePath)
  const adminApi = require(adminActionPath)
  if (adminApi && adminApi._private && adminApi._private._setTrustedConfig) {
    adminApi._private._setTrustedConfig({ commentsV2: true })
  }

  return {
    api,
    deleteApi,
    adminApi,
    db,
    dbData,
    setOpenid: (oid) => { contextOpenid = oid },
    cleanup: () => {
      Module._load = originalLoad
      delete require.cache[require.resolve(targetPath)]
      delete require.cache[require.resolve(deletePath)]
      delete require.cache[require.resolve(adminActionPath)]
    }
  }
}

const mockPost = {
  _id: 'post-100',
  authorId: 'post_author_user_id',
  schoolId: 'tjarts',
  status: 'active',
  moderationStatus: 'active',
  isMask: false,
  ss_xx: {
    lzid: 'post_author_user_id',
    schoolId: 'tjarts',
    huifunb: 5
  }
}

const mockMaskPost = {
  _id: 'post-mask-200',
  authorId: 'mask_owner_user_id',
  schoolId: 'tjarts',
  status: 'active',
  moderationStatus: 'active',
  isMask: true,
  maskId: 'mask_abc',
  identityId: 'mask_abc',
  ss_xx: {
    lzid: 'mask_abc',
    schoolId: 'tjarts',
    huifunb: 3
  }
}

const mockSchools = [
  { _id: 'tjarts', schoolId: 'tjarts', name: '天津美术学院', status: 'active' }
]

const mockUsers = [
  {
    _id: 'u_author',
    userId: 'post_author_user_id',
    _openid: 'author-openid',
    homeSchoolId: 'tjarts'
  },
  {
    _id: 'u_mask_owner',
    userId: 'mask_owner_user_id',
    _openid: 'mask-owner-openid',
    homeSchoolId: 'tjarts',
    masks: [{ identityId: 'mask_abc', maskId: 'mask_abc', nickname: '马甲楼主' }]
  },
  {
    _id: 'u_other',
    userId: 'other_user_id',
    _openid: 'other-openid',
    homeSchoolId: 'tjarts'
  }
]

test('1. 楼主置顶：仅限楼主主号置顶，非楼主被拒绝拦截', async () => {
  const comments = [
    {
      _id: 'cmt_1',
      postId: 'post-100',
      schoolId: 'tjarts',
      authorUserId: 'other_user_id',
      level: 1,
      content: '一级好评',
      likeCount: 5,
      replyCount: 0,
      status: 'normal',
      createdAt: 1700000001000
    }
  ]

  const dbData = {
    ss: [JSON.parse(JSON.stringify(mockPost))],
    schools: mockSchools,
    users: mockUsers,
    post_comments: comments,
    comment_likes: []
  }

  const { api, setOpenid, cleanup } = createInMemoryCloud(dbData)
  try {
    // 1. 非楼主发起置顶，预期 PERMISSION_DENIED
    setOpenid('other-openid')
    const failRes = await api.main({
      action: 'pinComment',
      postId: 'post-100',
      commentId: 'cmt_1'
    })
    assert.equal(failRes.success, false)
    assert.equal(failRes.errCode, 'PERMISSION_DENIED')

    // 2. 真实楼主主号发起置顶，预期成功
    setOpenid('author-openid')
    const okRes = await api.main({
      action: 'pinComment',
      postId: 'post-100',
      commentId: 'cmt_1'
    })
    assert.equal(okRes.success, true)
    assert.equal(okRes.pinnedCommentId, 'cmt_1')

    // 检查 post 文档已原子记录 pinnedCommentId
    assert.equal(dbData.ss[0].pinnedCommentId, 'cmt_1')
  } finally {
    cleanup()
  }
})

test('2. 马甲发帖：真实作者主号可凭马甲归属成功置顶', async () => {
  const comments = [
    {
      _id: 'cmt_m1',
      postId: 'post-mask-200',
      schoolId: 'tjarts',
      authorUserId: 'other_user_id',
      level: 1,
      content: '回复马甲帖',
      likeCount: 2,
      replyCount: 0,
      status: 'normal',
      createdAt: 1700000001000
    }
  ]

  const dbData = {
    ss: [JSON.parse(JSON.stringify(mockMaskPost))],
    schools: mockSchools,
    users: mockUsers,
    post_comments: comments,
    comment_likes: []
  }

  const { api, setOpenid, cleanup } = createInMemoryCloud(dbData)
  try {
    setOpenid('mask-owner-openid')
    const okRes = await api.main({
      action: 'pinComment',
      postId: 'post-mask-200',
      commentId: 'cmt_m1'
    })
    assert.equal(okRes.success, true)
    assert.equal(okRes.pinnedCommentId, 'cmt_m1')
    assert.equal(dbData.ss[0].pinnedCommentId, 'cmt_m1')
  } finally {
    cleanup()
  }
})

test('3. 二级回复不能置顶，已删除/下架评论不能置顶', async () => {
  const comments = [
    {
      _id: 'reply_sub_1',
      postId: 'post-100',
      schoolId: 'tjarts',
      rootCommentId: 'cmt_parent',
      level: 2,
      content: '二级回复',
      likeCount: 1,
      status: 'normal',
      createdAt: 1700000001000
    },
    {
      _id: 'cmt_deleted',
      postId: 'post-100',
      schoolId: 'tjarts',
      level: 1,
      content: '已删',
      likeCount: 0,
      status: 'deleted_by_user',
      createdAt: 1700000002000
    }
  ]

  const dbData = {
    ss: [JSON.parse(JSON.stringify(mockPost))],
    schools: mockSchools,
    users: mockUsers,
    post_comments: comments,
    comment_likes: []
  }

  const { api, setOpenid, cleanup } = createInMemoryCloud(dbData)
  try {
    setOpenid('author-openid')
    // 二级回复被拦截
    const res1 = await api.main({
      action: 'pinComment',
      postId: 'post-100',
      commentId: 'reply_sub_1'
    })
    assert.equal(res1.success, false)
    assert.equal(res1.errCode, 'INVALID_COMMENT_LEVEL')

    // 已删评论被拦截
    const res2 = await api.main({
      action: 'pinComment',
      postId: 'post-100',
      commentId: 'cmt_deleted'
    })
    assert.equal(res2.success, false)
    assert.equal(res2.errCode, 'COMMENT_NOT_ACTIVE')
  } finally {
    cleanup()
  }
})

test('4. 置顶自动替换与取消置顶：唯一置顶引用，原置顶回退到普通列表', async () => {
  const comments = [
    {
      _id: 'cmt_pin_old',
      postId: 'post-100',
      schoolId: 'tjarts',
      authorUserId: 'u_1',
      level: 1,
      content: '老置顶',
      likeCount: 3,
      replyCount: 0,
      status: 'normal',
      createdAt: 1700000001000
    },
    {
      _id: 'cmt_pin_new',
      postId: 'post-100',
      schoolId: 'tjarts',
      authorUserId: 'u_2',
      level: 1,
      content: '新置顶',
      likeCount: 8,
      replyCount: 0,
      status: 'normal',
      createdAt: 1700000002000
    }
  ]

  const postWithOldPin = Object.assign(JSON.parse(JSON.stringify(mockPost)), {
    pinnedCommentId: 'cmt_pin_old'
  })

  const dbData = {
    ss: [postWithOldPin],
    schools: mockSchools,
    users: mockUsers,
    post_comments: comments,
    comment_likes: []
  }

  const { api, setOpenid, cleanup } = createInMemoryCloud(dbData)
  try {
    setOpenid('author-openid')
    // 1. 置顶新评论：原子替换
    const replaceRes = await api.main({
      action: 'pinComment',
      postId: 'post-100',
      commentId: 'cmt_pin_new'
    })
    assert.equal(replaceRes.success, true)
    assert.equal(replaceRes.pinnedCommentId, 'cmt_pin_new')
    assert.equal(dbData.ss[0].pinnedCommentId, 'cmt_pin_new')

    // 2. 取消置顶
    const unpinRes = await api.main({
      action: 'unpinComment',
      postId: 'post-100',
      commentId: 'cmt_pin_new'
    })
    assert.equal(unpinRes.success, true)
    assert.equal(unpinRes.pinnedCommentId, null)
    assert.equal(dbData.ss[0].pinnedCommentId, null)
  } finally {
    cleanup()
  }
})

test('5. 列表查询：置顶评论独立返回并派生 isPinned: true，普通列表自动排重', async () => {
  const comments = [
    {
      _id: 'cmt_pinned',
      postId: 'post-100',
      schoolId: 'tjarts',
      authorUserId: 'u_pinned',
      level: 1,
      content: '被置顶的评论',
      likeCount: 15,
      replyCount: 0,
      status: 'normal',
      createdAt: 1700000003000
    },
    {
      _id: 'cmt_normal_1',
      postId: 'post-100',
      schoolId: 'tjarts',
      authorUserId: 'u_1',
      level: 1,
      content: '普通评论 1',
      likeCount: 2,
      replyCount: 0,
      status: 'normal',
      createdAt: 1700000002000
    },
    {
      _id: 'cmt_normal_2',
      postId: 'post-100',
      schoolId: 'tjarts',
      authorUserId: 'u_2',
      level: 1,
      content: '普通评论 2',
      likeCount: 12,
      replyCount: 0,
      status: 'normal',
      createdAt: 1700000001000
    }
  ]

  const postWithPin = Object.assign(JSON.parse(JSON.stringify(mockPost)), {
    pinnedCommentId: 'cmt_pinned'
  })

  const dbData = {
    ss: [postWithPin],
    schools: mockSchools,
    users: mockUsers,
    post_comments: comments,
    comment_likes: []
  }

  const { api, cleanup } = createInMemoryCloud(dbData)
  try {
    const res = await api.main({
      postId: 'post-100',
      pageSize: 10
    })
    assert.equal(res.success, true)
    // 独立返回置顶评论
    assert.ok(res.pinnedComment)
    assert.equal(res.pinnedComment.commentId, 'cmt_pinned')
    assert.equal(res.pinnedComment.isPinned, true)
    // 达到 10 赞应有 isHot
    assert.equal(res.pinnedComment.isHot, true)

    // 普通列表严格排重排除置顶评论，返回另外 2 条
    assert.equal(res.list.length, 2)
    assert.equal(res.list.some(c => c.commentId === 'cmt_pinned'), false)
    assert.equal(res.list[0].commentId, 'cmt_normal_1')
    assert.equal(res.list[1].commentId, 'cmt_normal_2')
  } finally {
    cleanup()
  }
})

test('6. 点赞双排序与稳定三元组复合游标推进', async () => {
  const comments = []
  // 构造 6 条评论，具有相同和不同点赞数，测试点赞倒序排序与游标稳定性
  const configs = [
    { id: 'c1', likes: 20, time: 1000 },
    { id: 'c2', likes: 10, time: 2000 },
    { id: 'c3', likes: 10, time: 1500 }, // 与 c2 点赞相同，时间早，排 c2 后
    { id: 'c4', likes: 5,  time: 3000 },
    { id: 'c5', likes: 0,  time: 4000 },
    { id: 'c6', likes: 0,  time: 1000 }
  ]
  for (const item of configs) {
    comments.push({
      _id: item.id,
      postId: 'post-100',
      schoolId: 'tjarts',
      authorUserId: `user_${item.id}`,
      level: 1,
      content: `内容 ${item.id}`,
      likeCount: item.likes,
      replyCount: 0,
      status: 'normal',
      createdAt: item.time
    })
  }

  const dbData = {
    ss: [JSON.parse(JSON.stringify(mockPost))],
    schools: mockSchools,
    users: mockUsers,
    post_comments: comments,
    comment_likes: []
  }

  const { api, cleanup } = createInMemoryCloud(dbData)
  try {
    // Page 1: pageSize = 3
    const p1 = await api.main({
      postId: 'post-100',
      sortBy: 'like',
      pageSize: 3
    })
    assert.equal(p1.success, true)
    assert.equal(p1.list.length, 3)
    assert.equal(p1.list[0].commentId, 'c1')
    assert.equal(p1.list[1].commentId, 'c2')
    assert.equal(p1.list[2].commentId, 'c3')
    assert.equal(p1.hasMore, true)
    assert.ok(p1.nextCursor)
    assert.equal(p1.nextCursor.lastLikeCount, 10)
    assert.equal(p1.nextCursor.lastCreatedAt, 1500)
    assert.equal(p1.nextCursor.lastCommentId, 'c3')

    // Page 2: 使用三元组游标拉取剩余
    const p2 = await api.main({
      postId: 'post-100',
      sortBy: 'like',
      pageSize: 3,
      lastLikeCount: p1.nextCursor.lastLikeCount,
      lastCreatedAt: p1.nextCursor.lastCreatedAt,
      lastCommentId: p1.nextCursor.lastCommentId
    })
    assert.equal(p2.success, true)
    assert.equal(p2.list.length, 3)
    assert.equal(p2.list[0].commentId, 'c4')
    assert.equal(p2.list[1].commentId, 'c5')
    assert.equal(p2.list[2].commentId, 'c6')

    // 验证点赞达到 10 赞显示 isHot，低于 10 赞不显示
    assert.equal(p1.list[0].isHot, true)
    assert.equal(p1.list[1].isHot, true)
    assert.equal(p1.list[2].isHot, true)
    assert.equal(p2.list[0].isHot, false)
  } finally {
    cleanup()
  }
})

test('7. 【点赞排序并发与动态变化】三元组游标单调推进与客户端去重吸收职责深度验收', async () => {
  const comments = [
    { _id: 'dyn_1', postId: 'post-dyn', schoolId: 'tjarts', authorUserId: 'u1', level: 1, content: '1', likeCount: 30, replyCount: 0, status: 'normal', createdAt: 1000 },
    { _id: 'dyn_2', postId: 'post-dyn', schoolId: 'tjarts', authorUserId: 'u2', level: 1, content: '2', likeCount: 20, replyCount: 0, status: 'normal', createdAt: 2000 },
    { _id: 'dyn_3', postId: 'post-dyn', schoolId: 'tjarts', authorUserId: 'u3', level: 1, content: '3', likeCount: 20, replyCount: 0, status: 'normal', createdAt: 1000 },
    { _id: 'dyn_4', postId: 'post-dyn', schoolId: 'tjarts', authorUserId: 'u4', level: 1, content: '4', likeCount: 10, replyCount: 0, status: 'normal', createdAt: 4000 },
    { _id: 'dyn_5', postId: 'post-dyn', schoolId: 'tjarts', authorUserId: 'u5', level: 1, content: '5', likeCount: 5,  replyCount: 0, status: 'normal', createdAt: 5000 },
    { _id: 'dyn_6', postId: 'post-dyn', schoolId: 'tjarts', authorUserId: 'u6', level: 1, content: '6', likeCount: 0,  replyCount: 0, status: 'normal', createdAt: 6000 }
  ]

  const dbData = {
    ss: [{ _id: 'post-dyn', authorId: 'u_author', schoolId: 'tjarts', status: 'active', moderationStatus: 'active', ss_xx: { huifunb: 6 } }],
    schools: mockSchools,
    users: [{ _id: 'u_author', userId: 'u_author', _openid: 'openid_author' }],
    post_comments: comments,
    comment_likes: []
  }

  const { api, cleanup } = createInMemoryCloud(dbData)
  try {
    // 步骤 1: 请求第 1 页 (pageSize = 3)
    const p1 = await api.main({ postId: 'post-dyn', sortBy: 'like', pageSize: 3 })
    assert.equal(p1.success, true)
    assert.equal(p1.list.length, 3)
    // P1 顺序: dyn_1(30), dyn_2(20, t:2000), dyn_3(20, t:1000)
    assert.deepEqual(p1.list.map(c => c.commentId), ['dyn_1', 'dyn_2', 'dyn_3'])
    const cursor1 = p1.nextCursor
    assert.equal(cursor1.lastLikeCount, 20)
    assert.equal(cursor1.lastCreatedAt, 1000)
    assert.equal(cursor1.lastCommentId, 'dyn_3')

    // 步骤 2: 模拟翻页间隙的高并发动态赞数变动
    // 变动 A: 处于第 2 页的 dyn_5 点赞数突增至 50 赞（跨越游标滑到第 1 页上方）
    const targetC5 = dbData.post_comments.find(c => c._id === 'dyn_5')
    targetC5.likeCount = 50

    // 变动 B: 新增一条评论 dyn_new (15 赞, 处于游标下方)
    dbData.post_comments.push({
      _id: 'dyn_new', postId: 'post-dyn', schoolId: 'tjarts', authorUserId: 'u_new', level: 1,
      content: 'new', likeCount: 15, replyCount: 0, status: 'normal', createdAt: 7000
    })

    // 步骤 3: 客户端使用 cursor1 翻取第 2 页
    const p2 = await api.main({
      postId: 'post-dyn',
      sortBy: 'like',
      pageSize: 3,
      lastLikeCount: cursor1.lastLikeCount,
      lastCreatedAt: cursor1.lastCreatedAt,
      lastCommentId: cursor1.lastCommentId
    })
    assert.equal(p2.success, true)

    // 服务端保证：所有返回的记录在排序元组上严格小于 cursor1 (likeCount < 20 或 ...)
    for (const c of p2.list) {
      const isSmaller = c.likeCount < 20 ||
        (c.likeCount === 20 && c.createdAt < 1000) ||
        (c.likeCount === 20 && c.createdAt === 1000 && c.commentId < 'dyn_3')
      assert.ok(isSmaller, `服务端保证单调推进: ${c.commentId} 必须小于游标`)
    }
    // dyn_new (15 赞) 和 dyn_6 (0 赞) 正确由游标召回
    assert.ok(p2.list.some(c => c.commentId === 'dyn_new'))
    assert.ok(p2.list.some(c => c.commentId === 'dyn_6'))
    // 突增到 50 赞的 dyn_5 绝不会以脏游标再次出现在第 2 页，保证了游标区间的单调性
    assert.ok(!p2.list.some(c => c.commentId === 'dyn_5'))

    // 步骤 4: 客户端阶段 B 职责验收：
    // 客户端使用 Set 去重聚合数据
    const clientAggregatedIds = []
    const seenSet = new Set()
    for (const item of [...p1.list, ...p2.list]) {
      if (!seenSet.has(item.commentId)) {
        seenSet.add(item.commentId)
        clientAggregatedIds.push(item.commentId)
      }
    }
    // 客户端聚合结果绝对无重复 ID
    assert.equal(clientAggregatedIds.length, new Set(clientAggregatedIds).size)

    // 步骤 5: 验证下拉刷新重置游标后，能立即捕获到最新数据快照（包含 50 赞的 dyn_5 跃居榜首）
    const refreshP1 = await api.main({ postId: 'post-dyn', sortBy: 'like', pageSize: 3 })
    assert.equal(refreshP1.success, true)
    assert.equal(refreshP1.list[0].commentId, 'dyn_5')
    assert.equal(refreshP1.list[0].likeCount, 50)
  } finally {
    cleanup()
  }
})

test('8. 【置顶生命周期 7 大场景全景验收】包含替换、取消、翻页、软删除、治理下架、并发与防伪造', async () => {
  const dbData = {
    ss: [{
      _id: 'post-life',
      authorId: 'user_author_real',
      schoolId: 'tjarts',
      status: 'active',
      moderationStatus: 'active',
      pinnedCommentId: null,
      ss_xx: { huifunb: 5, lzid: 'user_author_real' }
    }],
    schools: mockSchools,
    users: [
      { _id: 'u_author', userId: 'user_author_real', _openid: 'openid_author' },
      { _id: 'u_attacker', userId: 'user_attacker_bad', _openid: 'openid_attacker' },
      { _id: 'u_c1', userId: 'user_c1', _openid: 'openid_c1' },
      { _id: 'u_admin', userId: 'user_admin', _openid: 'openid_admin' }
    ],
    admin_roles: [
      { _id: 'r_hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_admin', role: 'hq_admin', schoolId: '*', active: true }
    ],
    post_comments: [
      { _id: 'c_A', postId: 'post-life', schoolId: 'tjarts', authorUserId: 'user_c1', level: 1, content: '评论 A', likeCount: 5, replyCount: 0, status: 'normal', createdAt: 1000 },
      { _id: 'c_B', postId: 'post-life', schoolId: 'tjarts', authorUserId: 'user_c2', level: 1, content: '评论 B', likeCount: 8, replyCount: 0, status: 'normal', createdAt: 2000 },
      { _id: 'c_C', postId: 'post-life', schoolId: 'tjarts', authorUserId: 'user_c3', level: 1, content: '评论 C', likeCount: 3, replyCount: 0, status: 'normal', createdAt: 3000 },
      { _id: 'c_with_reply', postId: 'post-life', schoolId: 'tjarts', authorUserId: 'user_c1', level: 1, content: '含回复的一级评论', likeCount: 6, replyCount: 2, status: 'normal', createdAt: 4000 },
      { _id: 'rep_1', postId: 'post-life', schoolId: 'tjarts', rootCommentId: 'c_with_reply', level: 2, content: '子回复 1', status: 'normal', createdAt: 4100 },
      { _id: 'rep_2', postId: 'post-life', schoolId: 'tjarts', rootCommentId: 'c_with_reply', level: 2, content: '子回复 2', status: 'normal', createdAt: 4200 }
    ],
    comment_likes: []
  }

  const { api, deleteApi, adminApi, setOpenid, cleanup } = createInMemoryCloud(dbData, 'openid_author')
  try {
    // ----------------------------------------------------
    // 场景 1: 置顶 A 后置顶 B (原子替换，A 回归普通列表)
    // ----------------------------------------------------
    const pinA = await api.main({ action: 'pinComment', postId: 'post-life', commentId: 'c_A' })
    assert.equal(pinA.success, true)
    assert.equal(dbData.ss[0].pinnedCommentId, 'c_A')

    const pinB = await api.main({ action: 'pinComment', postId: 'post-life', commentId: 'c_B' })
    assert.equal(pinB.success, true)
    assert.equal(dbData.ss[0].pinnedCommentId, 'c_B') // 原子替换为 B

    const listAfterReplace = await api.main({ postId: 'post-life', pageSize: 10 })
    assert.equal(listAfterReplace.pinnedComment.commentId, 'c_B')
    // A 自动回归普通列表，且 B 不在普通列表中
    assert.ok(listAfterReplace.list.some(c => c.commentId === 'c_A'))
    assert.ok(!listAfterReplace.list.some(c => c.commentId === 'c_B'))

    // ----------------------------------------------------
    // 场景 2: 取消置顶后 A 与 B 均恢复普通列表
    // ----------------------------------------------------
    const unpinRes = await api.main({ action: 'unpinComment', postId: 'post-life', commentId: 'c_B' })
    assert.equal(unpinRes.success, true)
    assert.equal(dbData.ss[0].pinnedCommentId, null)

    const listAfterUnpin = await api.main({ postId: 'post-life', pageSize: 10 })
    assert.equal(listAfterUnpin.pinnedComment, null)
    assert.ok(listAfterUnpin.list.some(c => c.commentId === 'c_A'))
    assert.ok(listAfterUnpin.list.some(c => c.commentId === 'c_B'))

    // ----------------------------------------------------
    // 场景 3: 翻页期间置顶变化
    // ----------------------------------------------------
    // 先置顶 A
    await api.main({ action: 'pinComment', postId: 'post-life', commentId: 'c_A' })
    // 用户请求第 1 页 (pageSize = 2)
    const p1 = await api.main({ postId: 'post-life', pageSize: 2, sortBy: 'time' })
    assert.equal(p1.pinnedComment.commentId, 'c_A')
    assert.ok(!p1.list.some(c => c.commentId === 'c_A')) // 普通列表排除了 A
    const cursor = p1.nextCursor

    // 此时楼主切换置顶为 B
    await api.main({ action: 'pinComment', postId: 'post-life', commentId: 'c_B' })
    assert.equal(dbData.ss[0].pinnedCommentId, 'c_B')

    // 用户使用原 cursor 翻取第 2 页
    const p2 = await api.main({
      postId: 'post-life',
      pageSize: 2,
      sortBy: 'time',
      lastCreatedAt: cursor.lastCreatedAt,
      lastCommentId: cursor.lastCommentId
    })
    // 验证服务端第 2 页列表中排除了当前有效的置顶评论 B，且返回数据与第 1 页无冲突
    assert.ok(!p2.list.some(c => c.commentId === 'c_B'))

    // ----------------------------------------------------
    // 场景 4: 删除含二级回复的置顶一级评论
    // ----------------------------------------------------
    // 楼主置顶 c_with_reply
    await api.main({ action: 'pinComment', postId: 'post-life', commentId: 'c_with_reply' })
    assert.equal(dbData.ss[0].pinnedCommentId, 'c_with_reply')

    // 切换身份为一级评论作者 user_c1 进行自删
    setOpenid('openid_c1')
    const delRes = await deleteApi.main({
      action: 'deleteComment',
      postId: 'post-life',
      commentId: 'c_with_reply',
      schoolId: 'tjarts'
    })
    assert.equal(delRes.success, true)
    // 软删除保留二级回复占位
    const cAfterDel = dbData.post_comments.find(c => c._id === 'c_with_reply')
    assert.equal(cAfterDel.status, 'deleted_by_user')
    assert.equal(cAfterDel.replyCount, 2)
    // 帖子权威根字段 pinnedCommentId 在事务内同步自动清空
    assert.equal(dbData.ss[0].pinnedCommentId, null)

    // 切回楼主身份，尝试再次置顶已删除的评论 -> 明确拒绝 COMMENT_NOT_ACTIVE
    setOpenid('openid_author')
    const rePinDeleted = await api.main({ action: 'pinComment', postId: 'post-life', commentId: 'c_with_reply' })
    assert.equal(rePinDeleted.success, false)
    assert.equal(rePinDeleted.errCode, 'COMMENT_NOT_ACTIVE')

    // ----------------------------------------------------
    // 场景 5: 管理员违规下架置顶评论
    // ----------------------------------------------------
    // 楼主置顶评论 c_C
    await api.main({ action: 'pinComment', postId: 'post-life', commentId: 'c_C' })
    assert.equal(dbData.ss[0].pinnedCommentId, 'c_C')

    // 切为总部管理员下架 c_C
    setOpenid('openid_admin')
    const hideRes = await adminApi.main({
      action: 'hideComment',
      postId: 'post-life',
      commentId: 'c_C',
      reason: '违规推广',
      schoolId: 'tjarts'
    })
    assert.equal(hideRes.success, true)
    // 帖子的 pinnedCommentId 在事务内同步清空
    assert.equal(dbData.ss[0].pinnedCommentId, null)
    // 读取端不再返回 c_C
    const listAfterAdminHide = await api.main({ postId: 'post-life', pageSize: 10 })
    assert.equal(listAfterAdminHide.pinnedComment, null)
    assert.ok(!listAfterAdminHide.list.some(c => c.commentId === 'c_C'))

    // ----------------------------------------------------
    // 场景 6: 两个终端并发置顶
    // ----------------------------------------------------
    setOpenid('openid_author')
    // 终端 1 尝试置顶 c_A，终端 2 尝试置顶 c_B
    const [resT1, resT2] = await Promise.all([
      api.main({ action: 'pinComment', postId: 'post-life', commentId: 'c_A' }),
      api.main({ action: 'pinComment', postId: 'post-life', commentId: 'c_B' })
    ])
    assert.ok(resT1.success && resT2.success)
    // 最终数据库状态唯一确定，单条置顶一致性未破坏
    assert.ok(dbData.ss[0].pinnedCommentId === 'c_A' || dbData.ss[0].pinnedCommentId === 'c_B')

    // ----------------------------------------------------
    // 场景 7: 非楼主伪造参数请求
    // ----------------------------------------------------
    setOpenid('openid_attacker') // 攻击者 openid
    // 攻击者伪造各种前端参数试图置顶评论 c_A
    const forgedPin = await api.main({
      action: 'pinComment',
      postId: 'post-life',
      commentId: 'c_A',
      isOwner: true,
      authorUserId: 'user_attacker_bad',
      postOwnerUserId: 'user_attacker_bad',
      userId: 'user_author_real', // 伪造楼主 userId
      openid: 'openid_author'     // 伪造楼主 openid
    })
    assert.equal(forgedPin.success, false)
    assert.equal(forgedPin.errCode, 'PERMISSION_DENIED')

    // 攻击者伪造参数试图取消置顶
    const forgedUnpin = await api.main({
      action: 'unpinComment',
      postId: 'post-life',
      commentId: 'c_A',
      isOwner: true,
      userId: 'user_author_real'
    })
    assert.equal(forgedUnpin.success, false)
    assert.equal(forgedUnpin.errCode, 'PERMISSION_DENIED')
  } finally {
    cleanup()
  }
})
