const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

test('黑市2.0: plate2 帖子详情页点赞即时响应优化', async (t) => {
  const originalPage = global.Page
  const originalGetApp = global.getApp
  const originalWx = global.wx

  let capturedPageConfig = null
  global.Page = (cfg) => { capturedPageConfig = cfg }

  const mockApp = {
    userInfo: {
      userId: 'user_u1',
      _id: 'user_doc_1',
      ban: false,
      userinfo: { username: '测试同学', userphoto: '/avatar.png', login: true }
    },
    ssinfo: { lovenb: 0, plnb: 0 },
    loveinfo: '',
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

  // 加载 plate2 相关模块
  const plate2Interactions = require('../miniprogram/utils/plate2-interactions')
  const plate2Lifecycle = require('../miniprogram/utils/plate2-lifecycle')
  const plate2Data = require('../miniprogram/utils/plate2-data')
  const postService = require('../miniprogram/services/post-service')

  // 创建页面实例辅助函数
  function createPageInstance(initialDianzan = false, initialNb = 3) {
    const instance = {
      data: {
        id: 'post_like_test_1',
        schoolId: 'tjarts',
        dianzan: initialDianzan,
        liuyan: false,
        alldibutitle: ['提示'],
        ss_xx: {
          _id: 'post_like_test_1',
          _openid: 'owner_openid',
          schoolId: 'tjarts',
          ss_xx: {
            nr: '详情页点赞优化测试帖',
            lzid: 'owner_user_id',
            dianzanid: initialDianzan ? ['user_u1'] : [],
            dianzannb: initialNb
          }
        }
      },
      setData(updates, cb) {
        Object.assign(this.data, updates)
        if (updates.dianzan !== undefined) this.data.dianzan = updates.dianzan
        if (updates.ss_xx !== undefined) this.data.ss_xx = updates.ss_xx
        if (cb) cb()
      },
      checkFullLogin() { return true },
      setChatListHeight() {},
      addlookhistory() {},
      ...plate2Interactions,
      ...plate2Lifecycle,
      ...plate2Data
    }
    return instance
  }

  // -------------------------------------------------------------
  // 测试 1: 点击点赞立即乐观更新（0ms），无需等待接口返回
  // -------------------------------------------------------------
  await t.test('1. 点击点赞立即切换图标与数量（+1），网络在途时已呈现点赞状态', async () => {
    const page = createPageInstance(false, 5)
    let networkResolved = false

    const origToggleLike = postService.toggleLike
    postService.toggleLike = async () => {
      // 模拟网络延时 50ms
      await new Promise(r => setTimeout(r, 50))
      networkResolved = true
      return { success: true, liked: true }
    }

    const likePromise = page.dianzan()

    // 关键断言：在网络尚未返回之前，UI 与数据已立即乐观变为已点赞与数量 +1
    assert.equal(networkResolved, false, '网络请求应当仍在在途状态')
    assert.equal(page.data.dianzan, true, '点赞图标应立即变为 true')
    assert.equal(page.data.ss_xx.ss_xx.dianzannb, 6, '点赞计数应立即从 5 增至 6')
    assert.equal(mockApp.ssinfo.lovenb, 6, '全局 ssinfo.lovenb 应同步为 6')
    assert.equal(mockApp.loveinfo, 'true', '全局 loveinfo 应设为 true')

    await likePromise
    assert.equal(networkResolved, true, '网络请求最终完成')
    assert.equal(page.data.dianzan, true, '成功后最终状态保持为 true')
    assert.equal(page.data.ss_xx.ss_xx.dianzannb, 6, '成功后数量保持为 6')

    postService.toggleLike = origToggleLike
  })

  // -------------------------------------------------------------
  // 测试 2: 点击取消点赞立即乐观更新（-1），最低为 0
  // -------------------------------------------------------------
  await t.test('2. 点击取消点赞立即切换图标与数量（-1），最低为 0', async () => {
    const page = createPageInstance(true, 1)

    const origToggleLike = postService.toggleLike
    postService.toggleLike = async () => {
      return { success: true, liked: false }
    }

    const unlikePromise = page.dianzan()
    // 立即生效
    assert.equal(page.data.dianzan, false, '取消点赞图标应立即变为 false')
    assert.equal(page.data.ss_xx.ss_xx.dianzannb, 0, '点赞计数应立即从 1 减至 0')
    assert.equal(mockApp.loveinfo, 'false', '全局 loveinfo 应设为 false')

    await unlikePromise

    // 当初始数量为 0 时取消点赞，不会变为负数
    const pageZero = createPageInstance(true, 0)
    await pageZero.dianzan()
    assert.equal(pageZero.data.dianzan, false)
    assert.equal(pageZero.data.ss_xx.ss_xx.dianzannb, 0, '数量最低为 0，不能出现负数')

    postService.toggleLike = origToggleLike
  })

  // -------------------------------------------------------------
  // 测试 3: 快速连续点击（防重与顺序控制，前后端状态一致）
  // -------------------------------------------------------------
  await t.test('3. 快速连续点击：在途点击排队同步，最终状态严格与服务器对齐', async () => {
    const page = createPageInstance(false, 2)
    const callLog = []

    const origToggleLike = postService.toggleLike
    let serverCurrentLiked = false

    postService.toggleLike = async () => {
      callLog.push('call_start')
      await new Promise(r => setTimeout(r, 40))
      serverCurrentLiked = !serverCurrentLiked
      callLog.push(`call_end_${serverCurrentLiked}`)
      return { success: true, liked: serverCurrentLiked }
    }

    // 用户快速点击 2 次：点赞 -> 取消点赞
    const p1 = page.dianzan() // click 1: 期望变为 true
    assert.equal(page.data.dianzan, true, '第一次点击立即为 true')
    assert.equal(page.data.ss_xx.ss_xx.dianzannb, 3)

    const p2 = page.dianzan() // click 2: 在在途期间再次点击，期望变为 false
    assert.equal(page.data.dianzan, false, '第二次点击立即为 false')
    assert.equal(page.data.ss_xx.ss_xx.dianzannb, 2)

    await Promise.all([p1, p2])

    // 最终状态必须是未点赞，数量为 2
    assert.equal(page.data.dianzan, false, '最终本地点赞状态为 false')
    assert.equal(serverCurrentLiked, false, '最终服务端状态也为 false')
    assert.equal(page.data.ss_xx.ss_xx.dianzannb, 2, '最终点赞数量为 2')

    postService.toggleLike = origToggleLike
  })

  // -------------------------------------------------------------
  // 测试 4: 网络或接口异常时自动回滚至点击前状态
  // -------------------------------------------------------------
  await t.test('4. 接口失败时自动回滚至点击前的状态与数量，并给出提示', async () => {
    const page = createPageInstance(false, 8)
    toastMessage = ''

    const origToggleLike = postService.toggleLike
    postService.toggleLike = async () => {
      await new Promise(r => setTimeout(r, 20))
      throw new Error('网络连接超时')
    }

    const likePromise = page.dianzan()
    // 立即乐观变更
    assert.equal(page.data.dianzan, true)
    assert.equal(page.data.ss_xx.ss_xx.dianzannb, 9)

    await likePromise

    // 失败后回滚
    assert.equal(page.data.dianzan, false, '失败后必须回滚为 false')
    assert.equal(page.data.ss_xx.ss_xx.dianzannb, 8, '失败后点赞数必须回滚为 8')
    assert.equal(mockApp.ssinfo.lovenb, 8, '全局 ssinfo 回滚')
    assert.equal(mockApp.loveinfo, 'false', '全局 loveinfo 回滚')
    assert.ok(toastMessage.includes('点赞失败') || toastMessage.includes('超时'), '应给出简短错误提示')

    postService.toggleLike = origToggleLike
  })

  // -------------------------------------------------------------
  // 测试 5: 页面重新进入及跨页面（主页与详情页）状态一致性
  // -------------------------------------------------------------
  await t.test('5. 跨页面状态同步：主页点赞后进详情页即时生效；详情页点赞后回主页即时更新', async () => {
    const postId = 'post_cross_sync_1'

    // 5.1 场景 A: 主页点赞后进详情页
    // 主页通过 postService 记录了最新状态
    postService.notifyPostState(postId, { love: true, dianzannb: 15 })

    // 详情页通过 onLoad 进入
    const detailPage = createPageInstance(false, 0)
    detailPage.data.id = postId
    detailPage.data.dianzan = -1

    detailPage.onLoad({ id: postId, schoolId: 'tjarts' })
    assert.equal(detailPage.data.dianzan, true, '详情页 onLoad 应立即获取主页同步的点赞状态 (true)')

    // 详情页 jiazai 收到服务端响应时，本地更新覆盖权威校准
    const postRecord = {
      _id: postId,
      schoolId: 'tjarts',
      love: true,
      ss_xx: { nr: '跨页同步帖', dianzannb: 14 }
    }
    const origGetPost = postService.getPost
    postService.getPost = async () => postRecord

    detailPage.jiazai(postId)
    await new Promise(r => setTimeout(r, 30))

    assert.equal(detailPage.data.dianzan, true, '加载完成后点赞状态保持为 true')
    assert.equal(detailPage.data.ss_xx.ss_xx.dianzannb, 15, '加载完成后保留本地最新的点赞数量 15')

    // 5.2 场景 B: 详情页点赞后返回主页
    // 在详情页取消点赞
    const origToggleLike = postService.toggleLike
    postService.toggleLike = async () => ({ success: true, liked: false })
    await detailPage.dianzan()

    assert.equal(detailPage.data.dianzan, false)
    assert.equal(detailPage.data.ss_xx.ss_xx.dianzannb, 14)

    // 主页获取状态
    const homeList = [
      { _id: postId, love: true, ss_xx: { dianzannb: 15 } }
    ]
    const { changed, list } = postService.applyPostState(homeList)
    assert.equal(changed, true, '主页应检测到状态变更')
    assert.equal(list[0].love, false, '主页列表对应帖子 love 应变为 false')
    assert.equal(list[0].ss_xx.dianzannb, 14, '主页列表对应帖子数量应同步为 14')

    postService.getPost = origGetPost
    postService.toggleLike = origToggleLike
  })

  // 恢复全局
  global.Page = originalPage
  global.getApp = originalGetApp
  global.wx = originalWx
})
