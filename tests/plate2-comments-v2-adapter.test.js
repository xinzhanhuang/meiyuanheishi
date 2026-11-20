const test = require('node:test')
const assert = require('node:assert/strict')

// 基础 mock
global.getApp = () => ({
  userInfo: {
    _id: 'u_tester_01',
    userId: 'u_tester_01',
    msgnb: 0,
    userinfo: { login: true, username: '测试员', userphoto: '/images/avatar.png' }
  },
  getCurrentSchoolId: () => 'tjarts',
  ssinfo: {}
})

const toasts = []
const modals = []

global.wx = {
  cloud: {
    callFunction: async () => ({ result: { success: true } })
  },
  showToast: (opts) => { toasts.push(opts) },
  showModal: (opts) => { modals.push(opts) },
  getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
  getWindowInfo: () => ({ windowHeight: 800 }),
  onKeyboardHeightChange: () => {},
  getLaunchOptionsSync: () => ({ scene: 1001 })
}

const commentService = require('../miniprogram/services/comment-service.js')
const plate2Data = require('../miniprogram/utils/plate2-data.js')
const plate2Comments = require('../miniprogram/utils/plate2-comments.js')
const plate2Interactions = require('../miniprogram/utils/plate2-interactions.js')
const postService = require('../miniprogram/services/post-service.js')

function createMockPlate2Page(initialData = {}) {
  const setDataHistory = []
  const page = {
    ...plate2Data,
    ...plate2Comments,
    ...plate2Interactions,
    data: {
      ku: 'ss',
      schoolId: 'tjarts',
      id: 'post_p1',
      ss_xx: null,
      loadingHidden: false,
      previewMode: false,
      detailVerified: false,
      commentsLoading: true,
      commentsLoadError: false,
      commentHasMore: false,
      dianzan: -1,
      liuyan: false,
      showDialog: false,
      groups: [],
      selectedComment: null,
      ...initialData
    },
    setDataHistory,
    setData(updates, cb) {
      this.setDataHistory.push(Object.assign({}, updates))
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    },
    pllove: async (comments) => comments,
    addlookhistory: () => {},
    checkFullLogin: () => true,
    huifu(e) {
      var xx = e.currentTarget.dataset.xx
      var xx1 = e.currentTarget.dataset.xx1
      if (xx && (xx.isPlaceholder || xx.status === 'deleted_by_user')) return
      if (xx1 && (xx1.isPlaceholder || xx1.status === 'deleted_by_user')) return
      const isV2 = this.commentStorageVersion === 2
      let rootCommentId = ''
      let replyToCommentId = ''
      if (isV2) {
        if (xx1) {
          rootCommentId = xx.commentId || xx._id || ''
          replyToCommentId = xx1.commentId || xx1._id || rootCommentId
        } else if (xx) {
          rootCommentId = xx.commentId || xx._id || ''
          replyToCommentId = rootCommentId
        }
      }
      this.setData({ focus: true, xx: xx, huifub: isV2 ? { rootCommentId, replyToCommentId } : null })
    }
  }
  return page
}

