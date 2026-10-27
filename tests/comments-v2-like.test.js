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
    comment_likes: (initialData.comment_likes || []).map(d => JSON.parse(JSON.stringify(d))),
    user_favorites: (initialData.user_favorites || []).map(d => JSON.parse(JSON.stringify(d)))
  }

  const db = {
    command: {
      inc: (n) => ({ $type: 'inc', value: n }),
      push: (obj) => ({ $type: 'push', value: obj }),
      pull: (val) => ({ $type: 'pull', value: val }),
      in: (arr) => ({ $type: 'in', values: arr })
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
              if (!item) {
                if (name === 'user_notification_signals') {
                  item = { _id: id }
                  list.push(item)
                } else {
                  throw new Error('DOC_NOT_FOUND')
                }
              }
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
          return {
            limit(count) {
              return {
                async get() {
                  const filtered = list.filter(r => matchCriteria(r, criteria))
                  return { data: filtered.slice(0, count).map(r => JSON.parse(JSON.stringify(r))) }
                }
              }
            },
            async get() {
              const filtered = list.filter(r => matchCriteria(r, criteria))
              return { data: filtered.map(r => JSON.parse(JSON.stringify(r))) }
            },
            async update({ data }) {
              const filtered = list.filter(r => matchCriteria(r, criteria))
              for (const item of filtered) {
                applyUpdates(item, data)
              }
              return { stats: { updated: filtered.length } }
            }
          }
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
    } else if (val && typeof val === 'object' && !Array.isArray(val) && !val.$type) {
      if (!target[key]) target[key] = {}
      for (const subKey of Object.keys(val)) {
        applyFieldUpdate(target[key], subKey, val[subKey])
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

  const dianzanPath = path.resolve(__dirname, '../cloudfunctions/dianzan/index.js')
  delete require.cache[dianzanPath]
  const api = require(dianzanPath)
  Module._load = originalLoad

  return { api, dbData, db, setOpenid: (id) => { activeOpenid = id } }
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
    nr: '帖子内容',
    huifunb: 2,
    commentStorageVersion: 2,
    huifunr: [
      {
        pinglunID: 'legacy_pl_1',
        plrid: 'user_author_1',
        wbnr: '旧版评论内容',
        dianzhanID: [],
        pldianzannb: 0
      }
    ]
  }
}

const mockComment1 = {
  _id: 'c_comment_1',
  postId: 'post_100',
  schoolId: 'tjarts',
  authorUserId: 'user_author_1',
  level: 1,
  content: '一级评论内容',
  likeCount: 0,
  status: 'normal',
  replyCount: 1,
  createdAt: 1000
}

const mockReply1 = {
  _id: 'r_reply_1',
  postId: 'post_100',
  schoolId: 'tjarts',
  authorUserId: 'user_author_1',
  level: 2,
  rootCommentId: 'c_comment_1',
  content: '二级回复内容',
  likeCount: 0,
  status: 'normal',
  createdAt: 2000
}

const mockUsers = [
  {
    _id: 'u_doc_author',
    userId: 'user_author_1',
    _openid: 'openid_author',
    homeSchoolId: 'tjarts',
    dzmessage: [],
    userinfo: { username: '帖主', userphoto: '/avatar_author.png' }
  },
  {
    _id: 'u_doc_liker',
    userId: 'user_liker_1',
    _openid: 'openid_liker',
    homeSchoolId: 'tianmei',
    dzmessage: [],
    masks: [
      { identityId: 'mask_art_duck', nickname: '画画鸭', avatar: '/avatar_duck.png' }
    ],
    userinfo: { username: '点赞人小明', userphoto: '/avatar_liker.png' }
  }
]

test('0. 统一 V2 校验：缺少必要参数（如缺少 commentId 或 postId）被安全拦截', async () => {
  const { api } = createInMemoryCloud({
    ss: [mockPost],
    users: mockUsers
  }, 'openid_liker')

  const res = await api.main({
    type: 'sspinglun',
    id: 'post_100'
  })

  assert.equal(res.errCode, 'INVALID_ARGUMENT')
})

test('1. 一级评论独立点赞与取消点赞，原子维护 comment_likes 与 likeCount', async () => {
  const { api, dbData } = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [mockComment1],
    users: mockUsers
  }, 'openid_liker')

  api._private._setTrustedConfig({ commentsV2: true })

  // 1. 点赞
  const likeRes = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'c_comment_1'
  })

  assert.equal(likeRes.success, true)
  assert.equal(likeRes.liked, true)
  assert.equal(likeRes.commentId, 'c_comment_1')
  // 严格白名单返回值检查：不返回任何敏感用户列表
  assert.equal(likeRes.dianzhanID, undefined)
  assert.equal(likeRes.actorUserId, undefined)

  // 验证数据库状态
  assert.equal(dbData.comment_likes.length, 1)
  const likeRecord = dbData.comment_likes[0]
  assert.equal(likeRecord._id, 'user_liker_1_c_comment_1')
  assert.equal(likeRecord.userId, 'user_liker_1')
  assert.equal(likeRecord.commentId, 'c_comment_1')
  assert.equal(dbData.post_comments[0].likeCount, 1, 'likeCount 递增为 1')

  // 验证原评论作者收到点赞通知及被赞评论内容摘要
  const author = dbData.users.find(u => u.userId === 'user_author_1')
  assert.equal(author.dzmessage.length, 1)
  assert.equal(author.dzmessage[0].type, 'pldianzan')
  assert.equal(author.dzmessage[0].commentId, 'c_comment_1')
  assert.equal(author.dzmessage[0].bhfpl, mockComment1.content)
  assert.equal(author.dzmessage[0].plnr, mockComment1.content)

  // 2. 取消点赞 (再次调用)
  const unlikeRes = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'c_comment_1'
  })

  assert.equal(unlikeRes.success, true)
  assert.equal(unlikeRes.liked, false)
  assert.equal(dbData.comment_likes.length, 0, 'comment_likes 记录已删除')
  assert.equal(dbData.post_comments[0].likeCount, 0, 'likeCount 递减为 0')
})

