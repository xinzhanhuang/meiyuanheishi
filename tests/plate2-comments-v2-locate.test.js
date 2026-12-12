const test = require('node:test')
const assert = require('node:assert/strict')

// 基础 Mock 准备
let currentUser = {
  _id: 'u_tester_01',
  userId: 'u_tester_01',
  userinfo: { login: true, username: '测试用户' },
  masks: []
}

global.getApp = () => ({
  userInfo: currentUser,
  getCurrentSchoolId: () => 'tjarts',
  homeSchoolId: 'tjarts',
  ssinfo: { plnb: 10 }
})

let toasts = []
let pageScrollToCalls = []
let queryExecCount = 0

global.wx = {
  cloud: {
    callFunction: async () => ({ result: { success: true } })
  },
  showToast: (opts) => { toasts.push(opts) },
  showModal: (opts) => { if (opts.success) opts.success({ confirm: true }) },
  showLoading: () => {},
  hideLoading: () => {},
  pageScrollTo: (opts) => { pageScrollToCalls.push(opts); if (opts && typeof opts.complete === 'function') opts.complete() },
  createSelectorQuery: () => {
    queryExecCount++
    return {
      select: () => ({
        boundingClientRect: () => ({})
      }),
      selectViewport: () => ({
        scrollOffset: () => ({})
      }),
      exec: (cb) => {
        if (typeof cb === 'function') {
          cb([{ top: 200, height: 50 }, { scrollTop: 100 }])
        }
      }
    }
  },
  nextTick: (fn) => setTimeout(fn, 0)
}

const utils = require('../miniprogram/utils/util.js')
const commentService = require('../miniprogram/services/comment-service.js')
const plate2Comments = require('../miniprogram/utils/plate2-comments.js')
const plate2Lifecycle = require('../miniprogram/utils/plate2-lifecycle.js')

function createMockPage(initialData = {}) {
  const page = {
    data: {
      id: 'post_100',
      schoolId: 'tjarts',
      commentStorageVersion: 2,
      sortMethod: true,
      activeReplyId: '',
      pinnedComment: null,
      locatedComment: null,
      ss_xx: {
        _id: 'post_100',
        schoolId: 'tjarts',
        ss_xx: {
          huifunr: []
        }
      },
      ...initialData
    },
    ...plate2Comments,
    ...plate2Lifecycle,
    _seenCommentIds: new Set(),
    _commentCursor: null,
    setData(updates, cb) {
      for (const k in updates) {
        if (k.includes('.')) {
          const parts = k.split('.')
          let curr = this.data
          for (let i = 0; i < parts.length - 1; i++) {
            const p = parts[i]
            if (p.includes('[')) {
              const name = p.substring(0, p.indexOf('['))
              const idx = parseInt(p.substring(p.indexOf('[') + 1, p.indexOf(']')), 10)
              curr = curr[name][idx]
            } else {
              curr = curr[p]
            }
          }
          const lastPart = parts[parts.length - 1]
          curr[lastPart] = updates[k]
        } else {
          this.data[k] = updates[k]
        }
      }
      if (typeof cb === 'function') cb()
    }
  }
  return page
}

test('1. 首屏普通一级评论定位：直接滚动高亮，不发起额外网络请求', async () => {
  const page = createMockPage({
    ss_xx: {
      _id: 'post_100',
      schoolId: 'tjarts',
      ss_xx: {
        huifunr: [
          { commentId: 'c_normal_1', wbnr: '普通评论1', huifu: [] },
          { commentId: 'c_normal_2', wbnr: '普通评论2', huifu: [] }
        ]
      }
    }
  })

  let locateCalled = false
  const origLocate = commentService.locateComment
  commentService.locateComment = async () => {
    locateCalled = true
    return { success: true }
  }

  try {
    const success = await utils.jumpToComment(page, 'c_normal_2')
    assert.equal(success, true)
    assert.equal(locateCalled, false, '首屏已有该评论，严禁发起额外网络请求')
    assert.equal(page.data.activeReplyId, 'c_c_normal_2', '高亮 ID 必须精准指向目标评论')
    assert.equal(page.hasJumpedToComment, true)
  } finally {
    commentService.locateComment = origLocate
  }
})

test('2. 首屏已展开普通二级回复定位：前3条已在视图内，直接高亮并定位', async () => {
  const page = createMockPage({
    ss_xx: {
      _id: 'post_100',
      schoolId: 'tjarts',
      ss_xx: {
        huifunr: [
          {
            commentId: 'c_01',
            wbnr: '一级评论',
            huifu: [
              { commentId: 'r_01', wbnr: '回复1' },
              { commentId: 'r_02', wbnr: '回复2' }
            ]
          }
        ]
      }
    }
  })

  const success = await utils.jumpToComment(page, 'r_02')
  assert.equal(success, true)
  assert.equal(page.data.activeReplyId, 'r_r_02')
})

