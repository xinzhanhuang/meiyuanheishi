const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

function setupGetPublicContentMock(mockDb) {
  const originalLoad = Module._load
  const cloudMock = {
    init: () => {},
    DYNAMIC_CURRENT_ENV: 'test',
    getWXContext: () => ({ OPENID: 'user_openid_123' }),
    database: () => mockDb
  }

  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return cloudMock
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const getPublicPath = path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js')
  delete require.cache[require.resolve(getPublicPath)]
  const mod = require(getPublicPath)

  return {
    mod,
    restore() {
      Module._load = originalLoad
      delete require.cache[require.resolve(getPublicPath)]
    }
  }
}

function createMockDbCommand(extra = {}) {
  return Object.assign({
    in: (arr) => ({ $in: arr }),
    nin: (arr) => ({ $nin: arr }),
    gt: (val) => ({ $gt: val }),
    gte: (val) => ({ $gte: val }),
    lte: (val) => ({ $lte: val }),
    neq: (val) => ({ $neq: val }),
    and: (arr) => ({ $and: arr }),
    or: (arr) => ({ $or: arr }),
    aggregate: {
      sum: (val) => ({ $sum: val }),
      push: (val) => ({ $push: val }),
      slice: (val) => ({ $slice: val }),
      cond: (val) => ({ $cond: val }),
      and: (val) => ({ $and: val }),
      eq: (val) => ({ $eq: val })
    }
  }, extra)
}

test('1. formatV2CommentPreview: 格式规范、公开身份脱敏及楼主标记', () => {
  const { mod, restore } = setupGetPublicContentMock({})
  let formatV2CommentPreview
  try {
    formatV2CommentPreview = mod._private.formatV2CommentPreview
    assert.ok(typeof formatV2CommentPreview === 'function', 'formatV2CommentPreview 必须被导出')
  } finally {
    restore()
  }

  const rawComments = [
    {
      _id: 'c_normal_1',
      postId: 'post_100',
      level: 1,
      content: '这是一条普通用户一级评论',
      authorUserId: 'real_user_secret_id_1',
      authorSnapshot: {
        nickname: '张三同学',
        avatar: 'https://cdn.example.com/avatar_zhangsan.png',
        gender: '男生♂'
      },
      likeCount: 15,
      isLouzhu: true,
      isMask: false,
      createdAt: 1700000010
    },
    {
      _id: 'c_mask_2',
      postId: 'post_100',
      level: 1,
      content: '这是一条马甲用户一级评论',
      authorUserId: 'real_user_secret_id_2', // 真实私密 ID
      identityId: 'mask_identity_cat_888', // 马甲公开 ID
      authorSnapshot: {
        nickname: '夜行猫咪',
        avatar: 'data:image/svg+xml;utf8,<svg>cat</svg>',
        gender: '女生♀'
      },
      likeCount: 5,
      isLouzhu: false,
      isMask: true,
      createdAt: 1700000020
    }
  ]

  const previews = formatV2CommentPreview(rawComments)
  assert.equal(previews.length, 2)

  // 验证第 1 条（普通用户）
  const p1 = previews[0]
  assert.equal(p1.pinglunID, 'c_normal_1')
  assert.equal(p1.commentId, 'c_normal_1')
  assert.equal(p1.name, '张三同学')
  assert.equal(p1.wbnr, '这是一条普通用户一级评论')
  assert.equal(p1.photo, 'https://cdn.example.com/avatar_zhangsan.png')
  assert.equal(p1.gender, '男生♂')
  assert.equal(p1.pldianzannb, 15)
  assert.equal(p1.isLouzhu, true)
  assert.equal(p1.louzhu, true)
  assert.equal(p1.isMask, false)

  // 验证第 2 条（马甲用户安全脱敏：严禁泄露 real_user_secret_id_2）
  const p2 = previews[1]
  assert.equal(p2.pinglunID, 'c_mask_2')
  assert.equal(p2.name, '夜行猫咪')
  assert.equal(p2.isMask, true)
  assert.equal(p2.identityId, 'mask_identity_cat_888')
  assert.equal(p2.plrid, 'mask_identity_cat_888', '马甲 plrid 必须为马甲身份ID')
  assert.notEqual(p2.plrid, 'real_user_secret_id_2', '绝不能泄露真实用户ID')
  assert.equal(p2.pldianzannb, 5)
})