test('2. 二级回复独立点赞与取消点赞', async () => {
  const { api, dbData } = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [mockComment1, mockReply1],
    users: mockUsers
  }, 'openid_liker')

  api._private._setTrustedConfig({ commentsV2: true })

  // 点赞二级回复
  const res = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'r_reply_1'
  })

  assert.equal(res.success, true)
  assert.equal(res.liked, true)
  assert.equal(dbData.comment_likes.length, 1)
  assert.equal(dbData.comment_likes[0]._id, 'user_liker_1_r_reply_1')
  const replyDoc = dbData.post_comments.find(c => c._id === 'r_reply_1')
  assert.equal(replyDoc.likeCount, 1)
})

test('3. 马甲防刷赞：唯一点赞关系以真实 userId + commentId 为准，同一用户无法通过马甲重复点赞', async () => {
  const { api, dbData } = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [mockComment1],
    users: mockUsers
  }, 'openid_liker')

  api._private._setTrustedConfig({ commentsV2: true })

  // 1. 用户使用主身份点赞
  const res1 = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'c_comment_1'
  })
  assert.equal(res1.success, true)
  assert.equal(res1.liked, true)
  assert.equal(dbData.post_comments[0].likeCount, 1)

  // 2. 用户声称切换到了马甲 mask_art_duck 并试图再点一次
  // 服务端基于真实用户 openid 解析出的 actor.userId 依然是 user_liker_1
  // likeId 依然是 user_liker_1_c_comment_1
  const res2 = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'c_comment_1',
    identityId: 'mask_art_duck'
  })

  // 由于此前已经是已点赞状态，再次请求触发取消点赞（或如果在显式 action: 'like' 下保持幂等），绝不会使 likeCount 变成 2
  assert.equal(res2.success, true)
  assert.equal(res2.liked, false, '马甲操作正确映射到同一真实用户，触发取消点赞而非重复刷赞')
  assert.equal(dbData.post_comments[0].likeCount, 0, 'likeCount 绝不重复递增为 2')
})

test('4. 显式 action 幂等重试（action: like 与 action: unlike）', async () => {
  const { api, dbData } = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [mockComment1],
    users: mockUsers
  }, 'openid_liker')

  api._private._setTrustedConfig({ commentsV2: true })

  // 1. 显式 action: like
  const res1 = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'c_comment_1',
    action: 'like'
  })
  assert.equal(res1.liked, true)
  assert.equal(dbData.post_comments[0].likeCount, 1)

  // 重试 action: like
  const res2 = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'c_comment_1',
    action: 'like'
  })
  assert.equal(res2.liked, true)
  assert.equal(dbData.post_comments[0].likeCount, 1, '幂等重试不重复增加计数')

  // 2. 显式 action: unlike
  const res3 = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'c_comment_1',
    action: 'unlike'
  })
  assert.equal(res3.liked, false)
  assert.equal(dbData.post_comments[0].likeCount, 0)

  // 重试 action: unlike
  const res4 = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'c_comment_1',
    action: 'unlike'
  })
  assert.equal(res4.liked, false)
  assert.equal(dbData.post_comments[0].likeCount, 0, '幂等重试不重复减少计数')
})

