const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

test('Comments V2 置顶评论删除专项回归测试', async (t) => {
  let currentUser = {
    _id: 'u_louzhu_01',
    userId: 'u_louzhu_01',
    userinfo: { login: true, username: '测试楼主', userphoto: '/images/avatar.png' },
    masks: [{ identityId: 'mask_01', maskId: 'mask_01', nickname: '马甲楼主' }]
  }

  const appObj = {
    get userInfo() { return currentUser },
    set userInfo(v) { currentUser = v },
    getCurrentSchoolId: () => 'tjarts',
    homeSchoolId: 'tjarts',
    ssinfo: { plnb: 10 }
  }

  global.getApp = () => appObj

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
  const plate2Comments = require('../miniprogram/utils/plate2-comments.js')

  // 模拟 Page 上绑定的真实 changanshanchu 核心逻辑
  let plate2Methods = {}
  try {
    const originalPage = global.Page
    global.Page = (config) => { plate2Methods = config }
    delete require.cache[path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.js')]
    require('../miniprogram/pages/plate2/plate2.js')
    global.Page = originalPage
  } catch (_) {}

  function createTestPage(initialData = {}) {
    const page = {
      ...plate2Methods,
      ...plate2Comments,
      commentStorageVersion: 2,
      data: {
        id: 'post_100',
        schoolId: 'tjarts',
        commentStorageVersion: 2,
        pinnedComment: null,
        locatedComment: null,
        ss_xx: {
          _id: 'post_100',
          authorId: 'u_louzhu_01',
          schoolId: 'tjarts',
          ss_xx: {
            lzid: 'u_louzhu_01',
            schoolId: 'tjarts',
            huifunb: 5,
            huifunr: [
              { commentId: 'c_reg_0', pinglunID: 'c_reg_0', name: '普通第0条', wbnr: '普通0内容', plrid: 'user_other_0', huifu: [], replyCount: 0, status: 'normal' },
              { commentId: 'c_reg_1', pinglunID: 'c_reg_1', name: '普通第1条', wbnr: '普通1内容', plrid: 'user_other_1', huifu: [], replyCount: 0, status: 'normal' }
            ]
          }
        },
        ...initialData
      },
      setData(payload, callback) {
        for (const k of Object.keys(payload)) {
          if (k.includes('.')) {
            const parts = k.split('.')
            let curr = this.data
            for (let i = 0; i < parts.length - 1; i++) {
              curr = curr[parts[i]]
            }
            curr[parts[parts.length - 1]] = payload[k]
          } else {
            this.data[k] = payload[k]
          }
        }
        if (typeof callback === 'function') callback()
      }
    }
    return page
  }

  await t.test('1. 置顶评论首次删除成功且无二级回复时，pinnedComment 彻底置空，普通评论列表第 0 项不被误删', async () => {
    toasts.length = 0
    const page = createTestPage({
      pinnedComment: {
        commentId: 'c_pin_1',
        pinglunID: 'c_pin_1',
        name: '置顶无回复',
        wbnr: '置顶原句',
        plrid: 'u_commenter_99',
        huifu: [],
        replyCount: 0,
        status: 'normal'
      }
    })

    const originalDelete = commentService.deleteCommentV2
    commentService.deleteCommentV2 = async () => ({
      success: true,
      commentId: 'c_pin_1',
      level: 1,
      deleted: 'comment',
      idempotent: false,
      status: 'deleted_by_user',
      remainingReplies: 0
    })

    try {
      // 模拟长按触发 showCommentMenu
      page.showCommentMenu({
        currentTarget: {
          dataset: {
            item: page.data.pinnedComment,
            type: 'pinned',
            index: 'pinned'
          }
        }
      })
      assert.equal(page.data.selectedComment.type, 'pinned')
      assert.equal(page.data.selectedComment.index0, 'pinned')

      // 触发删除
      page.handleMenuDelete()
      await new Promise(r => setTimeout(r, 50))

      assert.equal(page.data.pinnedComment, null, '置顶评论卡片应被清除')
      assert.equal(page.data.ss_xx.ss_xx.huifunr.length, 2, '普通评论数组长度保持为 2，严禁误删第 0 项')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].commentId, 'c_reg_0', '第 0 项普通评论依然是 c_reg_0')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[1].commentId, 'c_reg_1', '第 1 项普通评论依然是 c_reg_1')
      const successToast = toasts.find(t => t.title === '删除成功')
      assert.ok(successToast, '必须提示删除成功')
    } finally {
      commentService.deleteCommentV2 = originalDelete
    }
  })

  await t.test('2. 置顶评论有二级回复时删除，原地转换为 deleted_by_user 占位符并保留二级回复树', async () => {
    toasts.length = 0
    const page = createTestPage({
      pinnedComment: {
        commentId: 'c_pin_with_sub',
        pinglunID: 'c_pin_with_sub',
        name: '精彩置顶',
        wbnr: '精彩评论原句',
        plrid: 'u_commenter_99',
        huifu: [{ commentId: 'r_sub_1', plrid: 'u_sub_1', wbnr: '跟帖回复1' }],
        replyCount: 1,
        status: 'normal'
      }
    })

    const originalDelete = commentService.deleteCommentV2
    commentService.deleteCommentV2 = async () => ({
      success: true,
      commentId: 'c_pin_with_sub',
      level: 1,
      deleted: 'comment',
      idempotent: false,
      status: 'deleted_by_user',
      remainingReplies: 1
    })

    try {
      page.showCommentMenu({
        currentTarget: {
          dataset: {
            item: page.data.pinnedComment,
            type: 'pinned',
            index0: 'pinned'
          }
        }
      })

      page.handleMenuDelete()
      await new Promise(r => setTimeout(r, 50))

      assert.ok(page.data.pinnedComment, '含二级回复的置顶评论卡片应继续保留')
      assert.equal(page.data.pinnedComment.status, 'deleted_by_user', '状态应转为 deleted_by_user')
      assert.equal(page.data.pinnedComment.isPlaceholder, true, '应标记为占位符')
      assert.ok(
        page.data.pinnedComment.wbnr === '* 该回复已被楼主删除 *' ||
        page.data.pinnedComment.wbnr === '* 该回复已被本人删除 *' ||
        page.data.pinnedComment.wbnr === '* 内容被卷入异次元漩涡 *' ||
        page.data.pinnedComment.wbnr === '该评论已删除',
        '文案应转为占位提示'
      )
      assert.equal(page.data.pinnedComment.huifu.length, 1, '二级回复应完整保留')
      assert.equal(page.data.ss_xx.ss_xx.huifunr.length, 2, '普通评论完全未受干扰')
    } finally {
      commentService.deleteCommentV2 = originalDelete
    }
  })

  await t.test('3. 云端删除成功但本地 UI 更新发生异常时，绝不误报“删除失败”，提示成功并触发重拉取自愈', async () => {
    toasts.length = 0
    let refreshTriggered = false
    const page = createTestPage({
      pinnedComment: {
        commentId: 'c_pin_ui_err',
        pinglunID: 'c_pin_ui_err',
        name: '置顶异常项',
        wbnr: '原句',
        plrid: 'u_commenter_99',
        huifu: [],
        replyCount: 0,
        status: 'normal'
      }
    })
    page.refreshComments = () => { refreshTriggered = true }

    const originalDelete = commentService.deleteCommentV2
    commentService.deleteCommentV2 = async () => ({
      success: true,
      commentId: 'c_pin_ui_err'
    })

    const originalSetData = page.setData
    try {
      page.showCommentMenu({
        currentTarget: {
          dataset: {
            item: page.data.pinnedComment,
            type: 'pinned',
            index: 'pinned'
          }
        }
      })

      // 在 showCommentMenu 之后 mock 本地 UI 更新阶段崩溃
      page.setData = () => { throw new Error('MOCK_LOCAL_UI_RENDER_CRASH') }

      page.handleMenuDelete()
      await new Promise(r => setTimeout(r, 50))

      const failToast = toasts.find(t => t.title === '删除失败')
      assert.equal(failToast, undefined, '云端已成功时绝不能提示“删除失败”')
      const successToast = toasts.find(t => t.title === '删除成功')
      assert.ok(successToast, '应告知用户删除成功')
      assert.equal(refreshTriggered, true, '本地异常后应触发 refreshComments 自愈')
    } finally {
      page.setData = originalSetData
      commentService.deleteCommentV2 = originalDelete
    }
  })

  await t.test('4. 连续点击删除时防重复提交机制拦截后续请求', async () => {
    const page = createTestPage({
      pinnedComment: {
        commentId: 'c_pin_concurrency',
        pinglunID: 'c_pin_concurrency',
        name: '置顶连击',
        wbnr: '原句',
        plrid: 'u_commenter_99',
        huifu: [],
        replyCount: 0,
        status: 'normal'
      }
    })

    let callCount = 0
    const originalDelete = commentService.deleteCommentV2
    commentService.deleteCommentV2 = async () => {
      callCount++
      await new Promise(r => setTimeout(r, 80))
      return { success: true }
    }

    try {
      page.showCommentMenu({
        currentTarget: { dataset: { item: page.data.pinnedComment, type: 'pinned', index: 'pinned' } }
      })

      // 第一次点击
      page.handleMenuDelete()
      assert.equal(page._commentDeleting, true, '首次调用后 _commentDeleting 锁应置为 true')

      // 模拟网络延迟中连续触发第二次点击
      page.handleMenuDelete()
      await new Promise(r => setTimeout(r, 120))

      assert.equal(callCount, 1, '防重复提交锁生效，连续点击只触发一次云函数调用')
      assert.equal(page._commentDeleting, false, '完成后锁恢复为 false')
    } finally {
      commentService.deleteCommentV2 = originalDelete
    }
  })

  await t.test('5. 马甲发帖楼主合法删除他人置顶评论；无权限用户被明确拦截', async () => {
    toasts.length = 0
    const appInstance = global.getApp()
    appInstance.userInfo = {
      _id: 'u_louzhu_01',
      userId: 'u_louzhu_01',
      userinfo: { login: true, username: '测试楼主' },
      masks: [{ identityId: 'mask_01', maskId: 'mask_01', nickname: '马甲楼主' }]
    }

    // 场景 A：楼主用马甲发帖
    const page = createTestPage({
      ss_xx: {
        _id: 'post_100',
        authorId: 'u_author_other',
        isMask: true,
        maskId: 'mask_01', // 当前用户的马甲
        ss_xx: {
          lzid: 'mask_01',
          maskId: 'mask_01',
          huifunb: 5,
          huifunr: []
        }
      },
      pinnedComment: {
        commentId: 'c_pin_other',
        plrid: 'user_random_passerby',
        wbnr: '路人甲评论'
      }
    })

    let deleteCalled = false
    const originalDelete = commentService.deleteCommentV2
    commentService.deleteCommentV2 = async () => {
      deleteCalled = true
      return { success: true }
    }

    try {
      page.showCommentMenu({
        currentTarget: { dataset: { item: page.data.pinnedComment, type: 'pinned', index: 'pinned' } }
      })
      page.handleMenuDelete()
      await new Promise(r => setTimeout(r, 50))
      assert.equal(deleteCalled, true, '马甲发帖楼主能顺利通过前端鉴权并发起删除')

      // 场景 B：非作者、非楼主且非管理员
      currentUser = { _id: 'u_stranger', userId: 'u_stranger', masks: [] }
      appInstance.userInfo = currentUser
      deleteCalled = false
      toasts.length = 0

      await page.changanshanchu({
        currentTarget: {
          dataset: {
            id0: 'user_random_passerby',
            commentId: 'c_pin_other',
            index: 'pinned'
          }
        }
      })
      assert.equal(deleteCalled, false, '无权限用户绝不能发起云端删除调用')
      const permToast = toasts.find(t => t.title === '无权删除')
      assert.ok(permToast, '无权限用户明确提示“无权删除”')
    } finally {
      commentService.deleteCommentV2 = originalDelete
      currentUser = {
        _id: 'u_louzhu_01',
        userId: 'u_louzhu_01',
        masks: [{ identityId: 'mask_01', maskId: 'mask_01' }]
      }
      appInstance.userInfo = currentUser
    }
  })

  await t.test('6. 普通一级评论和二级回复正常删除，原有功能不回归', async () => {
    toasts.length = 0
    const page = createTestPage({
      ss_xx: {
        _id: 'post_100',
        authorId: 'u_louzhu_01',
        ss_xx: {
          lzid: 'u_louzhu_01',
          huifunb: 2,
          huifunr: [
            { commentId: 'c_regular_0', plrid: 'u_louzhu_01', wbnr: '一级评论0', huifu: [{ commentId: 'r_reply_0', plrid: 'u_louzhu_01', wbnr: '回复0' }], replyCount: 1, status: 'normal' },
            { commentId: 'c_regular_1', plrid: 'u_louzhu_01', wbnr: '一级评论1', huifu: [], replyCount: 0, status: 'normal' }
          ]
        }
      }
    })

    const originalDelete = commentService.deleteCommentV2
    commentService.deleteCommentV2 = async () => ({
      success: true,
      removedCount: 1
    })

    try {
      // 6.1 删除二级回复（对齐朵朵软删除留痕占位）
      page.changanshanchu({
        currentTarget: {
          dataset: {
            id0: 'u_louzhu_01',
            id1: 'u_louzhu_01',
            index: 0,
            index1: 0,
            commentId: 'r_reply_0',
            rootCommentId: 'c_regular_0'
          }
        }
      })
      await new Promise(r => setTimeout(r, 50))
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].huifu.length, 1, '对齐朵朵软删除留痕占位，二级回复不被移除')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].huifu[0].isDeleted, true, '二级回复标记为已删除')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].replyCount, 0, '一级评论 replyCount 递减为 0')

      // 6.2 删除普通一级评论 (无回复，对齐朵朵全量软删除占位留痕)
      page.changanshanchu({
        currentTarget: {
          dataset: {
            id0: 'u_louzhu_01',
            index: 1,
            commentId: 'c_regular_1'
          }
        }
      })
      await new Promise(r => setTimeout(r, 50))
      assert.equal(page.data.ss_xx.ss_xx.huifunr.length, 2, '对齐朵朵软删除留痕，一级评论不从列表中移除')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[1].isPlaceholder, true, '被删评论原地占位')
      assert.ok(page.data.ss_xx.ss_xx.huifunr[1].wbnr === '* 该回复已被本人删除 *' || page.data.ss_xx.ss_xx.huifunr[1].wbnr === '* 内容被卷入异次元漩涡 *', '即时删除文案为本人删除占位')
      assert.equal(page.data.ss_xx.ss_xx.huifunr[0].commentId, 'c_regular_0', '未被删除的评论完好保留')
    } finally {
      commentService.deleteCommentV2 = originalDelete
    }
  })
})
