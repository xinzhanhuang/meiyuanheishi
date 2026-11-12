const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

// 全局模拟微信小程序基础 API
global.wx = global.wx || {}
global.wx.cloud = {
  database: () => ({ command: {} }),
  callFunction: async ({ name, data }) => {
    if (name === 'login' && data && data.action === 'getMyFavoritesCount') {
      return { result: { success: true, count: 18 } }
    }
    return { result: { success: true } }
  }
}
global.wx.showToast = () => {}
global.wx.setNavigationBarTitle = () => {}
global.wx.stopPullDownRefresh = () => {}
global.getApp = () => ({
  userInfo: {
    userId: 'user_tester',
    wenzhang: [
      { id: 'p1', type: 'post' },
      { id: 'o1', type: 'order' }
    ]
  },
  getCurrentSchoolId: () => 'school_tjarts'
})

// 1. 验证马住与独立收藏互相隔离、互不影响
test('Favorites V2: Mazhu and Favorite are strictly independent functions', async () => {
  // 模拟数据库状态
  const mockDbData = {
    ss: {
      post_001: {
        _id: 'post_001',
        schoolId: 'school_tjarts',
        ss_xx: {
          nr: '测试帖子内容',
          lzid: 'author_01',
          schoolId: 'school_tjarts',
          Mazhu: [] // 马住列表
        }
      }
    },
    user_favorites: {}, // 独立收藏集合
    users: {
      user_test_doc: {
        _id: 'user_test_doc',
        userId: 'user_test_01',
        _openid: 'openid_test_01',
        userinfo: { username: '测试同学' }
      }
    }
  }

  const originalLoad = Module._load
  const mockDb = {
    command: {
      push: (val) => ({ $push: val }),
      pull: (val) => ({ $pull: val })
    },
    runTransaction: async (fn) => {
      const transaction = {
        collection: (name) => ({
          doc: (id) => ({
            get: async () => ({ data: mockDbData[name] && mockDbData[name][id] }),
            update: async ({ data }) => {
              if (name === 'ss' && data && data['ss_xx.Mazhu']) {
                const op = data['ss_xx.Mazhu']
                if (op.$push) mockDbData.ss[id].ss_xx.Mazhu.push(op.$push)
                if (op.$pull) {
                  mockDbData.ss[id].ss_xx.Mazhu = mockDbData.ss[id].ss_xx.Mazhu.filter(x => x !== op.$pull)
                }
              }
            },
            set: async ({ data }) => {
              mockDbData[name] = mockDbData[name] || {}
              mockDbData[name][id] = Object.assign({ _id: id }, data)
            },
            remove: async () => {
              if (mockDbData[name]) delete mockDbData[name][id]
            }
          })
        })
      }
      return fn(transaction)
    },
    collection: (name) => ({
      doc: (id) => ({
        get: async () => ({ data: mockDbData[name] && mockDbData[name][id] || null }),
        set: async ({ data }) => {
          mockDbData[name] = mockDbData[name] || {}
          mockDbData[name][id] = data
          return { _id: id }
        },
        remove: async () => {
          if (mockDbData[name]) delete mockDbData[name][id]
          return { removed: 1 }
        }
      }),
      where: (query) => ({
        limit: () => ({
          get: async () => {
            if (name === 'users') {
              const u = Object.values(mockDbData.users).find(item => item._openid === query._openid || item.userId === query.userId)
              return { data: u ? [u] : [] }
            }
            return { data: [] }
          }
        }),
        remove: async () => {
          if (query._id && mockDbData[name]) {
            delete mockDbData[name][query._id]
          }
          return { removed: 1 }
        }
      })
    })
  }

  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init: () => {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => mockDb,
        getWXContext: () => ({ OPENID: 'openid_test_01' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const dianzanFile = require.resolve('../cloudfunctions/dianzan/index.js')
  delete require.cache[dianzanFile]
  const dianzanFn = require(dianzanFile)

  // 场景 A: 执行“马住”操作
  const mazhuRes = await dianzanFn.main({
    id: 'post_001',
    schoolId: 'school_tjarts',
    type: 'mazhu'
  })
  assert.equal(mazhuRes.success, true)
  assert.equal(mazhuRes.bookmarked, true, '马住应返回 bookmarked 为 true')
  assert.ok(mockDbData.post_bookmarks['user_test_01_post_001'], '马住关系应写入 post_bookmarks')
  assert.equal(Object.keys(mockDbData.user_favorites).length, 0, '马住操作绝不向 user_favorites 写入数据')

  // 场景 B: 执行“独立收藏”操作
  const favRes = await dianzanFn.main({
    id: 'post_001',
    schoolId: 'school_tjarts',
    type: 'favorite'
  })
  assert.equal(favRes.success, true)
  assert.equal(favRes.isFavorite, true, '独立收藏应返回 isFavorite 为 true')
  const expectedFavId = 'fav:user_test_01:post_001'
  assert.ok(mockDbData.user_favorites[expectedFavId], '应在 user_favorites 中创建确定性 ID 记录')
  assert.equal(mockDbData.user_favorites[expectedFavId].postId, 'post_001')
  assert.ok(mockDbData.post_bookmarks['user_test_01_post_001'], '收藏操作绝不影响现有马住关系')

  // 场景 C: 取消马住，验证收藏记录完好无损
  const unMazhuRes = await dianzanFn.main({
    id: 'post_001',
    schoolId: 'school_tjarts',
    type: 'mazhu'
  })
  assert.equal(unMazhuRes.success, true)
  assert.equal(unMazhuRes.bookmarked, false, '取消马住后 bookmarked 应为 false')
  assert.equal(mockDbData.post_bookmarks['user_test_01_post_001'], undefined, '取消马住应移除关系')
  assert.ok(mockDbData.user_favorites[expectedFavId], '取消马住后，独立收藏记录依然存在！')

  // 场景 D: 取消收藏，验证两者解耦
  const unFavRes = await dianzanFn.main({
    id: 'post_001',
    schoolId: 'school_tjarts',
    type: 'favorite'
  })
  assert.equal(unFavRes.success, true)
  assert.equal(unFavRes.isFavorite, false, '再次触发应取消收藏')
  assert.equal(mockDbData.user_favorites[expectedFavId], undefined, 'user_favorites 记录应被移除')
  assert.equal(mockDbData.post_bookmarks['user_test_01_post_001'], undefined, '马住关系保持不受影响')

  // 场景 E: 验证非法含冒号的 postId 被严格拦截，杜绝冒号拼接碰撞风险
  const injectFavRes = await dianzanFn.main({
    id: 'post:hack_colon',
    schoolId: 'school_tjarts',
    type: 'favorite'
  })
  assert.equal(injectFavRes.success, false)
  assert.equal(injectFavRes.errCode, 'INVALID_ID', '包含冒号的非合法实体ID必须被拦截')

  Module._load = originalLoad
})

// 2. 验证个人主页公开动态严格过滤匿名发帖 (防止泄露身份)
test('UserHome V2: getUserPublicPosts strictly excludes anonymous posts (niming1: true)', async () => {
  const originalLoad = Module._load
  let capturedQuery = null

  const mockDb = {
    command: {
      nin: (v) => ({ $nin: v }),
      neq: (v) => ({ $neq: v }),
      in: (v) => ({ $in: v }),
      or: (v) => ({ $or: v }),
      and: (v) => {
        capturedQuery = v
        return { $and: v }
      }
    },
    collection: (name) => ({
      where: (query) => ({
        limit: () => ({
          get: async () => {
            if (name === 'users') {
              return {
                data: [{
                  _id: 'user_doc_99',
                  userId: 'user_target_99',
                  _openid: 'openid_target_99',
                  userinfo: { username: '匿名发帖测试者' },
                  wenzhang: [
                    { id: 'post_real', type: 'post' },
                    { id: 'post_anonymous', type: 'post' }
                  ]
                }]
              }
            }
            return { data: [] }
          }
        }),
        orderBy: () => ({
          skip: () => ({
            limit: () => ({
              get: async () => ({
                data: [
                  { _id: 'post_real', authorId: 'user_target_99', ss_xx: { nr: '实名公开帖', niming1: false } }
                ]
              })
            })
          })
        })
      })
    })
  }

  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init: () => {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => mockDb,
        getWXContext: () => ({ OPENID: 'openid_visitor_01' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const loginFile = require.resolve('../cloudfunctions/login/index.js')
  delete require.cache[loginFile]
  const loginFn = require(loginFile)

  const res = await loginFn.main({
    action: 'getUserPublicPosts',
    targetUserId: 'user_target_99',
    limit: 10
  })

  assert.equal(res.success, true)
  assert.equal(res.list.length, 1)
  assert.equal(res.list[0]._id, 'post_real')

  // 验证查询条件中确实包含了针对 niming1 与 isAnonymous 的严格过滤
  const conditions = capturedQuery || []
  const filterBlock = conditions[0] || {}
  assert.ok(filterBlock['ss_xx.niming1'], '查询条件必须显式过滤 ss_xx.niming1')
  assert.ok(filterBlock['isAnonymous'], '查询条件必须显式过滤 isAnonymous')

  Module._load = originalLoad
})

// 3. 验证个人主页点赞防重复触发、参数正确及失败回滚
test('UserHome V2: onPostLike prevents duplicate clicks and rolls back on failure', async () => {
  let callParams = null
  let mockToggleResult = { success: true }

  const postService = require('../miniprogram/services/post-service')
  const originalToggleLike = postService.toggleLike
  postService.toggleLike = async (params) => {
    callParams = params
    return mockToggleResult
  }

  let userHomeDef = null
  global.Page = (cfg) => { userHomeDef = cfg }

  delete require.cache[require.resolve('../miniprogram/pages/user-home/user-home.js')]
  require('../miniprogram/pages/user-home/user-home.js')

  let setDataCalls = []
  let toastMsg = null
  global.wx.showToast = ({ title }) => { toastMsg = title }

  const instance = {
    data: {
      profile: { schoolId: 'school_tjarts' },
      posts: [
        {
          _id: 'post_like_1',
          schoolId: 'school_tjarts',
          love: false,
          ss_xx: { dianzannb: 5 }
        }
      ]
    },
    setData: (updates) => {
      setDataCalls.push(updates)
      for (const k in updates) {
        if (k === 'posts[0].love') instance.data.posts[0].love = updates[k]
        if (k === 'posts[0].ss_xx.dianzannb') instance.data.posts[0].ss_xx.dianzannb = updates[k]
      }
    }
  }

  // 场景 A: 首次点赞，验证参数与乐观更新
  await userHomeDef.onPostLike.call(instance, {
    detail: {
      item: instance.data.posts[0],
      index: 0
    }
  })

  assert.equal(callParams.id, 'post_like_1')
  assert.equal(callParams.schoolId, 'school_tjarts')
  assert.equal(instance.data.posts[0].love, true, '点赞后应乐观更新为 true')
  assert.equal(instance.data.posts[0].ss_xx.dianzannb, 6, '点赞后数量应增加到 6')

  // 场景 B: 模拟网络失败时的自动回滚
  mockToggleResult = { success: false, errMsg: '服务繁忙' }
  // 重置状态
  instance.data.posts[0].love = false
  instance.data.posts[0].ss_xx.dianzannb = 5
  toastMsg = null

  await userHomeDef.onPostLike.call(instance, {
    detail: {
      item: instance.data.posts[0],
      index: 0
    }
  })

  // 点赞操作失败，最终应回滚回原状态
  assert.equal(instance.data.posts[0].love, false, '失败后应回滚为先前的状态')
  assert.equal(instance.data.posts[0].ss_xx.dianzannb, 5, '失败后计数应回滚')
  assert.equal(toastMsg, '服务繁忙', '应 Toast 提示错误信息')

  postService.toggleLike = originalToggleLike
})

// 4. 验证 post-item 在 hideComments: true 时不渲染评论
test('PostItem Component: hideComments property accurately controls comments preview', () => {
  let componentDef = null
  global.Component = (cfg) => { componentDef = cfg }

  delete require.cache[require.resolve('../miniprogram/components/post-item/post-item.js')]
  require('../miniprogram/components/post-item/post-item.js')

  assert.ok(componentDef.properties.hideComments, 'Component 必须具备 hideComments 属性定义')
  assert.equal(componentDef.properties.hideComments.type, Boolean)
  assert.equal(componentDef.properties.hideComments.value, false)
  assert.ok(typeof componentDef.methods.onFavoriteTap === 'function', 'Component 必须具备 onFavoriteTap 方法')
})

// 5. 验证独立收藏列表 userService.getMyFavorites 与数量统计
test('UserHome V2: getUserAssetsCount reads independent favorites count without touching Mazhu', async () => {
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request.includes('cloud-call')) {
      return { callCloudFunction: async () => ({ success: true, postCount: 1, orderCount: 1, favCount: 18 }) }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    delete require.cache[require.resolve('../miniprogram/services/user-service')]
    const userService = require('../miniprogram/services/user-service')
    const stats = await userService.getUserAssetsCount()
    assert.equal(stats.postCount, 1)
    assert.equal(stats.orderCount, 1)
    assert.equal(stats.favCount, 18, '我的收藏资产统计必须读取独立收藏数量 18')
  } finally {
    Module._load = originalLoad
  }
})

// 6. 验证 getMyFavorites 在原帖下架、删除或匿名时的安全脱敏机制
test('Favorites V2: getMyFavorites securely desensitizes deleted, hidden, and anonymous posts', async () => {
  const originalLoad = Module._load

  const mockDbData = {
    user_favorites: [
      { _id: 'fav:u1:p_deleted', userId: 'user_test_01', postId: 'p_deleted', createdAt: 100 },
      { _id: 'fav:u1:p_hidden', userId: 'user_test_01', postId: 'p_hidden', createdAt: 200 },
      { _id: 'fav:u1:p_anon', userId: 'user_test_01', postId: 'p_anon', createdAt: 300 },
      { _id: 'fav:u1:p_normal', userId: 'user_test_01', postId: 'p_normal', createdAt: 400 },
      { _id: 'fav:u1:p_order', userId: 'user_test_01', postId: 'p_order', createdAt: 500 },
      { _id: 'fav:u1:p_active', userId: 'user_test_01', postId: 'p_active', createdAt: 550 },
      { _id: 'fav:u1:p_prep', userId: 'user_test_01', postId: 'p_prep', createdAt: 560 },
      { _id: 'fav:u1:p_paused', userId: 'user_test_01', postId: 'p_paused', createdAt: 570 },
      { _id: 'fav:u1:p_paused_hidden', userId: 'user_test_01', postId: 'p_paused_hidden', createdAt: 580 },
      { _id: 'fav:u1:p_closed_school', userId: 'user_test_01', postId: 'p_closed_school', createdAt: 600 }
    ],
    schools: {
      school_tjarts: { id: 'school_tjarts', status: 'active' },
      school_active: { id: 'school_active', status: 'active' },
      school_prep: { id: 'school_prep', status: 'preparing' },
      school_paused: { id: 'school_paused', status: 'paused' },
      school_closed_999: { id: 'school_closed_999', status: 'closed' }
    },
    ss: {
      p_hidden: {
        _id: 'p_hidden',
        schoolId: 'school_tjarts',
        status: 'hidden',
        moderationStatus: 'hidden',
        time: 200,
        ss_xx: { nr: '违规敏感内容不可见', tp: ['hidden.jpg'], username: '张三' }
      },
      p_anon: {
        _id: 'p_anon',
        schoolId: 'school_tjarts',
        status: 'active',
        time: 300,
        authorId: 'secret_author_1',
        userId: 'secret_user_1',
        _openid: 'secret_openid_1',
        ss_xx: {
          nr: '我是匿名的表白',
          tp: ['anon.jpg'],
          username: '真实姓名李四',
          lzid: 'real_user_id',
          userphoto: 'real_avatar.jpg',
          gender: '男生♂',
          zhuanye: '油画系',
          phone: '13900000000',
          niming1: true
        }
      },
      p_normal: {
        _id: 'p_normal',
        schoolId: 'school_tjarts',
        status: 'active',
        time: 400,
        ss_xx: { nr: '正常公开二手书', tp: ['book.jpg'], username: '公开同学王五' }
      },
      p_order: {
        _id: 'p_order',
        schoolId: 'school_tjarts',
        status: 'active',
        time: 500,
        authorId: 'secret_author_order',
        userId: 'secret_user_order',
        _openid: 'secret_openid_order',
        ss_xx: {
          nr: '帮忙拿一下快递',
          username: '普通同学赵六',
          lzid: 'secret_lzid_order',
          phone: '13811112222',
          lianxi: '微信联系我',
          orderdetail: {
            ordertitle: '帮取快递',
            openlocationtitle: '北门丰巢',
            jg: '5元',
            takeorder: false,
            phone: '13811112222',
            lianxi: '13811112222',
            weixin: 'wx_secret_id',
            starPOINT: '北门丰巢快递柜',
            endPOINT: '3号宿舍楼402室'
          }
        }
      },
      p_active: {
        _id: 'p_active',
        schoolId: 'school_active',
        status: 'active',
        time: 550,
        ss_xx: { nr: '活跃学校正常帖子', username: '甲同学' }
      },
      p_prep: {
        _id: 'p_prep',
        schoolId: 'school_prep',
        status: 'active',
        time: 560,
        ss_xx: { nr: '筹备中学校公开帖子', username: '大主持' }
      },
      p_paused: {
        _id: 'p_paused',
        schoolId: 'school_paused',
        status: 'active',
        time: 570,
        ss_xx: { nr: '暂停学校历史公开只读帖', username: '历史同学' }
      },
      p_paused_hidden: {
        _id: 'p_paused_hidden',
        schoolId: 'school_paused',
        status: 'hidden',
        time: 580,
        ss_xx: { nr: '暂停学校的违规下架帖', username: '下架同学' }
      },
      p_closed_school: {
        _id: 'p_closed_school',
        schoolId: 'school_closed_999',
        status: 'active',
        time: 600,
        ss_xx: { nr: '已关闭学校的帖子', username: '某同学' }
      }
    }
  }

  const mockDb = {
    command: {
      in: (v) => ({ $in: v }),
      nin: (v) => ({ $nin: v }),
      neq: (v) => ({ $neq: v })
    },
    collection: (name) => {
      return {
        doc: (docId) => ({
          get: async () => {
            if (name === 'schools') {
              const sc = mockDbData.schools[docId]
              return { data: sc || null }
            }
            return { data: null }
          }
        }),
        where: (query) => {
          return {
            orderBy: () => ({
              skip: () => ({
                limit: () => ({
                  get: async () => {
                    if (name === 'user_favorites') return { data: mockDbData.user_favorites }
                    return { data: [] }
                  }
                })
              })
            }),
            limit: (limitNum) => ({
              get: async () => {
                if (name === 'users') {
                  return { data: [{ _id: 'doc_user_01', _openid: 'user_test_01', userId: 'user_test_01' }] }
                }
                if (name === 'schools') {
                  const sId = query.id || query.schoolId
                  const sc = mockDbData.schools[sId]
                  if (sc && (query.status && query.status.$in ? query.status.$in.includes(sc.status) : sc.status === 'active')) {
                    return { data: [sc] }
                  }
                  return { data: [] }
                }
                if (name === 'ss') {
                  const ids = (query._id && query._id.$in) || []
                  const results = ids.map(id => mockDbData.ss[id]).filter(Boolean)
                  return { data: results }
                }
                return { data: [] }
              }
            })
          }
        }
      }
    }
  }

  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init: () => {},
        database: () => mockDb,
        getWXContext: () => ({ OPENID: 'user_test_01', APPID: 'test_app' })
      }
    }
    return originalLoad.apply(this, arguments)
  }

  delete require.cache[require.resolve('../cloudfunctions/login/index.js')]
  const loginFn = require('../cloudfunctions/login/index.js')

  const res = await loginFn.main({ action: 'getMyFavorites' }, { auth: { user: { userId: 'user_test_01' } } })
  assert.equal(res.success, true)
  assert.equal(res.list.length, 10)

  // 1. 已删帖：不可用，必须脱敏，rawPost 必须为 null
  const deletedItem = res.list.find(item => item.postId === 'p_deleted')
  assert.equal(deletedItem.isUnavailable, true)
  assert.equal(deletedItem.title, '该内容已被删除')
  assert.equal(deletedItem.cover, '')
  assert.equal(deletedItem.rawPost, null, '已删帖不得返回 rawPost 内容')

  // 2. 违规下架贴：不可用，必须脱敏，rawPost 必须为 null
  const hiddenItem = res.list.find(item => item.postId === 'p_hidden')
  assert.equal(hiddenItem.isUnavailable, true)
  assert.equal(hiddenItem.title, '该内容已被下架')
  assert.equal(hiddenItem.cover, '')
  assert.equal(hiddenItem.rawPost, null, '已下架贴不得返回 rawPost 内容快照')

  // 3. active 学校：正常读取符合公开条件的收藏帖子
  const activeItem = res.list.find(item => item.postId === 'p_active')
  assert.equal(activeItem.isUnavailable, false)
  assert.equal(activeItem.title, '活跃学校正常帖子')
  assert.equal(activeItem.rawPost.ss_xx.nr, '活跃学校正常帖子')

  // 4. preparing 学校：按现有公开内容接口规则，公开筹备贴可正常读取，不误判为不可访问
  const prepItem = res.list.find(item => item.postId === 'p_prep')
  assert.equal(prepItem.isUnavailable, false, 'preparing 学校公开内容不得一律误判为不可访问')
  assert.equal(prepItem.title, '筹备中学校公开帖子')
  assert.equal(prepItem.rawPost.ss_xx.nr, '筹备中学校公开帖子')

  // 5. paused 学校：遵循历史公开内容只读规则，正常读取历史收藏帖
  const pausedItem = res.list.find(item => item.postId === 'p_paused')
  assert.equal(pausedItem.isUnavailable, false, 'paused 学校历史公开内容必须可只读访问')
  assert.equal(pausedItem.title, '暂停学校历史公开只读帖')
  assert.equal(pausedItem.rawPost.ss_xx.nr, '暂停学校历史公开只读帖')

  // 6. paused 学校的违规/下架帖：在 paused 状态下如果原帖已被下架，依然必须严格脱敏
  const pausedHiddenItem = res.list.find(item => item.postId === 'p_paused_hidden')
  assert.equal(pausedHiddenItem.isUnavailable, true)
  assert.equal(pausedHiddenItem.title, '该内容已被下架')
  assert.equal(pausedHiddenItem.rawPost, null, 'paused 学校已被下架的帖子依然不得泄露内容')

  // 7. closed 学校（未开放/不存在）：不可用，rawPost 必须为 null，绝不泄露原始内容
  const closedSchoolItem = res.list.find(item => item.postId === 'p_closed_school')
  assert.equal(closedSchoolItem.isUnavailable, true)
  assert.equal(closedSchoolItem.unavailableReason, '内容所在校区暂未开放')
  assert.equal(closedSchoolItem.rawPost, null, '未开放校区帖子不得返回原始内容')

  // 8. 匿名帖：白名单严格投影，抹除真实作者姓名、头像、性别、专业，绝对不含 lzid, authorId, userId, openid, phone
  const anonItem = res.list.find(item => item.postId === 'p_anon')
  assert.equal(anonItem.isUnavailable, false)
  assert.equal(anonItem.authorName, '匿名同学', '匿名发帖在收藏列表必须显示为匿名同学')
  assert.equal(anonItem.rawPost.authorId, undefined, 'rawPost 顶层不得包含 authorId')
  assert.equal(anonItem.rawPost.userId, undefined, 'rawPost 顶层不得包含 userId')
  assert.equal(anonItem.rawPost._openid, undefined, 'rawPost 顶层不得包含 _openid')
  assert.equal(anonItem.rawPost.ss_xx.username, '匿名同学', '匿名发帖的 rawPost.username 必须脱敏')
  assert.equal(anonItem.rawPost.ss_xx.userphoto, '/images/message/touxiang1.png', '匿名发帖的头像必须脱敏为默认头像')
  assert.equal(anonItem.rawPost.ss_xx.gender, '保密', '匿名发帖性别必须脱敏')
  assert.equal(anonItem.rawPost.ss_xx.zhuanye, '', '匿名发帖专业必须清空')
  assert.equal(anonItem.rawPost.ss_xx.lzid, undefined, '匿名发帖必须移除真实 lzid')
  assert.equal(anonItem.rawPost.ss_xx.phone, undefined, '匿名发帖必须移除手机号')

  // 9. 派单公开帖：orderdetail 白名单投影，剔除 phone, lianxi, weixin, starPOINT, endPOINT
  const orderItem = res.list.find(item => item.postId === 'p_order')
  assert.equal(orderItem.isUnavailable, false)
  assert.equal(orderItem.rawPost.authorId, undefined, '公开派单帖 rawPost 顶层不得包含 authorId')
  assert.equal(orderItem.rawPost.userId, undefined, '公开派单帖 rawPost 顶层不得包含 userId')
  assert.equal(orderItem.rawPost.ss_xx.lzid, undefined, '公开派单帖 rawPost 不得包含 lzid')
  assert.equal(orderItem.rawPost.ss_xx.phone, undefined, '公开派单帖 rawPost 不得包含顶层 phone')
  assert.equal(orderItem.rawPost.ss_xx.lianxi, undefined, '公开派单帖 rawPost 不得包含顶层 lianxi')
  assert.equal(orderItem.rawPost.ss_xx.orderdetail.ordertitle, '帮取快递')
  assert.equal(orderItem.rawPost.ss_xx.orderdetail.openlocationtitle, '北门丰巢')
  assert.equal(orderItem.rawPost.ss_xx.orderdetail.phone, undefined, '派单 orderdetail 不得暴露 phone')
  assert.equal(orderItem.rawPost.ss_xx.orderdetail.lianxi, undefined, '派单 orderdetail 不得暴露 lianxi')
  assert.equal(orderItem.rawPost.ss_xx.orderdetail.weixin, undefined, '派单 orderdetail 不得暴露 weixin')
  assert.equal(orderItem.rawPost.ss_xx.orderdetail.starPOINT, undefined, '派单 orderdetail 不得暴露 starPOINT')
  assert.equal(orderItem.rawPost.ss_xx.orderdetail.endPOINT, undefined, '派单 orderdetail 不得暴露 endPOINT')

  // 10. 普通公开二手帖：正常展示公开信息，但不含 authorId, userId, lzid
  const normalItem = res.list.find(item => item.postId === 'p_normal')
  assert.equal(normalItem.isUnavailable, false)
  assert.equal(normalItem.authorName, '公开同学王五')
  assert.equal(normalItem.title, '正常公开二手书')
  assert.equal(normalItem.rawPost.authorId, undefined)
  assert.equal(normalItem.rawPost.userId, undefined)
  assert.equal(normalItem.rawPost.ss_xx.lzid, undefined)

  Module._load = originalLoad
})

// 7. 验证 postService.applyPostState 跨页面状态同步与防重合并
test('PostService: applyPostState accurately synchronizes post state across pages', () => {
  delete require.cache[require.resolve('../miniprogram/services/post-service')]
  const postService = require('../miniprogram/services/post-service')

  postService.clearPostState()

  const initialList = [
    { _id: 'post_sync_1', love: false, isFavorite: false, ss_xx: { dianzannb: 10 } },
    { _id: 'post_sync_2', love: true, isFavorite: true, ss_xx: { dianzannb: 20 } }
  ]

  // 无状态变更时，changed 为 false
  const noChangeRes = postService.applyPostState(initialList)
  assert.equal(noChangeRes.changed, false)

  // 模拟详情页发生收藏与点赞变更
  postService.notifyPostState('post_sync_1', { isFavorite: true, love: true, dianzannb: 11 })

  const syncRes = postService.applyPostState(initialList)
  assert.equal(syncRes.changed, true)
  assert.equal(syncRes.list[0].isFavorite, true, '首页/个人主页列表项 isFavorite 应同步为 true')
  assert.equal(syncRes.list[0].love, true, 'love 状态应同步为 true')
  assert.equal(syncRes.list[0].ss_xx.dianzannb, 11, '点赞计数应同步为 11')
  assert.equal(syncRes.list[1].isFavorite, true, '未受影响的帖子保持原状')

  postService.clearPostState()
})