test('3. 首屏未展开普通二级回复定位：自动展开父评论全部二级回复并精准定位', async () => {
  const page = createMockPage({
    ss_xx: {
      _id: 'post_100',
      schoolId: 'tjarts',
      ss_xx: {
        huifunr: [
          {
            commentId: 'c_01',
            wbnr: '一级评论',
            zhankai: false,
            huifu: [
              { commentId: 'r_01', wbnr: '回复1' },
              { commentId: 'r_02', wbnr: '回复2' },
              { commentId: 'r_03', wbnr: '回复3' },
              { commentId: 'r_04', wbnr: '第4条回复（折叠区）' }
            ]
          }
        ]
      }
    }
  })

  const success = await utils.jumpToComment(page, 'r_04')
  assert.equal(success, true)
  assert.equal(page.data.ss_xx.ss_xx.huifunr[0].zhankai, true, '必须自动展开二级回复折叠区')
  assert.equal(page.data.activeReplyId, 'r_r_04')
})

test('4. 置顶一级评论定位：目标为置顶评论，命中置顶卡片并高亮', async () => {
  const page = createMockPage({
    pinnedComment: {
      commentId: 'p_01',
      isPinned: true,
      wbnr: '这是楼主置顶的一级评论',
      huifu: []
    }
  })

  const success = await utils.jumpToComment(page, 'p_01')
  assert.equal(success, true)
  assert.equal(page.data.activeReplyId, 'c_p_01')
})

test('5. 置顶评论下的二级回复定位：若回复在折叠区自动展开置顶评论回复并定位', async () => {
  const page = createMockPage({
    pinnedComment: {
      commentId: 'p_01',
      isPinned: true,
      zhankai: false,
      huifu: [
        { commentId: 'pr_01', wbnr: '置顶回复1' },
        { commentId: 'pr_02', wbnr: '置顶回复2' },
        { commentId: 'pr_03', wbnr: '置顶回复3' },
        { commentId: 'pr_04', wbnr: '置顶回复4（折叠区）' }
      ]
    }
  })

  const success = await utils.jumpToComment(page, 'pr_04')
  assert.equal(success, true)
  assert.equal(page.data.pinnedComment.zhankai, true, '置顶评论的二级折叠回复必须自动展开')
  assert.equal(page.data.activeReplyId, 'r_pr_04')
})

test('6. 跨页一级评论定位：首屏缺失调用 locateComment 独立挂载且绝不污染分页游标', async () => {
  const page = createMockPage({
    ss_xx: {
      _id: 'post_100',
      schoolId: 'tjarts',
      ss_xx: {
        huifunr: [{ commentId: 'c_p1_01', wbnr: '第1页内容' }]
      }
    }
  })
  page._commentCursor = { lastCreatedAt: 1000, lastCommentId: 'c_p1_01', hasMore: true }

  const origLocate = commentService.locateComment
  commentService.locateComment = async (params) => {
    assert.equal(params.commentId, 'c_p3_99')
    return {
      success: true,
      located: true,
      targetType: 'root',
      targetId: 'c_p3_99',
      isPinned: false,
      comment: {
        _id: 'c_p3_99',
        postId: 'post_100',
        schoolId: 'tjarts',
        authorId: 'u_user_99',
        content: '我是第3页的一级评论',
        createdAt: 500,
        likeCount: 8,
        huifu: []
      }
    }
  }

  try {
    const success = await utils.jumpToComment(page, 'c_p3_99')
    assert.equal(success, true)
    assert.ok(page.data.locatedComment, '跨页一级评论必须挂载到独立 locatedComment 容器')
    assert.equal(page.data.locatedComment.commentId, 'c_p3_99')
    assert.equal(page.data.activeReplyId, 'c_c_p3_99')
    assert.deepEqual(page._commentCursor, { lastCreatedAt: 1000, lastCommentId: 'c_p1_01', hasMore: true }, '普通分页游标绝不能被定位污染！')
  } finally {
    commentService.locateComment = origLocate
  }
})

test('7. 跨页二级回复定位：首屏父级不存在，获取后挂载展开并定位', async () => {
  const page = createMockPage()
  const origLocate = commentService.locateComment
  commentService.locateComment = async (params) => {
    return {
      success: true,
      located: true,
      targetType: 'reply',
      targetId: 'r_target_sub',
      isPinned: false,
      comment: {
        _id: 'c_root_cross',
        postId: 'post_100',
        content: '跨页父级',
        huifu: [
          { _id: 'r_target_sub', commentId: 'r_target_sub', content: '跨页二级回复目标' }
        ]
      }
    }
  }

  try {
    const success = await utils.jumpToComment(page, 'r_target_sub')
    assert.equal(success, true)
    assert.ok(page.data.locatedComment)
    assert.equal(page.data.locatedComment.zhankai, true, '跨页二级回复挂载时必须展开')
    assert.equal(page.data.activeReplyId, 'r_r_target_sub')
  } finally {
    commentService.locateComment = origLocate
  }
})

