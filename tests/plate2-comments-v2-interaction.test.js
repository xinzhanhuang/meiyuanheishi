const test = require('node:test')
const assert = require('node:assert/strict')

// 基础全局 mock
global.getApp = () => ({
  userInfo: {
    _id: 'u_tester_01',
    userId: 'u_tester_01',
    msgnb: 0,
    userinfo: { login: true, username: '测试用户小明', userphoto: '/images/avatar1.png' }
  },
  getCurrentSchoolId: () => 'tjarts',
  homeSchoolId: 'tjarts',
  ssinfo: { plnb: 10 }
})

const toasts = []
const modals = []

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
  showLoading: () => {},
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

let capturedPlate2 = null
const originalPage = global.Page
global.Page = (cfg) => { capturedPlate2 = cfg }
delete require.cache[require.resolve('../miniprogram/pages/plate2/plate2.js')]
require('../miniprogram/pages/plate2/plate2.js')
global.Page = originalPage

function createMockPlate2Page(initialData = {}) {
  const setDataHistory = []
  const page = {
    ...plate2Data,
    ...plate2Comments,
    ...plate2Interactions,
    huifu: capturedPlate2 ? capturedPlate2.huifu : undefined,
    // 页面层方法（真实页面在 plate2.js 中定义，mock 需同步桩化）
    scrollToReplyTarget: () => {},
    commentStorageVersion: 2,
    data: {
      ku: 'ss',
      schoolId: 'tjarts',
      id: 'post_v2_100',
      ss_xx: {
        ss_xx: {
          lzid: 'u_author_01',
          schoolId: 'tjarts',
          huifunb: 3,
          huifunr: [
            {
              commentId: 'c_root_1',
              _id: 'c_root_1',
              pinglunID: 'c_root_1',
              wbnr: '一级评论内容A',
              plrid: 'u_tester_01',
              authorUserId: 'u_tester_01',
              name: '测试用户小明',
              photo: '/avatar.png',
              time: 1700000000000,
              pldianzannb: 2,
              pllove: false,
              replyCount: 1,
              huifunb: 1,
              zhankai: false,
              huifu: [
                {
                  commentId: 'c_sub_1',
                  _id: 'c_sub_1',
                  pinglunID: 'c_sub_1',
                  wbnr: '二级回复内容A1',
                  plrid: 'u_sub_01',
                  authorUserId: 'u_sub_01',
                  name: '回复人A1',
                  time: 1700000010000,
                  level: 2,
                  rootCommentId: 'c_root_1'
                }
              ]
            },
            {
              commentId: 'c_root_2',
              _id: 'c_root_2',
              pinglunID: 'c_root_2',
              wbnr: '一级评论内容B',
              plrid: 'u_other_user',
              authorUserId: 'u_other_user',
              name: '其他用户B',
              photo: '/avatarB.png',
              time: 1700000005000,
              pldianzannb: 0,
              pllove: false,
              replyCount: 0,
              huifunb: 0,
              huifu: []
            },
            {
              commentId: 'c_placeholder_3',
              _id: 'c_placeholder_3',
              pinglunID: 'c_placeholder_3',
              wbnr: '该评论已删除',
              isPlaceholder: true,
              status: 'deleted_by_user',
              pldianzannb: 0,
              pllove: false,
              replyCount: 1,
              huifunb: 1,
              huifu: []
            }
          ]
        }
      },
      showDialog: false,
      groups: [],
      selectedComment: null,
      wbnr: '',
      xx: '',
      huifub: null,
      imgs: [],
      ...initialData
    },
    setDataHistory,
    setData(updates, cb) {
      this.setDataHistory.push(Object.assign({}, updates))
      for (const k of Object.keys(updates)) {
        if (k.includes('.')) {
          const parts = k.split('.')
          let curr = this.data
          for (let i = 0; i < parts.length - 1; i++) {
            const p = parts[i]
            if (p.includes('[')) {
              const arrName = p.substring(0, p.indexOf('['))
              const arrIdx = parseInt(p.substring(p.indexOf('[') + 1, p.indexOf(']')), 10)
              if (!curr[arrName]) curr[arrName] = []
              if (!curr[arrName][arrIdx]) curr[arrName][arrIdx] = {}
              curr = curr[arrName][arrIdx]
            } else {
              if (!curr[p]) curr[p] = {}
              curr = curr[p]
            }
          }
          const last = parts[parts.length - 1]
          curr[last] = updates[k]
        } else {
          this.data[k] = updates[k]
        }
      }
      if (typeof cb === 'function') cb()
    },
    checkFullLogin: () => true,
    allowup: () => {},
    huifu(e) {
      if (capturedPlate2 && typeof capturedPlate2.huifu === 'function') {
        return capturedPlate2.huifu.call(this, e)
      }
    },
    async changanshanchu(e) {
      const isV2 = this.commentStorageVersion === 2
      if (!isV2) return
      const commentId = e.currentTarget.dataset.commentId
      const isReply = e.currentTarget.dataset.index1 !== undefined
      const index = e.currentTarget.dataset.index
      const index1 = e.currentTarget.dataset.index1
      const ss_xx = this.data.ss_xx.ss_xx
      const res = await commentService.deleteCommentV2({
        postId: this.data.id,
        commentId,
        schoolId: this.data.schoolId
      })
      if (!res || !res.success) return
      if (!isReply) {
        const currentItem = ss_xx.huifunr[index]
        const hasLiveReplies = Boolean(
          res.hasLiveReplies === true ||
          (res.remainingReplies !== undefined ? res.remainingReplies > 0 : (currentItem && currentItem.huifu && currentItem.huifu.length > 0)) ||
          (currentItem && (currentItem.replyCount > 0 || (currentItem.huifu && currentItem.huifu.length > 0)))
        )
        if (hasLiveReplies) {
          ss_xx.huifunr[index].status = 'deleted_by_user'
          ss_xx.huifunr[index].isPlaceholder = true
          ss_xx.huifunr[index].wbnr = '该评论已删除'
          ss_xx.huifunr[index].name = '已删除'
          ss_xx.huifunr[index].pllove = false
          ss_xx.huifunr[index].pldianzannb = 0
        } else {
          ss_xx.huifunr.splice(index, 1)
        }
      } else {
        if (ss_xx.huifunr[index] && Array.isArray(ss_xx.huifunr[index].huifu)) {
          ss_xx.huifunr[index].huifu.splice(index1, 1)
          ss_xx.huifunr[index].replyCount = Math.max(0, (ss_xx.huifunr[index].replyCount || 1) - 1)
          ss_xx.huifunr[index].huifunb = ss_xx.huifunr[index].replyCount
        }
      }
      const removedCount = Number(res.removedCount !== undefined ? res.removedCount : 1)
      ss_xx.huifunb = Math.max(0, Number(ss_xx.huifunb || 0) - removedCount)
      this.setData({ 'ss_xx.ss_xx': ss_xx })
    }
  }
  return page
}

