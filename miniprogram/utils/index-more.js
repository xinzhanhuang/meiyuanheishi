const app = getApp()
const utils = require('./util')
const postService = require('../services/post-service')
const adminService = require('../services/admin-service')
const { errorMessage } = require('./cloud-call')

function resolveHostMenuState(ctx, item, schoolId, homePinPost) {
  const v2 = (ctx && ctx.v2) || {}
  const grant = (v2.schools || []).find(s => s.schoolId === schoolId)
  const isHqAdmin = v2.isHqAdmin === true
  const isBigHost = !isHqAdmin && Boolean(grant && grant.role === 'big_host')
  const isSmallHost = !isHqAdmin && !isBigHost && Boolean(grant && grant.role === 'small_host')
  const isAdmin = Boolean(isHqAdmin || isBigHost || isSmallHost)

  if (!isAdmin) {
    return {
      moreIsAdmin: false,
      hostMenuAction: '',
      hostModerationRole: '',
      hostCanPin: false,
      hostPinMenuMode: 'unknown',
      canRestrictAuthor: false,
      canFreezeAuthor: false
    }
  }

  const isHidden = ['hidden', 'deleted'].includes(item.status) || ['hidden', 'deleted'].includes(item.moderationStatus)
  let action = ''
  let role = ''
  if (isHqAdmin || isBigHost) {
    role = isHqAdmin ? 'hq_admin' : 'big_host'
    if (isHidden) {
      const hostHiddenByRole = item.hostHiddenByRole || (item.ss_xx && item.ss_xx.hostHiddenByRole)
      if (isHqAdmin || hostHiddenByRole === 'big_host') {
        action = 'restoreHostPost'
      }
    } else {
      action = 'hideHostPost'
    }
  } else if (isSmallHost && !isHidden) {
    action = 'suggestionHostPost'
    role = 'small_host'
  }

  const hostCanPin = !isHidden && !(item.ss_xx && item.ss_xx.sstype === true) && (isHqAdmin || isBigHost || isSmallHost)
  const isCurrentPinned = Array.isArray(homePinPost)
    ? homePinPost.some(p => p && p._id && p._id === item._id)
    : Boolean(homePinPost && homePinPost._id && homePinPost._id === item._id)
  const hostPinMenuMode = hostCanPin ? (isCurrentPinned ? 'cancel' : 'pin') : 'unknown'

  const isMaskPost = typeof adminService.isMaskPostRecord === 'function'
    ? adminService.isMaskPostRecord(item)
    : Boolean(item && (item.isMask || item.identityId || item.maskId || (item.ss_xx && (item.ss_xx.isMask || item.ss_xx.identityId || item.ss_xx.maskId || item.ss_xx.niming1))))
  const hasPerm = (perm) => typeof adminService.hasSchoolPermission === 'function'
    ? adminService.hasSchoolPermission(ctx, schoolId, perm)
    : adminService.hasPermission(ctx && ctx.permissions, perm)
  const canRestrictAuthor = (isHqAdmin || isBigHost) && !isMaskPost && hasPerm('restrictUser')
  const canFreezeAuthor = (isHqAdmin || isBigHost) && hasPerm('emergencyFreeze')

  return {
    moreIsAdmin: isAdmin,
    hostMenuAction: action,
    hostModerationRole: role,
    hostCanPin,
    hostPinMenuMode,
    canRestrictAuthor,
    canFreezeAuthor
  }
}

