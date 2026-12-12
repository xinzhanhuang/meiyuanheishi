const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('module')

// 全局 wx 环境 mock
global.wx = global.wx || {}
global.wx.cloud = global.wx.cloud || {
  database: () => ({
    collection: () => ({
      where: () => ({
        get: async () => ({ data: [] })
      })
    })
  })
}
global.getApp = global.getApp || (() => ({
  userInfo: null,
  getCurrentSchoolId: () => 'school_meiyuan',
  ssinfo: {}
}))

// ==========================================
// 1. 验证 safeDecode 容错与 URL 中文解码
// ==========================================
test('UserHome: safeDecode handles multi-encoded Chinese characters and malformed URI sequences', () => {
  let userHomeDef = null
  const originalPage = global.Page
  global.Page = (cfg) => { userHomeDef = cfg }

  delete require.cache[require.resolve('../miniprogram/pages/user-home/user-home.js')]
  require('../miniprogram/pages/user-home/user-home.js')
  global.Page = originalPage

  let navTitle = ''
  global.wx.setNavigationBarTitle = ({ title }) => { navTitle = title }

  // 单层编码：“萌猫咪”
  const encodedOnce = encodeURIComponent('萌猫咪')
  // 双层编码
  const encodedTwice = encodeURIComponent(encodedOnce)
  // 非法百分号编码
  const malformed = '%E8%ZZ%90'

  const instance = {
    data: {
      userId: '',
      maskId: '',
      profile: null,
      posts: [],
      pageSize: 20
    },
    setData(updates) {
      Object.assign(this.data, updates)
    },
    loadProfileAndPosts() {}
  }

  // 1. 验证双层编码与单层编码在 onLoad 中均可正确解码
  userHomeDef.onLoad.call(instance, {
    maskId: 'mask_cat_01',
    maskName: encodedTwice,
    maskAvatar: encodeURIComponent('https://example.com/cat.png'),
    schoolId: 'school_meiyuan'
  })

  assert.equal(instance.data.maskId, 'mask_cat_01')
  assert.equal(instance.data.options.maskName, '萌猫咪', 'Nested percent-encoded name must be decoded to Chinese')
  assert.equal(instance.data.options.maskAvatar, 'https://example.com/cat.png')

  // 2. 验证非法编码安全降级不崩溃
  const instanceMalformed = {
    data: {},
    setData(updates) { Object.assign(this.data, updates) },
    loadProfileAndPosts() {}
  }
  assert.doesNotThrow(() => {
    userHomeDef.onLoad.call(instanceMalformed, {
      maskId: 'mask_02',
      maskName: malformed
    })
  })
  assert.equal(instanceMalformed.data.options.maskName, malformed)
})