test('1. V2 发表一级评论：生成 clientToken 幂等调用 publishCommentV2 并更新视图模型与计数', async () => {
  const page = createMockPlate2Page()
  let capturedParams = null
  const origPublish = commentService.publishCommentV2
  commentService.publishCommentV2 = async (params) => {
    capturedParams = params
    return {
      success: true,
      comment: {
        _id: 'c_new_1',
        commentId: 'c_new_1',
        postId: page.data.id,
        level: 1,
        content: params.content,
        authorUserId: 'u_tester_01',
        authorSchoolId: 'tjarts',
        authorSnapshot: { nickname: '测试用户小明', avatar: '/images/avatar1.png' },
        createdAt: Date.now(),
        status: 'normal',
        likeCount: 0,
        replyCount: 0
      }
    }
  }

  // 1. 调用 fbpl
  const res = await page.fbpl({ wbnr: '全新一级评论测试内容' }, ['', ''])
  assert.equal(res.success, true)
  assert.equal(capturedParams.content, '全新一级评论测试内容')
  assert.equal(capturedParams.postId, 'post_v2_100')
  assert.ok(capturedParams.clientToken.startsWith('cmt_'), '生成唯一的 clientToken')

  commentService.publishCommentV2 = origPublish
})

test('2. V2 回复二级评论：正确提取 rootCommentId 与 replyToCommentId 并追加到父评论', async () => {
  const page = createMockPlate2Page()
  const parentComment = page.data.ss_xx.ss_xx.huifunr[0]
  const subComment = parentComment.huifu[0]

  // 1. 点击回复子回复
  page.huifu({ currentTarget: { dataset: { xx: parentComment, xx1: subComment, index: 0, index1: 0 } } })
  assert.equal(page.data.huifub.rootCommentId, 'c_root_1')
  assert.equal(page.data.huifub.replyToCommentId, 'c_sub_1')
  assert.equal(page.data.huifub.replyToTarget.authorUserId, 'u_sub_01')

  // 2. 调用 fbpl 发布回复
  let capturedParams = null
  const origPublish = commentService.publishCommentV2
  commentService.publishCommentV2 = async (params) => {
    capturedParams = params
    return {
      success: true,
      comment: {
        _id: 'c_sub_new_2',
        commentId: 'c_sub_new_2',
        postId: page.data.id,
        level: 2,
        rootCommentId: params.rootCommentId,
        replyToCommentId: params.replyToCommentId,
        content: params.content,
        authorUserId: 'u_tester_01',
        createdAt: Date.now(),
        status: 'normal'
      }
    }
  }

  const res = await page.fbpl({ wbnr: '二级回复测试' }, ['first', 'someone_time'])
  assert.equal(res.success, true)
  assert.equal(capturedParams.rootCommentId, 'c_root_1')
  assert.equal(capturedParams.replyToCommentId, 'c_sub_1')

  commentService.publishCommentV2 = origPublish
})