test('1. ViewModel 适配：一级评论与二级回复映射、身份隔离及学校标签', async () => {
  const postContext = { schoolId: 'tjarts' }

  // 1.1 一级评论（外校、马甲、楼主）
  const rawComment1 = {
    _id: 'c_001',
    postId: 'post_p1',
    level: 1,
    content: '外校马甲评论',
    images: ['cloud://img1.jpg'],
    authorSnapshot: { nickname: '马甲小侠', avatar: '/avatar_mask.png', gender: '男生♂' },
    authorSchoolId: 'pku',
    authorSchoolLabel: '北京大学',
    authorSchoolVisible: true,
    isLouzhu: true,
    isMask: true,
    publicAuthorId: 'mask_999',
    authorUserId: 'u_real_secret_01', // 真实主号，严禁暴露
    likeCount: 15,
    pllove: true,
    replyCount: 5,
    createdAt: 1700000000000,
    previewReplies: [
      {
        _id: 'r_001',
        postId: 'post_p1',
        level: 2,
        rootCommentId: 'c_001',
        replyToCommentId: 'c_001',
        content: '第一条子回复',
        authorSnapshot: { nickname: '本校同学A', avatar: '/avatar_a.png', gender: '女生♀' },
        authorSchoolId: 'tjarts',
        isLouzhu: false,
        isMask: false,
        publicAuthorId: 'u_user_a',
        createdAt: 1700000001000
      }
    ]
  }

  const vm1 = commentService.adaptCommentToViewModel(rawComment1, postContext)

  assert.equal(vm1.commentId, 'c_001')
  assert.equal(vm1.pinglunID, 'c_001')
  assert.equal(vm1.wbnr, '外校马甲评论')
  assert.equal(vm1.content, '外校马甲评论')
  assert.equal(vm1.tp[0], 'cloud://img1.jpg')
  assert.equal(vm1.name, '马甲小侠')
  // 核心：身份隔离
  assert.equal(vm1.plrid, 'mask_999')
  assert.equal(vm1.identityId, 'mask_999')
  assert.equal(vm1.publicAuthorId, 'mask_999')
  assert.equal(vm1.authorUserId, undefined, '严禁泄露真实主号 authorUserId')
  assert.equal(vm1.isMask, true)
  // 学校标签：外校显示
  assert.equal(vm1.authorSchoolVisible, true)
  assert.equal(vm1.authorSchoolLabel, '北京大学')
  // 楼主标签
  assert.equal(vm1.isLouzhu, true)
  assert.equal(vm1.pldianzannb, 15)
  assert.equal(vm1.pllove, true)
  assert.equal(vm1.huifunb, 5)
  assert.equal(vm1.huifu.length, 1)

  // 1.2 二级回复标签规则：严格不显示学校标签
  const subReply = vm1.huifu[0]
  assert.equal(subReply.authorSchoolVisible, false, '规则四：二级回复严格不显示学校标签')
  assert.equal(subReply.authorSchoolLabel, '')
  assert.equal(subReply.name, '本校同学A')

  // 1.3 一级评论（本校用户）：不显示学校标签
  const rawComment2 = {
    _id: 'c_002',
    authorSnapshot: { nickname: '本校学霸' },
    authorSchoolId: 'tjarts',
    authorSchoolVisible: false,
    likeCount: 2,
    createdAt: 1700000010000
  }
  const vm2 = commentService.adaptCommentToViewModel(rawComment2, postContext)
  assert.equal(vm2.authorSchoolVisible, false, '规则四：本校评论不显示学校标签')
})

test('2. 删除占位脱敏：原文原图清空占位，保留作者头像与昵称以支持跳转主页，且禁止点赞与回复', async () => {
  const postContext = { schoolId: 'tjarts' }
  const deletedComment = {
    _id: 'c_del_01',
    postId: 'post_p1',
    status: 'deleted_by_user',
    content: '违规或者被删原文',
    images: ['cloud://private.jpg'],
    authorSnapshot: { nickname: '原作者真实昵称', avatar: '/secret.png' },
    authorSchoolId: 'pku',
    isLouzhu: true,
    likeCount: 50,
    replyCount: 3,
    previewReplies: [
      {
        _id: 'r_survive_01',
        content: '仍旧存活的子回复',
        authorSnapshot: { nickname: '讨论者B' },
        createdAt: 1700000020000
      }
    ]
  }

  const vmDel = commentService.adaptCommentToViewModel(deletedComment, postContext)

  assert.equal(vmDel.isPlaceholder, true)
  assert.ok(vmDel.wbnr === '* 该回复已被本人删除 *' || vmDel.wbnr === '* 该回复已被作者删除 *' || vmDel.wbnr === '该评论已删除')
  assert.ok(vmDel.content === '* 该回复已被本人删除 *' || vmDel.content === '* 该回复已被作者删除 *' || vmDel.content === '该评论已删除')
  assert.equal(vmDel.name, '原作者真实昵称', '对齐朵朵：已删除评论保留原作者昵称')
  assert.equal(vmDel.photo, '/secret.png', '对齐朵朵：已删除评论保留原作者头像')
  assert.deepEqual(vmDel.tp, [])
  assert.deepEqual(vmDel.images, [])
  assert.equal(vmDel.isLouzhu, false)
  assert.equal(vmDel.authorSchoolVisible, false)
  assert.equal(vmDel.pldianzannb, 0)
  assert.equal(vmDel.canLike, false)
  assert.equal(vmDel.canReply, false)
  assert.equal(vmDel.huifunb, 3)
  assert.equal(vmDel.huifu.length, 1)
})

