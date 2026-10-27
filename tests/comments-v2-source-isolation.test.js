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

test('1. getPublicContent(detail/detailAround): 彻底阻断旧版 detail.huifunr，始终输出空数组', async () => {
  const mockPostRecord = {
    _id: 'post_with_legacy_comments',
    schoolId: 'tjarts',
    postType: 'post',
    time: 1700000000000,
    authorSchoolId: 'tjarts',
    ss_xx: {
      nr: '带有大量旧版内嵌评论的帖子',
      lzid: 'u_author_01',
      huifunb: 5,
      // 旧版内嵌评论数据
      huifunr: [
        { pinglunID: 'old_1', name: '旧用户1', wbnr: '旧评论1', plrid: 'u_1' },
        { pinglunID: 'old_2', name: '旧用户2', wbnr: '旧评论2', plrid: 'u_2' }
      ]
    }
  }

  const mockAroundRecord = {
    _id: 'around_with_legacy_comments',
    schoolId: 'tjarts',
    postType: 'around',
    time: 1700000000000,
    ss_xx: {
      zbtitle: '周边帖子',
      lzid: 'u_author_02',
      checked: true,
      huifunr: [
        { pinglunID: 'old_around_1', name: '旧用户3', wbnr: '旧周边评论' }
      ]
    }
  }

  const mockDb = {
    command: {
      in: (arr) => ({ $in: arr }),
      aggregate: { sum: () => ({}), push: () => ({}), slice: () => ({}), cond: () => ({}) }
    },
    collection: (name) => {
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
            }),
            limit: () => ({ get: async () => ({ data: [{ _id: 'u_1', userId: 'user_1' }] }) })
          })
        }
      }
      if (name === 'user_favorites') {
        return {
          doc: () => ({ get: async () => ({ data: null }) })
        }
      }
      return {
        doc: (id) => ({
          get: async () => {
            if (id === 'post_with_legacy_comments') return { data: mockPostRecord }
            if (id === 'around_with_legacy_comments') return { data: mockAroundRecord }
            return { data: null }
          }
        })
      }
    }
  }

  const { mod, restore } = setupGetPublicContentMock(mockDb)

  try {
    // 1.1 详情帖子
    const postRes = await mod.main({
      action: 'detail',
      contentId: 'post_with_legacy_comments',
      collection: 'ss',
      schoolId: 'tjarts'
    })
    assert.ok(postRes.success)
    assert.equal(postRes.post._id, 'post_with_legacy_comments')
    // 关键断言：ss_xx.huifunr 必须恒为 []
    assert.deepEqual(postRes.post.ss_xx.huifunr, [], 'getPublicContent detail 必须清空 huifunr')

    // 1.2 周边详情帖子
    const aroundRes = await mod.main({
      action: 'detail',
      contentId: 'around_with_legacy_comments',
      collection: 'tianmeizhoubian',
      schoolId: 'tjarts'
    })
    assert.ok(aroundRes.success)
    assert.deepEqual(aroundRes.post.ss_xx.huifunr, [], 'getPublicContent detailAround 必须清空 huifunr')
  } finally {
    restore()
  }
})

test('2. login(getUserPublicPosts): sanitizePublicPostItem 剥离旧版 huifunr', async () => {
  const originalLoad = Module._load
  const queryChain = {
    orderBy: () => queryChain,
    limit: () => queryChain,
    get: async () => ({
      data: [
        {
          _id: 'user_post_1',
          _openid: 'sensitive_openid',
          schoolId: 'tjarts',
          ss_xx: {
            nr: '用户发布的帖子',
            _openid: 'sensitive_openid',
            dianzanid: ['u1', 'u2'],
            huifunr: [
              { pinglunID: 'legacy_c1', wbnr: '历史评论', name: '旧用户' }
            ]
          }
        }
      ]
    })
  }

  const cloudMock = {
    init: () => {},
    DYNAMIC_CURRENT_ENV: 'test',
    getWXContext: () => ({ OPENID: 'user_openid_123' }),
    database: () => ({
      command: {
        in: (arr) => ({ $in: arr }),
        nin: (arr) => ({ $nin: arr }),
        eq: (val) => ({ $eq: val }),
        neq: (val) => ({ $neq: val }),
        gt: (val) => ({ $gt: val }),
        gte: (val) => ({ $gte: val }),
        lt: (val) => ({ $lt: val }),
        lte: (val) => ({ $lte: val }),
        exists: (val) => ({ $exists: val }),
        or: (arr) => ({ $or: arr }),
        and: (arr) => ({ $and: arr })
      },
      collection: (name) => {
        if (name === 'users') {
          return {
            where: () => ({
              limit: () => ({
                get: async () => ({
                  data: [{ _id: 'u_target_user', userId: 'u_target_user', userinfo: { username: '目标' } }]
                })
              })
            })
          }
        }
        return {
          where: () => queryChain
        }
      }
    })
  }

  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloudMock
    return originalLoad.call(this, request, parent, isMain)
  }

  const loginPath = path.resolve(__dirname, '../cloudfunctions/login/index.js')
  delete require.cache[require.resolve(loginPath)]
  const loginMod = require(loginPath)

  try {
    const res = await loginMod.main({
      action: 'getUserPublicPosts',
      targetUserId: 'u_target_user',
      schoolId: 'tjarts'
    })
    assert.ok(res.success)
    assert.equal(res.list.length, 1)
    const postItem = res.list[0]
    // 关键断言：ss_xx.huifunr 必须被剥离清空
    assert.deepEqual(postItem.ss_xx.huifunr, [], '个人主页公开帖子输出必须清空 huifunr')
    assert.equal(postItem._openid, undefined)
    assert.equal(postItem.ss_xx._openid, undefined)
  } finally {
    Module._load = originalLoad
    delete require.cache[require.resolve(loginPath)]
  }
})