test('2. 仅展示一级评论且最多 3 条预览（热评高赞在前，排除二级评论）', () => {
  const { mod, restore } = setupGetPublicContentMock({})
  let formatV2CommentPreview
  try {
    formatV2CommentPreview = mod._private.formatV2CommentPreview
  } finally {
    restore()
  }

  // 输入 5 条一级评论
  const manyLevel1Comments = [
    { _id: 'c_1', level: 1, content: '评论1', likeCount: 1, createdAt: 100 },
    { _id: 'c_2', level: 1, content: '评论2', likeCount: 20, createdAt: 200 }, // 热评
    { _id: 'c_3', level: 1, content: '评论3', likeCount: 5, createdAt: 300 },
    { _id: 'c_4', level: 1, content: '评论4', likeCount: 0, createdAt: 400 },
    { _id: 'c_5', level: 1, content: '评论5', likeCount: 12, createdAt: 500 }
  ]

  // 按业务排序：likeCount 降序，时间降序
  manyLevel1Comments.sort((a, b) => b.likeCount - a.likeCount || b.createdAt - a.createdAt)

  const previews = formatV2CommentPreview(manyLevel1Comments)
  // 严格限制最多返回 3 条
  assert.equal(previews.length, 3, '最多只展示 3 条预览')
  assert.equal(previews[0].commentId, 'c_2', '第 1 条应为最高赞热评(20赞)')
  assert.equal(previews[1].commentId, 'c_5', '第 2 条应为次高赞(12赞)')
  assert.equal(previews[2].commentId, 'c_3', '第 3 条应为(5赞)')
})

