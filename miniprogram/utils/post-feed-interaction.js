// miniprogram/utils/post-feed-interaction.js
// 通用信息流交互体系：统一封装点赞、收藏、马住、更多操作菜单与举报

const app = (typeof getApp === 'function' ? getApp() : null) || {}
const utils = require('./util')
const postService = require('../services/post-service')
const adminService = require('../services/admin-service')
const subscribeService = require('../services/subscribe-service')

// 基础弹窗数据模型
function getFeedInitialData() {
  return {
    showMoreModal: false,
    showReportDialog: false,
    moreActivePost: null,
    moreActiveIndex: -1,
    moreIsOwner: false,
    moreIsAdmin: false,
    hostMenuAction: '',
    hostModerationRole: '',
    hostCanPin: false,
    hostPinMenuMode: 'loading',
    canRestrictAuthor: false,
    canFreezeAuthor: false,
    showRestrictionModal: false,
    showPostModerationModal: false,
    moderationActivePost: null,
    restrictionTargetUserId: '',
    restrictionTargetUser: null,
    reportReasons: [
      '广告引流、兼职刷单',
      '涉黄低俗、色情信息',
      '人身攻击、造谣诽谤',
      '泄露隐私、违规交易',
      '其他违规有害信息'
    ],
    checkedReportMap: {},
    checkedReportIndex: -1,
    selectedReportIndices: [],
    isSubmittingReport: false,
    reportDialogTitle: '举报原因',
    reportDialogSubtitle: '请选择举报原因（可多选），共同维护校园真实友善氛围',
    reportSubmitBtnText: '提交',
    reportDialogMode: 'report'
  }
}

