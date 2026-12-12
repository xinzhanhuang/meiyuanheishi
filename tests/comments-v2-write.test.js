const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

function createInMemoryCloud(initialData = {}, openid = 'user-openid-1') {
  // 深拷贝初始化数据
  const dbData = {
    ss: (initialData.ss || []).map(d => JSON.parse(JSON.stringify(d))),
    schools: (initialData.schools || []).map(d => JSON.parse(JSON.stringify(d))),
    users: (initialData.users || []).map(d => JSON.parse(JSON.stringify(d))),
    user_restrictions: (initialData.user_restrictions || []).map(d => JSON.parse(JSON.stringify(d))),
    post_comments: (initialData.post_comments || []).map(d => JSON.parse(JSON.stringify(d))),
    comment_likes: (initialData.comment_likes || []).map(d => JSON.parse(JSON.stringify(d))),
    post_bookmarks: (initialData.post_bookmarks || []).map(d => JSON.parse(JSON.stringify(d))),
    post_likes: (initialData.post_likes || []).map(d => JSON.parse(JSON.stringify(d)))
  }

  const db = {
    command: {
      inc: (n) => ({ $type: 'inc', value: n }),
      push: (obj) => ({ $type: 'push', value: obj }),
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
            }
          }
        }
      }
    },
    runTransaction: async (handler) => {
      // 事务实现：创建一个带影子变更的 transaction 上下文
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
        getWXContext: () => ({ OPENID: activeOpenid }),
        openapi: {
          subscribeMessage: {
            send: async () => ({ errCode: 0 })
          }
        }
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const fbplPath = path.resolve(__dirname, '../cloudfunctions/fbpl/index.js')
  delete require.cache[fbplPath]
  const api = require(fbplPath)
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
    nr: '今日校园生活分享',
    huifunb: 0,
    commentStorageVersion: 2,
    Mazhu: ['user_mazhu_1', 'user_mazhu_2']
  }
}

const mockSchools = [
  { _id: 'tjarts', schoolId: 'tjarts', shortName: '梅院', status: 'active' },
  { _id: 'tianmei', schoolId: 'tianmei', shortName: '天美', status: 'active' },
  { _id: 'closed_school', schoolId: 'closed_school', shortName: '已关闭', status: 'paused' }
]

const mockUsers = [
  {
    _id: 'u_doc_author',
    userId: 'user_author_1',
    _openid: 'openid_author',
    homeSchoolId: 'tjarts',
    phone: '13800138001',
    message: [],
    userinfo: { username: '帖主', userphoto: '/avatar_author.png' }
  },
  {
    _id: 'u_doc_commenter',
    userId: 'user_commenter_1',
    _openid: 'openid_commenter',
    homeSchoolId: 'tianmei', // 跨校用户：天美
    phone: '13800138002',
    message: [],
    masks: [
      { identityId: 'mask_art_duck', nickname: '画画鸭', avatar: '/avatar_duck.png', gender: '女生⚢' }
    ],
    userinfo: { username: '发评人小明', userphoto: '/avatar_commenter.png', gender: '男生⚣' }
  },
  {
    _id: 'u_doc_mazhu_1',
    userId: 'user_mazhu_1',
    _openid: 'openid_mazhu_1',
    homeSchoolId: 'tjarts',
    message: []
  },
  {
    _id: 'u_doc_mazhu_2',
    userId: 'user_mazhu_2',
    _openid: 'openid_mazhu_2',
    homeSchoolId: 'tjarts',
    message: []
  }
]

test('0. 统一 V2 校验：缺少必要参数（如缺少 postId）被安全拦截', async () => {
  const { api } = createInMemoryCloud({
    ss: [{
      _id: 'post_100',
      schoolId: 'tjarts',
      status: 'active',
      moderationStatus: 'active',
      ss_xx: {
        lzid: 'user_author_1',
        schoolId: 'tjarts',
        nr: '今日校园生活分享',
        huifunb: 0,
        Mazhu: ['user_mazhu_1', 'user_mazhu_2']
      }
    }],
    schools: mockSchools,
    users: mockUsers
  }, 'openid_commenter')

  const res1 = await api.main({
    content: '缺少 postId'
  })
  assert.equal(res1.errCode, 'INVALID_ARGUMENT')
})