test('8. 跨页定位卡片防重复：定位成功的 ID 加入 _seenCommentIds，后续翻页不产生重复卡片', async () => {
  const page = createMockPage()
  const origLocate = commentService.locateComment
  commentService.locateComment = async () => ({
    success: true,
    located: true,
    targetType: 'root',
    targetId: 'c_future_p2',
    isPinned: false,
    comment: { _id: 'c_future_p2', postId: 'post_100', content: '未来第2页的内容' }
  })

  try {
    await utils.jumpToComment(page, 'c_future_p2')
    assert.equal(page._seenCommentIds.has('c_future_p2'), true, '必须将定位评论 ID 记录进已见集合')

    // 模拟后续翻页加载，服务端返回包含 c_future_p2
    const incomingList = [
      { commentId: 'c_future_p2', content: '重复评论' },
      { commentId: 'c_future_p3', content: '新评论' }
    ]
    const deduplicated = incomingList.filter(c => !page._seenCommentIds.has(c.commentId))
    assert.equal(deduplicated.length, 1)
    assert.equal(deduplicated[0].commentId, 'c_future_p3', '已定位过的卡片在后续翻页中被完美去重')
  } finally {
    commentService.locateComment = origLocate
  }
})

test('9. 违规下架评论定位拦截：deleted_by_governance 脱敏拦截，报错友好提示且不泄露内容', async () => {
  toasts = []
  const page = createMockPage()
  const origLocate = commentService.locateComment
  commentService.locateComment = async () => ({
    success: false,
    errCode: 'COMMENT_HIDDEN',
    errMsg: '该评论已被下架或无法查看'
  })

  try {
    const success = await utils.jumpToComment(page, 'c_banned')
    assert.equal(success, false)
    assert.equal(page.data.locatedComment, null, '违规下架评论绝不能渲染')
    assert.ok(toasts.some(t => t.title && t.title.includes('无法查看')), '必须向用户给出脱敏友好提示')
  } finally {
    commentService.locateComment = origLocate
  }
})

test('10. 已删除一级评论且无回复定位：返回已删除友好提示', async () => {
  toasts = []
  const page = createMockPage()
  const origLocate = commentService.locateComment
  commentService.locateComment = async () => ({
    success: false,
    errCode: 'COMMENT_DELETED',
    errMsg: '该评论已被删除'
  })

  try {
    const success = await utils.jumpToComment(page, 'c_deleted_user')
    const matched = toasts.some(t => typeof t.title === 'string' && t.title.includes('删除'))
    assert.equal(matched, true)
  } finally {
    commentService.locateComment = origLocate
  }
})

test('11. 已删除一级评论但有保留回复占位时的定位：成功定位并展示占位父级上下文', async () => {
  const page = createMockPage()
  const origLocate = commentService.locateComment
  commentService.locateComment = async () => ({
    success: true,
    located: true,
    targetType: 'reply',
    targetId: 'r_surviving',
    isPinned: false,
    comment: {
      _id: 'c_parent_deleted',
      isPlaceholder: true,
      status: 'deleted_by_user',
      content: '该评论已删除',
      huifu: [
        { _id: 'r_surviving', commentId: 'r_surviving', content: '我仍然存活' }
      ]
    }
  })

  try {
    const success = await utils.jumpToComment(page, 'r_surviving')
    assert.equal(success, true)
    assert.equal(page.data.locatedComment.isPlaceholder, true, '父级应呈现删除占位符')
    assert.equal(page.data.activeReplyId, 'r_r_surviving', '定位高亮必须精准落在存活的回复上')
  } finally {
    commentService.locateComment = origLocate
  }
})

test('12. 跨学校访问校验：非当前校区无权查看时友好拦截', async () => {
  toasts = []
  const page = createMockPage()
  const origLocate = commentService.locateComment
  commentService.locateComment = async () => ({
    success: false,
    errCode: 'FORBIDDEN_SCHOOL',
    errMsg: '非当前校区无权访问'
  })

  try {
    const success = await utils.jumpToComment(page, 'c_other_school')
    assert.equal(success, false)
    assert.ok(toasts.some(t => t.title && t.title.includes('无权查看')))
  } finally {
    commentService.locateComment = origLocate
  }
})