module.exports = {
  // 预热当前用户的管理/主持人角色缓存，使后续点击“更多”时可同步瞬时渲染
  preloadHostAccess() {
    if (!app || !app.userInfo || !app.userInfo.userId) return
    if (typeof adminService.getContextCached === 'function') {
      adminService.getContextCached().catch(() => {})
    }
  },

  // 首页帖子右上角点击“更多”
  onPostMore(e) {
    const { item, index } = (e && e.detail) || {}
    if (!item || !item._id) return

    const currentUser = (app && app.userInfo) || {}
    const currentUserId = currentUser.userId || currentUser._id || ''
    const postLzid = (item.ss_xx && item.ss_xx.lzid) || item.authorId || item.userId || item.lzid || ''
    const isOwner = Boolean(item.isOwner || item.isMine || (currentUserId && postLzid && currentUserId === postLzid))

    const postId = item._id
    const schoolId = utils.getPostSchoolId(item) || (app.currentSchool && app.currentSchool.id) || ''
    const menuVersion = (this._indexMoreMenuVersion || 0) + 1
    this._indexMoreMenuVersion = menuVersion
    this._lastSharePost = item
    this._lastSharePostId = postId

    const homePinSource = (this.data && Array.isArray(this.data.homePinPosts) && this.data.homePinPosts.length > 0)
      ? this.data.homePinPosts
      : (this.data && this.data.homePinPost)
    const syncCtx = typeof adminService.getContextSync === 'function' ? adminService.getContextSync() : null
    const initialHostState = syncCtx !== null
      ? resolveHostMenuState(syncCtx, item, schoolId, homePinSource)
      : {
          moreIsAdmin: false,
          hostMenuAction: '',
          hostModerationRole: '',
          hostCanPin: false,
          hostPinMenuMode: 'pin',
          canRestrictAuthor: false,
          canFreezeAuthor: false
        }

    this.setData({
      showMoreModal: true,
      showReportDialog: false,
      moreActivePost: item,
      moreActiveIndex: index,
      moreIsOwner: isOwner,
      moreIsAdmin: initialHostState.moreIsAdmin,
      hostMenuAction: initialHostState.hostMenuAction,
      hostModerationRole: initialHostState.hostModerationRole,
      hostCanPin: initialHostState.hostCanPin,
      hostPinMenuMode: initialHostState.hostPinMenuMode,
      canRestrictAuthor: initialHostState.canRestrictAuthor,
      canFreezeAuthor: initialHostState.canFreezeAuthor,
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false
    })

    // 若内存中已有同步角色缓存，打开弹窗即刻完成渲染，无需再次异步确认
    if (syncCtx !== null) return

    // 首次尚未缓存时异步加载主持人与管理权限（后续点击将直接命中同步缓存）
    adminService.getContextCached().then(ctx => {
      if (this._indexMoreMenuVersion !== menuVersion) return
      const latestPinSource = (this.data && Array.isArray(this.data.homePinPosts) && this.data.homePinPosts.length > 0)
        ? this.data.homePinPosts
        : (this.data && this.data.homePinPost)
      const nextHostState = resolveHostMenuState(ctx, item, schoolId, latestPinSource)
      this.setData(nextHostState)
    }).catch(() => {
      if (this._indexMoreMenuVersion === menuVersion) {
        this.setData({ moreIsAdmin: false, hostMenuAction: '', hostModerationRole: '', hostCanPin: false, hostPinMenuMode: 'unknown', canRestrictAuthor: false, canFreezeAuthor: false })
      }
    })
  },

  // 关闭全部操作弹窗
  closeAllPopups() {
    this.setData({
      showMoreModal: false,
      showReportDialog: false,
      showRestrictionModal: false,
      showPostModerationModal: false,
      moderationActivePost: null,
      restrictionTargetUserId: '',
      restrictionTargetUser: null,
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false
    })
  },

  closePostModerationModal() {
    this.setData({
      showPostModerationModal: false,
      moderationActivePost: null
    })
  },

  onPostModerationSuccess(e) {
    this.closePostModerationModal()
    const detail = (e && e.detail) || {}
    const postId = detail.postId || (this.data.moreActivePost && this.data.moreActivePost._id)
    if (postId) {
      postService.notifyPostState(postId, { status: 'hidden', moderationStatus: 'hidden' })
    }
  },

  // 处罚作者
  openRestrictAuthorModal() {
    this.setData({ showMoreModal: false })
    const post = this.data.moreActivePost || {}
    const detail = post.ss_xx || {}
    const targetUserId = post.userId || post.authorId || detail.lzid || post._openid
    if (!targetUserId) {
      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: '无法获取发帖人信息', icon: 'none' })
      }
      return
    }
    this.setData({
      showRestrictionModal: true,
      restrictionTargetUserId: targetUserId,
      restrictionTargetUser: {
        userId: targetUserId,
        name: detail.username || post.username || '发帖同学',
        avatar: detail.userphoto || post.userphoto || '/images/message/touxiang1.png',
        schoolName: post.schoolName || this.data.schoolName || ''
      }
    })
  },

  closeRestrictionModal() {
    this.setData({
      showRestrictionModal: false,
      restrictionTargetUserId: '',
      restrictionTargetUser: null
    })
  },

  onRestrictionSuccess(e) {
    console.log('[index] 处置成功回调:', e && e.detail)
  },

  // 一级弹窗：转发给好友
  handleMenuShareFriend() {
    const post = this.data && this.data.moreActivePost
    if (post && post._id) {
      this._lastSharePost = post
      this._lastSharePostId = post._id
    }
    this.closeAllPopups()
  },

  // 一级弹窗：转发到朋友圈
  handleMenuShareTimeline() {
    const post = this.data && this.data.moreActivePost
    if (post && post._id) {
      this._lastSharePost = post
      this._lastSharePostId = post._id
    }
    this.closeAllPopups()
    if (typeof wx !== 'undefined' && typeof wx.showShareMenu === 'function') {
      try {
        wx.showShareMenu({
          withShareTicket: true,
          menus: ['shareAppMessage', 'shareTimeline']
        })
      } catch (e) {}
    }
    if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
      wx.showToast({
        title: '请点击右上角“···”分享到朋友圈',
        icon: 'none',
        duration: 2500
      })
    }
  },

  // 一级弹窗：内容修改（跳往详情页并自动唤起修改弹窗）
  handleMenuEdit() {
    const post = this.data.moreActivePost
    this.closeAllPopups()
    if (!post || !post._id) return

    const targetPage = '/pages/plate2/plate2'
    const schoolId = utils.getPostSchoolId(post) || (app.currentSchool && app.currentSchool.id) || ''
    wx.navigateTo({
      url: `${targetPage}?id=${encodeURIComponent(post._id)}&schoolId=${encodeURIComponent(schoolId)}&autoEdit=1`
    })
  },

  // 一级弹窗：状态修改（活动恢复/结束、派单恢复/结束、删除帖子）
  handleMenuStatus() {
    const post = this.data.moreActivePost
    const index = this.data.moreActiveIndex
    this.closeAllPopups()
    if (!post || !post._id) return

    const isOrder = Boolean(post.ss_xx && post.ss_xx.orderdetail && post.ss_xx.orderdetail.openlocationtitle)
    const isTaken = Boolean(post.ss_xx && post.ss_xx.orderdetail && post.ss_xx.orderdetail.takeorder)
    const isOver = Boolean(post.ss_xx && post.ss_xx.isover)

    const toggleText = isOrder
      ? (isTaken ? '恢复派单' : '派单结束')
      : (isOver ? '活动恢复' : '活动结束')

    const itemList = [toggleText, '删除帖子']

    wx.showActionSheet({
      itemList,
      showCancel: false,
      success: (res) => {
        const tapIndex = res.tapIndex
        if (tapIndex === 0) {
          // 切换派单或活动状态
          this.executeTogglePostStatus(post, isOrder, isOrder ? !isTaken : !isOver)
        } else if (tapIndex === 1) {
          // 给 ActionSheet 退出收起留出 150ms 缓冲，避免收起动画将紧随其后的删除确认弹窗吞掉
          setTimeout(() => {
            this.executeDeletePost(post)
          }, 150)
        }
      }
    })
  },

  // 状态切换具体操作
  executeTogglePostStatus(post, isOrder, targetState) {
    const postId = post._id
    const schoolId = utils.getPostSchoolId(post) || (app.currentSchool && app.currentSchool.id) || ''

    wx.showLoading({ title: '处理中...', mask: true })
    const action = isOrder ? 'toggleOrder' : 'toggleActivity'
    const payload = isOrder
      ? { schoolId, postId, takeorder: targetState }
      : { schoolId, postId, isover: targetState }

    postService.managePost(action, payload).then(result => {
      wx.hideLoading()
      if (isOrder) {
        this.updatePostInFeed(postId, row => {
          if (!row.ss_xx) row.ss_xx = {}
          if (!row.ss_xx.orderdetail) row.ss_xx.orderdetail = {}
          row.ss_xx.orderdetail.takeorder = result.takeorder
        })
        wx.showToast({ title: result.takeorder ? '派单结束' : '恢复派单', icon: 'success' })
      } else {
        this.updatePostInFeed(postId, row => {
          if (!row.ss_xx) row.ss_xx = {}
          row.ss_xx.isover = result.isover
        })
        wx.showToast({ title: result.isover ? '活动结束' : '活动恢复', icon: 'success' })
      }
    }).catch(err => {
      wx.hideLoading()
      wx.showToast({ title: errorMessage(err, '状态修改失败'), icon: 'none' })
    })
  },

  // 删除帖子具体操作
  executeDeletePost(post) {
    const postId = post._id
    const schoolId = utils.getPostSchoolId(post) || (app.currentSchool && app.currentSchool.id) || ''

    wx.showModal({
      title: '提示💡',
      content: '删除后无法恢复',
      showCancel: true,
      confirmText: '确认删除',
      confirmColor: '#FF4D49',
      cancelText: '取消',
      cancelColor: '#000000',
      success: (res) => {
        if (!res.confirm) return
        wx.showLoading({ title: '正在删除...', mask: true })
        postService.managePost('deletePost', { postId, schoolId }).then(() => {
          wx.hideLoading()
          this.removePostFromFeed(postId)
          app.shuaxin = true
          wx.showToast({ title: '已删除', icon: 'none' })
        }).catch(err => {
          wx.hideLoading()
          wx.showToast({ title: errorMessage(err, '删除失败，请重试'), icon: 'none' })
        })
      }
    })
  },

  // 打开二级举报弹窗
  openReportPopup() {
    if (!this.checkHomeLogin()) return

    const user = (typeof app !== 'undefined' && app.userInfo) || {}
    if (user.ban === true) {
      wx.showToast({ title: '账号被封！', icon: 'none', duration: 2000 })
      return
    }

    const post = this.data.moreActivePost
    if (post && post.reported === true) {
      wx.showToast({ title: '举报过了', icon: 'none' })
      return
    }

    this.setData({
      showMoreModal: false,
      showReportDialog: true,
      reportDialogMode: 'report',
      reportDialogTitle: '举报原因',
      reportDialogSubtitle: '请选择举报原因（可多选），共同维护校园真实友善氛围',
      reportSubmitBtnText: '提交',
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false
    })
  },

  // 打开大小主持/总部的治理原因多选弹窗（对齐举报弹窗）
  openHostModerationPopup(action) {
    if (!this.checkHomeLogin()) return

    const isSuggest = action === 'suggestionHostPost'
    const title = isSuggest ? '建议封禁原因' : '封禁帖子原因'
    const subtitle = isSuggest
      ? '请选择建议封禁原因（可多选，提交大主持复核）'
      : '请选择封禁违规原因（可多选，封禁后全校不可见）'
    const btnText = isSuggest ? '提交建议' : '确认封禁'

    this.setData({
      showMoreModal: false,
      showReportDialog: true,
      reportDialogMode: action,
      reportDialogTitle: title,
      reportDialogSubtitle: subtitle,
      reportSubmitBtnText: btnText,
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false
    })
  },

  // 关闭举报弹窗
  closeReportDialog() {
    this.setData({
      showReportDialog: false,
      reportDialogMode: 'report',
      reportDialogTitle: '举报原因',
      reportDialogSubtitle: '请选择举报原因（可多选），共同维护校园真实友善氛围',
      reportSubmitBtnText: '提交',
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false
    })
  },

  // 切换举报原因勾选
  // 兼容两种事件来源：post-more-modal 组件（e.detail.index）与旧内联节点（e.currentTarget.dataset.index）
  toggleReportReason(e) {
    const detail = (e && e.detail) || {}
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const raw = detail.index !== undefined ? detail.index : dataset.index
    const index = Number(raw)
    if (raw === undefined || raw === null || raw === '' || !Number.isInteger(index) || index < 0) return
    const map = Object.assign({}, this.data.checkedReportMap || {})
    if (map[index]) {
      delete map[index]
    } else {
      map[index] = true
    }
    const indices = Object.keys(map).map(Number).sort((a, b) => a - b)
    this.setData({
      checkedReportMap: map,
      selectedReportIndices: indices,
      checkedReportIndex: indices.length > 0 ? indices[0] : -1
    })
  },

  // 提交举报 / 建议封禁 / 封禁
  async submitReport() {
    const indices = (this.data.selectedReportIndices && this.data.selectedReportIndices.length > 0)
      ? this.data.selectedReportIndices
      : (this.data.checkedReportIndex !== -1 ? [this.data.checkedReportIndex] : [])

    const mode = this.data.reportDialogMode || 'report'

    if (indices.length === 0) {
      const tip = mode === 'hideHostPost' ? '请选择封禁原因' : (mode === 'suggestionHostPost' ? '请选择建议封禁原因' : '请选择举报原因')
      wx.showToast({ title: tip, icon: 'none' })
      return
    }
    if (this.data.isSubmittingReport) return

    if (!this.checkHomeLogin()) return

    const user = (typeof app !== 'undefined' && app.userInfo) || {}
    if (user.ban === true) {
      wx.showToast({ title: '账号被封！', icon: 'none' })
      return
    }

    const post = this.data.moreActivePost
    const ssid = post && post._id
    if (!ssid) return

    const reasons = indices.map(i => (this.data.reportReasons && this.data.reportReasons[i])).filter(Boolean)
    const reason = reasons.join('；') || '违规内容'
    const schoolId = utils.getPostSchoolId(post) || (app.currentSchool && app.currentSchool.id) || ''

    // 分支一：小主持建议封禁模式
    if (mode === 'suggestionHostPost') {
      this.setData({ isSubmittingReport: true })
      try {
        const res = await adminService.suggestHostPost(ssid, schoolId, reason)
        this.closeReportDialog()
        if (res && res.duplicate) {
          wx.showToast({ title: '建议已在处理中', icon: 'none' })
        } else {
          wx.showToast({ title: '建议已提交', icon: 'success' })
        }
      } catch (err) {
        this.setData({ isSubmittingReport: false })
        wx.showToast({ title: (err && err.message) || '提交失败', icon: 'none' })
      }
      return
    }

    // 分支二：大主持/总部封禁模式
    if (mode === 'hideHostPost') {
      this.setData({ isSubmittingReport: true })
      try {
        await adminService.adminAction('hideHostPost', { postId: ssid, schoolId, reason })
        app.shuaxin = true
        this.removePostFromFeed(ssid)
        this.closeReportDialog()
        wx.showToast({ title: '已隐藏', icon: 'none' })
      } catch (err) {
        this.setData({ isSubmittingReport: false })
        wx.showToast({ title: (err && err.message) || '处理失败', icon: 'none' })
      }
      return
    }

    // 分支三：普通帖子举报
    let cc = (post.ss_xx && post.ss_xx.nr) || ''
    if (!cc || cc.length === 0) {
      const tpLen = (post.ss_xx && post.ss_xx.tp && post.ss_xx.tp.length) || 0
      cc = '分享的' + tpLen + '张图片'
    }

    this.setData({ isSubmittingReport: true })

    try {
      const result = await postService.reportPost({
        schoolId,
        id: ssid,
        reason: reason,
        time: Date.now(),
        ywnr: cc,
        jbrid: (user && (user.userId || user._id)) || ''
      })

      if (result && result.success === false) {
        wx.showToast({
          title: result.message || result.errMsg || '举报失败',
          icon: 'none'
        })
        this.setData({ isSubmittingReport: false })
        return
      }

      // 更新本地已举报状态
      this.updatePostInFeed(ssid, row => {
        row.reported = true
        if (row.ss_xx && Array.isArray(row.ss_xx.jubao)) {
          row.ss_xx.jubao[1] = Number(row.ss_xx.jubao[1] || 0) + 1
        }
      })

      this.closeReportDialog()

      wx.showToast({ title: '举报成功', icon: 'none' })
    } catch (err) {
      console.error('举报提交异常', err)
      this.setData({ isSubmittingReport: false })
      wx.showToast({ title: errorMessage(err, '举报失败'), icon: 'none' })
    }
  },

  // 统一登录校验（适配首页环境）
  checkHomeLogin() {
    if (!app.userInfo || !app.userInfo.userinfo || app.userInfo.userinfo.login !== true) {
      wx.showModal({
        title: '💡',
        content: '登录可进行操作，是否授权登录？',
        showCancel: true,
        confirmText: '是',
        confirmColor: '#20e606',
        cancelText: '否',
        cancelColor: '#8d8d8d',
        success(res) {
          if (res.confirm) {
            wx.switchTab({ url: '/pages/my/wd/wd' })
          }
        }
      })
      return false
    }
    return true
  },

  // 管理角色操作（隐藏/恢复/建议）
  handleMenuHostAction() {
    const action = this.data.hostMenuAction
    const post = this.data.moreActivePost
    this.closeAllPopups()
    if (!post || !post._id) return

    const postId = post._id
    const schoolId = utils.getPostSchoolId(post) || (app.currentSchool && app.currentSchool.id) || ''

    if (action === 'hideHostPost') {
      this.setData({
        showPostModerationModal: true,
        moderationActivePost: post
      })
      return
    }

    if (action === 'suggestionHostPost') {
      this.openHostModerationPopup(action)
      return
    }

    if (action !== 'restoreHostPost') return

    wx.showModal({
      title: '恢复帖子',
      content: '请填写恢复原因（作者可见）',
      editable: true,
      placeholderText: '恢复原因',
      success: modal => {
        if (!modal.confirm) return
        const reason = String(modal.content || '').trim() || '合规恢复'
        adminService.adminAction(action, { postId, schoolId, reason }).then(() => {
          app.shuaxin = true
          wx.showToast({ title: '已恢复', icon: 'none' })
          if (typeof this.shuaxin === 'function') this.shuaxin()
        }).catch(err => {
          wx.showToast({ title: err.message || '处理失败', icon: 'none' })
        })
      }
    })
  },

  // 管理角色置顶操作（已知状态时 0ms 秒出时长选择/取消确认框，服务端提交时权威校验）
  handleHostPinAction() {
    const post = this.data.moreActivePost
    const mode = this.data.hostPinMenuMode
    this.closeAllPopups()
    if (!post || !post._id) return

    const postId = post._id
    const schoolId = utils.getPostSchoolId(post) || (app.currentSchool && app.currentSchool.id) || ''

    const openCancelConfirm = () => {
      wx.showModal({
        title: '取消置顶',
        content: '取消后该帖不再置顶；已使用的本周次数不退还。',
        success: confirm => {
          if (!confirm.confirm) return
          if (typeof wx.showLoading === 'function') wx.showLoading({ title: '处理中...', mask: true })
          adminService.cancelHostPin(postId, schoolId).then(() => {
            if (typeof wx.hideLoading === 'function') wx.hideLoading()
            app.shuaxin = true
            if (typeof this.loadHomePin === 'function') this.loadHomePin({ force: true })
            wx.showToast({ title: '已取消置顶', icon: 'success' })
          }).catch(error => {
            if (typeof wx.hideLoading === 'function') wx.hideLoading()
            wx.showToast({ title: errorMessage(error, '取消置顶失败'), icon: 'none' })
          })
        }
      })
    }

    const openDurationPicker = () => {
      const hours = [1, 3, 6, 12, 24]
      wx.showActionSheet({
        itemList: hours.map(h => `${h}小时`),
        success: choice => {
          const selected = hours[choice.tapIndex]
          if (!selected) return
          setTimeout(() => {
            wx.showModal({
              title: '确认置顶',
              content: `置顶本校首页 ${selected} 小时。成功后本周次数不退还。`,
              success: confirm => {
                if (!confirm.confirm) return
                if (typeof wx.showLoading === 'function') wx.showLoading({ title: '置顶中...', mask: true })
                adminService.pinHostPost(postId, schoolId, selected).then(result => {
                  if (typeof wx.hideLoading === 'function') wx.hideLoading()
                  app.shuaxin = true
                  if (typeof this.loadHomePin === 'function') this.loadHomePin({ force: true })
                  wx.showToast({ title: result.duplicate ? '该帖已置顶' : '置顶成功', icon: 'success' })
                }).catch(error => {
                  if (typeof wx.hideLoading === 'function') wx.hideLoading()
                  wx.showToast({ title: errorMessage(error, '置顶失败'), icon: 'none' })
                })
              }
            })
          }, 150)
        }
      })
    }

    if (mode === 'cancel') {
      openCancelConfirm()
      return
    }
    if (mode === 'pin') {
      openDurationPicker()
      return
    }

    if (typeof wx.showLoading === 'function') wx.showLoading({ title: '查询中...', mask: true })
    adminService.getHostPinStatus(postId, schoolId).then(status => {
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      if (status.occupiedUntil) {
        if (status.currentPostId === postId) {
          if (!status.canCancel) {
            wx.showToast({ title: '仅置顶人或总部可取消', icon: 'none' })
            return
          }
          openCancelConfirm()
          return
        }
        const maxPins = Number(status.maxPins) || 3
        wx.showToast({ title: `本校置顶位已满（最多${maxPins}条）`, icon: 'none' })
        return
      }

      if (status.weeklyRemaining === 0) {
        wx.showToast({ title: '本周置顶次数已用完', icon: 'none' })
        return
      }

      openDurationPicker()
    }).catch(error => {
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      wx.showToast({ title: errorMessage(error, '无法获取置顶状态'), icon: 'none' })
    })
  },

  // 辅助：从首页 Feed 移除某帖（包含置顶条与列表帖）
  removePostFromFeed(postId) {
    const patch = {}
    const curPins = Array.isArray(this.data.homePinPosts) ? this.data.homePinPosts : []
    const nextPins = curPins.filter(item => item && item._id !== postId)
    if (nextPins.length !== curPins.length) {
      patch.homePinPosts = nextPins
      patch.homePinPost = nextPins[0] || null
    } else if (this.data.homePinPost && this.data.homePinPost._id === postId) {
      patch.homePinPost = null
    }
    const currentList = this.data.ss_xx || []
    const nextList = currentList.filter(item => item._id !== postId)
    if (nextList.length !== currentList.length) {
      patch.ss_xx = nextList
    }
    if (Object.keys(patch).length > 0) {
      this.setData(patch)
    }
  },

  // 辅助：更新首页 Feed 中某帖的局部属性
  updatePostInFeed(postId, updater) {
    let changed = false
    const patch = {}
    const list = this.data.ss_xx || []
    const idx = list.findIndex(item => item._id === postId)
    if (idx >= 0) {
      const itemCopy = Object.assign({}, list[idx])
      updater(itemCopy)
      list[idx] = itemCopy
      patch.ss_xx = list
      patch[`ss_xx[${idx}]`] = itemCopy
      changed = true
    }
    if (changed) {
      this.setData(patch)
    }
  },

}