test('5. 校验：帖子下架或评论已删除、违规屏蔽时不可点赞', async () => {
  const deletedComment = {
    _id: 'c_deleted',
    postId: 'post_100',
    schoolId: 'tjarts',
    authorUserId: 'user_author_1',
    status: 'deleted_by_user',
    likeCount: 0
  }

  const bannedComment = {
    _id: 'c_banned',
    postId: 'post_100',
    schoolId: 'tjarts',
    authorUserId: 'user_author_1',
    status: 'banned_by_admin',
    likeCount: 0
  }

  const { api } = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [deletedComment, bannedComment],
    users: mockUsers
  }, 'openid_liker')

  api._private._setTrustedConfig({ commentsV2: true })

  // 尝试点赞用户已删除评论
  const delRes = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'c_deleted'
  })
  assert.equal(delRes.errCode, 'COMMENT_UNAVAILABLE')

  // 尝试点赞管理员屏蔽评论
  const banRes = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'c_banned'
  })
  assert.equal(banRes.errCode, 'COMMENT_UNAVAILABLE')

  // 帖子下架时不可点赞
  const unavailablePost = {
    _id: 'post_hidden',
    schoolId: 'tjarts',
    status: 'hidden',
    moderationStatus: 'hidden',
    commentStorageVersion: 2,
    ss_xx: { lzid: 'owner_1', schoolId: 'tjarts', commentStorageVersion: 2 }
  }
  const validCommentOnHiddenPost = {
    _id: 'c_on_hidden',
    postId: 'post_hidden',
    schoolId: 'tjarts',
    authorUserId: 'user_author_1',
    status: 'normal',
    likeCount: 0
  }
  const { api: failApi } = createInMemoryCloud({
    ss: [unavailablePost],
    post_comments: [validCommentOnHiddenPost],
    users: mockUsers
  }, 'openid_liker')

  failApi._private._setTrustedConfig({ commentsV2: true })

  const postFailRes = await failApi.main({
    type: 'sspinglun',
    id: 'post_hidden',
    commentId: 'c_on_hidden'
  })
  assert.equal(postFailRes.errCode, 'POST_UNAVAILABLE')
})

test('6. 本人点赞不触发给自己发通知', async () => {
  const { api, dbData } = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [mockComment1],
    users: mockUsers
  }, 'openid_author') // 作者本人身份

  api._private._setTrustedConfig({ commentsV2: true })

  const res = await api.main({
    type: 'sspinglun',
    id: 'post_100',
    commentId: 'c_comment_1'
  })
  assert.equal(res.success, true)
  assert.equal(res.liked, true)
  const author = dbData.users.find(u => u.userId === 'user_author_1')
  assert.equal(author.dzmessage.length, 0, '本人点赞不触发通知')
})

test('7. 多用户点赞与二级回复一致性：一级评论与二级回复分别点赞、防刷幂等与取消递减', async () => {
  const client = createInMemoryCloud({
    ss: [mockPost],
    post_comments: [
      Object.assign({}, mockComment1, { likeCount: 0 }),
      Object.assign({}, mockReply1, { likeCount: 0 })
    ],
    users: [
      mockUsers[0],
      mockUsers[1],
      {
        _id: 'u_doc_liker_2',
        userId: 'user_liker_2',
        _openid: 'openid_liker_2',
        homeSchoolId: 'tjarts',
        dzmessage: [],
        userinfo: { username: '点赞人小红', userphoto: '/avatar_liker2.png' }
      }
    ],
    comment_likes: []
  }, 'openid_liker')

  // 7.1 用户1、用户2先后点赞一级评论
  client.setOpenid('openid_liker')
  const res1 = await client.api.main({ type: 'sspinglun', id: 'post_100', commentId: 'c_comment_1' })
  assert.equal(res1.success, true)
  assert.equal(res1.liked, true)

  client.setOpenid('openid_liker_2')
  const res2 = await client.api.main({ type: 'sspinglun', id: 'post_100', commentId: 'c_comment_1' })
  assert.equal(res2.success, true)
  assert.equal(res2.liked, true)

  const commentInDb = client.dbData.post_comments.find(c => c._id === 'c_comment_1')
  assert.equal(commentInDb.likeCount, 2, '两个不同用户点赞后，一级评论 likeCount 应准确为 2')
  assert.equal(client.dbData.comment_likes.length, 2, '存在两条独立的点赞记录')

  // 7.2 对二级回复分别点赞（支持 postId 别名）
  client.setOpenid('openid_liker')
  const replyRes1 = await client.api.main({ type: 'sspinglun', postId: 'post_100', commentId: 'r_reply_1' })
  client.setOpenid('openid_liker_2')
  const replyRes2 = await client.api.main({ type: 'sspinglun', postId: 'post_100', commentId: 'r_reply_1' })
  assert.equal(replyRes1.success, true)
  assert.equal(replyRes1.liked, true)
  assert.equal(replyRes2.success, true)
  assert.equal(replyRes2.liked, true)

  const replyInDb = client.dbData.post_comments.find(c => c._id === 'r_reply_1')
  assert.equal(replyInDb.likeCount, 2, '两个不同用户点赞后，二级回复 likeCount 应准确为 2')

  // 7.3 用户1重复点赞（显式 action: like 保持幂等）
  client.setOpenid('openid_liker')
  const repeatLike = await client.api.main({ type: 'sspinglun', id: 'post_100', commentId: 'c_comment_1', action: 'like' })
  assert.equal(repeatLike.liked, true)
  assert.equal(commentInDb.likeCount, 2, '重复点赞不会使 likeCount 重复递增')

  // 7.4 用户1、用户2分别取消点赞一级评论
  client.setOpenid('openid_liker')
  const unres1 = await client.api.main({ type: 'sspinglun', id: 'post_100', commentId: 'c_comment_1', action: 'unlike' })
  client.setOpenid('openid_liker_2')
  const unres2 = await client.api.main({ type: 'sspinglun', id: 'post_100', commentId: 'c_comment_1', action: 'unlike' })
  assert.equal(unres1.liked, false)
  assert.equal(unres2.liked, false)
  assert.equal(commentInDb.likeCount, 0, '全部取消点赞后，一级评论 likeCount 应准确归零')
})