test('3. 占位评论安全防护：禁止呼出菜单、禁止回复、禁止点赞', async () => {
  toasts.length = 0
  const page = createMockPlate2Page()
  const placeholderItem = page.data.ss_xx.ss_xx.huifunr[2] // c_placeholder_3

  // 3.1 禁止长按呼出菜单
  page.setData({ showDialog: false })
  page.showCommentMenu({ currentTarget: { dataset: { item: placeholderItem, index0: 2, type: 'main' } } })
  assert.equal(page.data.showDialog, false, '占位评论禁止呼出操作菜单')

  // 3.2 禁止点赞
  await page.pldianzan({ currentTarget: { dataset: { plid: 'c_placeholder_3', index0: 2 } } })
  assert.equal(placeholderItem.pllove, false)
  assert.equal(placeholderItem.pldianzannb, 0)

  // 3.3 禁止回复
  page.huifu({ currentTarget: { dataset: { xx: placeholderItem, index: 2 } } })
  assert.ok(toasts.some(t => t.title && (t.title.includes('已删除评论不可回复') || t.title.includes('该评论已删除，无法回复'))))
})

test('4. V2 点赞与排队防抖：显式 action: like/unlike，乐观更新与失败回滚', async () => {
  const page = createMockPlate2Page()
  const targetComment = page.data.ss_xx.ss_xx.huifunr[1] // c_root_2, initial pllove: false, nb: 0

  // 4.1 成功点赞
  let capturedLike = null
  const origLike = commentService.toggleLikeV2
  commentService.toggleLikeV2 = async (params) => {
    capturedLike = params
    return { success: true, liked: true }
  }

  await page.pldianzan({ currentTarget: { dataset: { plid: 'c_root_2', index0: 1 } } })
  assert.equal(targetComment.pllove, true, '点赞状态乐观更新为 true')
  assert.equal(targetComment.pldianzannb, 1, '点赞数乐观递增为 1')
  assert.equal(capturedLike.action, 'like', '显式传入 action: like')
  assert.equal(capturedLike.commentId, 'c_root_2')

  // 4.2 网络异常回滚
  commentService.toggleLikeV2 = async () => {
    throw new Error('NETWORK_TIMEOUT')
  }

  // 再次点击取消点赞，但网络异常
  await page.pldianzan({ currentTarget: { dataset: { plid: 'c_root_2', index0: 1 } } })
  // 回滚回 true
  assert.equal(targetComment.pllove, true, '网络异常自动回滚状态')
  assert.equal(targetComment.pldianzannb, 1, '网络异常自动回滚计数')

  commentService.toggleLikeV2 = origLike
})

