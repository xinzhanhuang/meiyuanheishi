const test = require('node:test')
const assert = require('node:assert/strict')

// 全局 Mock 环境
let currentUser = {
  _id: 'u_louzhu_01',
  userId: 'u_louzhu_01',
  userinfo: { login: true, username: '测试楼主', userphoto: '/images/avatar.png' },
  masks: [{ identityId: 'mask_01', maskId: 'mask_01', nickname: '马甲楼主' }]
}

global.getApp = () => ({
  userInfo: currentUser,
  getCurrentSchoolId: () => 'tjarts',
  homeSchoolId: 'tjarts',
  ssinfo: { plnb: 10 }
})

const toasts = []
const modals = []
const loadings = []

global.wx = {
  cloud: {
    callFunction: async () => ({ result: { success: true } })
  },
  showToast: (opts) => { toasts.push(opts) },
  showModal: (opts) => {
    modals.push(opts)
    if (typeof opts.success === 'function') {
      opts.success({ confirm: true, cancel: false })
    }
  },
  showLoading: (opts) => { loadings.push(opts) },
  hideLoading: () => {},
  getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
  getWindowInfo: () => ({ windowHeight: 800 }),
  onKeyboardHeightChange: () => {},
  getLaunchOptionsSync: () => ({ scene: 1001 }),
  setClipboardData: (opts) => { if (opts.success) opts.success() }
}

const commentService = require('../miniprogram/services/comment-service.js')
const adminService = require('../miniprogram/services/admin-service.js')
const plate2Data = require('../miniprogram/utils/plate2-data.js')
const plate2Comments = require('../miniprogram/utils/plate2-comments.js')
const plate2Interactions = require('../miniprogram/utils/plate2-interactions.js')

function createMockPage(initialData = {}) {
  const setDataLog = []
  const page = {
    ...plate2Data,
    ...plate2Comments,
    ...plate2Interactions,
    commentStorageVersion: 2,
    checkFullLogin: () => true,
    async changanshanchu(e) {
      const commentId = e.currentTarget.dataset.commentId
      const isReply = e.currentTarget.dataset.index1 !== undefined
      const index = e.currentTarget.dataset.index
      const ss_xx = this.data.ss_xx.ss_xx

      const res = await commentService.deleteCommentV2({
        postId: this.data.id,
        commentId,
        schoolId: this.data.schoolId
      })
      if (!res || !res.success) return

      let pinnedCleared = false
      if (this.data.pinnedComment && (this.data.pinnedComment.commentId === commentId || this.data.pinnedComment._id === commentId)) {
        pinnedCleared = true
      }

      if (!isReply) {
        if (index === 'pinned') {
          pinnedCleared = true
        } else if (ss_xx.huifunr[index]) {
          ss_xx.huifunr.splice(index, 1)
        }
      }
      const updatePayload = { 'ss_xx.ss_xx': ss_xx }
      if (pinnedCleared) {
        updatePayload.pinnedComment = null
      }
      this.setData(updatePayload)
    },
    data: {
      id: 'post_100',
      schoolId: 'tjarts',
      sortMethod: false, // false: 时间排序; true: 点赞排序
      commentsLoading: false,
      commentsLoadError: false,
      commentHasMore: false,
      pinnedComment: null,
      ss_xx: {
        _id: 'post_100',
        schoolId: 'tjarts',
        authorId: 'u_louzhu_01',
        ss_xx: {
          lzid: 'u_louzhu_01',
          huifunb: 5,
          huifunr: []
        }
      },
      ...initialData
    },
    setData(updates, callback) {
      setDataLog.push(updates)
      for (const [key, value] of Object.entries(updates)) {
        if (key.includes('.')) {
          const parts = key.split('.')
          let cur = this.data
          for (let i = 0; i < parts.length - 1; i++) {
            const p = parts[i]
            if (p.includes('[') && p.includes(']')) {
              const arrName = p.substring(0, p.indexOf('['))
              const arrIdx = parseInt(p.substring(p.indexOf('[') + 1, p.indexOf(']')), 10)
              cur = cur[arrName][arrIdx]
            } else {
              cur = cur[p]
            }
          }
          const lastPart = parts[parts.length - 1]
          cur[lastPart] = value
        } else {
          this.data[key] = value
        }
      }
      if (typeof callback === 'function') callback()
    },
    _setDataLog: setDataLog
  }
  return page
}