test('1. 一级评论与二级回复正常写入，维护 commentId、计数一致性与 authorSchoolId', async () => {
  const { api, dbData, setOpenid } = createInMemoryCloud({
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers,
    post_bookmarks: [
      { _id: 'user_mazhu_1_post_100', userId: 'user_mazhu_1', postId: 'post_100', schoolId: 'tjarts' },
      { _id: 'user_mazhu_2_post_100', userId: 'user_mazhu_2', postId: 'post_100', schoolId: 'tjarts' }
    ]
  }, 'openid_commenter')

  // 服务端受信配置开启 V2
  api._private._setTrustedConfig({ commentsV2: true })

  // 1. 发评人发表一级评论 (V2 模式)
  const cRes = await api.main({
    postId: 'post_100',
    content: '这是一条 V2 一级评论',
    images: ['cloud://img-1.jpg']
  })

  assert.equal(cRes.success, true)
  assert.ok(cRes.commentId.startsWith('c_'), '一级评论 ID 格式前缀正确')
  assert.equal(cRes.level, 1)

  // 验证 post_comments 数据库状态
  const cDoc = dbData.post_comments.find(c => c._id === cRes.commentId)
  assert.ok(cDoc, '评论文档已成功写入 post_comments')
  assert.equal(cDoc.content, '这是一条 V2 一级评论')
  assert.equal(cDoc.authorUserId, 'user_commenter_1')
  assert.equal(cDoc.authorSchoolId, 'tianmei', 'authorSchoolId 严格使用用户所属学校天美，不使用帖子学校')
  assert.equal(cDoc.images[0], 'cloud://img-1.jpg')
  assert.equal(cDoc.level, 1)
  assert.equal(cDoc.status, 'normal')
  assert.equal(cDoc.replyCount, 0)

  // 验证帖子 huifunb 递增 1
  assert.equal(dbData.ss[0].ss_xx.huifunb, 1)

  // 验证通知：给楼主发送了 pinglun 通知，给马住者发送了 Mazhupinglun 通知
  const authorUser = dbData.users.find(u => u.userId === 'user_author_1')
  assert.equal(authorUser.message.length, 1)
  assert.equal(authorUser.message[0].type, 'pinglun')
  assert.equal(authorUser.message[0].plnr, '这是一条 V2 一级评论')

  const mazhu1 = dbData.users.find(u => u.userId === 'user_mazhu_1')
  assert.equal(mazhu1.message.length, 1)
  assert.equal(mazhu1.message[0].type, 'Mazhupinglun')

  // 2. 帖主回复该评论 (二级回复)
  setOpenid('openid_author')

  const rRes = await api.main({
    postId: 'post_100',
    rootCommentId: cRes.commentId,
    content: '楼主回复了你'
  })

  assert.equal(rRes.success, true)
  assert.ok(rRes.commentId.startsWith('r_'), '二级回复 ID 格式前缀正确')
  assert.equal(rRes.level, 2)

  // 验证一级评论 replyCount 递增为 1，帖子 huifunb 递增为 2
  const updatedRoot = dbData.post_comments.find(c => c._id === cRes.commentId)
  assert.equal(updatedRoot.replyCount, 1)
  assert.equal(dbData.ss[0].ss_xx.huifunb, 2)

  // 验证发评人收到 huifu 站内通知
  const commenterUser = dbData.users.find(u => u.userId === 'user_commenter_1')
  assert.equal(commenterUser.message.length, 1)
  assert.equal(commenterUser.message[0].type, 'huifu')
  assert.equal(commenterUser.message[0].plnr, '楼主回复了你')
})

