// miniprogram/pages/post/audit-detail/audit-detail.js
const app = getApp()
const adminService = require('../../../../services/admin-service')
const postService = require('../../../../services/post-service')
const { callCloudFunction } = require('../../../../utils/cloud-call')
const themeService = require('../../../../utils/theme')
const messageService = require('../../../../services/message-service')
let communityRules = {}
try {
  communityRules = require('../../../../utils/community-rules-map') || {}
} catch (_) {}
const getClausesByReason = typeof communityRules.getClausesByReason === 'function'
  ? communityRules.getClausesByReason
  : () => [
      { num: '1', ruleId: '1', text: '存在展示不合规界面信息或包含未经核实内容的行为' },
      { num: '2', ruleId: '2', text: '存在尝试引导他人前往外部私域进行私下交易的行为' },
      { num: '3', ruleId: '3', text: '存在传播不当言论或侵犯他人合法权益的行为' }
    ]

function formatDateTime(val, withSeconds = true) {
  if (!val) return ''
  let d = null
  if (typeof val === 'number') {
    d = new Date(val > 1e11 ? val : val * 1000)
  } else if (typeof val === 'string') {
    const num = Number(val)
    if (!isNaN(num) && num > 0) {
      d = new Date(num > 1e11 ? num : num * 1000)
    } else {
      const parsed = Date.parse(val.replace(/-/g, '/'))
      if (!isNaN(parsed)) {
        d = new Date(parsed)
      } else {
        d = new Date(val)
      }
    }
  } else if (val instanceof Date) {
    d = val
  }

  if (!d || isNaN(d.getTime())) return String(val)

  const pad = n => String(n).padStart(2, '0')
  const YYYY = d.getFullYear()
  const MM = pad(d.getMonth() + 1)
  const DD = pad(d.getDate())
  const HH = pad(d.getHours())
  const mm = pad(d.getMinutes())
  const ss = pad(d.getSeconds())

  if (withSeconds) {
    return `${YYYY}-${MM}-${DD} ${HH}:${mm}:${ss}`
  }
  return `${YYYY}-${MM}-${DD} ${HH}:${mm}`
}

