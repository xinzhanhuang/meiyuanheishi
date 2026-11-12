const test = require('node:test')
const assert = require('node:assert/strict')

test('黑市2.0: plate2 评论区点赞即时响应优化', async (t) => {
  const originalGetApp = global.getApp
  const originalWx = global.wx

  const mockApp = {
    userInfo: {
      userId: 'user_u1',
      _id: 'user_doc_1',
      ban: false,
      userinfo: { username: '测试同学', userphoto: '/avatar.png', login: true }
    },
    getCurrentSchoolId: () => 'tjarts'
  }
  global.getApp = () => mockApp

  let toastMessage = ''
  global.wx = {
    showToast: (opt) => { toastMessage = opt && opt.title },
    showModal: () => {},
    getLaunchOptionsSync: () => ({ scene: 1001 }),
    getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
    getWindowInfo: () => ({ windowHeight: 800, windowWidth: 375 }),
    onKeyboardHeightChange: () => {},
    cloud: {
      callFunction: async () => ({ result: { success: true } })
    }
  }

  // 加载模块
  const plate2Interactions = require('../miniprogram/utils/plate2-interactions')
  const plate2Lifecycle = require('../miniprogram/utils/plate2-lifecycle')
  const plate2Data = require('../miniprogram/utils/plate2-data')
  const commentService = require('../miniprogram/services/comment-service')

  // 创建页面实例辅助函数
  function createPageInstance(customHuifunr = null) {
    const defaultHuifunr = [
      {
        commentId: 'c_1',
        pinglunID: 'c_1',
        plrid: 'user_author_1',
        wbnr: '第一条评论',
        time: 1700000001,
        pllove: false,
        pldianzannb: 2,
        dianzhanID: ['other_user_a', 'other_user_b']
      },
      {
        commentId: 'c_2',
        pinglunID: 'c_2',
        plrid: 'user_author_2',
        wbnr: '第二条评论',
        time: 1700000002,
        pllove: true,
        pldianzannb: 1,
        dianzhanID: ['user_u1']
      }
    ]

    const instance = {
      data: {
        id: 'post_test_1',
        schoolId: 'tjarts',
        liuyan: false,
        alldibutitle: ['提示'],
        ss_xx: {
          _id: 'post_test_1',
          schoolId: 'tjarts',
          ss_xx: {
            nr: '帖子内容',
            huifunr: customHuifunr || JSON.parse(JSON.stringify(defaultHuifunr))
          }
        }
      },
      setData(updates, cb) {
        Object.assign(this.data, updates)
        // 模拟路径属性设置，例如 ss_xx.ss_xx.huifunr[0].pllove
        Object.keys(updates).forEach(key => {
          const match = key.match(/^ss_xx\.ss_xx\.huifunr\[(\d+)\]\.(\w+)$/)
          if (match) {
            const idx = Number(match[1])
            const prop = match[2]
            if (this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.huifunr[idx]) {
              this.data.ss_xx.ss_xx.huifunr[idx][prop] = updates[key]
            }
          }
        })
        if (cb) cb()
      },
      checkFullLogin() { return true },
      async pllove(e) {
        if (!Array.isArray(e)) return e
        for (let i = 0; i < e.length; i++) {
          const item = e[i]
          if (!item) continue
          item.pllove = item.pllove === true
          const cid = item.pinglunID
          if (cid && commentService.getCommentState) {
            const cached = commentService.getCommentState(cid)
            if (cached) {
              if (cached.pllove !== undefined) item.pllove = cached.pllove
              if (cached.pldianzannb !== undefined) item.pldianzannb = cached.pldianzannb
            }
          }
        }
        return e
      },
      ...plate2Interactions,
      ...plate2Lifecycle,
      ...plate2Data
    }
    return instance
  }

  // -------------------------------------------------------------
  // 测试 1: 0ms 立即乐观点赞，数量 +1，dianzhanID 更新
  // -------------------------------------------------------------
  await t.test('1. 点击评论点赞立即切换 pllove=true 与数量 +1，网络在途时不等待返回', async () => {
    commentService.clearCommentState()
    const page = createPageInstance()
    let networkFinished = false

    const origToggle = commentService.toggleLikeV2
    commentService.toggleLikeV2 = async (data) => {
      await new Promise(r => setTimeout(r, 40))
      networkFinished = true
      return { success: true, liked: true }
    }

    try {
      const event = {
        currentTarget: {
          dataset: { plid: 'c_1', index0: 0, pllzid: 'user_author_1', plnr: '第一条评论' }
        }
      }

      const p = page.pldianzan(event)

      // 0ms 同步断言：网络尚未返回，但数据与UI已立即乐观更新
      assert.equal(networkFinished, false, '网络应当仍在在途中')
      const comment = page.data.ss_xx.ss_xx.huifunr[0]
      assert.equal(comment.pllove, true, 'pllove 应立即乐观变为 true')
      assert.equal(comment.pldianzannb, 3, '点赞数应立即从 2 变为 3')
      assert.ok(comment.dianzhanID.includes('user_u1'), 'dianzhanID 应已加入当前用户')

      const sharedState = commentService.getCommentState('c_1')
      assert.ok(sharedState, '共享缓存中应有状态')
      assert.equal(sharedState.pllove, true)
      assert.equal(sharedState.pldianzannb, 3)

      await p
      assert.equal(networkFinished, true)
      assert.equal(comment.pllove, true)
      assert.equal(comment.pldianzannb, 3)
    } finally {
      commentService.toggleLikeV2 = origToggle
    }
  })

  // -------------------------------------------------------------
  // 测试 2: 0ms 立即乐观取消点赞，数量 -1（最低保底 0）
  // -------------------------------------------------------------
  await t.test('2. 点击已点赞评论立即切换 pllove=false 与数量 -1（最低为 0）', async () => {
    commentService.clearCommentState()
    const page = createPageInstance()

    const origToggle = commentService.toggleLikeV2
    commentService.toggleLikeV2 = async () => ({ success: true, liked: false })

    try {
      const event = {
        currentTarget: {
          dataset: { plid: 'c_2', index0: 1, pllzid: 'user_author_2', plnr: '第二条评论' }
        }
      }

      const p = page.pldianzan(event)

      const comment = page.data.ss_xx.ss_xx.huifunr[1]
      assert.equal(comment.pllove, false, 'pllove 应立即变为 false')
      assert.equal(comment.pldianzannb, 0, '点赞数应从 1 减为 0')
      assert.equal(comment.dianzhanID.includes('user_u1'), false, 'dianzhanID 应已移除当前用户')

      await p
      assert.equal(comment.pllove, false)
      assert.equal(comment.pldianzannb, 0)
    } finally {
      commentService.toggleLikeV2 = origToggle
    }
  })

  // -------------------------------------------------------------
  // 测试 3: 不同评论并发点赞独立互不阻塞
  // -------------------------------------------------------------
  await t.test('3. 不同评论之间并发点赞，独立管理任务互不阻塞', async () => {
    commentService.clearCommentState()
    const page = createPageInstance()
    const calls = []

    const origToggle = commentService.toggleLikeV2
    commentService.toggleLikeV2 = async (data) => {
      calls.push(data.commentId)
      await new Promise(r => setTimeout(r, 20))
      return { success: true, liked: data.commentId === 'c_1' ? true : false }
    }

    try {
      const ev1 = { currentTarget: { dataset: { plid: 'c_1', index0: 0 } } }
      const ev2 = { currentTarget: { dataset: { plid: 'c_2', index0: 1 } } }

      const [p1, p2] = [page.pldianzan(ev1), page.pldianzan(ev2)]

      // 验证两者皆立即触发
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, true)
      assert.equal(page.data.ss_xx.ss_xx.huifunr[1].pllove, false)

      await Promise.all([p1, p2])

      assert.equal(calls.length, 2, '两个不同评论均应独立发起请求')
      assert.ok(calls.includes('c_1'))
      assert.ok(calls.includes('c_2'))
    } finally {
      commentService.toggleLikeV2 = origToggle
    }
  })

  // -------------------------------------------------------------
  // 测试 4: 同一评论快速双击连点，请求顺序同步对齐最终意图
  // -------------------------------------------------------------
  await t.test('4. 同一评论快速连续点击时即时响应，后台自动串行同步最终意图', async () => {
    commentService.clearCommentState()
    const page = createPageInstance()
    let requestCount = 0

    const origToggle = commentService.toggleLikeV2
    commentService.toggleLikeV2 = async (data) => {
      requestCount++
      await new Promise(r => setTimeout(r, 30))
      // 模拟服务器按切换行为返回
      return { success: true, liked: requestCount % 2 === 1 }
    }

    try {
      const ev = { currentTarget: { dataset: { plid: 'c_1', index0: 0 } } }

      // 第一次点击：未赞 -> 赞
      const p1 = page.pldianzan(ev)
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, true, '第一次点击应立即为 true')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 3)

      // 快速第二次点击：赞 -> 未赞（网络在途中）
      const p2 = page.pldianzan(ev)
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, false, '第二次点击应立即为 false')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 2)

      await Promise.all([p1, p2])

      // 最终确认状态与服务端严格同步
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, false, '最终应维持未赞')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 2, '最终点赞数应为基准数 2')
      assert.equal(requestCount, 2, '快速连点最多发送 2 次网络请求以对齐状态')
    } finally {
      commentService.toggleLikeV2 = origToggle
    }
  })

  // -------------------------------------------------------------
  // 测试 5: 网络异常自动回滚并提示
  // -------------------------------------------------------------
  await t.test('5. 网络异常失败时，自动回滚至点击前的状态、点赞数和 dianzhanID 并提示', async () => {
    commentService.clearCommentState()
    const page = createPageInstance()
    toastMessage = ''

    const origToggle = commentService.toggleLikeV2
    commentService.toggleLikeV2 = async () => {
      await new Promise(r => setTimeout(r, 20))
      throw new Error('网络断开，请重试')
    }

    try {
      const ev = { currentTarget: { dataset: { plid: 'c_1', index0: 0 } } }
      const p = page.pldianzan(ev)

      // 乐观更新
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, true)
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 3)
      assert.ok(page.data.ss_xx.ss_xx.huifunr[0].dianzhanID.includes('user_u1'))

      await p

      // 回滚检验
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, false, '失败后应回滚 pllove=false')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 2, '失败后应回滚点赞数=2')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].dianzhanID.includes('user_u1'), false, '失败后 dianzhanID 应恢复')
      assert.match(toastMessage, /网络断开|失败/, '应弹出失败提示 Toast')

      const shared = commentService.getCommentState('c_1')
      assert.equal(shared.pllove, false, '共享状态应回滚')
      assert.equal(shared.pldianzannb, 2)
    } finally {
      commentService.toggleLikeV2 = origToggle
    }
  })

  // -------------------------------------------------------------
  // 测试 6: 点赞时不跳动位置，刷新列表时由 pllove 正确应用共享状态
  // -------------------------------------------------------------
  await t.test('6. 点赞不会改变列表顺序，刷新列表时 pllove 保留最新乐观状态', async () => {
    commentService.clearCommentState()
    const page = createPageInstance()

    const origToggle = commentService.toggleLikeV2
    commentService.toggleLikeV2 = async () => ({ success: true, liked: true })

    try {
      const ev = { currentTarget: { dataset: { plid: 'c_1', index0: 0 } } }
      await page.pldianzan(ev)

      // 验证顺序未变：首个元素仍为 c_1，第二个仍为 c_2
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pinglunID, 'c_1')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[1].pinglunID, 'c_2')

      // 模拟服务端再次拉取到旧快照（c_1 在旧数据中仍为 false）
      const incomingComments = [
        { pinglunID: 'c_1', pllove: false, pldianzannb: 2 },
        { pinglunID: 'c_2', pllove: true, pldianzannb: 1 }
      ]
      const processed = await page.pllove(incomingComments)

      // 验证 pllove 方法优先应用了 commentService 缓存的乐观状态
      assert.equal(processed[0].pllove, true, 'c_1 应保留最新的点赞状态 true')
      assert.equal(processed[0].pldianzannb, 3, 'c_1 应保留最新的点赞数 3')
    } finally {
      commentService.toggleLikeV2 = origToggle
    }
  })

  // -------------------------------------------------------------
  // 测试 7: 页面卸载后放弃 UI 回调
  // -------------------------------------------------------------
  await t.test('7. 页面在请求在途期间卸载（onUnload），不再调用 setData 避免内存泄漏', async () => {
    commentService.clearCommentState()
    const page = createPageInstance()
    let setDataCalledAfterUnload = false

    const origToggle = commentService.toggleLikeV2
    commentService.toggleLikeV2 = async () => {
      await new Promise(r => setTimeout(r, 30))
      return { success: true, liked: true }
    }

    try {
      const ev = { currentTarget: { dataset: { plid: 'c_1', index0: 0 } } }
      const p = page.pldianzan(ev)

      // 触发页面卸载
      page.onUnload()
      assert.equal(page._isPageUnloaded, true)

      // 监听卸载后的 setData
      const origSetData = page.setData
      page.setData = (updates) => {
        setDataCalledAfterUnload = true
        return origSetData.call(page, updates)
      }

      await p
      assert.equal(setDataCalledAfterUnload, false, '页面卸载后不应再触发 setData 校准')
    } finally {
      commentService.toggleLikeV2 = origToggle
    }
  })

  // -------------------------------------------------------------
  // 测试 8: V2 模式下点击一级评论点赞与取消点赞，完整调用 toggleLikeV2
  // -------------------------------------------------------------
  await t.test('8. V2 模式（commentStorageVersion=2）：一级评论点赞与取消点赞通过 toggleLikeV2 正常往返', async () => {
    commentService.clearCommentState()
    const page = createPageInstance()
    page.commentStorageVersion = 2

    const calls = []
    const origToggleV2 = commentService.toggleLikeV2
    commentService.toggleLikeV2 = async (params) => {
      calls.push(params)
      return {
        success: true,
        liked: params.action === 'like',
        commentId: params.commentId
      }
    }

    try {
      const ev = {
        currentTarget: {
          dataset: { plid: 'c_1', index0: 0, pllzid: 'user_author_1', plnr: '第一条评论' }
        }
      }

      // 1. 点赞
      await page.pldianzan(ev)
      assert.equal(calls.length, 1)
      assert.equal(calls[0].postId, 'post_test_1')
      assert.equal(calls[0].commentId, 'c_1')
      assert.equal(calls[0].action, 'like')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, true)
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 3)

      // 2. 取消点赞
      await page.pldianzan(ev)
      assert.equal(calls.length, 2)
      assert.equal(calls[1].action, 'unlike')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, false)
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 2)
    } finally {
      commentService.toggleLikeV2 = origToggleV2
    }
  })

  // 恢复全局环境
  global.getApp = originalGetApp
  global.wx = originalWx
})