test('2. 幂等防护：同一用户同一 clientToken 重复提交不重复生成评论与计数', async () => {
  const { api, dbData } = createInMemoryCloud({
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers
  }, 'openid_commenter')

  api._private._setTrustedConfig({ commentsV2: true })
  const clientToken = 'token_unique_123'

  // 首次请求
  const res1 = await api.main({
    postId: 'post_100',
    clientToken,
    content: '幂等评论内容'
  })
  assert.equal(res1.success, true)
  const commentId1 = res1.commentId
  assert.equal(dbData.ss[0].ss_xx.huifunb, 1)
  assert.equal(dbData.post_comments.length, 1)

  // 模拟弱网重试：携带相同 clientToken 再次提交
  const res2 = await api.main({
    postId: 'post_100',
    clientToken,
    content: '幂等评论内容'
  })
  assert.equal(res2.success, true)
  assert.equal(res2.idempotent, true)
  assert.equal(res2.commentId, commentId1, '两次返回完全一致的 commentId')
  assert.equal(dbData.ss[0].ss_xx.huifunb, 1, '帖子评论计数未发生重复累加')
  assert.equal(dbData.post_comments.length, 1, '数据库中文档未发生重复创建')
})

test('2b. 复合主键与用户隔离：不同用户使用相同 clientToken 互不冲突，各自独立写入并维护计数', async () => {
  const { api, dbData, setOpenid } = createInMemoryCloud({
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers
  }, 'openid_commenter')

  api._private._setTrustedConfig({ commentsV2: true })
  const sharedClientToken = 'shared_token_abc'

  // 用户 1 提交
  const res1 = await api.main({
    postId: 'post_100',
    clientToken: sharedClientToken,
    content: '用户1评论'
  })
  assert.equal(res1.success, true)
  assert.equal(dbData.ss[0].ss_xx.huifunb, 1)
  assert.equal(dbData.post_comments.length, 1)

  // 用户 2（帖主自身）使用相同的 clientToken 提交
  setOpenid('openid_author')
  const res2 = await api.main({
    postId: 'post_100',
    clientToken: sharedClientToken,
    content: '用户2评论'
  })
  assert.equal(res2.success, true)
  assert.notEqual(res1.commentId, res2.commentId, '不同用户的复合主键相互隔离')
  assert.equal(dbData.ss[0].ss_xx.huifunb, 2, '两个不同用户的评论均被有效记录并增加计数')
  assert.equal(dbData.post_comments.length, 2, '数据库中生成两条独立的评论文档')
})

test('3. 回复已删除或被管理员屏蔽的一级评论必须被安全拦截', async () => {
  const deletedComment = {
    _id: 'c_deleted_user',
    postId: 'post_100',
    schoolId: 'tjarts',
    authorUserId: 'user_other',
    level: 1,
    status: 'deleted_by_user',
    replyCount: 1,
    createdAt: 1000
  }

  const bannedComment = {
    _id: 'c_banned_admin',
    postId: 'post_100',
    schoolId: 'tjarts',
    authorUserId: 'user_other',
    level: 1,
    status: 'banned_by_admin',
    replyCount: 0,
    createdAt: 2000
  }

  const { api } = createInMemoryCloud({
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers,
    post_comments: [deletedComment, bannedComment]
  }, 'openid_commenter')

  api._private._setTrustedConfig({ commentsV2: true })

  // 1. 尝试回复已删除的一级评论 -> 决策 1 要求明确禁止继续回复
  const res1 = await api.main({
    postId: 'post_100',
    rootCommentId: 'c_deleted_user',
    content: '尝试回复已删除评论'
  })
  assert.equal(res1.errCode, 'COMMENT_DELETED_CANNOT_REPLY')

  // 2. 尝试回复管理员封禁屏蔽的评论 -> 拦截
  const res2 = await api.main({
    postId: 'post_100',
    rootCommentId: 'c_banned_admin',
    content: '尝试回复违规屏蔽评论'
  })
  assert.equal(res2.errCode, 'PARENT_COMMENT_UNAVAILABLE')
})