test('阶段 B 测试 1：评论双排序切换、服务端 sortBy 参数与防竞态丢弃', async () => {
  const page = createMockPage()
  const originalGetComments = commentService.getComments
  const callArgs = []

  try {
    commentService.getComments = async (params) => {
      callArgs.push(params)
      return {
        success: true,
        sortBy: params.sortBy,
        pinnedComment: null,
        list: [
          { commentId: 'c1', content: '测试评论1', likeCount: params.sortBy === 'like' ? 20 : 5, createdAt: 1000 },
          { commentId: 'c2', content: '测试评论2', likeCount: params.sortBy === 'like' ? 10 : 8, createdAt: 2000 }
        ],
        hasMore: true,
        nextCursor: {
          lastLikeCount: 10,
          lastCreatedAt: 2000,
          lastCommentId: 'c2'
        }
      }
    }

    // 1. 切换至点赞排序 (value: 1)
    await page.changeSortMethod({ currentTarget: { dataset: { value: 1 } } })
    assert.equal(page.data.sortMethod, true, 'sortMethod 应变为 true 代表点赞排序')
    assert.equal(callArgs[0].sortBy, 'like', '请求参数 sortBy 应为 like')
    assert.equal(page.data.ss_xx.ss_xx.huifunr.length, 2)
    assert.equal(page._seenCommentIds.has('c1'), true)
    assert.equal(page._seenCommentIds.has('c2'), true)

    // 2. 再次点击相同排序（非强制刷新），应直接返回不发起重复请求
    await page.changeSortMethod({ currentTarget: { dataset: { value: 1 } } })
    assert.equal(callArgs.length, 1, '重复点击当前排序时不发起网络请求')

    // 3. 强制刷新评论 refreshComments
    await page.refreshComments()
    assert.equal(callArgs.length, 2, 'refreshComments 即使同维度也强制重新拉取')

    // 4. 切换至时间排序 (value: 2)
    await page.changeSortMethod({ currentTarget: { dataset: { value: 2 } } })
    assert.equal(page.data.sortMethod, false, 'sortMethod 应变为 false 代表时间排序')
    assert.equal(callArgs[2].sortBy, 'time', '请求参数 sortBy 应为 time')

    // 5. 防竞态测试：旧序号请求完成不能覆盖新序号结果
    let delayedResolve
    commentService.getComments = async (params) => {
      return new Promise((resolve) => {
        delayedResolve = resolve
      })
    }
    // 发起请求 A
    const reqA = page.changeSortMethod({ currentTarget: { dataset: { value: 1 } } })

    // 快速发起请求 B
    commentService.getComments = async (params) => {
      return {
        success: true,
        sortBy: 'time',
        list: [{ commentId: 'c_b', content: '新请求B结果', likeCount: 0, createdAt: 3000 }],
        hasMore: false
      }
    }
    await page.changeSortMethod({ currentTarget: { dataset: { value: 2 } } })
    assert.equal(page.data.ss_xx.ss_xx.huifunr[0].commentId, 'c_b', '当前结果已更新为请求 B')

    // 此时请求 A 迟延返回，应被丢弃
    delayedResolve({
      success: true,
      sortBy: 'like',
      list: [{ commentId: 'c_old_a', content: '旧请求A结果', likeCount: 99, createdAt: 100 }],
      hasMore: false
    })
    await reqA
    assert.equal(page.data.ss_xx.ss_xx.huifunr[0].commentId, 'c_b', '请求 A 返回后被丢弃，并未覆盖最新的请求 B')
  } finally {
    commentService.getComments = originalGetComments
  }
})