test('3. 批量多帖子列表无 N+1 查询，严格按 postId 分组，评论数不变', async () => {
  const postCommentsData = [
    // post_A 的 4 条一级评论（有 1 条应被裁剪）和 2 条二级回复（必须被排除）
    { _id: 'c_a_1', postId: 'post_A', level: 1, status: 'normal', content: 'A的一级评论1', likeCount: 10, createdAt: 100 },
    { _id: 'c_a_2', postId: 'post_A', level: 1, status: 'normal', content: 'A的一级评论2', likeCount: 2, createdAt: 110 },
    { _id: 'c_a_3', postId: 'post_A', level: 1, status: 'normal', content: 'A的一级评论3', likeCount: 5, createdAt: 120 },
    { _id: 'c_a_4', postId: 'post_A', level: 1, status: 'normal', content: 'A的一级评论4', likeCount: 0, createdAt: 130 },
    { _id: 'r_a_sub1', postId: 'post_A', level: 2, rootCommentId: 'c_a_1', status: 'normal', content: 'A的二级回复1' },
    { _id: 'r_a_sub2', postId: 'post_A', level: 2, rootCommentId: 'c_a_1', status: 'normal', content: 'A的二级回复2' },

    // post_B 的 1 条一级评论和 1 条已被删除的评论（必须被过滤）
    { _id: 'c_b_1', postId: 'post_B', level: 1, status: 'normal', content: 'B的一级有效评论', likeCount: 3, createdAt: 200 },
    { _id: 'c_b_deleted', postId: 'post_B', level: 1, status: 'deleted_by_user', content: '已被作者删除', likeCount: 0, createdAt: 210 },

    // post_C 无评论
  ]

  const postsData = [
    {
      _id: 'post_A',
      schoolId: 'tjarts',
      postType: 'post',
      time: 1700000000,
      status: 'active',
      moderationStatus: 'active',
      ss_xx: { nr: '帖子A内容', huifunb: 6, dianzannb: 1, look: 10, huifunr: [] }
    },
    {
      _id: 'post_B',
      schoolId: 'tjarts',
      postType: 'post',
      time: 1700000001,
      status: 'active',
      moderationStatus: 'active',
      ss_xx: { nr: '帖子B内容', huifunb: 2, dianzannb: 0, look: 5, huifunr: [] }
    },
    {
      _id: 'post_C',
      schoolId: 'tjarts',
      postType: 'post',
      time: 1700000002,
      status: 'active',
      moderationStatus: 'active',
      ss_xx: { nr: '帖子C无评论', huifunb: 0, dianzannb: 0, look: 1, huifunr: [] }
    }
  ]

  let postCommentsQueryCount = 0

  const mockDb = {
    command: {
      in: (arr) => ({ $in: arr }),
      nin: (arr) => ({ $nin: arr }),
      gt: (val) => ({ $gt: val }),
      gte: (val) => ({ $gte: val }),
      lte: (val) => ({ $lte: val }),
      neq: (val) => ({ $neq: val }),
      and: (arr) => ({ $and: arr }),
      or: (arr) => ({ $or: arr })
    },
    RegExp: ({ regexp }) => new RegExp(regexp),
    collection(name) {
      if (name === 'schools') {
        return {
          doc: () => ({ get: async () => ({ data: { id: 'tjarts', status: 'active' } }) }),
          where: () => ({
            limit: () => ({ get: async () => ({ data: [{ id: 'tjarts', status: 'active' }] }) })
          })
        }
      }
      if (name === 'users') {
        return {
          where: () => ({
            field: () => ({
              limit: () => ({ get: async () => ({ data: [{ _id: 'u_1', userId: 'user_1' }] }) })
            })
          })
        }
      }
      if (name === 'ss') {
        const queryObj = {
          orderBy: () => queryObj,
          skip: () => queryObj,
          limit: () => queryObj,
          get: async () => ({ data: JSON.parse(JSON.stringify(postsData)) })
        }
        return {
          where: () => queryObj
        }
      }
      if (name === 'post_comments') {
        return {
          where: (criteria) => {
            postCommentsQueryCount++
            const postIds = (criteria.postId && criteria.postId.$in) || []
            const level = criteria.level
            const status = criteria.status
            return {
              limit: () => ({
                get: async () => {
                  const filtered = postCommentsData.filter(c =>
                    postIds.includes(c.postId) &&
                    (level === undefined || c.level === level) &&
                    (status === undefined || (status && Array.isArray(status.$in) ? status.$in.includes(c.status) : c.status === status))
                  )
                  return { data: JSON.parse(JSON.stringify(filtered)) }
                }
              })
            }
          }
        }
      }
      throw new Error('未知的集合名称: ' + name)
    }
  }

  const { mod, restore } = setupGetPublicContentMock(mockDb)

  try {
    const res = await mod.main({
      action: 'list',
      scope: 'home',
      schoolId: 'tjarts',
      sort: 'time',
      contentType: 'all',
      skip: 0,
      limit: 20
    })

    assert.equal(res.success, true)
    assert.equal(res.list.length, 3)

    // 性能断言：批量 3 条帖子必须仅执行 1 次 post_comments 查询，严禁 N+1
    assert.equal(postCommentsQueryCount, 1, '多帖子列表必须单次批量聚合查询 post_comments，严禁 N+1')

    // post_A 断言
    const itemA = res.list.find(i => i._id === 'post_A')
    assert.ok(itemA)
    assert.equal(itemA.ss_xx.huifunb, 6, '评论总数口径必须保持为 6，不能篡改为一级数量')
    assert.equal(itemA.ss_xx.huifunr.length, 3, 'post_A 一级评论虽有4条，但严格只展示前3条')
    // 检查排除二级评论：huifunr 里不能有 r_a_sub1 和 r_a_sub2
    assert.ok(!itemA.ss_xx.huifunr.some(c => c.commentId.startsWith('r_a_sub')), '绝不能包含二级回复')
    assert.equal(itemA.ss_xx.huifunr[0].commentId, 'c_a_1', '第一条为高赞(10赞)')

    // post_B 断言
    const itemB = res.list.find(i => i._id === 'post_B')
    assert.ok(itemB)
    assert.equal(itemB.ss_xx.huifunb, 2)
    assert.equal(itemB.ss_xx.huifunr.length, 2, '包含 1 条有效评论与 1 条自删占位评论')
    assert.equal(itemB.ss_xx.huifunr[0].commentId, 'c_b_1')
    assert.equal(itemB.ss_xx.huifunr[1].commentId, 'c_b_deleted')
    assert.equal(itemB.ss_xx.huifunr[1].wbnr, '* 该回复已被本人删除 *')
    assert.equal(itemB.ss_xx.huifunr[1].isPlaceholder, true)

    // post_C 断言（无评论）
    const itemC = res.list.find(i => i._id === 'post_C')
    assert.ok(itemC)
    assert.equal(itemC.ss_xx.huifunb, 0)
    assert.equal(itemC.ss_xx.huifunr.length, 0, '无评论帖子 huifunr 为空数组')
  } finally {
    restore()
  }
})