test('8. 前端 service 兼容性：commentService.toggleLikeV2 同时支持 postId 与 id 参数', async () => {
  const commentService = require('../miniprogram/services/comment-service')
  const originalWx = global.wx
  let capturedCloudCall = null

  global.wx = {
    cloud: {
      callFunction: async ({ name, data }) => {
        capturedCloudCall = { name, data }
        return {
          result: {
            success: true,
            liked: data.action === 'like',
            commentId: data.commentId
          }
        }
      }
    }
  }

  try {
    // 8.1 传 postId 正常调用并透传
    const res1 = await commentService.toggleLikeV2({
      schoolId: 'tjarts',
      postId: 'post_v2_100',
      commentId: 'c_100',
      action: 'like'
    })
    assert.equal(res1.success, true)
    assert.equal(res1.liked, true)
    assert.equal(capturedCloudCall.name, 'dianzan')
    assert.equal(capturedCloudCall.data.id, 'post_v2_100')
    assert.equal(capturedCloudCall.data.postId, 'post_v2_100')
    assert.equal(capturedCloudCall.data.commentId, 'c_100')

    // 8.2 传 id 同样正常兼容
    const res2 = await commentService.toggleLikeV2({
      schoolId: 'tjarts',
      id: 'post_v2_200',
      commentId: 'c_200',
      action: 'unlike'
    })
    assert.equal(res2.success, true)
    assert.equal(res2.liked, false)
    assert.equal(capturedCloudCall.data.id, 'post_v2_200')
    assert.equal(capturedCloudCall.data.postId, 'post_v2_200')
    assert.equal(capturedCloudCall.data.action, 'unlike')
  } finally {
    global.wx = originalWx
  }
})

test('9. 收藏帖子时向作者发送 type: shoucang 通知，取消收藏或自收藏不发送通知', async () => {
  const { api, dbData } = createInMemoryCloud({
    ss: [mockPost],
    users: mockUsers
  }, 'openid_liker')

  // 1. 他人收藏帖子 -> 帖主收到 shoucang 通知
  const favRes = await api.main({
    type: 'favorite',
    id: 'post_100',
    schoolId: 'tjarts'
  })
  assert.equal(favRes.success, true)
  assert.equal(favRes.isFavorite, true)

  const author = dbData.users.find(u => u.userId === 'user_author_1')
  assert.equal(author.dzmessage.length, 1, '他人收藏帖子后作者应收到一条通知')
  assert.equal(author.dzmessage[0].type, 'shoucang')
  assert.equal(author.dzmessage[0].postId, 'post_100')
  assert.equal(author.dzmessage[0].ywnr, '帖子内容')
  assert.equal(author.dzmessage[0].name, '点赞人小明')

  // 2. 取消收藏 -> 不新增通知
  const unFavRes = await api.main({
    type: 'favorite',
    id: 'post_100',
    schoolId: 'tjarts'
  })
  assert.equal(unFavRes.success, true)
  assert.equal(unFavRes.isFavorite, false)
  assert.equal(author.dzmessage.length, 1, '取消收藏不新增通知')

  // 3. 作者自己收藏自己的帖子 -> 不发送通知
  const selfCloud = createInMemoryCloud({
    ss: [mockPost],
    users: mockUsers
  }, 'openid_author')
  const selfFavRes = await selfCloud.api.main({
    type: 'favorite',
    id: 'post_100',
    schoolId: 'tjarts'
  })
  assert.equal(selfFavRes.success, true)
  assert.equal(selfFavRes.isFavorite, true)
  const selfAuthor = selfCloud.dbData.users.find(u => u.userId === 'user_author_1')
  assert.equal(selfAuthor.dzmessage.length, 0, '本人收藏自己的帖子不发送通知')
})