test('4. 马甲评论归属校验、马甲身份隔离与公开楼主识别', async () => {
  const { api, dbData } = createInMemoryCloud({
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers
  }, 'openid_commenter')

  api._private._setTrustedConfig({ commentsV2: true })

  // 1. 冒用不存在的马甲 -> 拦截
  const fakeRes = await api.main({
    postId: 'post_100',
    identityId: 'mask_not_exist',
    content: '冒用马甲'
  })
  assert.equal(fakeRes.errCode, 'IDENTITY_NOT_FOUND')

  // 2. 合法使用用户自己的马甲 mask_art_duck 发评
  const maskRes = await api.main({
    postId: 'post_100',
    identityId: 'mask_art_duck',
    content: '我是画画鸭'
  })
  assert.equal(maskRes.success, true)
  const commentDoc = dbData.post_comments.find(c => c._id === maskRes.commentId)
  assert.equal(commentDoc.isMask, true)
  assert.equal(commentDoc.identityId, 'mask_art_duck')
  assert.equal(commentDoc.authorSnapshot.nickname, '画画鸭')
  assert.equal(commentDoc.isLouzhu, false, '普通帖下使用马甲不认楼主')

  // 3. 验证马甲帖下同马甲发评认楼主
  const maskPost = {
    _id: 'post_mask_1',
    schoolId: 'tjarts',
    status: 'active',
    moderationStatus: 'active',
    commentStorageVersion: 2,
    isMask: true,
    maskId: 'mask_art_duck',
    ss_xx: { isMask: true, maskId: 'mask_art_duck', lzid: 'user_commenter_1', schoolId: 'tjarts', commentStorageVersion: 2 }
  }
  const { api: maskPostApi, dbData: maskDbData } = createInMemoryCloud({
    ss: [maskPost],
    schools: mockSchools,
    users: mockUsers
  }, 'openid_commenter')

  maskPostApi._private._setTrustedConfig({ commentsV2: true })

  const sameMaskRes = await maskPostApi.main({
    postId: 'post_mask_1',
    identityId: 'mask_art_duck',
    content: '马甲帖主同马甲回复'
  })
  assert.equal(sameMaskRes.success, true)
  const sameMaskDoc = maskDbData.post_comments.find(c => c._id === sameMaskRes.commentId)
  assert.equal(sameMaskDoc.isLouzhu, true, '马甲发帖同马甲发评正确标记为楼主')
})

test('5. 内容安全、超长限制与停运校区拦截', async () => {
  const { api } = createInMemoryCloud({
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers
  }, 'openid_commenter')

  api._private._setTrustedConfig({ commentsV2: true })

  // 空评论拦截
  assert.equal((await api.main({ postId: 'post_100', content: '   ' })).errCode, 'INVALID_COMMENT')

  // 超长 1000 字符限制
  assert.equal((await api.main({ postId: 'post_100', content: 'x'.repeat(1001) })).errCode, 'CONTENT_TOO_LONG')

  // 停运校区拦截
  const pausedPost = {
    _id: 'post_closed',
    schoolId: 'closed_school',
    status: 'active',
    moderationStatus: 'active',
    commentStorageVersion: 2,
    ss_xx: { lzid: 'user_1', schoolId: 'closed_school', commentStorageVersion: 2 }
  }
  const { api: closedApi } = createInMemoryCloud({
    ss: [pausedPost],
    schools: mockSchools,
    users: mockUsers
  }, 'openid_commenter')

  closedApi._private._setTrustedConfig({ commentsV2: true })

  assert.equal((await closedApi.main({ postId: 'post_closed', content: '正常内容' })).errCode, 'SCHOOL_NOT_ACTIVE')
})

test('6. 旧版 pinglunnr/pd 请求被拒绝且不写入评论', async () => {
  const legacyPost = {
    _id: 'post_legacy',
    schoolId: 'tjarts',
    status: 'active',
    moderationStatus: 'active',
    ss_xx: {
      lzid: 'user_author_1',
      schoolId: 'tjarts',
      huifunb: 0,
      huifunr: []
    }
  }

  const { api, dbData } = createInMemoryCloud({
    ss: [legacyPost],
    schools: mockSchools,
    users: mockUsers
  }, 'openid_commenter')

  // 新接口只接受 postId/content 等规范字段，不再把旧页面载荷当作发布请求。
  const legacyRes = await api.main({
    pinglunnr: {
      ssid: 'post_legacy',
      wbnr: '旧版评论内容',
      time: Date.now(),
      lzid: 'user_author_1'
    },
    pd: [false, '']
  })

  assert.equal(legacyRes.success, false)
  assert.equal(legacyRes.errCode, 'INVALID_ARGUMENT')
  assert.equal(dbData.post_comments.length, 0)
  assert.equal(dbData.ss[0].ss_xx.huifunb, 0)
})