// ==========================================
// 2. 验证 plate2 checkuser 跳转安全性与马甲隔离
// ==========================================
test('Plate2 Management: checkuser ensures mask isolation and prevents leaking real userId', () => {
  const managementMethods = require('../miniprogram/utils/plate2-management.js')

  let navigatedUrl = ''
  let toastMsg = ''
  let actionSheetShown = false

  global.wx.navigateTo = ({ url }) => { navigatedUrl = url }
  global.wx.showToast = ({ title }) => { toastMsg = title }
  global.wx.showActionSheet = () => { actionSheetShown = true }

  const instance = {
    data: {
      isAdmin: true // 模拟管理员身份
    },
    ...managementMethods
  }

  // 场景 A: 点击马甲用户头像/昵称
  // 即使当前用户是管理员，也绝不查出真实 userId，直接跳转马甲主页，且 URL 必须带 maskId
  navigatedUrl = ''
  actionSheetShown = false
  instance.checkuser({
    currentTarget: {
      dataset: {
        ismask: true,
        id: 'mask_identity_99',
        maskid: 'mask_identity_99',
        name: '夜行猫咪',
        photo: 'https://example.com/mask.png'
      }
    }
  })

  assert.equal(actionSheetShown, false, 'Admin must NOT see manage options for mask identity')
  assert.ok(navigatedUrl.includes('/pages/user-home/user-home'), 'Must navigate to user-home')
  assert.ok(navigatedUrl.includes('maskId=' + encodeURIComponent('mask_identity_99')), 'Must contain maskId')
  assert.ok(navigatedUrl.includes('maskName=' + encodeURIComponent('夜行猫咪')), 'Must contain encoded maskName')
  assert.ok(!navigatedUrl.includes('userId='), 'MUST NOT leak or contain userId for mask')

  // 场景 B: 匿名用户点击拦截
  toastMsg = ''
  navigatedUrl = ''
  instance.checkuser({
    currentTarget: {
      dataset: {
        niming: true,
        id: 'user_real_888'
      }
    }
  })
  assert.equal(toastMsg, '匿名同学未公开主页')
  assert.equal(navigatedUrl, '', 'Anonymous click must not navigate')

  // 场景 C: 普通实名用户点击（纯粹直接跳转个人主页，不弹 ActionSheet）
  navigatedUrl = ''
  actionSheetShown = false
  instance.checkuser({
    currentTarget: {
      dataset: {
        ismask: false,
        id: 'user_real_888',
        name: '张三'
      }
    }
  })
  assert.equal(navigatedUrl, '/pages/user-home/user-home?userId=user_real_888', 'Real user click directly navigates to user-home')
  assert.equal(actionSheetShown, false, 'Avatar click must not pop ActionSheet')
})