test('3. 精选热评最多 3 条与时间流列表去重', async () => {
  const featured = [
    { _id: 'c_hot_1', content: '热评1', likeCount: 99 },
    { _id: 'c_hot_2', content: '热评2', likeCount: 88 },
    { _id: 'c_hot_3', content: '热评3', likeCount: 77 },
    { _id: 'c_hot_4', content: '超出3条应截断', likeCount: 66 }
  ]

  const regular = [
    { _id: 'c_reg_new', content: '最新评论', createdAt: 500 },
    { _id: 'c_hot_2', content: '热评2(出现在普通流中)', createdAt: 400 },
    { _id: 'c_reg_old', content: '更早评论', createdAt: 300 }
  ]

  const dedup = commentService.deduplicateComments(featured, regular)

  assert.equal(dedup.featured.length, 3, '精选热评最多 3 条')
  assert.equal(dedup.featured[0].isFeatured, true)
  assert.equal(dedup.regular.length, 2, '普通流中已剔除与热评重复的 c_hot_2')
  assert.equal(dedup.regular[0]._id, 'c_reg_new')
  assert.equal(dedup.regular[1]._id, 'c_reg_old')
  assert.equal(dedup.merged.length, 5, '合并后列表共 5 条，且热评在最前')
})

test('4. plate2-data 阶段一正文优先渲染与 V1/V2 帖子模式选择', async () => {
  // Mock postService.getPost
  const origGetPost = postService.getPost

  // 4.1 V1 历史帖子：统一升级为 Comments V2 模式，内嵌旧评论被阻断，仅展示 V2 评论
  postService.getPost = async () => ({
    _id: 'post_v1',
    commentStorageVersion: 1,
    ss_xx: {
      nr: 'V1 帖子内容',
      tp: ['cloud://post1.jpg'],
      huifunb: 1,
      huifunr: [
        {
          pinglunID: 'old_c1',
          wbnr: '旧版评论1',
          pldianzannb: 0,
          huifu: []
        }
      ]
    }
  })

  const origGetCommentsV1 = commentService.getComments
  commentService.getComments = async (params) => {
    assert.equal(params.postId, 'post_v1')
    return {
      success: true,
      list: [],
      hasMore: false
    }
  }

  const pageV1 = createMockPlate2Page({ id: 'post_v1' })
  await pageV1.jiazai('post_v1')

  assert.equal(pageV1.commentStorageVersion, 2, '黑市 2.0 统一使用 storageVersion 2')
  assert.equal(pageV1.data.commentStorageVersion, 2)
  // 阶段一验证：正文已渲染
  const firstSetData = pageV1.setDataHistory.find(u => u.ss_xx && u.ss_xx.ss_xx)
  assert.ok(firstSetData, '必须有阶段一渲染主帖的 setData')
  assert.equal(firstSetData.ss_xx.ss_xx.nr, 'V1 帖子内容')
  assert.equal(firstSetData.commentsLoading, true, '首屏正文呈现时评论处于 loading')

  // 等待阶段二完成
  await new Promise(r => setTimeout(r, 20))
  assert.equal(pageV1.data.commentsLoading, false)
  // 核心断言：旧版内嵌评论 old_c1 绝未进入渲染列表！
  assert.equal(pageV1.data.ss_xx.ss_xx.huifunr.length, 0, '旧版内嵌评论被阻断，仅展示 V2 评论')
  commentService.getComments = origGetCommentsV1

  // 4.2 V2 帖子 (commentStorageVersion: 2)
  postService.getPost = async () => ({
    _id: 'post_v2',
    commentStorageVersion: 2,
    ss_xx: {
      nr: 'V2 帖子内容',
      tp: ['cloud://post2.jpg'],
      huifunb: 2,
      huifunr: [{ pinglunID: 'invalid_shadow_old_comment' }] // 即使主帖残留 huifunr 也绝不可读
    }
  })

  // Mock commentService.getComments
  const origGetComments = commentService.getComments
  commentService.getComments = async (params) => {
    assert.equal(params.postId, 'post_v2')
    return {
      success: true,
      featuredComments: [],
      list: [
        {
          _id: 'v2_c_01',
          commentId: 'v2_c_01',
          content: 'V2 新鲜评论',
          likeCount: 5,
          createdAt: 1700000100000,
          previewReplies: []
        }
      ],
      hasMore: false,
      nextCursor: { lastCreatedAt: 1700000100000, lastCommentId: 'v2_c_01' }
    }
  }

  const pageV2 = createMockPlate2Page({ id: 'post_v2' })
  await pageV2.jiazai('post_v2')

  assert.equal(pageV2.commentStorageVersion, 2)
  assert.equal(pageV2.data.commentStorageVersion, 2)
  // 阶段一：正文秒开
  const v2FirstSetData = pageV2.setDataHistory.find(u => u.ss_xx && u.ss_xx.ss_xx)
  assert.ok(v2FirstSetData, 'V2 必须有阶段一渲染主帖的 setData')
  assert.equal(v2FirstSetData.ss_xx.ss_xx.nr, 'V2 帖子内容')
  assert.equal(v2FirstSetData.commentsLoading, true, 'V2 首屏正文呈现时评论处于 loading')

  // 等待阶段二异步拉取完成
  await new Promise(r => setTimeout(r, 20))
  assert.equal(pageV2.data.commentsLoading, false)
  assert.equal(pageV2.data.commentsLoadError, false)
  assert.equal(pageV2.data.ss_xx.ss_xx.huifunr.length, 1)
  assert.equal(pageV2.data.ss_xx.ss_xx.huifunr[0].wbnr, 'V2 新鲜评论')
  assert.notEqual(pageV2.data.ss_xx.ss_xx.huifunr[0].pinglunID, 'invalid_shadow_old_comment')

  // 恢复
  postService.getPost = origGetPost
  commentService.getComments = origGetComments
})