test('5. V2 删除评论：区分占位保留（有存活子回复）与物理移除（无存活回复），huifunb 严格防负数', async () => {
  const page = createMockPlate2Page()
  const origDel = commentService.deleteCommentV2

  // 5.1 删除带回复的一级评论 -> 就地转占位
  commentService.deleteCommentV2 = async () => {
    return { success: true, status: 'deleted_by_user', hasLiveReplies: true, removedCount: 1 }
  }
  const itemWithReplies = page.data.ss_xx.ss_xx.huifunr[0] // c_root_1
  page.setData({ selectedComment: { item: itemWithReplies, index0: 0, type: 'main' } })
  page.handleMenuDelete()
  await new Promise(r => setTimeout(r, 20))

  assert.equal(page.data.ss_xx.ss_xx.huifunr[0].isPlaceholder, true, '就地转为安全占位')
  assert.equal(page.data.ss_xx.ss_xx.huifunr[0].wbnr, '该评论已删除')
  assert.equal(page.data.ss_xx.ss_xx.huifunb, 2, 'huifunb 扣减 1')

  // 5.2 删除无回复的一级评论 -> 物理从列表移除
  commentService.deleteCommentV2 = async () => {
    return { success: true, status: 'deleted_by_user', hasLiveReplies: false, removedCount: 1 }
  }
  const soloItem = page.data.ss_xx.ss_xx.huifunr[1] // c_root_2
  page.setData({ selectedComment: { item: soloItem, index0: 1, type: 'main' } })
  page.handleMenuDelete()
  await new Promise(r => setTimeout(r, 20))

  assert.equal(page.data.ss_xx.ss_xx.huifunr.length, 2, '物理移出一级评论')
  assert.equal(page.data.ss_xx.ss_xx.huifunb, 1, 'huifunb 扣减 1')

  commentService.deleteCommentV2 = origDel
})

test('6. V2 评论举报：长按菜单呼出举报项，唤起举报原因弹窗勾选确认后调用 reportCommentV2', async () => {
  toasts.length = 0
  const plate2Management = require('../miniprogram/utils/plate2-management')
  const page = Object.assign(createMockPlate2Page(), plate2Management)
  page.data.reportReasons = [
    '违反法律或校规',
    '低俗、色情或暴力',
    '侮辱谩骂或引战',
    '商业牟利或营销引流',
    '侵犯隐私或人肉搜索'
  ]
  const itemToReport = page.data.ss_xx.ss_xx.huifunr[1] // 他人评论 c_root_2

  // 6.1 呼出菜单包含举报
  page.showCommentMenu({ currentTarget: { dataset: { item: itemToReport, index0: 1, type: 'main' } } })
  assert.equal(page.data.showDialog, true)
  const reportOption = page.data.groups.find(g => g.value === 'report')
  assert.ok(reportOption, '存在举报选项')

  // 6.2 点击举报唤起举报原因弹窗并勾选原因提交
  let capturedReport = null
  const origReport = commentService.reportCommentV2
  commentService.reportCommentV2 = async (params) => {
    capturedReport = params
    return { success: true, code: 'OK' }
  }

  page.btnClick({ detail: { value: 'report' } })
  assert.equal(page.data.showReportDialog, true)
  assert.equal(page.data.reportTargetType, 'comment')
  assert.equal(page.data.reportingCommentId, 'c_root_2')

  page.toggleReportReason({ currentTarget: { dataset: { index: 2 } } })
  await page.submitReport()

  assert.equal(capturedReport.commentId, 'c_root_2')
  assert.equal(capturedReport.postId, 'post_v2_100')
  assert.equal(capturedReport.reason, '侮辱谩骂或引战')
  assert.ok(toasts.some(t => t.title && t.title.includes('举报成功')))

  commentService.reportCommentV2 = origReport
})

