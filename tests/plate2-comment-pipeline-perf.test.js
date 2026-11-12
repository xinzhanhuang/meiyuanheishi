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
  getCurrentSchoolId: () => 'sch_test',
  ssinfo: {}
})

global.wx = {
  cloud: {
    callFunction: async () => ({ result: { success: true } })
  },
  showToast: () => {},
  showModal: () => {},
  getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
  getWindowInfo: () => ({ windowHeight: 800 }),
  onKeyboardHeightChange: () => {}
}

const plate2Data = require('../miniprogram/utils/plate2-data.js')
const postService = require('../miniprogram/services/post-service.js')
const voteService = require('../miniprogram/services/vote-service.js')
const commentService = require('../miniprogram/services/comment-service.js')

function createMockPage(initialData = {}) {
  const setDataHistory = []
  const page = {
    ...plate2Data,
    data: {
      ku: 'ss',
      schoolId: 'sch_test',
      id: 'post_p1',
      ss_xx: null,
      loadingHidden: false,
      previewMode: false,
      detailVerified: false,
      commentsLoading: true,
      dianzan: -1,
      liuyan: false,
      ...initialData
    },
    setDataHistory,
    setData(updates, cb) {
      this.setDataHistory.push(Object.assign({}, updates))
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    },
    pllove: async (comments) => comments,
    addlookhistory: () => {}
  }
  return page
}

test('Plate2 Phase 2: 普通帖与多评论帖的双阶段更新及性能指标记录', async () => {
  const page = createMockPage({ id: 'post_multi_comment' })

  const originalGetPost = postService.getPost
  const origGetComments = commentService.getComments

  postService.getPost = async () => ({
    _id: 'post_multi_comment',
    schoolId: 'sch_test',
    ss_xx: {
      nr: '这是一条有多条评论的帖子',
      tp: ['cloud://img1.jpg'],
      dianzannb: 10,
      huifunb: 3,
      huifunr: []
    }
  })

  commentService.getComments = async (params) => ({
    success: true,
    list: [
      { _id: 'c1', commentId: 'c1', content: '评论1', likeCount: 5, createdAt: 1000 },
      { _id: 'c2', commentId: 'c2', content: '评论2 (热评)', likeCount: 20, createdAt: 2000 },
      { _id: 'c3', commentId: 'c3', content: '评论3', likeCount: 1, createdAt: 3000 }
    ],
    hasMore: false
  })

  try {
    page.jiazai('post_multi_comment')

    // 等待网络请求 resolve 以及微任务队列调度
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    // 检查 setDataHistory：应至少包含阶段一（主帖就绪）与阶段二（评论独立更新）
    assert.ok(page.setDataHistory.length >= 2, '必须分阶段调用 setData')

    // 阶段一验证：主帖正文和主体就绪，标记 commentsLoading: true
    const stage1SetData = page.setDataHistory.find(d => d.ss_xx && d.detailVerified === true)
    assert.ok(stage1SetData, '阶段一必须优先完成主帖必要字段更新')
    assert.equal(stage1SetData.detailVerified, true)
    assert.equal(stage1SetData.previewMode, false)
    assert.equal(stage1SetData.commentsLoading, true, '有评论待处理时，阶段一保持 commentsLoading: true')

    // 阶段二验证：使用路径更新 "ss_xx.ss_xx.huifunr"，解除 commentsLoading
    const stage2SetData = page.setDataHistory.find(d => d['ss_xx.ss_xx.huifunr'] !== undefined)
    assert.ok(stage2SetData, '阶段二必须独立通过路径更新评论数据')
    assert.equal(stage2SetData.commentsLoading, false)

    // 验证评论列表
    const finalComments = stage2SetData['ss_xx.ss_xx.huifunr']
    assert.equal(finalComments.length, 3)
    assert.equal(finalComments[0].commentId, 'c1')
    assert.equal(finalComments[1].commentId, 'c2')
    assert.equal(finalComments[2].commentId, 'c3')

    // 验证性能打点指标
    const perf = page._perfMetrics
    assert.ok(perf, '必须存在 _perfMetrics 性能指标')
    assert.equal(typeof perf.t_detail_req_ms, 'number')
    assert.equal(typeof perf.t_post_update_ms, 'number')
    assert.equal(typeof perf.t_comment_proc_ms, 'number')
    assert.equal(typeof perf.t_comment_render_ms, 'number')
    assert.ok(perf.t_detail_req_ms >= 0)
    assert.ok(perf.t_post_update_ms >= 0)
    assert.ok(perf.t_comment_proc_ms >= 0)
    assert.ok(perf.t_comment_render_ms >= 0)
  } finally {
    postService.getPost = originalGetPost
    commentService.getComments = origGetComments
  }
})