test('5. 严格禁止错误回退：V2 评论服务不可用或异常时，不得回退旧版 huifunr', async () => {
  const origGetPost = postService.getPost
  const origGetComments = commentService.getComments

  postService.getPost = async () => ({
    _id: 'post_v2_broken',
    commentStorageVersion: 2,
    ss_xx: {
      nr: 'V2 帖子正文正常',
      huifunb: 5,
      huifunr: [{ pinglunID: 'forbidden_fallback_c1', wbnr: '历史残留数据，绝不可回退' }]
    }
  })

  // 模拟 V2 服务抛错 / 接口关闭
  commentService.getComments = async () => {
    const err = new Error('V2 评论服务暂时不可用')
    err.code = 'FEATURE_DISABLED'
    throw err
  }

  const page = createMockPlate2Page({ id: 'post_v2_broken' })
  await page.jiazai('post_v2_broken')

  await new Promise(r => setTimeout(r, 20))

  // 核心校验：必须进入 commentsLoadError，且 huifunr 为空，不得展现 forbidden_fallback_c1
  assert.equal(page.data.commentsLoading, false)
  assert.equal(page.data.commentsLoadError, true, '必须标记评论加载错误')
  assert.deepEqual(page.data.ss_xx.ss_xx.huifunr, [], '绝不允许错误回退到旧版 huifunr')

  postService.getPost = origGetPost
  commentService.getComments = origGetComments
})