test('13. 快速切换排序时取消正在进行的定位请求：丢弃旧请求且清空高亮与定位卡片', async () => {
  const page = createMockPage()
  let resolveLocate
  const origLocate = commentService.locateComment
  commentService.locateComment = () => new Promise(res => { resolveLocate = res })

  try {
    // 1. 触发异步定位
    const locatePromise = utils.jumpToComment(page, 'c_pending')
    const oldToken = page._locateToken

    // 2. 模拟用户立即点击切换排序（切换为时间排序）
    page.changeSortMethod({ currentTarget: { dataset: { value: 2 } } })
    assert.ok(page._locateToken > oldToken, '切换排序必须令定位会话 token 自增失效')
    assert.equal(page.data.activeReplyId, '', '切换排序时必须立即清除定位高亮')
    assert.equal(page.data.locatedComment, null, '切换排序时必须清空定位卡片')

    // 3. 此时飞行中的旧定位返回
    resolveLocate({
      success: true,
      located: true,
      targetType: 'root',
      targetId: 'c_pending',
      comment: { _id: 'c_pending', content: '被过期的旧响应' }
    })
    const success = await locatePromise
    assert.equal(success, false, '过期的定位响应必须被严格丢弃')
    assert.equal(page.data.locatedComment, null, '绝不能渲染被丢弃的定位数据')
  } finally {
    commentService.locateComment = origLocate
  }
})

test('14. 页面卸载 (onUnload) 清理高亮定时器与定位会话', async () => {
  const page = createMockPage()
  page._highlightTimer = setTimeout(() => {}, 10000)

  page.onUnload()
  assert.equal(page._isPageUnloaded, true)
  assert.equal(page._highlightTimer, null, 'onUnload 必须立即清理高亮定时器')
  assert.ok(page._locateToken > 0, 'onUnload 必须使定位 token 自增')

  // 验证卸载后调用 jumpToComment 直接返回 false
  const res = await utils.jumpToComment(page, 'c_any')
  assert.equal(res, false)
})

test('15. 滚动定位留白 80px 与 2.5 秒淡蓝高亮自动清除', async () => {
  pageScrollToCalls = []
  const page = createMockPage({
    ss_xx: {
      _id: 'post_100',
      schoolId: 'tjarts',
      ss_xx: {
        huifunr: [{ commentId: 'c_scroll_target', wbnr: '滚动目标' }]
      }
    }
  })

  await utils.jumpToComment(page, 'c_scroll_target')
  assert.equal(page.data.activeReplyId, 'c_c_scroll_target')
  assert.ok(page._highlightTimer !== null, '必须启动高亮计时器')

  // 等待快进 2.5 秒模拟高亮自动消除
  await new Promise(resolve => setTimeout(resolve, 2600))
  assert.equal(page.data.activeReplyId, '', '2.5 秒后 activeReplyId 必须自动清除')

  // 验证滚动留白计算：默认 navHeight(84) + 16 = 100px，top 200, scrollTop 100 -> targetScrollTop = 100 + 200 - 100 = 200
  const scrollCall = pageScrollToCalls.find(c => typeof c.scrollTop === 'number')
  assert.ok(scrollCall, '必须执行 pageScrollTo')
  assert.equal(scrollCall.scrollTop, 200, '滚动目标位置必须保留动态导航栏高度 + 16px 呼吸空间留白')
})

test('16. 异步节点渲染重试机制：第 1 次未就绪重试后定位成功', async () => {
  pageScrollToCalls = []
  let attempts = 0
  const origQuery = global.wx.createSelectorQuery
  global.wx.createSelectorQuery = () => ({
    select: () => ({
      boundingClientRect: () => ({})
    }),
    selectViewport: () => ({
      scrollOffset: () => ({})
    }),
    exec: (cb) => {
      attempts++
      if (attempts === 1) {
        // 第一次 DOM 尚未渲染完成，返回 null
        cb([null, { scrollTop: 0 }])
      } else {
        // 第二次重试成功返回 rect
        cb([{ top: 300 }, { scrollTop: 50 }])
      }
    }
  })

  const page = createMockPage({
    ss_xx: {
      _id: 'post_100',
      schoolId: 'tjarts',
      ss_xx: {
        huifunr: [{ commentId: 'c_retry_target', wbnr: '重试目标' }]
      }
    }
  })

  try {
    await utils.jumpToComment(page, 'c_retry_target')
    // 等待微任务与重试定时器 (100ms)
    await new Promise(resolve => setTimeout(resolve, 200))
    assert.ok(attempts >= 2, '未命中时必须执行异步重试')
    const scrollCall = pageScrollToCalls.find(c => typeof c.scrollTop === 'number')
    assert.ok(scrollCall)
    assert.equal(scrollCall.scrollTop, 50 + 300 - 100, '重试就绪后必须成功滚动到目标并预留动态留白 100px')
  } finally {
    global.wx.createSelectorQuery = origQuery
  }
})