test('Plate2 Phase 2: 评论加载返回空时的正常处理', async () => {
  const page = createMockPage({ id: 'post_no_comment' })

  const originalGetPost = postService.getPost
  const origGetComments = commentService.getComments

  postService.getPost = async () => ({
    _id: 'post_no_comment',
    schoolId: 'sch_test',
    ss_xx: {
      nr: '纯正文无评论帖子',
      huifunr: []
    }
  })

  commentService.getComments = async () => ({
    success: true,
    list: [],
    hasMore: false
  })

  try {
    page.jiazai('post_no_comment')
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    // 阶段一正常更新主帖
    const stage1 = page.setDataHistory.find(d => d.ss_xx && d.detailVerified === true)
    assert.ok(stage1, '阶段一正常更新主帖')

    // 阶段二更新评论空列表并解除 loading
    const stage2 = page.setDataHistory.find(d => d['ss_xx.ss_xx.huifunr'] !== undefined)
    assert.ok(stage2)
    assert.equal(stage2.commentsLoading, false)
    assert.deepEqual(stage2['ss_xx.ss_xx.huifunr'], [])

    const perf = page._perfMetrics
    assert.ok(perf)
    assert.ok(perf.t_comment_proc_ms >= 0)
    assert.ok(perf.t_comment_render_ms >= 0)
  } finally {
    postService.getPost = originalGetPost
    commentService.getComments = origGetComments
  }
})

test('Plate2 Phase 2: 投票帖并行加载，投票数据不阻塞主帖与评论', async () => {
  const page = createMockPage({ id: 'post_vote_p2' })

  const originalGetPost = postService.getPost
  const originalGetVoteState = voteService.getVoteState
  const origGetComments = commentService.getComments

  postService.getPost = async () => ({
    _id: 'post_vote_p2',
    schoolId: 'sch_test',
    voteOption: ['选项A', '选项B'],
    ss_xx: {
      nr: '投票帖正文',
      huifunr: []
    }
  })

  voteService.getVoteState = async (id, schoolId) => ({
    success: true,
    options: [{ _id: 'opt_1', option: '选项A', voteNumber: 10 }],
    record: { colorIndex: 0 }
  })

  commentService.getComments = async () => ({
    success: true,
    list: [{ _id: 'cv1', commentId: 'cv1', content: '投了A', likeCount: 0 }],
    hasMore: false
  })

  try {
    page.jiazai('post_vote_p2')
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    // 检查主帖就绪
    assert.equal(page.data.detailVerified, true)
    // 检查投票选项独立更新
    const voteSetData = page.setDataHistory.find(d => d.options && d.already11 === true)
    assert.ok(voteSetData, '投票状态异步更新成功')
    assert.equal(voteSetData.colorIndex, 0)
    // 检查评论亦正常独立完成
    assert.equal(page.data.commentsLoading, false)
  } finally {
    postService.getPost = originalGetPost
    voteService.getVoteState = originalGetVoteState
    commentService.getComments = origGetComments
  }
})

test('Plate2 Phase 2: 多图帖与评论图片状态恢复及马甲身份保持', async () => {
  const page = createMockPage({
    id: 'post_images',
    ss_xx: {
      _id: 'post_images',
      ss_xx: {
        huifunr: []
      }
    }
  })

  const originalGetPost = postService.getPost
  const origGetComments = commentService.getComments

  postService.getPost = async () => ({
    _id: 'post_images',
    schoolId: 'sch_test',
    ss_xx: {
      nr: '多图主帖',
      tp: ['cloud://post1.jpg', 'cloud://post2.jpg'],
      huifunr: []
    }
  })

  commentService.getComments = async () => ({
    success: true,
    list: [
      {
        _id: 'c_img',
        commentId: 'c_img',
        content: '带有图片的马甲评论',
        isMask: true,
        publicAuthorId: 'mask_u9',
        authorSnapshot: { nickname: '热心喵星人', avatar: '/mask.png', gender: '' },
        images: ['cloud://c_old.jpg'],
        previewReplies: [
          {
            replyId: 'sub_1',
            commentId: 'sub_1',
            replyToTarget: { publicAuthorId: 'mask_u9' },
            content: '二级回复带图',
            images: ['cloud://sub_img.jpg'],
            publicAuthorId: 'mask_u8',
            authorSnapshot: { nickname: '马甲八号', avatar: '/mask8.png', gender: '' }
          }
        ]
      }
    ],
    hasMore: false
  })

  try {
    page.jiazai('post_images')
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    const stage2 = page.setDataHistory.find(d => d['ss_xx.ss_xx.huifunr'] !== undefined)
    assert.ok(stage2)
    const comments = stage2['ss_xx.ss_xx.huifunr']
    assert.equal(comments.length, 1)

    // 验证马甲字段完整性
    assert.equal(comments[0].isMask, true)
    assert.equal(comments[0].identityId, 'mask_u9')
    assert.equal(comments[0].huifu[0].identityId, 'mask_u8')
  } finally {
    postService.getPost = originalGetPost
    commentService.getComments = origGetComments
  }
})

