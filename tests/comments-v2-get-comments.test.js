const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

function createInMemoryCloud(dbData = {}, currentOpenid = 'user-openid-1') {
  const db = {
    command: {
      in: (arr) => ({ $type: 'in', values: arr }),
      gt: (val) => ({ $type: 'gt', value: val }),
      lt: (val) => ({ $type: 'lt', value: val }),
      gte: (val) => ({ $type: 'gte', value: val }),
      or: (conditions) => ({ $type: 'or', conditions }),
      and: (conditions) => ({ $type: 'and', conditions })
    },
    collection(name) {
      const records = (dbData[name] || []).map(item => Object.assign({}, item))
      return {
        doc(id) {
          return {
            async get() {
              const found = records.find(r => r._id === id)
              return { data: found ? Object.assign({}, found) : null }
            }
          }
        },
        where(criteria) {
          let filtered = records.slice()

          function matchCondition(record, key, condition) {
            if (condition && condition.$type) {
              if (condition.$type === 'in') {
                return Array.isArray(condition.values) && condition.values.includes(record[key])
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
            }
            if (condition && typeof condition === 'object' && !Array.isArray(condition)) {
              // 复合条件如 { replyCount: { $type: 'gt', value: 0 } }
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

          filtered = filtered.filter(r => matchRecord(r, criteria))

          let sortFields = []
          const chain = {
            orderBy(field, direction) {
              sortFields.push({ field, direction: direction === 'asc' ? 1 : -1 })
              return chain
            },
            limit(count) {
              // 按照 orderBy 排序
              if (sortFields.length > 0) {
                filtered.sort((a, b) => {
                  for (const { field, direction } of sortFields) {
                    if (a[field] < b[field]) return -1 * direction
                    if (a[field] > b[field]) return 1 * direction
                  }
                  return 0
                })
              }
              const sliced = filtered.slice(0, count)
              return {
                async get() {
                  return { data: sliced.map(i => Object.assign({}, i)) }
                }
              }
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
              return { data: filtered.map(i => Object.assign({}, i)) }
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
        init() {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => db,
        getWXContext: () => ({ OPENID: currentOpenid })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const cloudFunctionPath = path.resolve(__dirname, '../cloudfunctions/getComments/index.js')
  delete require.cache[cloudFunctionPath]
  const api = require(cloudFunctionPath)
  Module._load = originalLoad

  return { api, db }
}

const mockPost = {
  _id: 'post-100',
  schoolId: 'tjarts',
  status: 'active',
  moderationStatus: 'active',
  ss_xx: {
    lzid: 'author-user-1',
    schoolId: 'tjarts',
    nr: '测试帖子内容',
    huifunb: 5
  }
}

const mockSchools = [
  { _id: 'tjarts', schoolId: 'tjarts', shortName: '梅院', status: 'active' },
  { _id: 'tianmei', schoolId: 'tianmei', shortName: '天美', status: 'active' },
  { _id: 'paused-school', schoolId: 'paused-school', shortName: '暂停校区', status: 'paused' }
]

const mockUsers = [
  { _id: 'u-doc-1', userId: 'user-001', _openid: 'user-openid-1', userinfo: { username: '小红' } }
]

test('1. 20 条分页及同毫秒评论复合游标推进无遗漏无重复', async () => {
  const comments = []
  const baseTime = 1700000000000
  // 创建 25 条一级评论，故意安排几组同毫秒评论
  for (let i = 1; i <= 25; i++) {
    const timeOffset = Math.floor((i - 1) / 3) * 1000 // 每3条共享同一毫秒
    comments.push({
      _id: `c_${String(i).padStart(3, '0')}`,
      postId: 'post-100',
      schoolId: 'tjarts',
      authorUserId: `user_${i}`,
      authorSchoolId: 'tjarts',
      level: 1,
      content: `评论内容 ${i}`,
      likeCount: 0,
      replyCount: 0,
      status: 'normal',
      createdAt: baseTime + timeOffset
    })
  }

  const dbData = {
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers,
    post_comments: comments,
    comment_likes: []
  }

  const { api } = createInMemoryCloud(dbData)

  // 第 1 页拉取 20 条
  const page1 = await api.main({ postId: 'post-100', pageSize: 20 })
  assert.equal(page1.success, true)
  assert.equal(page1.comments.length, 20)
  assert.equal(page1.hasMore, true)
  assert.ok(page1.nextCursor)
  assert.ok(page1.nextCursor.lastCreatedAt)
  assert.ok(page1.nextCursor.lastCommentId)

  // 第 2 页携带复合游标拉取剩余 5 条
  const page2 = await api.main({
    postId: 'post-100',
    pageSize: 20,
    lastCreatedAt: page1.nextCursor.lastCreatedAt,
    lastCommentId: page1.nextCursor.lastCommentId
  })
  assert.equal(page2.success, true)
  assert.equal(page2.comments.length, 5)
  assert.equal(page2.hasMore, false)
  assert.equal(page2.nextCursor, null)

  // 验证两页加起来恰好 25 条，ID 互不重复
  const allIds = [...page1.comments.map(c => c.commentId), ...page2.comments.map(c => c.commentId)]
  assert.equal(allIds.length, 25)
  assert.equal(new Set(allIds).size, 25)
})

test('2. 一级评论默认返回最多 3 条 previewReplies，getReplies 稳定游标展开', async () => {
  const rootComment = {
    _id: 'c_root_1',
    postId: 'post-100',
    schoolId: 'tjarts',
    authorUserId: 'user_commenter',
    authorSchoolId: 'tjarts',
    level: 1,
    content: '根评论',
    likeCount: 1,
    replyCount: 5,
    status: 'normal',
    createdAt: 1700000000000
  }

  const replies = []
  for (let i = 1; i <= 5; i++) {
    replies.push({
      _id: `r_reply_${i}`,
      postId: 'post-100',
      schoolId: 'tjarts',
      rootCommentId: 'c_root_1',
      authorUserId: `user_reply_${i}`,
      authorSchoolId: 'tianmei',
      level: 2,
      content: `回复 ${i}`,
      likeCount: 0,
      status: 'normal',
      createdAt: 1700000001000 + i * 100
    })
  }

  const dbData = {
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers,
    post_comments: [rootComment, ...replies],
    comment_likes: []
  }

  const { api } = createInMemoryCloud(dbData)

  // 首屏查看一级评论
  const res = await api.main({ postId: 'post-100' })
  assert.equal(res.success, true)
  assert.equal(res.comments.length, 1)
  const c = res.comments[0]
  assert.equal(c.replyCount, 5)
  assert.equal(c.previewReplies.length, 3, '首屏最多展示前 3 条二级回复预览')
  assert.equal(c.previewReplies[0].commentId, 'r_reply_1')
  assert.equal(c.previewReplies[1].commentId, 'r_reply_2')
  assert.equal(c.previewReplies[2].commentId, 'r_reply_3')

  // 调用 getReplies 游标展开更多回复
  const replyRes = await api.main({
    action: 'getReplies',
    postId: 'post-100',
    rootCommentId: 'c_root_1',
    pageSize: 10
  })
  assert.equal(replyRes.success, true)
  assert.equal(replyRes.list.length, 5)
  assert.equal(replyRes.hasMore, false)
})

test('3. 软删除占位保留与管理员隐藏评论不可见', async () => {
  const deletedWithReplies = {
    _id: 'c_deleted_has_reply',
    postId: 'post-100',
    schoolId: 'tjarts',
    authorUserId: 'secret_user',
    authorSchoolId: 'tjarts',
    level: 1,
    content: '原始机密内容',
    replyCount: 2,
    status: 'deleted_by_user',
    createdAt: 1700000005000
  }

  const deletedWithoutReplies = {
    _id: 'c_deleted_no_reply',
    postId: 'post-100',
    schoolId: 'tjarts',
    authorUserId: 'secret_user',
    authorSchoolId: 'tjarts',
    level: 1,
    content: '无人回复的删除评论',
    replyCount: 0,
    status: 'deleted_by_user',
    createdAt: 1700000004000
  }

  const bannedComment = {
    _id: 'c_banned',
    postId: 'post-100',
    schoolId: 'tjarts',
    authorUserId: 'bad_user',
    authorSchoolId: 'tjarts',
    level: 1,
    content: '违规内容',
    replyCount: 3,
    status: 'banned_by_admin',
    createdAt: 1700000006000
  }

  const normalReply = {
    _id: 'r_normal_1',
    postId: 'post-100',
    schoolId: 'tjarts',
    rootCommentId: 'c_deleted_has_reply',
    authorUserId: 'user_reply_1',
    authorSchoolId: 'tjarts',
    level: 2,
    content: '正常二级回复',
    likeCount: 0,
    status: 'normal',
    createdAt: 1700000005500
  }

  const staleReplyCountDeleted = {
    _id: 'c_deleted_stale_reply_count',
    postId: 'post-100',
    schoolId: 'tjarts',
    authorUserId: 'secret_user',
    authorSchoolId: 'tjarts',
    level: 1,
    content: '历史数字残留但子回复全被屏蔽的删除评论',
    replyCount: 5, // 历史残留数字为 5，但下属回复全被管理员屏蔽或删除
    status: 'deleted_by_user',
    createdAt: 1700000004500
  }

  const bannedChildReply = {
    _id: 'r_banned_child',
    postId: 'post-100',
    schoolId: 'tjarts',
    rootCommentId: 'c_deleted_stale_reply_count',
    authorUserId: 'bad_user',
    authorSchoolId: 'tjarts',
    level: 2,
    content: '违规二级回复',
    status: 'banned_by_admin',
    createdAt: 1700000004600
  }

  const dbData = {
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers,
    post_comments: [deletedWithReplies, deletedWithoutReplies, staleReplyCountDeleted, bannedChildReply, bannedComment, normalReply],
    comment_likes: []
  }

  const { api } = createInMemoryCloud(dbData)
  const res = await api.main({ postId: 'post-100' })
  assert.equal(res.success, true)
  // 1:1 对齐朵朵全量软删除：所有自删评论均保留占位；违规评论 bannedComment 彻底不可见
  assert.equal(res.comments.some(c => c.commentId === 'banned_c'), false, '管理员封禁评论严格过滤不可见')
  assert.equal(res.comments.length, 3, '所有自删评论均保留安全占位')

  const placeholder = res.comments.find(c => c.commentId === 'c_deleted_has_reply')
  assert.ok(placeholder)
  assert.ok(placeholder.content === '* 该回复已被本人删除 *' || placeholder.content === '* 该回复已被作者删除 *' || placeholder.content === '该评论已删除')
  assert.equal(placeholder.canReply, false)
  assert.equal(placeholder.authorUserId, undefined, '白名单不可泄露真实作者')
  assert.equal(placeholder.replyCount, 1, '计数校准为真实可见有效回复数')
  assert.equal(placeholder.previewReplies.length, 1)
  assert.equal(placeholder.previewReplies[0].content, '正常二级回复')
})

test('4. 取消系统自动精选置顶，恢复 10 赞 isHot 热评标识且不破坏自然排序', async () => {
  const comments = []
  // 5 条评论，其中第 1 条点赞 10，应标记 isHot: true，但不自动置顶
  comments.push({
    _id: 'c_hot_1',
    postId: 'post-100',
    schoolId: 'tjarts',
    authorUserId: 'user_hot',
    authorSchoolId: 'tjarts',
    level: 1,
    content: '高赞热门评论',
    likeCount: 10,
    replyCount: 0,
    status: 'normal',
    createdAt: 1700000005000
  })

  for (let i = 2; i <= 5; i++) {
    comments.push({
      _id: `c_normal_${i}`,
      postId: 'post-100',
      schoolId: 'tjarts',
      authorUserId: `user_${i}`,
      authorSchoolId: 'tjarts',
      level: 1,
      content: `普通评论 ${i}`,
      likeCount: 1,
      replyCount: 0,
      status: 'normal',
      createdAt: 1700000000000 + i * 1000
    })
  }

  const dbData = {
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers,
    post_comments: comments,
    comment_likes: []
  }

  const { api } = createInMemoryCloud(dbData)
  const res = await api.main({ postId: 'post-100', pageSize: 5 })
  assert.equal(res.success, true)
  // 规则 1：取消系统自动精选置顶，featuredComments 恒为空
  assert.equal(res.featuredComments.length, 0)

  // 规则 2：热评标识独立性，10 赞评论包含 isHot: true，但依然在普通列表中自然按时间倒序排列
  assert.equal(res.list.length, 5)
  const hotItem = res.list.find(c => c.commentId === 'c_hot_1')
  assert.ok(hotItem)
  assert.equal(hotItem.isHot, true)
  assert.equal(hotItem.likeCount, 10)

  // 普通低于 10 赞的评论 isHot 应为 false
  const normalItem = res.list.find(c => c.commentId === 'c_normal_2')
  assert.ok(normalItem)
  assert.equal(normalItem.isHot, false)

  // 游标正常推进
  assert.equal(res.hasMore, true)
  assert.equal(res.nextCursor.lastCommentId, 'c_normal_2')
})

test('5. 学校权限隔离与关闭校区不可访问', async () => {
  const pausedPost = {
    _id: 'post-paused',
    schoolId: 'paused-school',
    status: 'active',
    moderationStatus: 'active',
    ss_xx: { lzid: 'owner-1', nr: '停办校区' }
  }

  const dbData = {
    ss: [mockPost, pausedPost],
    schools: mockSchools,
    users: mockUsers,
    post_comments: [],
    comment_likes: []
  }

  const { api } = createInMemoryCloud(dbData)

  // 1. 学校不匹配
  const mismatchRes = await api.main({ postId: 'post-100', schoolId: 'tianmei' })
  assert.equal(mismatchRes.errCode, 'SCHOOL_MISMATCH')

  // 2. 停运校区帖子无法访问评论
  const pausedRes = await api.main({ postId: 'post-paused' })
  assert.equal(pausedRes.errCode, 'SCHOOL_NOT_ACTIVE')

  // 学校状态只认规范枚举；open 等旧别名不开放评论读取。
  const aliasSchools = mockSchools.map(school => school._id === 'tjarts' ? Object.assign({}, school, { status: 'open' }) : school)
  const aliasApi = createInMemoryCloud({
    ss: [mockPost],
    schools: aliasSchools,
    users: mockUsers,
    post_comments: [],
    comment_likes: []
  }).api
  const aliasRes = await aliasApi.main({ postId: 'post-100', schoolId: 'tjarts' })
  assert.equal(aliasRes.errCode, 'SCHOOL_NOT_ACTIVE')

  // 学校记录缺失时 fail closed，不允许按无校区状态开放评论读取。
  const missingSchoolApi = createInMemoryCloud({
    ss: [mockPost],
    schools: mockSchools.filter(school => school._id !== 'tjarts'),
    users: mockUsers,
    post_comments: [],
    comment_likes: []
  }).api
  const missingSchoolRes = await missingSchoolApi.main({ postId: 'post-100', schoolId: 'tjarts' })
  assert.equal(missingSchoolRes.errCode, 'SCHOOL_NOT_ACTIVE')

  // 3. 帖子不存在
  const notFoundRes = await api.main({ postId: 'no_such_post' })
  assert.equal(notFoundRes.errCode, 'POST_NOT_FOUND')
})

test('6. 本校与外校公开标签：一级外校显示，二级回复不显示', async () => {
  const localComment = {
    _id: 'c_local',
    postId: 'post-100', // 主贴为 tjarts
    schoolId: 'tjarts',
    authorUserId: 'u_local',
    authorSchoolId: 'tjarts', // 同校
    level: 1,
    content: '本校评论',
    status: 'normal',
    createdAt: 1700000001000
  }

  const outsideComment = {
    _id: 'c_outside',
    postId: 'post-100',
    schoolId: 'tjarts',
    authorUserId: 'u_outside',
    authorSchoolId: 'tianmei', // 外校
    level: 1,
    content: '外校评论',
    status: 'normal',
    createdAt: 1700000002000
  }

  const outsideReply = {
    _id: 'r_outside_reply',
    postId: 'post-100',
    schoolId: 'tjarts',
    rootCommentId: 'c_outside',
    authorUserId: 'u_reply',
    authorSchoolId: 'tianmei', // 二级回复来自外校
    level: 2,
    content: '外校二级回复',
    status: 'normal',
    createdAt: 1700000002500
  }

  const dbData = {
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers,
    post_comments: [localComment, outsideComment, outsideReply],
    comment_likes: []
  }

  const { api } = createInMemoryCloud(dbData)
  const res = await api.main({ postId: 'post-100' })
  assert.equal(res.success, true)

  const outside = res.comments.find(c => c.commentId === 'c_outside')
  assert.equal(outside.authorSchoolVisible, true, '一级评论来自外校显示标签')
  assert.equal(outside.authorSchoolLabel, '天美')

  const local = res.comments.find(c => c.commentId === 'c_local')
  assert.equal(local.authorSchoolVisible, false, '一级评论来自本校不显示标签')

  const replyRes = await api.main({ action: 'getReplies', postId: 'post-100', rootCommentId: 'c_outside' })
  assert.equal(replyRes.list[0].authorSchoolVisible, true, '二级回复来自外校同样显示学校标签')
  assert.equal(replyRes.list[0].authorSchoolLabel, '天美')
})

test('7. 匿名和马甲隐私隔离与楼主标记保护', async () => {
  const maskComment = {
    _id: 'c_mask_1',
    postId: 'post-100', // lzid 为 author-user-1
    schoolId: 'tjarts',
    authorUserId: 'author-user-1', // 真实作者其实就是楼主
    authorSchoolId: 'tjarts',
    identityId: 'mask-xyz',
    isMask: true,
    authorSnapshot: { nickname: '马甲鸭', avatar: '/avatar-mask.png' },
    level: 1,
    content: '用马甲发评',
    status: 'normal',
    createdAt: 1700000001000
  }

  const primaryOwnerComment = {
    _id: 'c_primary_1',
    postId: 'post-100',
    schoolId: 'tjarts',
    authorUserId: 'author-user-1',
    authorSchoolId: 'tjarts',
    isMask: false,
    authorSnapshot: { nickname: '真实楼主' },
    level: 1,
    content: '主身份回复',
    status: 'normal',
    createdAt: 1700000002000
  }

  const dbData = {
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers,
    post_comments: [maskComment, primaryOwnerComment],
    comment_likes: []
  }

  const { api } = createInMemoryCloud(dbData)
  const res = await api.main({ postId: 'post-100' })
  assert.equal(res.success, true)

  const maskItem = res.comments.find(c => c.commentId === 'c_mask_1')
  assert.equal(maskItem.isMask, true)
  assert.equal(maskItem.publicAuthorId, 'mask-xyz')
  assert.equal(maskItem.authorUserId, undefined, '绝对不可泄露 authorUserId')
  assert.equal(maskItem.isLouzhu, false, '普通帖下马甲发评绝不可显示楼主标签防止反查')

  const ownerItem = res.comments.find(c => c.commentId === 'c_primary_1')
  assert.equal(ownerItem.isLouzhu, true, '真实主号发评正确显示楼主')

  // 验证马甲发帖场景：同马甲发评公开展示为楼主；不同马甲或主号回帖不认作楼主
  const maskPost = {
    _id: 'post-mask-200',
    schoolId: 'tjarts',
    status: 'active',
    moderationStatus: 'active',
    isMask: true,
    maskId: 'mask-xyz',
    ss_xx: { isMask: true, maskId: 'mask-xyz', lzid: 'author-user-1', schoolId: 'tjarts' }
  }
  const commentSameMask = {
    _id: 'c_same_mask',
    postId: 'post-mask-200',
    schoolId: 'tjarts',
    authorUserId: 'author-user-1',
    identityId: 'mask-xyz',
    isMask: true,
    level: 1,
    content: '同一个马甲发评',
    status: 'normal',
    createdAt: 1700000003000
  }
  const commentDiffMask = {
    _id: 'c_diff_mask',
    postId: 'post-mask-200',
    schoolId: 'tjarts',
    authorUserId: 'author-user-1',
    identityId: 'mask-other',
    isMask: true,
    level: 1,
    content: '另一个马甲发评',
    status: 'normal',
    createdAt: 1700000004000
  }
  const commentPrimaryOnMaskPost = {
    _id: 'c_primary_on_mask',
    postId: 'post-mask-200',
    schoolId: 'tjarts',
    authorUserId: 'author-user-1',
    identityId: 'author-user-1',
    isMask: false,
    level: 1,
    content: '主身份回复马甲帖',
    status: 'normal',
    createdAt: 1700000005000
  }

  const maskPostDbData = {
    ss: [maskPost],
    schools: mockSchools,
    users: mockUsers,
    post_comments: [commentSameMask, commentDiffMask, commentPrimaryOnMaskPost],
    comment_likes: []
  }
  const maskApi = createInMemoryCloud(maskPostDbData).api
  const maskRes = await maskApi.main({ postId: 'post-mask-200' })
  assert.equal(maskRes.success, true)
  assert.equal(maskRes.comments.find(c => c.commentId === 'c_same_mask').isLouzhu, true, '同马甲发帖与发评应认作公开楼主')
  assert.equal(maskRes.comments.find(c => c.commentId === 'c_diff_mask').isLouzhu, false, '不同马甲不认楼主')
  assert.equal(maskRes.comments.find(c => c.commentId === 'c_primary_on_mask').isLouzhu, false, '主号回复马甲帖不认楼主')
})

test('8. 批量点赞状态查询准确性', async () => {
  const comments = [
    { _id: 'c_1', postId: 'post-100', schoolId: 'tjarts', level: 1, content: '1', status: 'normal', createdAt: 1000 },
    { _id: 'c_2', postId: 'post-100', schoolId: 'tjarts', level: 1, content: '2', status: 'normal', createdAt: 2000 }
  ]
  const likes = [
    { _id: 'user-001_c_2', userId: 'user-001', commentId: 'c_2', postId: 'post-100', schoolId: 'tjarts' }
  ]

  const dbData = {
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers, // user-openid-1 映射为 user-001
    post_comments: comments,
    comment_likes: likes
  }

  const { api } = createInMemoryCloud(dbData, 'user-openid-1')
  const res = await api.main({ postId: 'post-100' })
  assert.equal(res.success, true)
  const c1 = res.comments.find(c => c.commentId === 'c_1')
  const c2 = res.comments.find(c => c.commentId === 'c_2')
  assert.equal(c1.pllove, false)
  assert.equal(c2.pllove, true, '已点赞记录正确批量识别')
})

test('9. 非法游标与参数校验防御', async () => {
  const dbData = {
    ss: [mockPost],
    schools: mockSchools,
    users: mockUsers,
    post_comments: [],
    comment_likes: []
  }
  const { api } = createInMemoryCloud(dbData)

  // 1. 无 postId
  assert.equal((await api.main({})).errCode, 'INVALID_ARGUMENT')

  // 2. 非法游标：lastCreatedAt 非数字
  assert.equal((await api.main({ postId: 'post-100', lastCreatedAt: 'abc', lastCommentId: 'c1' })).errCode, 'INVALID_CURSOR')

  // 3. 有 lastCreatedAt 但无 lastCommentId
  assert.equal((await api.main({ postId: 'post-100', lastCreatedAt: 1700000000000, lastCommentId: '' })).errCode, 'INVALID_CURSOR')

  // 4. 超大 pageSize 自动限制
  const res = await api.main({ postId: 'post-100', pageSize: 9999 })
  assert.equal(res.success, true)
})