function resolveHostMenuState(ctx, item, schoolId, pinPost) {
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
  const isCurrentPinned = Array.isArray(pinPost)
    ? pinPost.some(p => p && p._id && p._id === item._id)
    : Boolean(pinPost && pinPost._id && pinPost._id === item._id)
  const hostPinMenuMode = hostCanPin ? (isCurrentPinned ? 'cancel' : 'pin') : 'unknown'

  const isMaskPost = typeof adminService.isMaskPostRecord === 'function'
    ? adminService.isMaskPostRecord(item)
    : Boolean(item && (item.isMask || item.identityId || item.maskId || (item.ss_xx && (item.ss_xx.isMask || item.ss_xx.identityId || item.ss_xx.maskId || item.ss_xx.niming1))))
  const hasPerm = (perm) => typeof adminService.hasSchoolPermission === 'function'
    ? adminService.hasSchoolPermission(ctx, schoolId, perm)
    : adminService.hasPermission(ctx && ctx.permissions, perm)
  const canFreezeAuthor = (isHqAdmin || isBigHost) && hasPerm('emergencyFreeze')
  // 禁言与紧急冻结同属账号处置能力；只要账号能看到冻结档，就应同时看到
  // 3/7/30 天禁言档，避免权限上下文缺字段时把第二档静默吞掉。
  const canRestrictAuthor = (isHqAdmin || isBigHost) &&
    (hasPerm('restrictUser') || canFreezeAuthor)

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

/**
 * 创建通用页面信息流交互方法集合
 * @param {Object} options 配置项
 * @param {string} options.listKey 当前页面存放帖子列表的 data 字段名（如 'posts' 或 'ss_xx'）
 */
function createFeedInteraction(options = {}) {
  const listKey = options.listKey || 'posts'

  // 辅助：获取列表和当前操作项
  const resolveFeedItem = (ctx, postId, index) => {
    const list = (ctx && ctx.data && ctx.data[listKey]) || []
    let actualIndex = index
    if (actualIndex === undefined || actualIndex < 0 || !list[actualIndex] || list[actualIndex]._id !== postId) {
      actualIndex = list.findIndex(p => p._id === postId)
    }
    return {
      list,
      item: actualIndex >= 0 ? list[actualIndex] : null,
      index: actualIndex
    }
  }

  return {
    // 检查登录态
    checkFeedLogin() {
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

    // 辅助：获取列表和当前操作项
    _getFeedItemAndIndex(postId, index) {
      return resolveFeedItem(this, postId, index)
    },

    // 1. 点赞（乐观即时响应 + 连击收敛）
    onPostLike(e) {
      const detail = (e && e.detail) || {}
      const item = detail.item || (detail.dataset && detail.dataset.item)
      const postId = (item && item._id) || (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id)
      if (!postId) return

      if (typeof this.checkFeedLogin === 'function' && !this.checkFeedLogin()) return

      const user = (typeof app !== 'undefined' && app.userInfo) || {}
      if (user.ban === true) {
        if (typeof wx !== 'undefined' && wx.showToast) wx.showToast({ title: '账号被封！', icon: 'none' })
        return
      }

      this._likeTasks = this._likeTasks || {}
      let task = this._likeTasks[postId]
      const found = resolveFeedItem(this, postId, detail.index)
      const currentItem = found.item || item
      const idx = found.index

      if (!currentItem) return

      const originalLove = !!currentItem.love
      const currentCount = (currentItem.ss_xx && Number(currentItem.ss_xx.dianzannb)) || 0
      const nextLove = !originalLove
      const nextCount = nextLove ? currentCount + 1 : Math.max(0, currentCount - 1)

      // 乐观更新界面
      const patch = {}
      if (idx >= 0) {
        patch[`${listKey}[${idx}].love`] = nextLove
        patch[`${listKey}[${idx}].ss_xx.dianzannb`] = nextCount
      }
      if (this.data && this.data.homePinPost && this.data.homePinPost._id === postId) {
        patch['homePinPost.love'] = nextLove
        patch['homePinPost.ss_xx.dianzannb'] = nextCount
      }
      if (Object.keys(patch).length > 0 && typeof this.setData === 'function') this.setData(patch)

      if (postService && typeof postService.notifyPostState === 'function') {
        postService.notifyPostState(postId, { love: nextLove, dianzannb: nextCount })
      }

      if (!task) {
        task = this._likeTasks[postId] = { desired: nextLove, inFlight: false, committed: originalLove, committedCount: currentCount }
      } else {
        task.desired = nextLove
        if (!task.inFlight) {
          task.committed = originalLove
          task.committedCount = currentCount
        }
      }

      if (task.inFlight) return
      task.inFlight = true

      const schoolId = utils.getPostSchoolId(currentItem) ||
        (this.data && this.data.profile && this.data.profile.schoolId) ||
        (app && app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
        (app && app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''

      // 点赞通知需要「点赞人」资料与「被赞内容」摘要；统一在此派生，避免各页面各传一套
      const me = (typeof app !== 'undefined' && app.userInfo) || {}
      const meInfo = me.userinfo || {}
      const postDetail = currentItem.ss_xx || {}

      return (async () => {
        try {
          while (true) {
            const target = task.desired
            if (target === task.committed) break
            const res = await postService.toggleLike({
              id: postId,
              schoolId: schoolId,
              type: 'ss',
              dzrid: me.userId || '',
              name: meInfo.username || '',
              photo: meInfo.userphoto || '',
              time: Date.now(),
              lzid: currentItem._openid || postDetail.lzid || '',
              ywnr: postDetail.nr || ''
            })
            if (res && res.success === false) {
              const errMsg = (res && res.errMsg) || '点赞失败'
              const err = new Error(errMsg)
              err.errMsg = errMsg
              throw err
            }
            task.committed = target
            task.committedCount = nextCount
            if (task.desired !== target) continue
            break
          }
        } catch (err) {
          console.error('点赞请求异常，回滚:', err)
          const rollbackPatch = {}
          if (idx >= 0) {
            rollbackPatch[`${listKey}[${idx}].love`] = task.committed
            rollbackPatch[`${listKey}[${idx}].ss_xx.dianzannb`] = task.committedCount
          }
          if (this.data && this.data.homePinPost && this.data.homePinPost._id === postId) {
            rollbackPatch['homePinPost.love'] = task.committed
            rollbackPatch['homePinPost.ss_xx.dianzannb'] = task.committedCount
          }
          if (Object.keys(rollbackPatch).length > 0 && typeof this.setData === 'function') this.setData(rollbackPatch)
          if (postService && typeof postService.notifyPostState === 'function') {
            postService.notifyPostState(postId, { love: task.committed, dianzannb: task.committedCount })
          }
          if (typeof wx !== 'undefined' && wx.showToast) {
            wx.showToast({ title: (err && (err.errMsg || err.message)) ? (err.errMsg || err.message) : '点赞失败，请重试', icon: 'none' })
          }
        } finally {
          task.inFlight = false
          if (this._likeTasks) delete this._likeTasks[postId]
        }
      })()
    },

    // 2. 收藏（乐观即时响应 + 连击收敛）
    onPostFavorite(e) {
      const detail = (e && e.detail) || {}
      const item = detail.item || (detail.dataset && detail.dataset.item)
      const postId = (item && item._id) || (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id)
      if (!postId) return

      if (typeof this.checkFeedLogin === 'function' && !this.checkFeedLogin()) return

      this._favTasks = this._favTasks || {}
      let task = this._favTasks[postId]
      const found = resolveFeedItem(this, postId, detail.index)
      const currentItem = found.item || item
      const idx = found.index

      if (!currentItem) return

      const originalFav = currentItem.isFavorite !== undefined ? !!currentItem.isFavorite : !!currentItem.bookmarked
      const nextFav = !originalFav

      const patch = {}
      if (idx >= 0) patch[`${listKey}[${idx}].isFavorite`] = nextFav
      if (this.data && this.data.homePinPost && this.data.homePinPost._id === postId) {
        patch['homePinPost.isFavorite'] = nextFav
      }
      if (Object.keys(patch).length > 0 && typeof this.setData === 'function') this.setData(patch)

      if (postService && typeof postService.notifyPostState === 'function') {
        postService.notifyPostState(postId, { isFavorite: nextFav })
      }
      if (typeof wx !== 'undefined' && wx.showToast) {
        wx.showToast({ title: nextFav ? '已收藏' : '已取消收藏', icon: 'none', duration: 1000 })
      }

      if (!task) {
        task = this._favTasks[postId] = { desired: nextFav, inFlight: false, committed: originalFav }
      } else {
        task.desired = nextFav
        if (!task.inFlight) task.committed = originalFav
      }

      if (task.inFlight) return
      task.inFlight = true

      const schoolId = utils.getPostSchoolId(currentItem) ||
        (this.data && this.data.profile && this.data.profile.schoolId) ||
        (app && app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
        (app && app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''

      return (async () => {
        try {
          while (true) {
            const target = task.desired
            const res = await postService.toggleFavorite({
              id: postId,
              schoolId: schoolId,
              postType: currentItem.postType || 'ss'
            })
            if (res && res.success === false) {
              const errMsg = (res && res.errMsg) || '收藏失败'
              const err = new Error(errMsg)
              err.errMsg = errMsg
              throw err
            }
            const serverFav = res && res.isFavorite !== undefined ? res.isFavorite : target
            task.committed = serverFav
            if (task.desired !== serverFav) continue
            break
          }
        } catch (err) {
          console.error('收藏失败，回滚:', err)
          const rollbackPatch = {}
          if (idx >= 0) rollbackPatch[`${listKey}[${idx}].isFavorite`] = task.committed
          if (this.data && this.data.homePinPost && this.data.homePinPost._id === postId) {
            rollbackPatch['homePinPost.isFavorite'] = task.committed
          }
          if (Object.keys(rollbackPatch).length > 0 && typeof this.setData === 'function') this.setData(rollbackPatch)
          if (postService && typeof postService.notifyPostState === 'function') {
            postService.notifyPostState(postId, { isFavorite: task.committed })
          }
          if (typeof wx !== 'undefined' && wx.showToast) {
            wx.showToast({ title: (err && (err.errMsg || err.message)) ? (err.errMsg || err.message) : '操作失败，请重试', icon: 'none' })
          }
        } finally {
          task.inFlight = false
          if (this._favTasks) delete this._favTasks[postId]
        }
      })()
    },

    // 3. 马住（与详情页一致）
    onPostMazhu(e) {
      const detail = (e && e.detail) || {}
      const item = detail.item || (detail.dataset && detail.dataset.item)
      const postId = (item && item._id) || (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id)
      if (!postId) return

      if (typeof this.checkFeedLogin === 'function' && !this.checkFeedLogin()) return

      const user = (typeof app !== 'undefined' && app.userInfo) || {}
      if (user.ban === true) {
        if (typeof wx !== 'undefined' && wx.showToast) wx.showToast({ title: '账号被封！', icon: 'none' })
        return
      }

      const found = resolveFeedItem(this, postId, detail.index)
      const currentItem = found.item || item
      const idx = found.index

      if (!currentItem) return

      const lzid = (currentItem.ss_xx && currentItem.ss_xx.lzid) || currentItem.userId
      if (user.userId && lzid && user.userId === lzid) {
        if (typeof wx !== 'undefined' && wx.showToast) wx.showToast({ title: '自己的帖子无需马住', icon: 'none' })
        return
      }

      const original = !!currentItem.bookmarked
      const next = !original

      const patch = {}
      if (idx >= 0) {
        patch[`${listKey}[${idx}].bookmarked`] = next
        patch[`${listKey}[${idx}].isMazhu`] = next
      }
      if (this.data && this.data.homePinPost && this.data.homePinPost._id === postId) {
        patch['homePinPost.bookmarked'] = next
        patch['homePinPost.isMazhu'] = next
      }
      if (Object.keys(patch).length > 0 && typeof this.setData === 'function') this.setData(patch)

      if (postService && typeof postService.notifyPostState === 'function') {
        postService.notifyPostState(postId, { bookmarked: next })
      }
      if (typeof wx !== 'undefined' && wx.showToast) {
        wx.showToast({ title: next ? '已马' : '弃坑', icon: 'none', duration: 1000 })
      }

      // 对标朵朵原版：切换为追踪状态（track: true）时唤起 SUBSCRIBE_MESSAGE 订阅
      if (next) {
        const subscribeBack = (typeof this.selectComponent === 'function')
          ? this.selectComponent('#subscribe_back')
          : null
        subscribeService.promiseRequestSubscribe([subscribeService.SUBSCRIBE_MESSAGE], subscribeBack, {}, this)
      }

      this._mazhuTasks = this._mazhuTasks || {}
      let task = this._mazhuTasks[postId]
      if (!task) {
        task = this._mazhuTasks[postId] = { desired: next, inFlight: false, committed: original }
      } else {
        task.desired = next
      }

      if (task.inFlight) return
      task.inFlight = true

      const schoolId = utils.getPostSchoolId(currentItem) ||
        (this.data && this.data.profile && this.data.profile.schoolId) ||
        (app && app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
        (app && app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''

      return (async () => {
        try {
          while (true) {
            const target = task.desired
            if (target === task.committed) break
            const res = await postService.bookmarkPost(postId, schoolId)
            const serverState = res && res.bookmarked !== undefined ? !!res.bookmarked : target
            task.committed = serverState
            if (task.desired !== serverState) continue
            break
          }
        } catch (err) {
          console.error('马住请求失败，回滚:', err)
          const rollbackPatch = {}
          if (idx >= 0) {
            rollbackPatch[`${listKey}[${idx}].bookmarked`] = task.committed
            rollbackPatch[`${listKey}[${idx}].isMazhu`] = task.committed
          }
          if (this.data && this.data.homePinPost && this.data.homePinPost._id === postId) {
            rollbackPatch['homePinPost.bookmarked'] = task.committed
            rollbackPatch['homePinPost.isMazhu'] = task.committed
          }
          if (Object.keys(rollbackPatch).length > 0 && typeof this.setData === 'function') this.setData(rollbackPatch)
          if (postService && typeof postService.notifyPostState === 'function') {
            postService.notifyPostState(postId, { bookmarked: task.committed })
          }
          if (typeof wx !== 'undefined' && wx.showToast) {
            wx.showToast({ title: '操作失败，请重试', icon: 'none' })
          }
        } finally {
          task.inFlight = false
        }
      })()
    },

    // 4. 唤起更多操作面板
    onPostMore(e) {
      const detail = (e && e.detail) || {}
      const item = detail.item || (detail.dataset && detail.dataset.item)
      if (!item || !item._id) return

      const currentUser = (app && app.userInfo) || {}
      const currentUserId = currentUser.userId || currentUser._id || ''
      const postLzid = (item.ss_xx && item.ss_xx.lzid) || item.userId || item.lzid || ''
      const isOwner = Boolean(item.isOwner || item.isMine || (currentUserId && postLzid && currentUserId === postLzid))

      const postId = item._id
      const schoolId = utils.getPostSchoolId(item) || (app.currentSchool && app.currentSchool.id) || ''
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
            hostPinMenuMode: 'unknown',
            canRestrictAuthor: false,
            canFreezeAuthor: false
          }

      this.setData({
        showMoreModal: true,
        showReportDialog: false,
        moreActivePost: item,
        moreActiveIndex: detail.index !== undefined ? detail.index : -1,
        moreIsOwner: isOwner,
        moreIsAdmin: initialHostState.moreIsAdmin,
        hostMenuAction: initialHostState.hostMenuAction,
        hostModerationRole: initialHostState.hostModerationRole,
        hostCanPin: initialHostState.hostCanPin,
        hostPinMenuMode: initialHostState.hostPinMenuMode,
        canRestrictAuthor: initialHostState.canRestrictAuthor,
        canFreezeAuthor: initialHostState.canFreezeAuthor
      })

      // 异步刷新权限以确保精准
      if (typeof adminService.getContextCached === 'function') {
        adminService.getContextCached().then(ctx => {
          if (!this.data.showMoreModal || !this.data.moreActivePost || this.data.moreActivePost._id !== postId) return
          const updated = resolveHostMenuState(ctx, item, schoolId, homePinSource)
          this.setData({
            moreIsAdmin: updated.moreIsAdmin,
            hostMenuAction: updated.hostMenuAction,
            hostModerationRole: updated.hostModerationRole,
            hostCanPin: updated.hostCanPin,
            hostPinMenuMode: updated.hostPinMenuMode,
            canRestrictAuthor: updated.canRestrictAuthor,
            canFreezeAuthor: updated.canFreezeAuthor
          })
        }).catch(() => {})
      }
    },

    closeMoreModal() {
      this.setData({ showMoreModal: false })
    },

    closeAllPopups() {
      this.setData({
        showMoreModal: false,
        showReportDialog: false,
        showRestrictionModal: false,
        showPostModerationModal: false,
        moderationActivePost: null,
        restrictionTargetUserId: '',
        restrictionTargetUser: null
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

    // 更多菜单 - 处罚作者（大主持/总部管理员）
    handleMenuRestrictAuthor(e) {
      this.setData({ showMoreModal: false })
      const post = (e && e.detail && e.detail.post) || this.data.moreActivePost || {}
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
      console.log('[feed] 处置成功回调:', e && e.detail)
    },

    // 更多菜单 - 转发给好友
    handleMenuShareFriend(e) {
      this.closeAllPopups()
      const post = (e && e.detail && e.detail.post) || this.data.moreActivePost || this._lastSharePost
      this._lastSharePost = post
      this._lastSharePostId = post && post._id
    },

    // 更多菜单 - 转发到朋友圈
    handleMenuShareTimeline() {
      this.closeAllPopups()
      wx.showModal({
        title: '分享到朋友圈',
        content: '点击小程序右上角“···”，选择“分享到朋友圈”即可',
        showCancel: false,
        confirmText: '我知道了'
      })
    },

    // 更多菜单 - 内容修改（对齐首页规范：跳转帖子详情页并自动打开修改弹窗）
    handleMenuEdit() {
      const post = this.data.moreActivePost
      this.closeAllPopups()
      if (!post || !post._id) return

      const schoolId = utils.getPostSchoolId(post) ||
        (this.data && this.data.profile && this.data.profile.schoolId) ||
        (app && app.currentSchool && app.currentSchool.id) ||
        (app && app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''

      const targetUrl = (utils && utils.getPostTargetUrl)
        ? utils.getPostTargetUrl({
            postId: post._id,
            postType: post.postType || 'ss',
            schoolId: schoolId,
            source: 'feed_more'
          })
        : `/pages/plate2/plate2?id=${encodeURIComponent(post._id)}&schoolId=${encodeURIComponent(schoolId)}`

      const sep = targetUrl.includes('?') ? '&' : '?'
      if (typeof wx !== 'undefined' && wx.navigateTo) {
        wx.navigateTo({
          url: `${targetUrl}${sep}autoEdit=1`
        })
      }
    },

    // 更多菜单 - 状态修改 / 删除
    handleMenuStatus() {
      const post = this.data.moreActivePost
      this.closeAllPopups()
      if (!post || !post._id) return

      const isOrder = Boolean(post.ss_xx && post.ss_xx.orderdetail && post.ss_xx.orderdetail.openlocationtitle)
      const isTaken = Boolean(post.ss_xx && post.ss_xx.orderdetail && post.ss_xx.orderdetail.takeorder)
      const isOver = Boolean(post.ss_xx && post.ss_xx.isover)

      const toggleText = isOrder
        ? (isTaken ? '恢复派单' : '派单结束')
        : (isOver ? '活动恢复' : '活动结束')

      wx.showActionSheet({
        itemList: [toggleText, '删除帖子'],
        showCancel: false,
        success: (res) => {
          if (res.tapIndex === 0) {
            this.executeTogglePostStatus(post, isOrder, isOrder ? !isTaken : !isOver)
          } else if (res.tapIndex === 1) {
            this.executeDeletePost(post)
          }
        }
      })
    },

    // 执行状态切换（活动恢复/结束、派单恢复/结束）
    executeTogglePostStatus(post, isOrder, targetState) {
      const postId = post._id
      const schoolId = utils.getPostSchoolId(post) ||
        (this.data && this.data.profile && this.data.profile.schoolId) ||
        (app && app.currentSchool && app.currentSchool.id) ||
        (app && app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''

      if (!schoolId) {
        wx.showToast({ title: '内容学校无法确定', icon: 'none' })
        return
      }

      wx.showLoading({ title: '处理中...', mask: true })
      const action = isOrder ? 'toggleOrder' : 'toggleActivity'
      const collection = 'ss'
      const payload = isOrder
        ? { schoolId, postId, takeorder: targetState, collection }
        : { schoolId, postId, isover: targetState, collection }

      return postService.managePost(action, payload).then(result => {
        wx.hideLoading()
        if (result && result.success === false) {
          throw new Error(result.errMsg || '状态修改失败')
        }

        const actualTakeorder = (result && result.takeorder !== undefined) ? result.takeorder : targetState
        const actualIsover = (result && result.isover !== undefined) ? result.isover : targetState

        const found = resolveFeedItem(this, postId)
        const patch = {}
        if (found.index >= 0) {
          if (isOrder) {
            patch[`${listKey}[${found.index}].ss_xx.orderdetail.takeorder`] = actualTakeorder
          } else {
            patch[`${listKey}[${found.index}].ss_xx.isover`] = actualIsover
          }
        }
        if (this.data && this.data.homePinPost && this.data.homePinPost._id === postId) {
          if (isOrder) {
            patch['homePinPost.ss_xx.orderdetail.takeorder'] = actualTakeorder
          } else {
            patch['homePinPost.ss_xx.isover'] = actualIsover
          }
        }
        if (Object.keys(patch).length > 0 && typeof this.setData === 'function') {
          this.setData(patch)
        }

        if (postService && typeof postService.notifyPostState === 'function') {
          if (isOrder) {
            postService.notifyPostState(postId, { takeorder: actualTakeorder })
          } else {
            postService.notifyPostState(postId, { isover: actualIsover })
          }
        }

        const tipText = isOrder
          ? (actualTakeorder ? '派单结束' : '恢复派单')
          : (actualIsover ? '活动结束' : '活动恢复')
        wx.showToast({ title: tipText, icon: 'success' })
        return result
      }).catch(err => {
        wx.hideLoading()
        console.error('更新帖子状态失败:', err)
        wx.showToast({ title: (err && (err.errMsg || err.message)) || '状态修改失败', icon: 'none' })
      })
    },

    // 执行删除帖子
    executeDeletePost(post) {
      const postId = post._id
      const schoolId = utils.getPostSchoolId(post) ||
        (this.data && this.data.profile && this.data.profile.schoolId) ||
        (app && app.currentSchool && app.currentSchool.id) ||
        (app && app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''

      if (!schoolId) {
        wx.showToast({ title: '内容学校无法确定', icon: 'none' })
        return
      }

      const collection = 'ss'

      wx.showModal({
        title: '提示💡',
        content: '删除后无法恢复，确定删除吗？',
        confirmText: '确认删除',
        confirmColor: '#FF4D49',
        cancelText: '取消',
        cancelColor: '#000000',
        success: (res) => {
          if (!res.confirm) return
          wx.showLoading({ title: '正在删除...', mask: true })
          postService.managePost('deletePost', { postId, schoolId, collection }).then(result => {
            wx.hideLoading()
            if (result && result.success === false) {
              throw new Error(result.errMsg || '删除失败')
            }

            // 从当前列表移除
            const list = (this.data && this.data[listKey]) || []
            const filtered = list.filter(p => p._id !== postId)
            const patch = { [listKey]: filtered }
            if (this.data && this.data.homePinPost && this.data.homePinPost._id === postId) {
              patch.homePinPost = null
            }
            if (typeof this.setData === 'function') {
              this.setData(patch)
            }

            if (postService && typeof postService.notifyPostState === 'function') {
              postService.notifyPostState(postId, { status: 'deleted', deleted: true })
            }

            app.shuaxin = true
            wx.showToast({ title: '已删除', icon: 'none' })
          }).catch(err => {
            wx.hideLoading()
            console.error('删除帖子失败:', err)
            wx.showToast({ title: (err && (err.errMsg || err.message)) || '删除失败，请重试', icon: 'none' })
          })
        }
      })
    },

    // 更多菜单 - 举报弹窗控制
    openReportPopup() {
      this.setData({
        showMoreModal: false,
        showReportDialog: true,
        checkedReportMap: {},
        checkedReportIndex: -1,
        selectedReportIndices: [],
        reportDialogTitle: '举报原因',
        reportDialogSubtitle: '请选择举报原因（可多选），共同维护校园真实友善氛围',
        reportSubmitBtnText: '提交',
        reportDialogMode: 'report'
      })
    },

    closeReportDialog() {
      this.setData({ showReportDialog: false })
    },

    toggleReportReason(e) {
      const idx = Number((e && e.detail && e.detail.index !== undefined) ? e.detail.index : (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index))
      if (isNaN(idx)) return

      const currentMap = Object.assign({}, this.data.checkedReportMap || {})
      currentMap[idx] = !currentMap[idx]

      const indices = Object.keys(currentMap).filter(k => currentMap[k]).map(Number)
      this.setData({
        checkedReportMap: currentMap,
        selectedReportIndices: indices,
        checkedReportIndex: indices.length > 0 ? indices[0] : -1
      })
    },

    // 提交举报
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

      if (!this.checkFeedLogin()) return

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

      // 小主持建议封禁模式
      if (mode === 'suggestionHostPost') {
        this.setData({ isSubmittingReport: true })
        try {
          const res = await adminService.suggestHostPost(ssid, schoolId, reason)
          this.closeReportDialog()
          wx.showToast({ title: res && res.duplicate ? '建议已在处理中' : '建议已提交', icon: 'success' })
        } catch (err) {
          wx.showToast({ title: (err && err.message) || '提交失败', icon: 'none' })
        } finally {
          this.setData({ isSubmittingReport: false })
        }
        return
      }

      // 大主持直接封禁模式
      if (mode === 'hideHostPost') {
        this.setData({ isSubmittingReport: true })
        try {
          await adminService.hideHostPost(ssid, schoolId, reason)
          this.closeReportDialog()
          wx.showToast({ title: '已封禁', icon: 'success' })
          const list = this.data[listKey] || []
          this.setData({ [listKey]: list.filter(p => p._id !== ssid) })
          postService.notifyPostState(ssid, { status: 'hidden' })
        } catch (err) {
          wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' })
        } finally {
          this.setData({ isSubmittingReport: false })
        }
        return
      }

      // 普通用户举报
      this.setData({ isSubmittingReport: true })
      try {
        await postService.reportPost(ssid, schoolId, reason)
        this.closeReportDialog()
        wx.showToast({ title: '已提交举报', icon: 'success' })
      } catch (err) {
        console.error('举报帖子失败:', err)
        wx.showToast({ title: (err && err.message) || '举报提交失败', icon: 'none' })
      } finally {
        this.setData({ isSubmittingReport: false })
      }
    },

    // 主持人治理快捷操作
    async handleMenuHostAction(e) {
      const detail = (e && e.detail) || {}
      const action = detail.action || this.data.hostMenuAction
      const post = detail.post || this.data.moreActivePost
      this.closeMoreModal()
      if (!post || !post._id) return

      const ssid = post._id
      const schoolId = utils.getPostSchoolId(post) || (app.currentSchool && app.currentSchool.id) || ''

      if (action === 'restoreHostPost') {
        wx.showModal({
          title: '恢复帖子',
          content: '确定要恢复这篇帖子的公开展示吗？',
          success: async (res) => {
            if (!res.confirm) return
            try {
              await adminService.restoreHostPost(ssid, schoolId, '主持人恢复正常展示')
              wx.showToast({ title: '帖子已恢复', icon: 'success' })
              postService.notifyPostState(ssid, { status: 'active', moderationStatus: 'active' })
            } catch (err) {
              wx.showToast({ title: (err && err.message) || '恢复失败', icon: 'none' })
            }
          }
        })
        return
      }

      if (action === 'hideHostPost') {
        this.setData({
          showPostModerationModal: true,
          moderationActivePost: post
        })
        return
      }

      // 小主持建议封禁模式
      this.setData({
        showReportDialog: true,
        checkedReportMap: {},
        checkedReportIndex: -1,
        selectedReportIndices: [],
        reportDialogMode: action,
        reportDialogTitle: '建议封禁原因',
        reportDialogSubtitle: '请选择建议封禁原因，提交后将进入主持人待办复核',
        reportSubmitBtnText: '提交建议'
      })
    },

    // 主持人置顶操作
    async handleHostPinAction(e) {
      const detail = (e && e.detail) || {}
      const post = detail.post || this.data.moreActivePost
      const mode = detail.mode || this.data.hostPinMenuMode
      this.closeMoreModal()
      if (!post || !post._id) return

      const ssid = post._id
      const schoolId = utils.getPostSchoolId(post) || (app.currentSchool && app.currentSchool.id) || ''

      if (mode === 'cancel') {
        wx.showModal({
          title: '取消置顶',
          content: '确定要取消这篇帖子的置顶状态吗？',
          success: async (res) => {
            if (!res.confirm) return
            try {
              await adminService.cancelHostPin(ssid, schoolId)
              wx.showToast({ title: '已取消置顶', icon: 'success' })
              const curPins = Array.isArray(this.data.homePinPosts) ? this.data.homePinPosts : []
              const nextPins = curPins.filter(p => p && p._id !== ssid)
              const pinPatch = {}
              if (nextPins.length !== curPins.length) {
                pinPatch.homePinPosts = nextPins
                pinPatch.homePinPost = nextPins[0] || null
              } else if (this.data.homePinPost && this.data.homePinPost._id === ssid) {
                pinPatch.homePinPost = null
              }
              if (Object.keys(pinPatch).length > 0) this.setData(pinPatch)
              if (typeof this.loadHomePin === 'function') this.loadHomePin({ force: true })
              postService.notifyPostState(ssid, { isPinned: false })
            } catch (err) {
              wx.showToast({ title: (err && err.message) || '取消置顶失败', icon: 'none' })
            }
          }
        })
        return
      }

      if (mode === 'occupied') {
        wx.showToast({ title: '本校已有生效中的置顶贴', icon: 'none' })
        return
      }

      const hours = [1, 3, 6, 12, 24]
      wx.showActionSheet({
        itemList: hours.map(h => `${h}小时`),
        success: (choice) => {
          const selected = hours[choice.tapIndex]
          if (!selected) return
          setTimeout(() => {
            wx.showModal({
              title: '确认置顶',
              content: `置顶本校首页 ${selected} 小时。成功后本周次数不退还。`,
              success: async (res) => {
                if (!res.confirm) return
                if (typeof wx.showLoading === 'function') wx.showLoading({ title: '置顶中...', mask: true })
                try {
                  const result = await adminService.pinHostPost(ssid, schoolId, selected)
                  if (typeof wx.hideLoading === 'function') wx.hideLoading()
                  app.shuaxin = true
                  wx.showToast({ title: (result && result.duplicate) ? '该帖已置顶' : '置顶成功', icon: 'success' })
                  postService.notifyPostState(ssid, { isPinned: true })
                } catch (err) {
                  if (typeof wx.hideLoading === 'function') wx.hideLoading()
                  wx.showToast({ title: (err && err.message) || '置顶失败', icon: 'none' })
                }
              }
            })
          }, 150)
        }
      })
    }
  }
}

module.exports = {
  getFeedInitialData,
  createFeedInteraction
}