test('6. 二级回复按需展开与游标分页加载', async () => {
  const origGetReplies = commentService.getReplies
  let getRepliesCalledWith = null

  commentService.getReplies = async (params) => {
    getRepliesCalledWith = params
    return {
      success: true,
      list: [
        {
          _id: 'r_more_04',
          commentId: 'r_more_04',
          content: '第四条子回复(按需分页加载)',
          authorSnapshot: { nickname: '回复者D' },
          createdAt: 1700000004000
        }
      ],
      hasMore: false,
      nextCursor: null
    }
  }

  const page = createMockPlate2Page({ id: 'post_v2' })
  page.commentStorageVersion = 2
  page.data.ss_xx = {
    ss_xx: {
      huifunr: [
        {
          commentId: 'root_c1',
          _id: 'root_c1',
          replyCount: 4,
          huifunb: 4,
          huifu: [
            { commentId: 'r_1', content: '回复1', createdAt: 1000 },
            { commentId: 'r_2', content: '回复2', createdAt: 2000 },
            { commentId: 'r_3', content: '回复3', createdAt: 3000 }
          ],
          hasMoreReplies: true,
          zhankai: false
        }
      ]
    }
  }

  // 点击展开回复
  await page.zhankai({ currentTarget: { dataset: { index: 0 } } })

  assert.ok(getRepliesCalledWith)
  assert.equal(getRepliesCalledWith.rootCommentId, 'root_c1')
  assert.equal(getRepliesCalledWith.lastCommentId, 'r_3')
  assert.equal(getRepliesCalledWith.lastCreatedAt, 3000)

  // 验证合并后的回复列表
  const root = page.data.ss_xx.ss_xx.huifunr[0]
  assert.equal(root.zhankai, true)
  assert.equal(root.huifu.length, 4)
  assert.equal(root.huifu[3].wbnr, '第四条子回复(按需分页加载)')
  assert.equal(root.hasMoreReplies, false)

  commentService.getReplies = origGetReplies
})

test('7. A2 阶段互动功能完整适配：V2 评论发评、点赞、长按菜单与占位防护', async () => {
  toasts.length = 0

  const page = createMockPlate2Page({ id: 'post_v2' })
  page.commentStorageVersion = 2
  page.data.ss_xx = {
    ss_xx: {
      huifunr: [
        {
          commentId: 'v2_c1',
          pinglunID: 'v2_c1',
          wbnr: '测试V2评论',
          pldianzannb: 0,
          pllove: false,
          huifu: []
        },
        {
          commentId: 'v2_c_placeholder',
          pinglunID: 'v2_c_placeholder',
          wbnr: '该评论已删除',
          isPlaceholder: true,
          status: 'deleted_by_user',
          pldianzannb: 0,
          pllove: false,
          huifu: []
        }
      ]
    }
  }

  // 7.1 发表评论 fbpl：接入 publishCommentV2
  const origPublish = commentService.publishCommentV2
  let publishParams = null
  commentService.publishCommentV2 = async (p) => {
    publishParams = p
    return { success: true, comment: { _id: 'new_c1', content: p.content, level: 1 } }
  }
  const fbplResult = await page.fbpl({ wbnr: '提交V2新评论' }, ['', ''])
  assert.equal(fbplResult.success, true)
  assert.equal(publishParams.content, '提交V2新评论')
  assert.ok(publishParams.clientToken.startsWith('cmt_'), '生成了 clientToken')
  commentService.publishCommentV2 = origPublish

  // 7.2 点赞 pldianzan：接入 toggleLikeV2 并乐观更新
  const origToggleLikeV2 = commentService.toggleLikeV2
  let likeParams = null
  commentService.toggleLikeV2 = async (p) => {
    likeParams = p
    return { success: true, liked: true }
  }
  await page.pldianzan({ currentTarget: { dataset: { plid: 'v2_c1', index0: 0 } } })
  assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, true, '点赞状态乐观更新为 true')
  assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 1, '点赞数乐观更新为 1')
  assert.equal(likeParams.action, 'like', '显式传入 action: like')
  commentService.toggleLikeV2 = origToggleLikeV2

  // 7.3 长按操作菜单 showCommentMenu：正常呼出，包含回复、复制、举报
  page.showCommentMenu({ currentTarget: { dataset: { item: page.data.ss_xx.ss_xx.huifunr[0], index0: 0, type: 'main' } } })
  assert.equal(page.data.showDialog, true, '弹窗正常打开')
  const groupValues = (page.data.groups || []).map(g => g.value)
  assert.ok(groupValues.includes('reply'), '包含回复')
  assert.ok(groupValues.includes('copy'), '包含复制')
  assert.ok(groupValues.includes('report'), '包含举报')

  // 7.4 占位评论防护：禁止呼出菜单、禁止点赞
  page.setData({ showDialog: false })
  page.showCommentMenu({ currentTarget: { dataset: { item: page.data.ss_xx.ss_xx.huifunr[1], index0: 1, type: 'main' } } })
  assert.equal(page.data.showDialog, false, '占位评论禁止呼出菜单')

  await page.pldianzan({ currentTarget: { dataset: { plid: 'v2_c_placeholder', index0: 1 } } })
  assert.equal(page.data.ss_xx.ss_xx.huifunr[1].pllove, false, '占位评论禁止点赞')
  assert.equal(page.data.ss_xx.ss_xx.huifunr[1].pldianzannb, 0, '占位评论点赞数不增加')
})