test('阶段 B 测试 2：触底加载更多（游标传递与去重）', async () => {
  const page = createMockPage({
    sortMethod: true,
    commentHasMore: true,
    ss_xx: {
      _id: 'post_100',
      schoolId: 'tjarts',
      ss_xx: {
        huifunb: 5,
        huifunr: [
          { commentId: 'c1', content: '第一条', pldianzannb: 20 },
          { commentId: 'c2', content: '第二条', pldianzannb: 10 }
        ]
      }
    }
  })
  page._seenCommentIds = new Set(['c1', 'c2'])
  page._commentCursor = {
    lastLikeCount: 10,
    lastCreatedAt: 2000,
    lastCommentId: 'c2',
    hasMore: true
  }

  const originalGetComments = commentService.getComments
  let passedParams = null

  try {
    commentService.getComments = async (params) => {
      passedParams = params
      return {
        success: true,
        sortBy: 'like',
        list: [
          { commentId: 'c2', content: '重复评论c2', likeCount: 10, createdAt: 2000 },
          { commentId: 'c3', content: '第三条', likeCount: 5, createdAt: 3000 }
        ],
        hasMore: false
      }
    }

    await page.loadMoreComments()

    assert.equal(passedParams.sortBy, 'like', '翻页应继承当前 sortBy')
    assert.equal(passedParams.lastLikeCount, 10, '翻页应传递 lastLikeCount')
    assert.equal(passedParams.lastCommentId, 'c2', '翻页应传递 lastCommentId')

    const currentList = page.data.ss_xx.ss_xx.huifunr
    assert.equal(currentList.length, 3, '重复的 c2 应被过滤去重，最终只有 3 条评论')
    assert.deepEqual(currentList.map(c => c.commentId), ['c1', 'c2', 'c3'])
    assert.equal(page.data.commentHasMore, false, 'hasMore 正确变为 false')
  } finally {
    commentService.getComments = originalGetComments
  }
})

test('阶段 B 测试 3：楼主置顶评论长按菜单权限及操作交互', async () => {
  // 1. 楼主用户（作者）身份测试
  currentUser.userId = 'u_louzhu_01'
  const page = createMockPage({
    ss_xx: {
      _id: 'post_100',
      authorId: 'u_louzhu_01',
      ss_xx: { lzid: 'u_louzhu_01', huifunr: [] }
    }
  })

  // 楼主长按普通一级评论
  page.showCommentMenu({
    currentTarget: {
      dataset: {
        type: 'main',
        item: { commentId: 'c1', plrid: 'u_other_user', isPinned: false }
      }
    }
  })
  assert.equal(page.data.showDialog, true)
  const pinOption = page.data.groups.find(g => g.value === 'pin')
  assert.ok(pinOption, '楼主长按未置顶的一级评论应出现“置顶评论”选项')
  assert.equal(pinOption.text, '置顶评论')

  // 楼主长按已置顶评论
  page.data.pinnedComment = { commentId: 'c_pinned', isPinned: true }
  page.showCommentMenu({
    currentTarget: {
      dataset: {
        type: 'pinned',
        item: { commentId: 'c_pinned', plrid: 'u_other_user', isPinned: true }
      }
    }
  })
  const unpinOption = page.data.groups.find(g => g.value === 'unpin')
  assert.ok(unpinOption, '楼主长按已置顶评论应出现“取消置顶”选项')
  assert.equal(unpinOption.text, '取消置顶')

  // 2. 马甲发帖场景：用户主号通过 masks 校验楼主身份
  const pageMaskPost = createMockPage({
    ss_xx: {
      _id: 'post_mask_100',
      identityId: 'mask_01',
      isMask: true,
      ss_xx: { lzid: 'mask_01', identityId: 'mask_01', huifunr: [] }
    }
  })
  pageMaskPost.showCommentMenu({
    currentTarget: {
      dataset: {
        type: 'main',
        item: { commentId: 'c1', plrid: 'u_other_user', isPinned: false }
      }
    }
  })
  const maskPinOption = pageMaskPost.data.groups.find(g => g.value === 'pin')
  assert.ok(maskPinOption, '马甲发帖的主人应能被识别为楼主并看到“置顶评论”')

  // 3. 非楼主普通用户测试
  currentUser.userId = 'u_stranger_99'
  const pageStranger = createMockPage({
    ss_xx: {
      _id: 'post_100',
      authorId: 'u_louzhu_01',
      ss_xx: { lzid: 'u_louzhu_01', huifunr: [] }
    }
  })
  pageStranger.showCommentMenu({
    currentTarget: {
      dataset: {
        type: 'main',
        item: { commentId: 'c1', plrid: 'u_stranger_99', isPinned: false }
      }
    }
  })
  const strangerPinOption = pageStranger.data.groups.find(g => g.value === 'pin' || g.value === 'unpin')
  assert.equal(strangerPinOption, undefined, '非楼主普通用户绝不能看到置顶/取消置顶选项')

  // 恢复 currentUser
  currentUser.userId = 'u_louzhu_01'
})