// ==========================================
// 3. 验证服务端 login 云函数 getUserPublicPosts 强隔离马甲
// ==========================================
test('CloudFunction login: getUserPublicPosts strictly isolates mask posts from main user posts', async () => {
  const originalLoad = Module._load

  // 构造模拟数据库内容
  const mockPosts = [
    {
      _id: 'post_mask_1',
      authorId: 'user_real_100', // 真实作者
      userId: 'user_real_100',
      identityId: 'mask_cat_01', // 马甲身份
      maskId: 'mask_cat_01',
      isMask: true,
      status: 'active',
      moderationStatus: 'approved',
      time: 2000,
      ss_xx: {
        nr: '这是一条马甲发表的帖子',
        isMask: true,
        maskId: 'mask_cat_01',
        lzid: 'user_real_100'
      },
      _openid: 'secret_openid_100'
    },
    {
      _id: 'post_main_1',
      authorId: 'user_real_100', // 真实作者主账号发表的普通帖子
      userId: 'user_real_100',
      identityId: 'user_real_100',
      isMask: false,
      status: 'active',
      moderationStatus: 'approved',
      time: 1000,
      ss_xx: {
        nr: '这是一条主账号实名帖子',
        isMask: false,
        lzid: 'user_real_100'
      },
      _openid: 'secret_openid_100'
    }
  ]

  const mockDb = {
    command: {
      nin: (arr) => ({ $nin: arr }),
      neq: (v) => ({ $ne: v }),
      in: (arr) => ({ $in: arr }),
      or: (arr) => ({ $or: arr }),
      and: (arr) => ({ $and: arr })
    },
    collection: (name) => ({
      where: (query) => ({
        limit: () => ({
          get: async () => {
            if (name === 'users') {
              return { data: [{ userId: 'test_user', _openid: 'test_openid' }] }
            }
            return { data: [] }
          }
        }),
        orderBy: () => ({
          skip: (skip) => ({
            limit: (limit) => ({
              get: async () => {
                if (name !== 'ss') return { data: [] }
                // 模拟 MongoDB 查询匹配
                const matched = mockPosts.filter(p => {
                  // 1. 如果带有 isMask 必须为 true 的条件 (maskQuery)
                  const requiresMask = JSON.stringify(query).includes('"isMask":true')
                  if (requiresMask && !p.isMask) return false

                  // 2. 如果包含 maskId 匹配
                  const queryStr = JSON.stringify(query)
                  if (queryStr.includes('mask_cat_01')) {
                    if (p.maskId !== 'mask_cat_01' && p.identityId !== 'mask_cat_01') return false
                  }
                  return true
                })
                return { data: matched.slice(skip, skip + limit) }
              }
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
        getWXContext: () => ({ OPENID: 'test_openid' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const loginFile = require.resolve('../cloudfunctions/login/index.js')
  delete require.cache[loginFile]
  const loginFn = require(loginFile)
  Module._load = originalLoad

  // 查询马甲 mask_cat_01 的帖子列表
  const res = await loginFn.main({
    action: 'getUserPublicPosts',
    maskId: 'mask_cat_01',
    skip: 0,
    limit: 10
  })

  assert.equal(res.success, true)
  assert.equal(res.list.length, 1, 'Only the mask post must be returned')
  const returnedPost = res.list[0]
  assert.equal(returnedPost._id, 'post_mask_1')

  // 验证敏感信息彻底脱敏与剔除：绝不暴露真实主账号 userId 与 openid
  assert.equal(returnedPost.authorId, 'mask_cat_01', 'authorId must be replaced with maskId')
  assert.equal(returnedPost.userId, 'mask_cat_01', 'userId must be replaced with maskId')
  assert.equal(returnedPost.ss_xx.lzid, 'mask_cat_01', 'ss_xx.lzid must be replaced with maskId')
  assert.equal(returnedPost._openid, undefined, '_openid MUST be deleted')
})

// ==========================================
// 4. 验证从马甲主页返回 plate2 详情页不闪烁「这条动态消失了」
// ==========================================
test('Plate2 Data: jiazai preserves existing post and prevents empty-state flashing when returning to detail page', async () => {
  const dataMethods = require('../miniprogram/utils/plate2-data.js')

  let currentSetData = {}
  let toastMsg = ''
  global.wx.showToast = ({ title }) => { toastMsg = title }
  global.wx.cloud = Object.assign({}, global.wx.cloud, {
    callFunction: async () => ({ result: { success: true, list: [], hasMore: false } })
  })

  // 1. 模拟用户已在详情页，页面已有有效数据
  const mockPostData = {
    _id: 'post_100',
    schoolId: 'school_meiyuan',
    ss_xx: {
      nr: '详情页正常帖子内容',
      jubao: [[], 0],
      huifunr: [],
      tp: []
    }
  }

  const instance = {
    data: {
      id: 'post_100',
      schoolId: 'school_meiyuan',
      ku: 'ss',
      ss_xx: mockPostData,
      loadingHidden: true
    },
    setData(updates, cb) {
      Object.assign(this.data, updates)
      currentSetData = Object.assign({}, updates)
      if (typeof cb === 'function') cb()
    },
    addlookhistory() {},
    pllove: async (comments) => comments,
    ...dataMethods
  }

  // 模拟 post-service.getPost
  const postService = require('../miniprogram/services/post-service.js')
  const originalGetPost = postService.getPost

  // 场景 A: 从其他页面（如马甲主页）navigateBack 触发 onShow -> jiazai('post_100')
  // 必须保证在网络请求发起时，ss_xx 不被设为 0，页面不闪烁“动态消失了”
  let resolvePostPromise = null
  postService.getPost = () => new Promise((resolve) => {
    resolvePostPromise = resolve
  })

  instance.jiazai('post_100')

  // 请求在途中：检查当前 data 中的 ss_xx 是否被置为 0
  assert.notEqual(instance.data.ss_xx, 0, 'In-flight jiazai MUST NOT reset existing ss_xx to 0')
  assert.equal(instance.data.ss_xx._id, 'post_100', 'Existing post data must be kept during reload')
  assert.equal(currentSetData.ss_xx, undefined, 'setData must NOT include ss_xx: 0 before request completes')

  // 网络请求完成返回最新数据
  resolvePostPromise(mockPostData)
  await Promise.resolve()
  await Promise.resolve()

  assert.equal(instance.data.loadingHidden, true)
  assert.equal(instance.data.ss_xx._id, 'post_100')

  // 场景 B: 已有数据时若遭遇普通网络失败，保留现有内容并提示重试，绝不置为 0
  postService.getPost = () => Promise.reject(new Error('NETWORK_TIMEOUT'))
  toastMsg = ''

  instance.jiazai('post_100')
  await Promise.resolve()
  await Promise.resolve()

  assert.notEqual(instance.data.ss_xx, 0, 'Network error must NOT clear existing post to 0')
  assert.equal(toastMsg, '加载失败，请稍后重试')

  // 场景 C: 帖子确实不存在或已删除（CONTENT_NOT_FOUND），此时才置为 0
  const notFoundErr = new Error('CONTENT_NOT_FOUND')
  notFoundErr.code = 'CONTENT_NOT_FOUND'
  postService.getPost = () => Promise.reject(notFoundErr)
  toastMsg = ''

  instance.jiazai('post_100')
  await Promise.resolve()
  await Promise.resolve()

  assert.equal(instance.data.ss_xx, 0, 'Definitive CONTENT_NOT_FOUND must set ss_xx to 0')
  assert.equal(toastMsg, '帖子已不存在')

  // 恢复 mock
  postService.getPost = originalGetPost
})

// ==========================================
// 5. 验证主账号、马甲 A、马甲 B 三种身份互不串帖，且缺失有效 maskId 不猜测归属
// ==========================================
test('CloudFunction login: 3 identities (main, maskA, maskB) never cross-contaminate and invalid maskId returns empty', async () => {
  const originalLoad = Module._load

  const mockDbPosts = [
    // 1. 主账号实名帖子
    {
      _id: 'post_main_real',
      authorId: 'user_main_999',
      userId: 'user_main_999',
      identityId: 'user_main_999',
      isMask: false,
      status: 'active',
      moderationStatus: 'approved',
      time: 3000,
      ss_xx: { nr: '主账号实名帖', isMask: false, lzid: 'user_main_999' }
    },
    // 2. 马甲 A 帖子
    {
      _id: 'post_mask_A',
      authorId: 'user_main_999',
      userId: 'user_main_999',
      identityId: 'mask_identity_AAA',
      maskId: 'mask_identity_AAA',
      isMask: true,
      status: 'active',
      moderationStatus: 'approved',
      time: 2000,
      ss_xx: { nr: '马甲A专属帖', isMask: true, maskId: 'mask_identity_AAA', lzid: 'user_main_999' }
    },
    // 3. 马甲 B 帖子
    {
      _id: 'post_mask_B',
      authorId: 'user_main_999',
      userId: 'user_main_999',
      identityId: 'mask_identity_BBB',
      maskId: 'mask_identity_BBB',
      isMask: true,
      status: 'active',
      moderationStatus: 'approved',
      time: 1000,
      ss_xx: { nr: '马甲B专属帖', isMask: true, maskId: 'mask_identity_BBB', lzid: 'user_main_999' }
    },
    // 4. 历史无身份标识的脏数据帖（isMask: true 但缺少具体 maskId）
    {
      _id: 'post_mask_orphan',
      authorId: 'user_main_999',
      userId: 'user_main_999',
      identityId: '',
      maskId: '',
      isMask: true,
      status: 'active',
      moderationStatus: 'approved',
      time: 500,
      ss_xx: { nr: '无明确归属的孤立马甲帖', isMask: true, lzid: 'user_main_999' }
    }
  ]

  const mockDb = {
    command: {
      nin: (arr) => ({ $nin: arr }),
      neq: (v) => ({ $ne: v }),
      in: (arr) => ({ $in: arr }),
      or: (arr) => ({ $or: arr }),
      and: (arr) => ({ $and: arr })
    },
    collection: (name) => ({
      where: (query) => ({
        limit: () => ({
          get: async () => {
            if (name === 'users') {
              return { data: [{ userId: 'user_main_999', _openid: 'openid_999' }] }
            }
            return { data: [] }
          }
        }),
        orderBy: () => ({
          skip: (skip) => ({
            limit: (limit) => ({
              get: async () => {
                if (name !== 'ss') return { data: [] }
                const queryStr = JSON.stringify(query)

                // 区分马甲查询与主账号查询
                const isMaskQuery = queryStr.includes('"isMask":true')
                const matched = mockDbPosts.filter(p => {
                  if (isMaskQuery) {
                    if (!p.isMask) return false
                    // 必须匹配指定 maskId
                    if (queryStr.includes('mask_identity_AAA')) {
                      return p.maskId === 'mask_identity_AAA' || p.identityId === 'mask_identity_AAA'
                    }
                    if (queryStr.includes('mask_identity_BBB')) {
                      return p.maskId === 'mask_identity_BBB' || p.identityId === 'mask_identity_BBB'
                    }
                    return false
                  } else {
                    // 主账号查询：排除任何 isMask: true
                    if (p.isMask) return false
                    return p.authorId === 'user_main_999' || p.userId === 'user_main_999'
                  }
                })
                return { data: matched.slice(skip, skip + limit) }
              }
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
        getWXContext: () => ({ OPENID: 'openid_999' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const loginFile = require.resolve('../cloudfunctions/login/index.js')
  delete require.cache[loginFile]
  const loginFn = require(loginFile)
  Module._load = originalLoad

  // 1. 查询马甲 A：仅能查到帖子 2，绝无帖子 1、3、4
  const resA = await loginFn.main({ action: 'getUserPublicPosts', maskId: 'mask_identity_AAA' })
  assert.equal(resA.success, true)
  assert.equal(resA.list.length, 1)
  assert.equal(resA.list[0]._id, 'post_mask_A')

  // 2. 查询马甲 B：仅能查到帖子 3，绝无帖子 1、2、4
  const resB = await loginFn.main({ action: 'getUserPublicPosts', maskId: 'mask_identity_BBB' })
  assert.equal(resB.success, true)
  assert.equal(resB.list.length, 1)
  assert.equal(resB.list[0]._id, 'post_mask_B')

  // 3. 查询主账号：仅能查到帖子 1，绝无帖子 2、3、4
  const resMain = await loginFn.main({ action: 'getUserPublicPosts', targetUserId: 'user_main_999' })
  assert.equal(resMain.success, true)
  assert.equal(resMain.list.length, 1)
  assert.equal(resMain.list[0]._id, 'post_main_real')

  // 4. 传入无效兜底 maskId: 'mask'：直接返回空列表，绝不猜测归入帖子 4
  const resOrphan = await loginFn.main({ action: 'getUserPublicPosts', maskId: 'mask' })
  assert.equal(resOrphan.success, true)
  assert.equal(resOrphan.list.length, 0, 'Fallback maskId must return empty list without guessing')
})

// ==========================================
// 6. 验证公开主页返回对象及嵌套对象彻底脱敏，绝不暴露敏感字段，且数据库原始记录未被修改
// ==========================================
test('CloudFunction login: returns fully sanitized copies and preserves raw DB records intact', async () => {
  const originalLoad = Module._load

  // 原始数据库记录，包含各类敏感信息
  const rawPostInDb = {
    _id: 'post_raw_sensitive_01',
    authorId: 'user_real_origin',
    userId: 'user_real_origin',
    identityId: 'mask_identity_SECRET',
    maskId: 'mask_identity_SECRET',
    isMask: true,
    status: 'active',
    moderationStatus: 'approved',
    _openid: 'user_secret_wx_openid',
    openid: 'user_secret_wx_openid_legacy',
    aiReview: { status: 'approved', requestId: 'req_internal_999' },
    ss_xx: {
      nr: '马甲敏感测试贴',
      lzid: 'user_real_origin',
      isMask: true,
      _openid: 'nested_secret_openid',
      openid: 'nested_secret_openid_legacy',
      dianzanid: ['liker_user_1', 'liker_user_2'],
      Mazhu: ['bookmarker_user_1'],
      jubao: [['reporter_user_1'], 0],
      phone: '13800000000',
      wechat: 'secret_wechat_account',
      orderdetail: {
        ordertitle: '派单标题',
        phone: '13811112222',
        takeorderphone: '13999998888',
        openlocationtitle: '校门口'
      }
    }
  }

  const mockDb = {
    command: {
      nin: (arr) => ({ $nin: arr }),
      neq: (v) => ({ $ne: v }),
      in: (arr) => ({ $in: arr }),
      or: (arr) => ({ $or: arr }),
      and: (arr) => ({ $and: arr })
    },
    collection: (name) => ({
      where: () => ({
        limit: () => ({
          get: async () => {
            if (name === 'users') {
              return { data: [{ userId: 'caller_user', _openid: 'caller_openid' }] }
            }
            return { data: [] }
          }
        }),
        orderBy: () => ({
          skip: () => ({
            limit: () => ({
              get: async () => ({ data: [rawPostInDb] })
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
        getWXContext: () => ({ OPENID: 'caller_openid' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const loginFile = require.resolve('../cloudfunctions/login/index.js')
  delete require.cache[loginFile]
  const loginFn = require(loginFile)
  Module._load = originalLoad

  const res = await loginFn.main({ action: 'getUserPublicPosts', maskId: 'mask_identity_SECRET' })
  assert.equal(res.success, true)
  assert.equal(res.list.length, 1)

  const sanitized = res.list[0]

  // 1. 验证顶层敏感字段已彻底剔除
  assert.equal(sanitized._openid, undefined, 'Top-level _openid must be deleted')
  assert.equal(sanitized.openid, undefined, 'Top-level openid must be deleted')
  assert.equal(sanitized.aiReview, undefined, 'aiReview internals must be deleted')

  // 2. 验证所有身份字段已重写为 maskId
  assert.equal(sanitized.authorId, 'mask_identity_SECRET')
  assert.equal(sanitized.userId, 'mask_identity_SECRET')
  assert.equal(sanitized.identityId, 'mask_identity_SECRET')
  assert.equal(sanitized.maskId, 'mask_identity_SECRET')

  // 3. 验证嵌套 ss_xx 中敏感字段彻底剔除
  const detail = sanitized.ss_xx
  assert.equal(detail.lzid, 'mask_identity_SECRET')
  assert.equal(detail.identityId, 'mask_identity_SECRET')
  assert.equal(detail.maskId, 'mask_identity_SECRET')
  assert.equal(detail._openid, undefined, 'Nested _openid must be deleted')
  assert.equal(detail.openid, undefined, 'Nested openid must be deleted')
  assert.equal(detail.dianzanid, undefined, 'dianzanid list must be deleted')
  assert.equal(detail.Mazhu, undefined, 'Mazhu list must be deleted')
  assert.equal(detail.jubao, undefined, 'jubao list must be deleted')
  assert.equal(detail.phone, undefined, 'phone must be deleted')
  assert.equal(detail.wechat, undefined, 'wechat must be deleted')

  // 4. 验证 orderdetail 敏感联系方式剔除
  assert.equal(detail.orderdetail.phone, undefined)
  assert.equal(detail.orderdetail.takeorderphone, undefined)
  assert.equal(detail.orderdetail.openlocationtitle, '校门口')

  // 5. 验证原始 DB 对象未被篡改（只读无副作用）
  assert.equal(rawPostInDb._openid, 'user_secret_wx_openid', 'Raw DB record must NOT be mutated')
  assert.equal(rawPostInDb.authorId, 'user_real_origin', 'Raw DB authorId must NOT be mutated')
  assert.equal(rawPostInDb.ss_xx._openid, 'nested_secret_openid')
  assert.equal(rawPostInDb.ss_xx.phone, '13800000000')
})