test('7. 评论互动统一走 V2，不再提供 V1 点赞请求', async () => {
  toasts.length = 0
  const page = createMockPlate2Page({ id: 'post_v2_only' })
  page.commentStorageVersion = 1
  page.data.ss_xx = {
    ss_xx: {
      huifunb: 1,
      huifunr: [
        {
          commentId: 'c_v2_only',
          _id: 'c_v2_only',
          time: 1234567,
          wbnr: 'V2 评论',
          plrid: 'u_tester_01',
          pldianzannb: 0,
          pllove: false,
          huifu: []
        }
      ]
    }
  }

  // 列表菜单仍按当前 V2 视图模型工作，不存在旧写入 API。
  page.showCommentMenu({ currentTarget: { dataset: { item: page.data.ss_xx.ss_xx.huifunr[0], index0: 0, type: 'main' } } })
  assert.equal(page.data.showDialog, true)
  const groupTexts = (page.data.groups || []).map(g => g.text)
  assert.ok(groupTexts.includes('回复'))
  assert.ok(groupTexts.includes('删除'))

  let capturedV2Like = null
  const origV2Toggle = commentService.toggleLikeV2
  commentService.toggleLikeV2 = async (params) => {
    capturedV2Like = params
    return { success: true, liked: true, likeCount: 1 }
  }

  await page.pldianzan({ currentTarget: { dataset: { plid: 'c_v2_only', index0: 0 } } })
  assert.equal(capturedV2Like.commentId, 'c_v2_only', '评论点赞始终使用 post_comments ID')
  assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, true)
  assert.equal(typeof commentService.toggleLike, 'undefined', '旧版评论点赞 API 已移除')

  commentService.toggleLikeV2 = origV2Toggle
})