test('4. 旧帖子没有 V2 评论时首页显示空预览；有 V2 评论时正常显示；不允许旧版评论重新出现', async () => {
  const oldPostData = [
    {
      _id: 'post_legacy_no_v2',
      schoolId: 'tjarts',
      postType: 'post',
      time: 1600000000,
      status: 'active',
      moderationStatus: 'active',
      ss_xx: {
        nr: '历史老帖（无V2评论）',
        huifunb: 1,
        huifunr: [
          {
            pinglunID: 'legacy_comm_1',
            name: '老版用户',
            wbnr: '旧版评论不应再显示',
            pldianzannb: 0,
            photo: 'https://cdn.example.com/old.png'
          }
        ]
      }
    },
    {
      _id: 'post_legacy_with_v2',
      schoolId: 'tjarts',
      postType: 'post',
      time: 1600000001,
      status: 'active',
      moderationStatus: 'active',
      ss_xx: {
        nr: '历史老帖（已在新系统产生V2评论）',
        huifunb: 2,
        huifunr: [
          {
            pinglunID: 'legacy_comm_2',
            name: '老版残留',
            wbnr: '旧版残留应被覆盖',
            pldianzannb: 0
          }
        ]
      }
    }
  ]

  const v2CommentsData = [
    {
      _id: 'c_v2_new_1',
      postId: 'post_legacy_with_v2',
      level: 1,
      status: 'normal',
      content: '新系统V2正常评论',
      authorSnapshot: { nickname: 'V2新用户', avatar: 'https://cdn.example.com/new.png' },
      likeCount: 5,
      createdAt: 1700000000
    }
  ]

  const mockDb = {
    command: createMockDbCommand(),
    collection(name) {
      if (name === 'schools') {
        return {
          doc: () => ({ get: async () => ({ data: { id: 'tjarts', status: 'active' } }) }),
          where: () => ({
            limit: () => ({ get: async () => ({ data: [{ id: 'tjarts', status: 'active' }] }) })
          })
        }
      }
      if (name === 'users') {
        return {
          where: () => ({
            field: () => ({
              limit: () => ({ get: async () => ({ data: [] }) })
            })
          })
        }
      }
      if (name === 'ss') {
        const queryObj = {
          orderBy: () => queryObj,
          skip: () => queryObj,
          limit: () => queryObj,
          get: async () => ({ data: JSON.parse(JSON.stringify(oldPostData)) })
        }
        return {
          where: () => queryObj
        }
      }
      if (name === 'post_comments') {
        return {
          where: (crit) => {
            const pids = (crit.postId && crit.postId.$in) || []
            const queryObj = {
              orderBy: () => queryObj,
              limit: () => ({
                get: async () => {
                  const filtered = v2CommentsData.filter(c => pids.includes(c.postId))
                  return { data: JSON.parse(JSON.stringify(filtered)) }
                }
              })
            }
            return queryObj
          }
        }
      }
      throw new Error('未知集合: ' + name)
    }
  }

  const { mod, restore } = setupGetPublicContentMock(mockDb)

  try {
    const res = await mod.main({
      action: 'list',
      scope: 'home',
      schoolId: 'tjarts',
      sort: 'time',
      contentType: 'all',
      skip: 0,
      limit: 20
    })

    assert.equal(res.success, true)
    assert.equal(res.list.length, 2)

    // 1. 无 V2 评论的老帖：严格显示空预览，不允许旧版评论重新出现
    const noV2Item = res.list.find(i => i._id === 'post_legacy_no_v2')
    assert.ok(noV2Item)
    assert.equal(noV2Item.ss_xx.huifunr.length, 0, '旧帖子无 V2 评论时必须显示空数组，旧版评论严禁复活')

    // 2. 有 V2 评论的老帖：正常展示 Comments V2 评论
    const withV2Item = res.list.find(i => i._id === 'post_legacy_with_v2')
    assert.ok(withV2Item)
    assert.equal(withV2Item.ss_xx.huifunr.length, 1)
    assert.equal(withV2Item.ss_xx.huifunr[0].wbnr, '新系统V2正常评论')
    assert.equal(withV2Item.ss_xx.huifunr[0].name, 'V2新用户')
  } finally {
    restore()
  }
})