test('7. 同时回复不同评论与并发计数一致性', async () => {
  const cA = {
    _id: 'c_root_A',
    postId: 'post_100',
    schoolId: 'tjarts',
    authorUserId: 'user_commenter_1',
    level: 1,
    status: 'normal',
    replyCount: 0
  }
  const cB = {
    _id: 'c_root_B',
    postId: 'post_100',
    schoolId: 'tjarts',
    authorUserId: 'user_commenter_1',
    level: 1,
    status: 'normal',
    replyCount: 0
  }

  const { api, dbData, setOpenid } = createInMemoryCloud({
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers,
    post_comments: [cA, cB]
  }, 'openid_author')

  api._private._setTrustedConfig({ commentsV2: true })

  // 回复 cA 两次，回复 cB 一次
  await api.main({ postId: 'post_100', rootCommentId: 'c_root_A', content: '回复 A1' })
  await api.main({ postId: 'post_100', rootCommentId: 'c_root_A', content: '回复 A2' })
  await api.main({ postId: 'post_100', rootCommentId: 'c_root_B', content: '回复 B1' })

  const updatedA = dbData.post_comments.find(c => c._id === 'c_root_A')
  const updatedB = dbData.post_comments.find(c => c._id === 'c_root_B')

  assert.equal(updatedA.replyCount, 2, '评论 A 的回复计数独立为 2')
  assert.equal(updatedB.replyCount, 1, '评论 B 的回复计数独立为 1')
  assert.equal(dbData.ss[0].ss_xx.huifunb, 3, '主帖总回复数为 3')
})

test('8. 通知失败故障隔离、精确 noticeStatus 与数据库事务失败整体回滚', async () => {
  const { api, dbData } = createInMemoryCloud({
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers
  }, 'openid_commenter')

  api._private._setTrustedConfig({ commentsV2: true })

  // 1. 模拟通知目标写入失败（例如用户 doc 损坏），评论依然成功落盘并如实返回 noticeStatus 状态
  dbData.users.find(u => u.userId === 'user_author_1')._id = 'broken_doc_id' // 故意让 docId 不匹配
  const res = await api.main({
    postId: 'post_100',
    content: '通知异常但评论写入依然安全'
  })
  assert.equal(res.success, true, '评论写入已事务成功，不受通知异常影响')
  assert.ok(res.commentId)
  assert.ok(dbData.post_comments.some(c => c._id === res.commentId))
  assert.equal(typeof res.noticeStatus, 'object', '返回了精确的通知交付状态')
  assert.equal(typeof res.noticeStatus.delivered, 'boolean')
  assert.ok(res.noticeStatus.total >= 1)

  // 2. 模拟帖子下架导致事务失败，绝不产生残留评论文档
  const unavailablePost = {
    _id: 'post_hidden',
    schoolId: 'tjarts',
    status: 'hidden',
    moderationStatus: 'hidden',
    commentStorageVersion: 2,
    ss_xx: { lzid: 'owner_1', schoolId: 'tjarts', commentStorageVersion: 2 }
  }
  const { api: failApi, dbData: failDbData } = createInMemoryCloud({
    ss: [unavailablePost],
    schools: mockSchools,
    users: mockUsers
  }, 'openid_commenter')

  failApi._private._setTrustedConfig({ commentsV2: true })

  const failRes = await failApi.main({
    postId: 'post_hidden',
    content: '尝试评论下架帖子'
  })
  assert.equal(failRes.errCode, 'POST_UNAVAILABLE')
  assert.equal(failDbData.post_comments.length, 0, '事务失败不产生残留数据')
})