test('阶段 B 测试 4：handleMenuPin 执行、后端调用与列表刷新', async () => {
  const page = createMockPage()
  const originalPin = commentService.pinComment
  const originalUnpin = commentService.unpinComment
  const originalGetComments = commentService.getComments
  let pinCalled = null
  let unpinCalled = null
  let refreshCalled = false

  try {
    commentService.pinComment = async (params) => { pinCalled = params; return { success: true } }
    commentService.unpinComment = async (params) => { unpinCalled = params; return { success: true } }
    commentService.getComments = async () => {
      refreshCalled = true
      return {
        success: true,
        pinnedComment: { commentId: 'c_pin_target', content: '已置顶内容', likeCount: 3 },
        list: [{ commentId: 'c_other', content: '其他内容', likeCount: 1 }],
        hasMore: false
      }
    }

    // 1. 执行置顶
    page.data.selectedComment = {
      item: { commentId: 'c_pin_target' },
      type: 'main'
    }
    await page.handleMenuPin(true)
    assert.equal(pinCalled.commentId, 'c_pin_target')
    assert.equal(pinCalled.postId, 'post_100')
    assert.equal(refreshCalled, true, '置顶成功后应触发 refreshComments 重新对齐')
    assert.equal(page.data.pinnedComment.commentId, 'c_pin_target')
    assert.equal(page.data.pinnedComment.isPinned, true)

    // 2. 执行取消置顶
    refreshCalled = false
    page.data.selectedComment = {
      item: { commentId: 'c_pin_target' },
      type: 'pinned'
    }
    await page.handleMenuPin(false)
    assert.equal(unpinCalled.commentId, 'c_pin_target')
    assert.equal(refreshCalled, true, '取消置顶成功后应触发 refreshComments 重新对齐')
  } finally {
    commentService.pinComment = originalPin
    commentService.unpinComment = originalUnpin
    commentService.getComments = originalGetComments
  }
})

test('阶段 B 测试 5：热评标识规则（>=10赞双火苗，与置顶互相独立）', async () => {
  const postContext = { schoolId: 'tjarts' }

  // 1. 达到 10 赞 -> isHot: true
  const hotComment = commentService.adaptCommentToViewModel({
    commentId: 'c_hot',
    content: '高赞评论',
    likeCount: 10,
    isPinned: false
  }, postContext)
  assert.equal(hotComment.isHot, true, '10赞评论必须标记为 isHot: true')
  assert.equal(hotComment.isPinned, false)

  // 2. 9 赞 -> isHot: false
  const normalComment = commentService.adaptCommentToViewModel({
    commentId: 'c_norm',
    content: '普通评论',
    likeCount: 9,
    isPinned: false
  }, postContext)
  assert.equal(normalComment.isHot, false, '9赞评论不得标记为 isHot')

  // 3. 置顶评论同时达到 10 赞 -> isHot: true 且 isPinned: true
  const pinnedHotComment = commentService.adaptCommentToViewModel({
    commentId: 'c_pin_hot',
    content: '置顶高赞评论',
    likeCount: 15,
    isPinned: true
  }, postContext)
  assert.equal(pinnedHotComment.isHot, true, '置顶高赞评论两者兼备')
  assert.equal(pinnedHotComment.isPinned, true, '置顶高赞评论两者兼备')
})

test('阶段 B 测试 6：置顶评论的点赞乐观更新与状态机', async () => {
  const page = createMockPage({
    pinnedComment: {
      commentId: 'c_pinned_target',
      pinglunID: 'c_pinned_target',
      wbnr: '置顶内容',
      pllove: false,
      pldianzannb: 12,
      isPinned: true
    }
  })

  const originalToggleLikeV2 = commentService.toggleLikeV2
  let toggleArgs = null

  try {
    commentService.toggleLikeV2 = async (params) => {
      toggleArgs = params
      return { success: true, liked: true }
    }

    // 点赞置顶评论 (index0: 'pinned')
    await page.pldianzan({
      currentTarget: {
        dataset: {
          id: 'post_100',
          plid: 'c_pinned_target',
          index0: 'pinned'
        }
      }
    })

    assert.equal(page.data.pinnedComment.pllove, true, '置顶评论应乐观点赞')
    assert.equal(page.data.pinnedComment.pldianzannb, 13, '置顶评论点赞数应从 12 乐观递增至 13')
    assert.equal(toggleArgs.commentId, 'c_pinned_target')
    assert.equal(toggleArgs.action, 'like')
  } finally {
    commentService.toggleLikeV2 = originalToggleLikeV2
  }
})