test('5. 高评论量帖子：数据库端排序保证提取真正高赞的前 3 条', async () => {
  // 构造 20 条评论，高赞评论穿插在尾部
  const manyComments = []
  for (let i = 1; i <= 20; i++) {
    manyComments.push({
      _id: `c_high_${i}`,
      postId: 'post_high_vol',
      level: 1,
      status: 'normal',
      content: `评论正文_${i}`,
      likeCount: i === 18 ? 99 : (i === 15 ? 88 : (i === 12 ? 77 : 2)),
      createdAt: 1700000000 + i
    })
  }

  const postsData = [{
    _id: 'post_high_vol',
    schoolId: 'tjarts',
    postType: 'post',
    time: 1700000000,
    status: 'active',
    moderationStatus: 'active',
    ss_xx: { nr: '高评论量帖子', huifunb: 20, dianzannb: 10, look: 100, huifunr: [] }
  }]

  let capturedOrderBy = []
  const mockDb = {
    command: createMockDbCommand(),
    collection(name) {
      if (name === 'schools') {
        return {
          doc: () => ({ get: async () => ({ data: { id: 'tjarts', status: 'active' } }) }),
          where: () => ({ limit: () => ({ get: async () => ({ data: [{ id: 'tjarts', status: 'active' }] }) }) })
        }
      }
      if (name === 'users') {
        return { where: () => ({ field: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }) }
      }
      if (name === 'ss') {
        const q = {
          orderBy: () => q,
          skip: () => q,
          limit: () => q,
          get: async () => ({ data: JSON.parse(JSON.stringify(postsData)) })
        }
        return { where: () => q }
      }
      if (name === 'post_comments') {
        return {
          where(crit) {
            const queryObj = {
              orderBy(field, dir) {
                capturedOrderBy.push([field, dir])
                return queryObj
              },
              limit(l) {
                return {
                  get: async () => {
                    // 模拟数据库按 orderBy 排序后返回
                    const copy = JSON.parse(JSON.stringify(manyComments))
                    copy.sort((a, b) => (b.likeCount - a.likeCount) || (b.createdAt - a.createdAt))
                    return { data: copy.slice(0, l) }
                  }
                }
              }
            }
            return queryObj
          }
        }
      }
      throw new Error('未知集合: ' + name)
    }
  }

  const { mod, restore } = setupGetPublicContentMock(mockDb)
  try {
    const res = await mod.main({
      action: 'list',
      scope: 'home',
      schoolId: 'tjarts',
      sort: 'time',
      contentType: 'all',
      skip: 0,
      limit: 20
    })

    assert.equal(res.success, true)
    // 验证数据库查询包含 likeCount 降序排序
    assert.ok(capturedOrderBy.some(([field, dir]) => field === 'likeCount' && dir === 'desc'), '数据库端必须按 likeCount desc 排序')
    const item = res.list[0]
    assert.equal(item.ss_xx.huifunr.length, 3)
    assert.equal(item.ss_xx.huifunr[0].pldianzannb, 99, '第1条必须是99赞热评')
    assert.equal(item.ss_xx.huifunr[1].pldianzannb, 88, '第2条必须是88赞')
    assert.equal(item.ss_xx.huifunr[2].pldianzannb, 77, '第3条必须是77赞')
  } finally {
    restore()
  }
})