test('8. V2 一级评论分页加载更多与游标推进 (loadMoreComments)', async () => {
  const origGetComments = commentService.getComments
  let loadMoreParams = null

  commentService.getComments = async (params) => {
    loadMoreParams = params
    return {
      success: true,
      list: [
        {
          _id: 'v2_c_page2_1',
          commentId: 'v2_c_page2_1',
          content: '第二页评论内容',
          createdAt: 1699999000000
        }
      ],
      hasMore: false,
      nextCursor: { lastCreatedAt: 1699999000000, lastCommentId: 'v2_c_page2_1' }
    }
  }

  const page = createMockPlate2Page({ id: 'post_v2' })
  page.commentStorageVersion = 2
  page._commentCursor = {
    lastCreatedAt: 1700000000000,
    lastCommentId: 'v2_c_page1_end',
    hasMore: true
  }
  page.data.ss_xx = {
    ss_xx: {
      huifunr: [
        {
          commentId: 'v2_c_page1_end',
          content: '第一页评论'
        }
      ]
    }
  }

  await page.loadMoreComments()

  assert.ok(loadMoreParams)
  assert.equal(loadMoreParams.lastCreatedAt, 1700000000000)
  assert.equal(loadMoreParams.lastCommentId, 'v2_c_page1_end')
  assert.equal(loadMoreParams.pageSize, 20)

  // 验证合并结果
  const huifunr = page.data.ss_xx.ss_xx.huifunr
  assert.equal(huifunr.length, 2)
  assert.equal(huifunr[1].commentId, 'v2_c_page2_1')
  assert.equal(huifunr[1].wbnr, '第二页评论内容')
  assert.equal(page.data.commentHasMore, false)
  assert.equal(page._commentCursor.hasMore, false)

  commentService.getComments = origGetComments
})

test('9. 失败重试逻辑 (retryLoadComments)', async () => {
  const page = createMockPlate2Page({ id: 'post_v2', commentsLoadError: true })
  page.commentStorageVersion = 2
  let jiazaiCalledId = null
  page.jiazai = (id) => { jiazaiCalledId = id }

  page.retryLoadComments()

  assert.equal(page.data.commentsLoading, true)
  assert.equal(page.data.commentsLoadError, false)
  assert.equal(jiazaiCalledId, 'post_v2')
})