test('Plate2 Phase 2 竞态防护 A: 评论加载处理期间用户返回（页面卸载 _isPageUnloaded）', async () => {
  const page = createMockPage({ id: 'post_unload_test' })

  let resolvePost = null
  const originalGetPost = postService.getPost
  const origGetComments = commentService.getComments

  postService.getPost = () => new Promise(r => { resolvePost = r })
  commentService.getComments = async () => ({ success: true, list: [], hasMore: false })

  try {
    page.jiazai('post_unload_test')

    // 此时详情请求在途中，用户点击返回，触发 onUnload
    page._isPageUnloaded = true

    // 后台详情返回
    resolvePost({
      _id: 'post_unload_test',
      schoolId: 'sch_test',
      ss_xx: { nr: '测试', huifunr: [] }
    })

    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    // 验证已卸载的页面不执行任何 setData 更新
    const stage2 = page.setDataHistory.find(d => d['ss_xx.ss_xx.huifunr'] !== undefined)
    assert.equal(stage2, undefined, '页面已卸载时，绝对不调用阶段二 setData')
  } finally {
    postService.getPost = originalGetPost
    commentService.getComments = origGetComments
  }
})

test('Plate2 Phase 2 竞态防护 B: 异步任务版本防串帖（_detailReadVersion）', async () => {
  const page = createMockPage({ id: 'post_old' })

  let resolveOldPost = null
  const originalGetPost = postService.getPost
  const origGetComments = commentService.getComments

  postService.getPost = (ku, id) => {
    if (id === 'post_old') {
      return new Promise(r => { resolveOldPost = r })
    }
    return Promise.resolve({
      _id: 'post_new',
      schoolId: 'sch_test',
      ss_xx: { nr: '新帖内容', huifunr: [] }
    })
  }

  commentService.getComments = async (params) => {
    if (params.postId === 'post_new') {
      return {
        success: true,
        list: [{ _id: 'c_new', commentId: 'c_new', content: '新评论' }],
        hasMore: false
      }
    }
    return {
      success: true,
      list: [{ _id: 'c_old', commentId: 'c_old', content: '旧评论' }],
      hasMore: false
    }
  }

  try {
    // 第一次调用加载旧帖
    page.jiazai('post_old')

    // 用户在旧帖返回前快速切换到了新帖
    page.jiazai('post_new')

    // 等待新帖完整处理完毕
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    assert.equal(page.data.ss_xx._id, 'post_new')

    // 此时迟到的旧帖数据返回
    resolveOldPost({
      _id: 'post_old',
      schoolId: 'sch_test',
      ss_xx: { nr: '迟到的旧帖', huifunr: [] }
    })

    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    // 验证新帖数据未被旧帖覆盖
    assert.equal(page.data.ss_xx._id, 'post_new', '新帖正文不得被迟到的旧帖覆盖')
    const currentComments = page.data.ss_xx.ss_xx.huifunr
    assert.equal(currentComments[0].commentId, 'c_new', '新帖评论不得被旧帖覆盖')
  } finally {
    postService.getPost = originalGetPost
    commentService.getComments = origGetComments
  }
})

test('Plate2 Phase 2 阻断旧版内嵌评论: 老帖即使携带旧版 huifunr 也绝不读取，统一走 V2', async () => {
  const page = createMockPage({
    id: 'post_legacy_comment',
    ss_xx: {
      _id: 'post_legacy_comment',
      ss_xx: {
        huifunr: []
      }
    }
  })

  const originalGetPost = postService.getPost
  const origGetComments = commentService.getComments

  postService.getPost = async () => ({
    _id: 'post_legacy_comment',
    schoolId: 'sch_test',
    commentStorageVersion: 1,
    ss_xx: {
      nr: '老帖内容',
      huifunr: [
        { pinglunID: 'legacy_c1', wbnr: '旧版内嵌评论', pldianzannb: 10 }
      ]
    }
  })

  commentService.getComments = async (params) => ({
    success: true,
    list: [
      { _id: 'v2_new_c1', commentId: 'v2_new_c1', content: 'V2 真实评论' }
    ],
    hasMore: false
  })

  try {
    page.jiazai('post_legacy_comment')
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    const finalComments = page.data.ss_xx.ss_xx.huifunr
    assert.equal(finalComments.length, 1)
    assert.equal(finalComments[0].commentId, 'v2_new_c1', '必须展示 V2 评论')
    assert.ok(!finalComments.some(c => c.pinglunID === 'legacy_c1'), '旧版内嵌评论绝不能被展示')
  } finally {
    postService.getPost = originalGetPost
    commentService.getComments = origGetComments
  }
})