test('6. 查询截断与防倾轧：同一页包含超级大热帖与普通帖，普通帖评论不被挤占丢失', async () => {
  const postsData = [
    {
      _id: 'post_super_hot',
      schoolId: 'tjarts',
      postType: 'post',
      time: 1700000001,
      status: 'active',
      moderationStatus: 'active',
      ss_xx: { nr: '超级大热帖', huifunb: 500, dianzannb: 200, look: 1000, huifunr: [] }
    },
    {
      _id: 'post_quiet_normal',
      schoolId: 'tjarts',
      postType: 'post',
      time: 1700000000,
      status: 'active',
      moderationStatus: 'active',
      ss_xx: { nr: '普通小清新帖', huifunb: 2, dianzannb: 3, look: 20, huifunr: [] }
    }
  ]

  // 模拟 post_super_hot 拥有 300 条高赞评论
  const hotComments = []
  for (let i = 1; i <= 300; i++) {
    hotComments.push({
      _id: `c_hot_${i}`,
      postId: 'post_super_hot',
      level: 1,
      status: 'normal',
      content: `热评_${i}`,
      likeCount: 100 + i,
      createdAt: 1700000000 + i
    })
  }
  // post_quiet_normal 只有 2 条普通点赞评论
  const normalComments = [
    { _id: 'c_normal_quiet_1', postId: 'post_quiet_normal', level: 1, status: 'normal', content: '小清新评论1', likeCount: 5, createdAt: 1700000010 },
    { _id: 'c_normal_quiet_2', postId: 'post_quiet_normal', level: 1, status: 'normal', content: '小清新评论2', likeCount: 1, createdAt: 1700000020 }
  ]
  const allComments = [...hotComments, ...normalComments]

  const mockDb = {
    command: createMockDbCommand(),
    collection(name) {
      if (name === 'schools') {
        return {
          doc: () => ({ get: async () => ({ data: { id: 'tjarts', status: 'active' } }) }),
          where: () => ({ limit: () => ({ get: async () => ({ data: [{ id: 'tjarts', status: 'active' }] }) }) })
        }
      }
      if (name === 'users') {
        return { where: () => ({ field: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }) }
      }
      if (name === 'ss') {
        const q = {
          orderBy: () => q,
          skip: () => q,
          limit: () => q,
          get: async () => ({ data: JSON.parse(JSON.stringify(postsData)) })
        }
        return { where: () => q }
      }
      if (name === 'post_comments') {
        return {
          aggregate() {
            const pipeline = {}
            return {
              match(m) { pipeline.match = m; return this },
              sort(s) { pipeline.sort = s; return this },
              group(g) { pipeline.group = g; return this },
              project(p) { pipeline.project = p; return this },
              async end() {
                // 模拟聚合管道按 postId 分组并截取 top 3
                const pids = (pipeline.match && pipeline.match.postId && pipeline.match.postId.$in) || []
                const matched = allComments.filter(c => pids.includes(c.postId))
                // 排序
                matched.sort((a, b) => (b.likeCount - a.likeCount) || (b.createdAt - a.createdAt))
                // 分组取前 3 条
                const groupMap = new Map()
                for (const c of matched) {
                  if (!groupMap.has(c.postId)) groupMap.set(c.postId, [])
                  const list = groupMap.get(c.postId)
                  if (c.level === 1 && c.status === 'normal' && list.length < 3) {
                    list.push(c)
                  }
                }
                const list = []
                for (const [pid, topComments] of groupMap.entries()) {
                  list.push({ _id: pid, hasRecords: 1, topComments })
                }
                return { list }
              }
            }
          }
        }
      }
      throw new Error('未知集合: ' + name)
    }
  }

  const { mod, restore } = setupGetPublicContentMock(mockDb)
  try {
    const res = await mod.main({
      action: 'list',
      scope: 'home',
      schoolId: 'tjarts',
      sort: 'time',
      contentType: 'all',
      skip: 0,
      limit: 20
    })

    assert.equal(res.success, true)
    assert.equal(res.list.length, 2)

    // 大热帖截取最多 3 条预览
    const superHot = res.list.find(i => i._id === 'post_super_hot')
    assert.ok(superHot)
    assert.equal(superHot.ss_xx.huifunr.length, 3, '热帖最多展示3条')

    // 普通小清新帖的 2 条评论未被挤占丢失！
    const quiet = res.list.find(i => i._id === 'post_quiet_normal')
    assert.ok(quiet)
    assert.equal(quiet.ss_xx.huifunr.length, 2, '普通帖的2条评论完好保留，未被挤占丢失')
    assert.equal(quiet.ss_xx.huifunr[0].commentId, 'c_normal_quiet_1')
    assert.equal(quiet.ss_xx.huifunr[1].commentId, 'c_normal_quiet_2')
  } finally {
    restore()
  }
})