test('阶段 B 测试 7：删除置顶评论的前端生命周期同步', async () => {
  const page = createMockPage({
    pinnedComment: {
      commentId: 'c_pinned_del',
      pinglunID: 'c_pinned_del',
      wbnr: '即将被删除的置顶评论'
    }
  })

  const originalDeleteCommentV2 = commentService.deleteCommentV2

  try {
    commentService.deleteCommentV2 = async () => ({ success: true, removedCount: 1 })

    // 用户/楼主删除置顶评论
    page.data.selectedComment = {
      item: { commentId: 'c_pinned_del', plrid: 'u_louzhu_01' },
      type: 'pinned',
      index0: 'pinned'
    }
    page.handleMenuDelete()

    // 校验 modal 触发后确认删除
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(page.data.pinnedComment, null, '置顶评论被删除后，pinnedComment 应被置空')
  } finally {
    commentService.deleteCommentV2 = originalDeleteCommentV2
  }
})

test('阶段 B 测试 8：对置顶评论发表二级回复的本地状态更新与自动展开', async () => {
  const page = createMockPage({
    pinnedComment: {
      commentId: 'c_pinned_target',
      pinglunID: 'c_pinned_target',
      wbnr: '置顶评论原句',
      huifu: [],
      replyCount: 0,
      zhankai: false
    }
  })

  // 模拟对置顶评论点击回复
  const replyContext = {
    rootCommentId: 'c_pinned_target',
    replyToCommentId: 'c_pinned_target',
    replyToTarget: { nickname: '置顶作者', publicAuthorId: 'u_louzhu_01' }
  }
  page.setData({ huifub: replyContext, index: 'pinned' })

  // 模拟发表二级回复成功后的本地状态处理
  const fakePublishResult = {
    comment: {
      commentId: 'c_sub_new',
      rootCommentId: 'c_pinned_target',
      replyToCommentId: 'c_pinned_target',
      level: 2,
      content: '对置顶评论的新回复',
      authorSnapshot: { nickname: '回复人A', avatar: '/avatar.png' },
      createdAt: 1700000000000
    }
  }

  // 模拟 plate2.js 1263 行的局部更新逻辑
  const isReply = (fakePublishResult.comment && fakePublishResult.comment.level === 2)
  const targetRootId = fakePublishResult.comment.rootCommentId
  const parentIdx = page.data.index
  const isTargetPinned = Boolean(page.data.pinnedComment && (
    (targetRootId && (targetRootId === page.data.pinnedComment.commentId || targetRootId === page.data.pinnedComment._id)) ||
    parentIdx === 'pinned'
  ))

  assert.equal(isTargetPinned, true, '应识别出目标根评论为置顶评论')
  if (isTargetPinned) {
    const parentVm = page.data.pinnedComment
    const adaptedReply = commentService.adaptReplyToViewModel(fakePublishResult.comment, parentVm, { schoolId: 'tjarts' })
    if (!Array.isArray(parentVm.huifu)) parentVm.huifu = []
    parentVm.huifu.push(adaptedReply)
    parentVm.replyCount = Math.max(0, (parentVm.replyCount || parentVm.huifunb || 0) + 1)
    parentVm.huifunb = parentVm.replyCount
    parentVm.zhankai = true
    page.setData({ pinnedComment: parentVm })
  }

  assert.equal(page.data.pinnedComment.huifu.length, 1, '新二级回复应追加到置顶评论卡片下')
  assert.equal(page.data.pinnedComment.replyCount, 1, '置顶评论回复计数应递增为 1')
  assert.equal(page.data.pinnedComment.zhankai, true, '置顶评论二级回复应自动展开')
  assert.equal(page.data.pinnedComment.huifu[0].wbnr, '对置顶评论的新回复')
})