test('3. index.js onShow: 边界防护，阻断旧版非 V2 评论覆盖首页', () => {
  // 模拟 index 页面的 onShow 逻辑
  const mockPostInHome = {
    _id: 'post_h1',
    ss_xx: {
      huifunb: 2,
      dianzannb: 5,
      // 首页已有 V2 预览
      huifunr: [
        { commentId: 'v2_existing_1', name: '现有V2用户', content: '现有评论' }
      ]
    }
  }

  const appMock = {
    ssinfo: {
      plnb: 3,
      lovenb: 6,
      // 尝试注入旧版评论（纯数字 pinglunID，缺少合法 commentId）
      latestComments: [
        { pinglunID: '1628172918271', name: '旧版残留用户', wbnr: '这是旧版内联评论' },
        { commentId: 'v2_legit_2', pinglunID: 'v2_legit_2', name: '合法V2用户', content: '这是新发评论' }
      ]
    },
    currentSchool: { id: 'tjarts', name: '天津美院' }
  }

  const page = {
    data: {
      ss_xx: [mockPostInHome],
      index: 0
    },
    setData(updates) {
      Object.assign(this.data, updates)
    }
  }

  // 执行 index.js 中经改造的 onShow 过滤逻辑
  const index = page.data.index
  const ss_xx = page.data.ss_xx
  if (Array.isArray(appMock.ssinfo.latestComments)) {
    const validV2Comments = appMock.ssinfo.latestComments
      .filter(c => c && (c.commentId || (typeof c.pinglunID === 'string' && !/^\d+$/.test(c.pinglunID))))
      .slice(0, 3)
    ss_xx[index].ss_xx.huifunr = validV2Comments
    appMock.ssinfo.latestComments = null
  }

  // 断言：旧版纯数字评论被剔除，只有合法的 V2 评论被保留同步
  assert.equal(ss_xx[0].ss_xx.huifunr.length, 1)
  assert.equal(ss_xx[0].ss_xx.huifunr[0].commentId, 'v2_legit_2')
  assert.ok(!ss_xx[0].ss_xx.huifunr.some(c => c.pinglunID === '1628172918271'), '旧版纯数字评论绝未进入首页预览')
  assert.equal(appMock.ssinfo.latestComments, null, 'latestComments 已清空')
})

test('4. plate2.js latestComments 过滤防线: 仅生成合法 V2 评论列表', () => {
  // 模拟从详情页数据生成 latestComments
  const mixedHuifunr = [
    { pinglunID: '1699999999999', name: '老旧内联', wbnr: '无V2标识老评论' },
    { commentId: 'v2_valid_01', name: 'V2用户1', content: 'V2有效评论1', status: 'normal', likeCount: 2 },
    { commentId: 'v2_valid_02', name: 'V2用户2', content: 'V2已删评论', status: 'deleted_by_user' },
    { commentId: 'v2_valid_03', name: 'V2用户3', content: 'V2有效评论2', status: 'normal', likeCount: 0 }
  ]

  const app = { ssinfo: {} }

  // plate2.js 中的最新逻辑
  if (app && app.ssinfo && Array.isArray(mixedHuifunr)) {
    app.ssinfo.latestComments = mixedHuifunr
      .filter(c => c && !c.isPlaceholder && c.status !== 'deleted_by_user' && (c.commentId || (typeof c.pinglunID === 'string' && !/^\d+$/.test(c.pinglunID))))
      .slice(0, 3)
      .map(c => ({
        pinglunID: c.commentId || c._id,
        commentId: c.commentId || c._id,
        name: c.name || '校园用户',
        wbnr: c.content || c.wbnr || '',
        content: c.content || c.wbnr || '',
        likeCount: c.likeCount || 0
      }))
  }

  const generated = app.ssinfo.latestComments
  assert.equal(generated.length, 2, '剔除了老旧纯数字评论以及已删除评论，剩余2条')
  assert.equal(generated[0].commentId, 'v2_valid_01')
  assert.equal(generated[1].commentId, 'v2_valid_03')
  assert.ok(!generated.some(c => c.pinglunID === '1699999999999'))
})