test('7. 已迁移帖子无有效评论：已删除或违规评论严禁从旧版 detail.huifunr 复活', async () => {
  const postsData = [
    {
      // 场景 A：已迁移帖子，一级评论被作者主动删除了，但旧版文档里残留着当时的历史评论
      _id: 'post_migrated_all_deleted',
      schoolId: 'tjarts',
      postType: 'post',
      time: 1700000002,
      status: 'active',
      moderationStatus: 'active',
      ss_xx: {
        nr: '帖子A：评论已全删',
        huifunb: 0, // 删完后计数为 0
        huifunr: [
          { pinglunID: 'ghost_1', name: '不该出现的幽灵评论', wbnr: '已被删除的内容', pldianzannb: 0 }
        ]
      }
    },
    {
      // 场景 B：已迁移帖子，一级评论被管理员封禁，但包含 1 条有效二级回复（此时 huifunb === 1，但一级评论数 === 0）
      _id: 'post_migrated_banned_with_sub',
      schoolId: 'tjarts',
      postType: 'post',
      time: 1700000001,
      status: 'active',
      moderationStatus: 'active',
      ss_xx: {
        nr: '帖子B：一级被封禁，只剩二级回复',
        huifunb: 1,
        huifunr: [
          { pinglunID: 'ghost_2', name: '违规一级旧残留', wbnr: '违规色情言论', pldianzannb: 10 }
        ]
      }
    }
  ]

  // post_comments 集合中的数据
  const postCommentsData = [
    // 帖子 A 在 post_comments 里有记录，但状态是 deleted_by_user
    { _id: 'c_v2_del_1', postId: 'post_migrated_all_deleted', level: 1, status: 'deleted_by_user', content: '我已删除' },
    // 帖子 B 在 post_comments 里有 1 条 banned_by_admin 的一级评论和 1 条 normal 的二级回复
    { _id: 'c_v2_ban_1', postId: 'post_migrated_banned_with_sub', level: 1, status: 'banned_by_admin', content: '违规' },
    { _id: 'r_v2_sub_1', postId: 'post_migrated_banned_with_sub', level: 2, rootCommentId: 'c_v2_ban_1', status: 'normal', content: '二级回复' }
  ]

  const mockDb = {
    command: createMockDbCommand(),
    collection(name) {
      if (name === 'schools') {
        return {
          doc: () => ({ get: async () => ({ data: { id: 'tjarts', status: 'active' } }) }),
          where: () => ({ limit: () => ({ get: async () => ({ data: [{ id: 'tjarts', status: 'active' }] }) }) })
        }
      }
      if (name === 'users') {
        return { where: () => ({ field: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }) }
      }
      if (name === 'ss') {
        const q = {
          orderBy: () => q,
          skip: () => q,
          limit: () => q,
          get: async () => ({ data: JSON.parse(JSON.stringify(postsData)) })
        }
        return { where: () => q }
      }
      if (name === 'post_comments') {
        return {
          where(crit) {
            const pids = (crit.postId && crit.postId.$in) || []
            const level = crit.level
            const status = crit.status
            const queryObj = {
              orderBy: () => queryObj,
              limit: () => ({
                get: async () => {
                  const filtered = postCommentsData.filter(c =>
                    pids.includes(c.postId) &&
                    (level === undefined || c.level === level) &&
                    (status === undefined || (status && Array.isArray(status.$in) ? status.$in.includes(c.status) : c.status === status))
                  )
                  return { data: JSON.parse(JSON.stringify(filtered)) }
                }
              })
            }
            return queryObj
          }
        }
      }
      throw new Error('未知集合: ' + name)
    }
  }

  const { mod, restore } = setupGetPublicContentMock(mockDb)
  try {
    const res = await mod.main({
      action: 'list',
      scope: 'home',
      schoolId: 'tjarts',
      sort: 'time',
      contentType: 'all',
      skip: 0,
      limit: 20
    })

    assert.equal(res.success, true)
    assert.equal(res.list.length, 2)

    // 验证帖子 A：huifunr 必须呈现安全占位，绝不能出现旧版残留中的真实内容
    const postA = res.list.find(i => i._id === 'post_migrated_all_deleted')
    assert.ok(postA)
    assert.equal(postA.ss_xx.huifunr.length, 1, '展示 1 条自删占位评论')
    assert.equal(postA.ss_xx.huifunr[0].wbnr, '* 该回复已被本人删除 *')
    assert.equal(postA.ss_xx.huifunr[0].isPlaceholder, true)
    assert.ok(!postA.ss_xx.huifunr.some(c => c.wbnr === '已被删除的内容' || c.wbnr === '我已删除'), '绝不能出现原始已删除文本')

    // 验证帖子 B：虽有 huifunb=1 (二级回复)，但无有效一级评论，huifunr 必须严格为空数组，绝不能出现 '违规色情言论'
    const postB = res.list.find(i => i._id === 'post_migrated_banned_with_sub')
    assert.ok(postB)
    assert.equal(postB.ss_xx.huifunr.length, 0, '一级被封禁帖子不能从旧版残留复活违规评论')
  } finally {
    restore()
  }
})

