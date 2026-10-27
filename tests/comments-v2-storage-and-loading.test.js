const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

global.getApp = () => ({
  userInfo: { userId: 'viewer-user', userinfo: { username: '观众' } },
  getCurrentSchoolId: () => 'tjarts',
  homeSchoolId: 'tjarts',
  ssinfo: {}
})

global.wx = {
  cloud: {
    callFunction: async () => ({ result: { success: true } })
  },
  showToast: () => {},
  showModal: () => {},
  showLoading: () => {},
  hideLoading: () => {},
  getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
  getWindowInfo: () => ({ windowHeight: 800 }),
  onKeyboardHeightChange: () => {},
  getLaunchOptionsSync: () => ({ scene: 1001 }),
  setClipboardData: (opts) => { if (opts.success) opts.success() }
}

const util = require('../miniprogram/utils/util')
const plate2Data = require('../miniprogram/utils/plate2-data')

// ========================================================
// 1. publishPost 权威版本写入测试
// ========================================================
test('1. publishPost: 服务端权威写入 commentStorageVersion: 2，且防客户端伪造', async () => {
  const users = [
    {
      _id: 'u-doc-1',
      userId: 'user-001',
      _openid: 'author-openid',
      schoolId: 'tjarts',
      userinfo: { username: '作者', userphoto: '/avatar.png' }
    }
  ]
  const schools = [
    { _id: 'tjarts', schoolId: 'tjarts', status: 'active', shortName: '梅院' }
  ]
  const ss = []
  const tianmeizhoubian = []

  const db = {
    command: {
      push: (val) => val
    },
    runTransaction: async (fn) => {
      const tx = {
        collection: (name) => ({
          add: async ({ data }) => {
            const id = 'post_' + Date.now() + Math.random().toString(36).slice(2, 6)
            const doc = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
            if (name === 'ss') ss.push(doc)
            if (name === 'tianmeizhoubian') tianmeizhoubian.push(doc)
            return { _id: id }
          },
          doc: (id) => ({
            update: async () => ({ stats: { updated: 1 } })
          })
        })
      }
      return fn(tx)
    },
    collection: (name) => ({
      doc: (id) => ({
        get: async () => {
          if (name === 'schools') {
            const found = schools.find(s => s._id === id || s.schoolId === id)
            return { data: found || null }
          }
          return { data: null }
        }
      }),
      where: (criteria) => ({
        limit: () => ({
          get: async () => {
            if (name === 'users' && criteria._openid) {
              const found = users.filter(u => u._openid === criteria._openid)
              return { data: found }
            }
            if (name === 'schools' && criteria.schoolId) {
              const found = schools.filter(s => s.schoolId === criteria.schoolId)
              return { data: found }
            }
            if ((name === 'ss' || name === 'tianmeizhoubian') && criteria.authorId) {
              return { data: [] }
            }
            return { data: [] }
          }
        })
      })
    })
  }

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init() {},
        database: () => db,
        getWXContext: () => ({ OPENID: 'author-openid' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const publishPath = path.resolve(__dirname, '../cloudfunctions/publishPost/index.js')
  delete require.cache[publishPath]
  const publishApi = require(publishPath)
  Module._load = originalLoad

  // 用例 A：普通发帖，客户端试图伪造 commentStorageVersion: 1
  const res1 = await publishApi.main({
    schoolId: 'tjarts',
    requestId: 'req-001',
    ss_xx: {
      nr: '测试普通帖子',
      commentStorageVersion: 1 // 恶意/伪造版本
    }
  })
  assert.equal(res1.success, true)
  const savedPost = ss.find(p => p._id === res1.data.id)
  assert.ok(savedPost, '帖子应入库')
  assert.equal(savedPost.commentStorageVersion, 2, '主帖根字段必须由服务端权威写入 2')
  assert.equal(savedPost.ss_xx.commentStorageVersion, 2, '主帖内嵌 ss_xx 也必须由服务端权威写入 2')

  // 用例 B：周边发帖，同样必须写入权威 commentStorageVersion: 2
  const res2 = await publishApi.main({
    postType: 'zhoubian',
    schoolId: 'tjarts',
    requestId: 'req-002',
    ss_xx: {
      nr: '测试周边帖子',
      commentStorageVersion: 999
    }
  })
  assert.equal(res2.success, true)
  const savedZhoubian = tianmeizhoubian.find(p => p._id === res2.data.id)
  assert.ok(savedZhoubian, '周边帖子应入库')
  assert.equal(savedZhoubian.commentStorageVersion, 2, '周边帖子根字段必须权威写入 2')
  assert.equal(savedZhoubian.ss_xx.commentStorageVersion, 2, '周边帖子 ss_xx 必须权威写入 2')
})

// ========================================================
// 2. normalizePost 规范化测试
// ========================================================
test('2. util.normalizePost: 规范化 commentStorageVersion', () => {
  // 根字段有，内嵌无
  const p1 = util.normalizePost({
    commentStorageVersion: 2,
    ss_xx: { nr: '测试1' }
  })
  assert.equal(p1.commentStorageVersion, 2)
  assert.equal(p1.ss_xx.commentStorageVersion, 2)

  // 内嵌有，根字段无
  const p2 = util.normalizePost({
    ss_xx: { nr: '测试2', commentStorageVersion: 2 }
  })
  assert.equal(p2.commentStorageVersion, 2)
  assert.equal(p2.ss_xx.commentStorageVersion, 2)

  // 均无时保持 undefined
  const p3 = util.normalizePost({
    ss_xx: { nr: '旧帖' }
  })
  assert.equal(p3.commentStorageVersion, undefined)
  assert.equal(p3.ss_xx.commentStorageVersion, undefined)
})

// ========================================================
// 3. plate2-data 兼容性与版本识别
// ========================================================
test('3. plate2-data: 权威版本识别与无版本 2.0 测试帖兼容', async () => {
  const postService = require('../miniprogram/services/post-service')
  const commentService = require('../miniprogram/services/comment-service')

  const originalGetPost = postService.getPost
  const originalGetComments = commentService.getComments

  const postMap = {}
  postService.getPost = async (ku, id) => postMap[id]

  function createMockPage(id) {
    return {
      data: {
        id,
        schoolId: 'tjarts',
        sortMethod: 0,
        liuyan: false,
        ss_xx: { ss_xx: {} }
      },
      _seenCommentIds: new Set(),
      _detailReadVersion: 1,
      pllove: async (arr) => arr,
      addlookhistory() {}
    }
  }

  try {
    // 场景 A：明确携带 commentStorageVersion: 2 的帖子，即使 huifunb 为 0 也必须调用 getComments
    let calledGetCommentsA = false
    commentService.getComments = async (params) => {
      calledGetCommentsA = true
      return { list: [], hasMore: false }
    }

    const pageA = createMockPage('post-v2-zero')
    pageA.jiazai = plate2Data.jiazai

    postMap['post-v2-zero'] = {
      _id: 'post-v2-zero',
      commentStorageVersion: 2,
      schoolId: 'tjarts',
      ss_xx: {
        schoolId: 'tjarts',
        huifunb: 0,
        huifunr: []
      }
    }

    await new Promise((resolve) => {
      pageA.setData = function (updates, cb) {
        Object.assign(this.data, updates)
        if (typeof cb === 'function') cb()
        if (updates.hasOwnProperty('commentsLoading') && updates.commentsLoading === false && updates.hasOwnProperty('commentHasMore')) {
          resolve()
        }
      }
      pageA.jiazai('post-v2-zero')
    })

    assert.equal(pageA.commentStorageVersion, 2, '必须识别为 V2')
    assert.equal(calledGetCommentsA, true, 'V2 零评论帖子必须调用 getComments 初始化首屏')
    assert.deepEqual(pageA.data.ss_xx.ss_xx.huifunr, [], '空列表正确渲染')

    // 场景 B：无版本字段，但具有 2.0 服务端特征字段的测试帖
    let calledGetCommentsB = false
    commentService.getComments = async (params) => {
      calledGetCommentsB = true
      return {
        list: [
          { commentId: 'c1', _id: 'c1', content: '测试评论1', likeCount: 0 }
        ],
        hasMore: false
      }
    }

    const pageB = createMockPage('post-unversioned-v2')
    pageB.jiazai = plate2Data.jiazai

    postMap['post-unversioned-v2'] = {
      _id: 'post-unversioned-v2',
      requestId: 'req-2.0-alpha',
      authorSchoolId: 'tjarts',
      schoolId: 'tjarts',
      ss_xx: {
        schoolId: 'tjarts',
        huifunb: 1,
        huifunr: []
      }
    }

    await new Promise((resolve) => {
      pageB.setData = function (updates, cb) {
        Object.assign(this.data, updates)
        if (typeof cb === 'function') cb()
        if (updates.hasOwnProperty('commentsLoading') && updates.commentsLoading === false && updates.hasOwnProperty('commentHasMore')) {
          resolve()
        }
      }
      pageB.jiazai('post-unversioned-v2')
    })

    assert.equal(pageB.commentStorageVersion, 2, '具备 2.0 服务端特征字段的测试帖应安全识别为 V2')
    assert.equal(calledGetCommentsB, true, '兼容测试帖必须调用 getComments')
    assert.equal(pageB.data.ss_xx.ss_xx.huifunr.length, 1, '评论成功装载')

    // 场景 C：黑市 2.0 完全停用旧版内嵌评论，历史旧帖统一升级为 V2，绝不渲染旧版内嵌评论
    let calledGetCommentsC = false
    commentService.getComments = async (params) => {
      calledGetCommentsC = true
      return { list: [], hasMore: false }
    }

    const pageC = createMockPage('legacy-post-1')
    pageC.jiazai = plate2Data.jiazai

    postMap['legacy-post-1'] = {
      _id: 'legacy-post-1',
      _openid: 'old-openid',
      schoolId: 'tjarts',
      ss_xx: {
        schoolId: 'tjarts',
        huifunb: 1,
        huifunr: [
          { pinglunID: 'old-c1', name: '旧用户', nr: '旧评论' }
        ]
      }
    }

    await new Promise((resolve) => {
      pageC.setData = function (updates, cb) {
        Object.assign(this.data, updates)
        if (typeof cb === 'function') cb()
        if (updates.hasOwnProperty('commentsLoading') && updates.commentsLoading === false && updates.hasOwnProperty('commentHasMore')) {
          resolve()
        }
      }
      pageC.jiazai('legacy-post-1')
    })

    assert.equal(pageC.commentStorageVersion, 2, '黑市 2.0 统一升级为 V2')
    assert.equal(calledGetCommentsC, true, '必须调用 getComments 云函数加载 V2 独立评论')
    assert.equal(pageC.data.ss_xx.ss_xx.huifunr.length, 0, '旧版内嵌评论被彻底阻断，不渲染')

    // 场景 D：V2 评论加载失败时展示明确错误信息，不吞掉异常
    commentService.getComments = async () => {
      throw new Error('Network error')
    }

    const pageD = createMockPage('post-v2-err')
    pageD.jiazai = plate2Data.jiazai

    postMap['post-v2-err'] = {
      _id: 'post-v2-err',
      commentStorageVersion: 2,
      schoolId: 'tjarts',
      ss_xx: {
        schoolId: 'tjarts',
        huifunb: 2,
        huifunr: []
      }
    }

    await new Promise((resolve) => {
      pageD.setData = function (updates, cb) {
        Object.assign(this.data, updates)
        if (typeof cb === 'function') cb()
        if (updates.commentsLoadError === true) {
          resolve()
        }
      }
      pageD.jiazai('post-v2-err')
    })

    assert.equal(pageD.data.commentsLoadError, true, '加载失败应设置 commentsLoadError: true')
    assert.equal(pageD.data.commentErrorMessage, '评论加载失败，请重试')
    assert.equal(pageD.data.commentsLoading, false)
  } finally {
    postService.getPost = originalGetPost
    commentService.getComments = originalGetComments
  }
})

// ========================================================
// 4. getComments 数据库查询条件与占位过滤
// ========================================================
test('4. getComments: db.command.or/and 合法语法与占位评论筛选', async () => {
  const comments = [
    // 正常一级评论
    {
      _id: 'c_normal',
      postId: 'p-100',
      schoolId: 'tjarts',
      level: 1,
      status: 'normal',
      content: '正常评论',
      likeCount: 5,
      createdAt: 1000
    },
    // 用户删除但有二级回复的占位评论 -> 应当被查出
    {
      _id: 'c_deleted_with_replies',
      postId: 'p-100',
      schoolId: 'tjarts',
      level: 1,
      status: 'deleted_by_user',
      replyCount: 1,
      content: '已被删除',
      likeCount: 0,
      createdAt: 2000
    },
    // c_deleted_with_replies 的存活二级回复
    {
      _id: 'r_alive',
      postId: 'p-100',
      schoolId: 'tjarts',
      rootCommentId: 'c_deleted_with_replies',
      level: 2,
      status: 'normal',
      content: '一条存活的二级回复',
      likeCount: 0,
      createdAt: 2100
    },
    // 用户删除且无回复的评论 -> 应当被过滤
    {
      _id: 'c_deleted_no_replies',
      postId: 'p-100',
      schoolId: 'tjarts',
      level: 1,
      status: 'deleted_by_user',
      replyCount: 0,
      content: '已被彻底删除',
      likeCount: 0,
      createdAt: 3000
    },
    // 管理员下架的评论 -> 应当被过滤
    {
      _id: 'c_banned',
      postId: 'p-100',
      schoolId: 'tjarts',
      level: 1,
      status: 'banned_by_admin',
      replyCount: 3,
      content: '违规评论',
      likeCount: 0,
      createdAt: 4000
    },
    // 楼主置顶评论
    {
      _id: 'c_pinned',
      postId: 'p-100',
      schoolId: 'tjarts',
      level: 1,
      status: 'normal',
      content: '置顶评论',
      likeCount: 20,
      createdAt: 5000
    }
  ]

  const postDoc = {
    _id: 'p-100',
    schoolId: 'tjarts',
    status: 'active',
    moderationStatus: 'active',
    pinnedCommentId: 'c_pinned', // 置顶为 c_pinned
    commentStorageVersion: 2,
    ss_xx: {
      lzid: 'author-001',
      huifunb: 5
    }
  }

  const capturedQueries = []

  const db = {
    command: {
      in: (arr) => ({ $type: 'in', values: arr }),
      gt: (val) => ({ $type: 'gt', value: val }),
      lt: (val) => ({ $type: 'lt', value: val }),
      gte: (val) => ({ $type: 'gte', value: val }),
      neq: (val) => ({ $type: 'neq', value: val }),
      or: (conditions) => ({ $type: 'or', conditions }),
      and: (conditions) => ({ $type: 'and', conditions })
    },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (name === 'ss') return { data: postDoc._id === id ? postDoc : null }
              if (name === 'schools') return { data: { schoolId: 'tjarts', status: 'active' } }
              if (name === 'post_comments') {
                const found = comments.find(c => c._id === id)
                return { data: found || null }
              }
              return { data: null }
            },
            async update() {
              return { stats: { updated: 1 } }
            }
          }
        },
        where(criteria) {
          if (name === 'post_comments') {
            capturedQueries.push(criteria)
          }

          function matchCondition(record, key, condition) {
            if (condition && condition.$type) {
              if (condition.$type === 'gt') return record[key] > condition.value
              if (condition.$type === 'lt') return record[key] < condition.value
              if (condition.$type === 'neq') return record[key] !== condition.value
              if (condition.$type === 'in') return condition.values.includes(record[key])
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
            for (const key of Object.keys(cond)) {
              if (key === '$type') continue
              if (!matchCondition(record, key, cond[key])) return false
            }
            return true
          }

          const matched = comments.filter(c => matchRecord(c, criteria))

          const chain = {
            orderBy(field, direction) {
              matched.sort((a, b) => {
                const dir = direction === 'asc' ? 1 : -1
                return a[field] > b[field] ? dir : (a[field] < b[field] ? -dir : 0)
              })
              return chain
            },
            limit(count) {
              const sliced = matched.slice(0, count)
              return {
                async get() {
                  return { data: sliced }
                }
              }
            },
            async get() {
              return { data: matched }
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
        database: () => db,
        getWXContext: () => ({ OPENID: 'viewer-openid' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const getCommentsPath = path.resolve(__dirname, '../cloudfunctions/getComments/index.js')
  delete require.cache[getCommentsPath]
  const getCommentsApi = require(getCommentsPath)
  Module._load = originalLoad

  const res = await getCommentsApi.main({
    postId: 'p-100',
    schoolId: 'tjarts',
    pageSize: 20
  })

  assert.equal(res.success, true)
  // 1. 验证生成的一级评论分页查询条件中绝无字面量 $or 属性
  const firstPageQuery = capturedQueries[0]
  assert.ok(firstPageQuery, '必须有分页查询条件')
  assert.equal(firstPageQuery.hasOwnProperty('$or'), false, '查询条件禁止包含非法的字面量 $or 键')
  assert.equal(firstPageQuery.$type, 'and', '查询条件必须使用 db.command.and 组织')
  // 验证 and 内部的 statusCondition 使用了 db.command.or
  const statusCondition = firstPageQuery.conditions.find(c => c && c.$type === 'or')
  assert.ok(statusCondition, '状态过滤必须使用 db.command.or 构建')

  // 2. 验证置顶独立返回，且普通列表中严格排除了置顶评论
  assert.ok(res.pinnedComment, '应返回置顶评论')
  assert.equal(res.pinnedComment.commentId, 'c_pinned')
  assert.equal(res.list.some(c => c.commentId === 'c_pinned'), false, '普通列表中必须排除置顶评论')

  // 3. 验证正常评论与有回复的占位评论正确返回
  assert.ok(res.list.find(c => c.commentId === 'c_normal'), '正常评论必须返回')
  assert.ok(res.list.find(c => c.commentId === 'c_deleted_with_replies'), '有二级回复的占位评论必须返回')

  // 4. 验证无回复的已删除评论和违规评论严格被过滤
  assert.equal(res.list.some(c => c.commentId === 'c_deleted_no_replies'), false, '无回复的已删除评论必须被过滤')
  assert.equal(res.list.some(c => c.commentId === 'c_banned'), false, '违规下架评论必须被过滤')
})