Page({
  data: {
    postId: '',
    commentId: '',
    targetType: 'post', // 'post' | 'comment'
    postTitle: '',
    schoolId: '',
    loading: true,
    submitting: false,
    noticeMode: 'violation', // 'violation' | 'restored' | 'appeal_rejected' | 'default'
    isCurrentlyRestored: false,

    // 1. 顶部原帖内容信息
    post: {
      nr: '',
      tp: [],
      time: '',
      formattedTime: '',
      schoolId: ''
    },

    // 2. 处置结果与说明
    moderation: {
      action: 'hidden', // 'hidden' | 'banned' | 'rejected' | 'restored'
      actionText: '该篇帖子已不可被他人查看',
      reason: '违反校园社区规范',
      timeText: '',
      formattedTime: ''
    },

    // 3. 申诉状态与数据
    appeal: {
      status: null, // null (未申诉) | 'pending' (复核中) | 'approved' (已通过) | 'rejected' (已驳回)
      statusText: '未申诉',
      userReason: '',
      processReason: '',
      evidence: [],
      createdAt: '',
      formattedCreatedAt: ''
    },

    // 用户当前正在输入的申诉表单
    appealForm: {
      reason: ''
    },

    // 匹配的社区规范条款
    ruleClauses: []
  },

  async onLoad(options) {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}

    let noticeContext = null
    try {
      const appInstance = getApp()
      if (appInstance && appInstance._currentAuditNoticeContext) {
        noticeContext = appInstance._currentAuditNoticeContext
      }
    } catch (_) {}

    const postId = (options && options.postId) || (noticeContext && noticeContext.postId) || ''
    const targetType = (options && options.targetType) || (noticeContext && noticeContext.targetType) || (options && options.commentId ? 'comment' : 'post')
    const commentId = (options && options.commentId) || (noticeContext && noticeContext.commentId) || ''
    const postTitle = (options && options.postTitle) ? decodeURIComponent(options.postTitle) : ((noticeContext && noticeContext.postTitle) || '')
    const rawMode = (options && options.noticeMode) || (noticeContext && noticeContext.noticeMode) || ''
    const reason = (options && options.reason) ? decodeURIComponent(options.reason) : ((noticeContext && noticeContext.reason) || '')
    const action = (options && options.action) ? decodeURIComponent(options.action) : ((noticeContext && noticeContext.action) || '')
    const schoolId = (options && options.schoolId) ? decodeURIComponent(options.schoolId) : ((noticeContext && noticeContext.schoolId) || '')
    const time = (options && options.time) ? decodeURIComponent(options.time) : ((noticeContext && noticeContext.time) || '')
    const nr = (options && options.nr) ? decodeURIComponent(options.nr) : ((noticeContext && noticeContext.nr) || '')

    // 判定通知快照模式
    let noticeMode = rawMode
    if (!noticeMode) {
      if (action === 'restored' || action === 'appeal_approved') {
        noticeMode = 'restored'
      } else if (action === 'appeal_rejected') {
        noticeMode = 'appeal_rejected'
      } else {
        noticeMode = 'violation'
      }
    }

    // 动态设置导航栏标题，让下架通知与恢复通知从入口到标题一目了然彻底区分
    if (typeof wx.setNavigationBarTitle === 'function') {
      try {
        const titleMap = {
          restored: '内容恢复通知详情',
          appeal_rejected: '申诉复核反馈',
          violation: '违规下架记录详情'
        }
        if (targetType === 'comment') {
          titleMap.restored = '评论恢复详情'
          titleMap.appeal_rejected = '评论申诉反馈'
          titleMap.violation = '评论违规下架详情'
        }
        wx.setNavigationBarTitle({ title: titleMap[noticeMode] || (targetType === 'comment' ? '评论审核详情' : '帖子审核详情') })
      } catch (_) {}
    }

    const actionText = noticeMode === 'restored'
      ? (targetType === 'comment' ? '评论已恢复正常展示' : '内容已恢复正常展示')
      : (targetType === 'comment' ? '该条评论已不可被他人查看' : '该篇帖子已不可被他人查看')

    const formattedPostTime = formatDateTime(time, true)
    const formattedModTime = formatDateTime(time || Date.now(), false)

    this.setData({
      postId,
      commentId,
      targetType,
      postTitle,
      schoolId,
      noticeMode,
      'post.nr': nr,
      'post.schoolId': schoolId,
      'post.time': time,
      'post.formattedTime': formattedPostTime,
      'moderation.reason': reason || (noticeMode === 'restored' ? '经人工复核内容符合规范，已恢复展示' : (targetType === 'comment' ? '评论违反校园规范被暂时下架' : '违反校园规范被暂时下架')),
      'moderation.action': action || (noticeMode === 'restored' ? 'restored' : 'hidden'),
      'moderation.actionText': actionText,
      'moderation.timeText': time || '',
      'moderation.formattedTime': formattedModTime,
      ruleClauses: getClausesByReason(reason || (targetType === 'comment' ? '评论违反校园规范被暂时下架' : '违反校园规范被暂时下架'))
    })

    // 只要点进违规帖子审核详情，默认标已读
    if (postId) {
      try {
        const changed = messageService.markPostMessagesLocallyRead(app.userInfo, postId)
        if (changed) {
          if (typeof app.refreshVisibleMessages === 'function') {
            app.refreshVisibleMessages(false)
          } else if (typeof app.refreshMessageBadge === 'function') {
            app.refreshMessageBadge()
          }
        }
        callCloudFunction('login', { action: 'markMessageRead', postId }).catch(() => {})
      } catch (_) {}
    }

    await this.loadDetail()
  },

  onPullDownRefresh() {
    this.loadDetail().finally(() => {
      if (typeof wx.stopPullDownRefresh === 'function') {
        wx.stopPullDownRefresh()
      }
    })
  },

  async loadDetail() {
    const postId = this.data.postId
    if (!postId) {
      this.setData({ loading: false })
      return
    }

    try {
      const currentSchoolId = this.data.schoolId || (app && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) || ''
      const [moderatedList, appealsList, livePost] = await Promise.all([
        (typeof adminService.getMyModeratedPosts === 'function' ? adminService.getMyModeratedPosts() : Promise.resolve([])).catch(() => []),
        (typeof adminService.listMyAppeals === 'function' ? adminService.listMyAppeals() : Promise.resolve([])).catch(() => []),
        (postService && typeof postService.getPost === 'function' && currentSchoolId ? postService.getPost('ss', postId, currentSchoolId) : Promise.resolve(null)).catch(() => null)
      ])

      // 1. 匹配当前被处置的内容与实时在线状态
      const isComment = this.data.targetType === 'comment'
      const commentId = this.data.commentId
      const targetPost = !isComment ? (moderatedList || []).find(p => p && (p.postId === postId || p._id === postId)) : null
      let targetAppeal = null
      if (isComment && commentId) {
        targetAppeal = (appealsList || []).find(a => a && (a.commentId === commentId || a.targetId === commentId))
      } else {
        targetAppeal = (appealsList || []).find(a => a && (a.postId === postId || a.targetId === postId))
      }

      const isLiveActive = livePost && !livePost.isModeratedHidden && (livePost.status === 'active' || livePost.moderationStatus === 'active' || livePost.status === undefined)
      const isAppealApproved = targetAppeal && targetAppeal.status === 'approved'
      const isRestored = Boolean(isLiveActive || isAppealApproved || (!targetPost && livePost && !livePost.isModeratedHidden))

      const rawDetail = (livePost && livePost.ss_xx) || {}
      const pTime = (livePost && livePost.time) || (targetPost && targetPost.time) || this.data.post.time
      const mTime = (targetPost && targetPost.moderatedAt) || (livePost && livePost.moderatedAt) || pTime || this.data.moderation.timeText
      const pNr = rawDetail.nr || (livePost && livePost.title) || (targetPost && targetPost.nr) || this.data.post.nr
      const pTp = rawDetail.tp || (targetPost && targetPost.tp) || this.data.post.tp || []

      const currentMode = this.data.noticeMode || 'violation'
      this.setData({
        isCurrentlyRestored: isRestored
      })

      const postUpdates = {
        'post.nr': pNr,
        'post.tp': pTp,
        'post.time': pTime,
        'post.formattedTime': formatDateTime(pTime, true),
        'post.schoolId': (livePost && livePost.schoolId) || (targetPost && targetPost.schoolId) || this.data.post.schoolId,
        schoolId: (livePost && livePost.schoolId) || (targetPost && targetPost.schoolId) || this.data.schoolId,
        'moderation.reason': (targetPost && targetPost.reason) || (livePost && livePost.moderationReason) || this.data.moderation.reason,
        'moderation.formattedTime': formatDateTime(mTime, false)
      }

      if (currentMode === 'restored' || isRestored) {
        postUpdates['moderation.action'] = 'restored'
        postUpdates['moderation.actionText'] = '内容已恢复正常展示'
      } else if (currentMode === 'violation') {
        postUpdates['moderation.action'] = 'hidden'
        postUpdates['moderation.actionText'] = '该篇帖子已不可被他人查看'
      }
      this.setData(postUpdates)

      // 2. 匹配已有申诉记录并根据恢复状态自适应展示
      if (targetAppeal) {
        let appealStatus = targetAppeal.status
        let statusText = '未申诉'
        if (isRestored && appealStatus === 'pending') {
          // 帖子已被恢复，申诉自动标记已通过
          appealStatus = 'approved'
          statusText = '已恢复展示'
        } else if (appealStatus === 'pending') {
          statusText = '申诉复核中'
        } else if (appealStatus === 'approved') {
          statusText = '已恢复展示'
        } else if (appealStatus === 'rejected') {
          statusText = '申诉未通过'
        }

        this.setData({
          'appeal.status': appealStatus,
          'appeal.statusText': statusText,
          'appeal.userReason': targetAppeal.reason || '',
          'appeal.processReason': targetAppeal.processReason || (isRestored ? '经管理员复核，内容已恢复正常展示' : ''),
          'appeal.evidence': targetAppeal.evidence || [],
          'appeal.createdAt': targetAppeal.createdAt || '',
          'appeal.formattedCreatedAt': formatDateTime(targetAppeal.createdAt, true)
        })
      } else if (isRestored) {
        this.setData({
          'appeal.status': 'approved',
          'appeal.statusText': '已恢复展示',
          'appeal.processReason': '经管理员复核，内容已恢复正常展示'
        })
      }

      this.setData({ loading: false })
    } catch (err) {
      console.warn('获取审核详情失败:', err)
      this.setData({ loading: false })
    }
  },

  // 监听申诉理由输入
  onReasonInput(e) {
    const val = (e && e.detail && e.detail.value) || ''
    this.setData({
      'appealForm.reason': val
    })
  },

  // 跳转到该帖子详情页（plate2）
  navigateToPostDetail() {
    const postId = this.data.postId
    const schoolId = this.data.schoolId || (app && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) || ''
    if (!postId) return
    wx.navigateTo({
      url: `/pages/plate2/plate2?id=${encodeURIComponent(postId)}&schoolId=${encodeURIComponent(schoolId)}&source=audit`
    })
  },

  // 预览原帖图片
  previewPostImage(e) {
    const current = e.currentTarget.dataset.src
    const urls = this.data.post.tp || []
    if (urls.length > 0 && typeof wx.previewImage === 'function') {
      wx.previewImage({ current, urls })
    }
  },

  // 提交申诉
  async submitAppeal() {
    if (this.data.submitting) return
    const reason = (this.data.appealForm.reason || '').trim()
    const postId = this.data.postId
    const schoolId = this.data.schoolId || (app && app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''

    if (!postId) {
      wx.showToast({ title: '帖子ID缺失', icon: 'none' })
      return
    }

    if (!reason || reason.length < 5) {
      wx.showToast({ title: '请详细陈述申诉理由（至少5个字）', icon: 'none' })
      return
    }

    this.setData({ submitting: true })
    try {
      const isComment = this.data.targetType === 'comment'
      const commentId = this.data.commentId
      let res = null
      if (isComment && commentId) {
        res = await adminService.createCommentAppeal(commentId, postId, reason, schoolId)
      } else {
        res = await adminService.createPostAppeal(postId, reason, schoolId)
      }
      if (res && res.success === false) {
        throw new Error(res.errMsg || res.message || '申诉提交失败')
      }

      wx.showToast({
        title: '申诉已提交',
        icon: 'success',
        duration: 1500
      })

      // 即时切换界面为待审核状态
      this.setData({
        'appeal.status': 'pending',
        'appeal.statusText': '申诉复核中',
        'appeal.userReason': reason,
        'appealForm.reason': '',
        submitting: false
      })

      // 异步刷新详情
      setTimeout(() => {
        this.loadDetail()
      }, 500)
    } catch (err) {
      console.error('提交申诉异常:', err)
      this.setData({ submitting: false })
      wx.showToast({
        title: err.message || '提交失败，请重试',
        icon: 'none'
      })
    }
  },

  // 再次申诉（若被驳回）
  reAppeal() {
    this.setData({
      'appeal.status': null,
      'appealForm.reason': ''
    })
  },

  navigateToCommunityGuidelines() {
    wx.navigateTo({
      url: '/pages/my/community-guidelines/community-guidelines'
    })
  },

  toggleRulesHelp() {
    this.navigateToCommunityGuidelines()
  }
})