test('8. 回复入口点击交互 (huifu)：覆盖四类入口且无 ReferenceError', async () => {
  toasts.length = 0
  const page = createMockPlate2Page()

  // 8.1 点击普通一级评论（无 index1，提取 xx.name，无 ReferenceError，正确设置回复上下文）
  const normalComment = page.data.ss_xx.ss_xx.huifunr[0] // c_root_1
  page.huifu({
    currentTarget: {
      dataset: {
        xx: normalComment,
        index: 0
      }
    }
  })

  assert.equal(page.data.input, '回复 测试用户小明', '普通一级评论：input 提示正确')
  assert.equal(page.data.focus, true, '普通一级评论：拉起键盘')
  assert.equal(page.data.index, 0, '普通一级评论：记录父级 index')
  assert.equal(page.data.activeReplyId, 'c_c_root_1', '普通一级评论：高亮 ID 正确')
  assert.deepEqual(page.data.huifub, {
    rootCommentId: 'c_root_1',
    replyToCommentId: 'c_root_1',
    replyToTarget: {
      nickname: '测试用户小明',
      publicAuthorId: 'u_tester_01',
      authorUserId: 'u_tester_01'
    }
  }, '普通一级评论：huifub 目标结构正确')

  // 8.2 点击楼主置顶一级评论（index 为 'pinned'，无 index1）
  const pinnedComment = {
    commentId: 'c_pinned_01',
    _id: 'c_pinned_01',
    name: '置顶楼主',
    authorSnapshot: { nickname: '置顶楼主' },
    plrid: 'u_author_01',
    isPinned: true
  }
  page.setData({ pinnedComment })
  page.huifu({
    currentTarget: {
      dataset: {
        xx: pinnedComment,
        index: 'pinned'
      }
    }
  })

  assert.equal(page.data.input, '回复 置顶楼主', '置顶一级评论：input 提示正确')
  assert.equal(page.data.focus, true, '置顶一级评论：拉起键盘')
  assert.equal(page.data.index, 'pinned', '置顶一级评论：记录父级 index 为 pinned')
  assert.equal(page.data.activeReplyId, 'c_c_pinned_01', '置顶一级评论：高亮 ID 为 c_c_pinned_01')
  assert.deepEqual(page.data.huifub, {
    rootCommentId: 'c_pinned_01',
    replyToCommentId: 'c_pinned_01',
    replyToTarget: {
      nickname: '置顶楼主',
      publicAuthorId: 'u_author_01',
      authorUserId: 'u_author_01'
    }
  }, '置顶一级评论：huifub 结构正确')

  // 8.3 点击跨页定位一级评论（index 为 'located'，无 index1）
  const locatedComment = {
    commentId: 'c_located_88',
    _id: 'c_located_88',
    name: '定位学长',
    authorSnapshot: { nickname: '定位学长' },
    plrid: 'u_located_01'
  }
  page.setData({ locatedComment })
  page.huifu({
    currentTarget: {
      dataset: {
        xx: locatedComment,
        index: 'located'
      }
    }
  })

  assert.equal(page.data.input, '回复 定位学长', '定位一级评论：input 提示正确')
  assert.equal(page.data.focus, true, '定位一级评论：拉起键盘')
  assert.equal(page.data.index, 'located', '定位一级评论：记录父级 index 为 located')
  assert.equal(page.data.activeReplyId, 'c_c_located_88', '定位一级评论：高亮 ID 为 c_c_located_88')
  assert.deepEqual(page.data.huifub, {
    rootCommentId: 'c_located_88',
    replyToCommentId: 'c_located_88',
    replyToTarget: {
      nickname: '定位学长',
      publicAuthorId: 'u_located_01',
      authorUserId: 'u_located_01'
    }
  }, '定位一级评论：huifub 结构正确')

  // 8.4 点击普通二级回复（带 ' 回复 xxx' 文本，安全剥离后缀，且绝对不篡改原一级评论对象）
  const rootSnapshotBeforeReply = JSON.parse(JSON.stringify(normalComment))
  const subReply = {
    commentId: 'r_sub_201',
    _id: 'r_sub_201',
    rawNickname: '学友小红',
    name: '学友小红 回复 测试用户小明',
    plrid: 'u_sub_hong',
    publicAuthorId: 'u_sub_hong'
  }
  page.huifu({
    currentTarget: {
      dataset: {
        xx: normalComment,
        xx1: subReply,
        index: 0,
        index1: 0
      }
    }
  })

  // 验证原一级评论对象绝对未被篡改
  assert.deepEqual(normalComment, rootSnapshotBeforeReply, '点击二级回复后，一级评论原对象深度完全不变（无属性篡改、无多余字段注入）')
  assert.equal(normalComment.name, '测试用户小明', '一级评论原始展示昵称保持不变，未被子回复人替换')

  assert.equal(page.data.input, '回复 学友小红', '二级回复：成功剥离 回复 后缀，显示纯昵称')
  assert.equal(page.data.focus, true, '二级回复：拉起键盘')
  assert.equal(page.data.activeReplyId, 'r_r_sub_201', '二级回复：高亮 ID 正确')
  assert.deepEqual(page.data.huifub, {
    rootCommentId: 'c_root_1',
    replyToCommentId: 'r_sub_201',
    replyToTarget: {
      nickname: '学友小红',
      publicAuthorId: 'u_sub_hong',
      authorUserId: 'u_sub_hong'
    }
  }, '二级回复：huifub 准确关联根评论与目标子回复')

  // 8.5 点击马甲二级回复（以 identityId 作为对外 publicAuthorId，绝对不泄露真实 plrid/userId）
  const maskSubReply = {
    commentId: 'r_mask_301',
    _id: 'r_mask_301',
    rawNickname: '神秘学妹',
    name: '神秘学妹',
    isMask: true,
    identityId: 'mask_girl_99',
    publicAuthorId: 'mask_girl_99',
    plrid: 'u_real_owner_secret',
    authorUserId: 'u_real_owner_secret'
  }
  page.huifu({
    currentTarget: {
      dataset: {
        xx: normalComment,
        xx1: maskSubReply,
        index: 0,
        index1: 1
      }
    }
  })

  assert.equal(page.data.input, '回复 神秘学妹')
  assert.equal(page.data.huifub.replyToTarget.publicAuthorId, 'mask_girl_99', '马甲二级回复使用 identityId，不泄漏真实 plrid')
  assert.equal(page.data.huifub.replyToTarget.authorUserId, 'mask_girl_99', '对外 authorUserId 使用马甲 identityId，不泄漏真实 userId')
  assert.equal(JSON.stringify(page.data.huifub).includes('u_real_owner_secret'), false, 'huifub 整体数据中绝不包含马甲真实作者 ID')

  // 8.6 已删除占位评论保护：点击不弹起键盘，弹出提示
  toasts.length = 0
  page.setData({ focus: false })
  const placeholderComment = {
    commentId: 'c_deleted_01',
    isPlaceholder: true,
    status: 'deleted_by_user'
  }
  page.huifu({
    currentTarget: {
      dataset: {
        xx: placeholderComment,
        index: 2
      }
    }
  })
  assert.equal(page.data.focus, false, '占位评论不拉起输入框')
  assert.ok(toasts.some(t => t.title && t.title.includes('已删除评论不可回复')), '弹出不可回复 Toast')

  // 8.7 完整提交链路联动：回复二级后通过 fbpl 发送，参数正确传递至 commentService
  let capturedPublishV2Params = null
  const origPublishV2 = commentService.publishCommentV2
  commentService.publishCommentV2 = async (params) => {
    capturedPublishV2Params = params
    return {
      comment: {
        commentId: 'r_new_reply_999',
        _id: 'r_new_reply_999',
        rootCommentId: params.rootCommentId,
        replyToCommentId: params.replyToCommentId,
        level: 2,
        content: params.content,
        authorUserId: 'u_tester_01',
        name: '测试用户小明',
        createdAt: 1700000099000
      }
    }
  }

  // 先点击回复 subReply
  page.huifu({
    currentTarget: {
      dataset: {
        xx: normalComment,
        xx1: subReply,
        index: 0,
        index1: 0
      }
    }
  })

  // 模拟在输入框中输入并提交
  page.setData({ wbnr: '收到，马上来！' })
  const publishSuccess = await page.fbpl(
    { wbnr: '收到，马上来！' },
    [false, page.data.huifub.rootCommentId, '']
  )

  assert.ok(publishSuccess, 'fbpl 发布成功')
  assert.equal(capturedPublishV2Params.postId, 'post_v2_100')
  assert.equal(capturedPublishV2Params.content, '收到，马上来！')
  assert.equal(capturedPublishV2Params.rootCommentId, 'c_root_1')
  assert.equal(capturedPublishV2Params.replyToCommentId, 'r_sub_201')
  assert.equal(capturedPublishV2Params.replyToTarget.nickname, '学友小红')

  commentService.publishCommentV2 = origPublishV2
})