test('8. 零评论帖子零容忍：huifunb <= 0 时无论任何情况绝不展示残留脏数据', async () => {
  const postsData = [
    {
      _id: 'post_zero_comments',
      schoolId: 'tjarts',
      postType: 'post',
      time: 1700000000,
      status: 'active',
      moderationStatus: 'active',
      ss_xx: {
        nr: '新发布的零评论帖子',
        huifunb: 0,
        huifunr: [
          { name: '意外残留的评论作者', wbnr: '残留正文', pldianzannb: 0 }
        ]
      }
    }
  ]

  const mockDb = {
    command: createMockDbCommand(),
    collection(name) {
      if (name === 'schools') {
        return {
          doc: () => ({ get: async () => ({ data: { id: 'tjarts', status: 'active' } }) }),
          where: () => ({ limit: () => ({ get: async () => ({ data: [{ id: 'tjarts', status: 'active' }] }) }) })
        }
      }
      if (name === 'users') {
        return { where: () => ({ field: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }) }
      }
      if (name === 'ss') {
        const q = {
          orderBy: () => q,
          skip: () => q,
          limit: () => q,
          get: async () => ({ data: JSON.parse(JSON.stringify(postsData)) })
        }
        return { where: () => q }
      }
      if (name === 'post_comments') {
        const queryObj = {
          orderBy: () => queryObj,
          limit: () => ({ get: async () => ({ data: [] }) })
        }
        return {
          where: () => queryObj
        }
      }
      throw new Error('未知集合: ' + name)
    }
  }

  const { mod, restore } = setupGetPublicContentMock(mockDb)
  try {
    const res = await mod.main({
      action: 'list',
      scope: 'home',
      schoolId: 'tjarts',
      sort: 'time',
      contentType: 'all',
      skip: 0,
      limit: 20
    })

    assert.equal(res.success, true)
    const item = res.list[0]
    assert.equal(item.ss_xx.huifunb, 0)
    assert.equal(item.ss_xx.huifunr.length, 0, 'huifunb <= 0 时绝不展示任何评论')
  } finally {
    restore()
  }
})

