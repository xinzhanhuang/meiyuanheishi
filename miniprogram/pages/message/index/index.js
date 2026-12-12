// pages/message/index/index.js
const app = getApp()
const messageService = require('../../../services/message-service')
const postService = require('../../../services/post-service')
const { callCloudFunction } = require('../../../utils/cloud-call')
const utils = require('../../../utils/util.js')
const themeService = require('../../../utils/theme')
let cleanViolationReason = (rawReason) => String(rawReason || '')
  .trim()
  .replace(/^(?:【(?:严重违规关联冻结|内容违规关联处罚|违规关联冻结|违规关联禁言|校园管控|系统处罚)】\s*)+/g, '')
  .trim()
try {
  const rulesMap = require('../../../utils/community-rules-map')
  if (rulesMap && typeof rulesMap.cleanViolationReason === 'function') {
    cleanViolationReason = rulesMap.cleanViolationReason
  }
} catch (_) {}

const SYSTEM_TYPES = new Set([
  'jubao', 'post_moderation', 'user_restriction', 'announcement',
  'host_grant', 'host_assessment', 'comment_moderation',
  'post_audit_fail', 'post_network_retry', 'lottery_win', 'lottery_draw'
])

function formatTime(val) {
  if (!val) return ''
  const date = new Date(val)
  if (isNaN(date.getTime())) return ''
  const now = new Date()

  const isToday = date.getFullYear() === now.getFullYear() &&
                  date.getMonth() === now.getMonth() &&
                  date.getDate() === now.getDate()

  const pad = n => (n < 10 ? '0' + n : n)
  const hours = pad(date.getHours())
  const minutes = pad(date.getMinutes())

  if (isToday) {
    return `${hours}:${minutes}`
  }

  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const isYesterday = date.getFullYear() === yesterday.getFullYear() &&
                      date.getMonth() === yesterday.getMonth() &&
                      date.getDate() === yesterday.getDate()

  if (isYesterday) {
    return `昨天 ${hours}:${minutes}`
  }

  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日`
  }

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function formatSummary(msg) {
  if (!msg) return ''
  const type = msg.type
  const name = msg.name || '同学'
  const isOrder = !!msg.isorder

  switch (type) {
    case 'dianzan':
      return `${name} 赞了你的${isOrder ? '派单' : '帖子'}`
    case 'pldianzan':
      return `${name} 点赞了你的评论`
    case 'shoucang':
      return `${name} 收藏了你的${isOrder ? '派单' : '帖子'}`
    case 'pinglun':
      return `${name} 评论了你的${isOrder ? '派单' : '帖子'}`
    case 'huifu':
      return `${name} 回复了你的评论`
    case 'Mazhupinglun':
      return `${name} 评论了你马住的${isOrder ? '订单' : '帖子'}`
    case 'takeorder':
      return msg.isTaker ? '你已成功接单，点击查看详情' : `${name} 接了你的派单`
    case 'order_reopened':
      return '订单已重新开放接单'
    case 'order_completed':
      return '订单已顺利完成'
    case 'order_canceled':
      return '订单已被取消'
    case 'jubao':
      return isOrder ? '派单已下架' : '帖子已隐藏'
    case 'post_moderation':
      if (msg.moderationAction === 'appeal_approved' || msg.moderationAction === 'restored') {
        return isOrder ? '派单已恢复展示' : '帖子已恢复展示'
      }
      if (msg.moderationAction === 'appeal_rejected') return '帖子申诉未通过'
      return isOrder ? '派单已下架' : '帖子已隐藏'
    case 'user_restriction':
      if (msg.subType === 'appeal_rejected' || msg.appealDecision === 'rejected') {
        return '账号申诉未通过'
      }
      if (msg.subType === 'appeal_approved' || msg.appealDecision === 'approved' || msg.subType === 'unban' || msg.action === 'restoreRestriction') {
        return '账号已恢复正常'
      }
      return '账号处罚通知'
    case 'announcement':
      return msg.title || msg.name || '收到一条校园公告'
    case 'host_grant':
      return msg.name || '主持人权限变动通知'
    case 'comment_moderation':
      if (msg.moderationAction === 'appeal_approved' || msg.moderationAction === 'restored' || msg.subType === 'appeal_approved') {
        return '评论已恢复展示'
      }
      if (msg.moderationAction === 'appeal_rejected' || msg.subType === 'appeal_rejected') {
        return '评论申诉未通过'
      }
      return msg.name ? `${msg.name}（点击查看详情与申诉）` : '评论违规下架通知（点击查看详情与申诉）'
    case 'post_audit_fail':
      return `${isOrder ? '派单' : '发帖'}未完成（点击重新编辑）`
    case 'post_network_retry':
      return `${isOrder ? '派单' : '发帖'}未完成（草稿已保存，点击继续）`
    case 'lottery_win':
      return msg.plnr || (msg.prizeName ? `🎉 恭喜中奖！获得「${msg.prizeName}」` : '🎉 恭喜你在抽奖中获奖，点击查看领奖方式')
    case 'lottery_draw':
      return msg.plnr || '🎁 你发起的抽奖已开奖，点击查看中奖名单'
    default:
      if (msg.content) return msg.content
      if (msg.title) return msg.title
      return isOrder ? '有一条派单新动态' : '有一条新互动消息'
  }
}

Page({
  data: {
    unreadCounts: {
      order: 0,
      like_fav: 0,
      comment_reply: 0,
      system: 0,
      interactive: 0
    },
    totalUnread: 0,
    latestMessages: {
      order: null,
      like_fav: null,
      comment_reply: null,
      system: null,
      interactive: null
    },
    recentMessages: [],
    showSubscribeTip: false,
    untrackedPostMap: {}
  },

  onLoad() {
    this.updateMessageData()
  },

  /**
   * 点击 tab 时触发震动反馈
   */
  onTabItemTap(item) {
    if (wx.vibrateShort) {
      wx.vibrateShort();
    }
  },

  onShow() {
    try {
      const currentTheme = themeService.getCurrentTheme()
      themeService.applySystemTabBar(currentTheme)
      themeService.applyThemeToPage(this)
    } catch (_) {}
    this.updateMessageData()
    this.checkSubscribeStatus()
    this.bindRealtimeMessages()
    if (app.ensureCurrentUser) {
      app.ensureCurrentUser({ refresh: true })
        .then(() => {
          this.updateMessageData()
        })
        .catch(err => {
          console.warn('刷新用户信息失败', err)
        })
    }
  },

  // 订阅 app 级实时用户监听：有人回复/点赞时无需下拉，消息页自动刷新
  bindRealtimeMessages() {
    if (this._unsubscribeRealtimeMessages) return
    if (!app || typeof app.subscribeUserWatcher !== 'function') return
    this._unsubscribeRealtimeMessages = app.subscribeUserWatcher(() => {
      this.updateMessageData()
    })
  },

  unbindRealtimeMessages() {
    if (typeof this._unsubscribeRealtimeMessages === 'function') {
      this._unsubscribeRealtimeMessages()
    }
    this._unsubscribeRealtimeMessages = null
  },

  onHide() {
    this.unbindRealtimeMessages()
  },

  onUnload() {
    this.unbindRealtimeMessages()
  },

  onPullDownRefresh() {
    if (app.ensureCurrentUser) {
      app.ensureCurrentUser({ refresh: true })
        .then(() => {
          this.updateMessageData()
          wx.stopPullDownRefresh()
        })
        .catch(() => {
          wx.stopPullDownRefresh()
        })
    } else {
      this.updateMessageData()
      wx.stopPullDownRefresh()
    }
  },

  updateMessageData() {
    const userInfo = app.userInfo || {}
    const visible = messageService.getVisibleUserMessages(userInfo, app)
    const categorized = visible.categorized || messageService.categorizeMessages(visible.message || [], visible.dzmessage || [])

    const sortByTime = list => (list || []).slice().sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())

    const orderList = sortByTime(categorized.order)
    const likeFavList = sortByTime(categorized.like_fav)
    const commentReplyList = sortByTime(categorized.comment_reply)
    const trackList = sortByTime(categorized.track)
    const systemList = sortByTime(categorized.system)
    const interactiveList = sortByTime(categorized.interactive)

    const unreadCounts = {
      order: (categorized.unreadCounts && typeof categorized.unreadCounts.order === 'number') ? categorized.unreadCounts.order : orderList.filter(m => !m.read).length,
      like_fav: (categorized.unreadCounts && typeof categorized.unreadCounts.like_fav === 'number') ? categorized.unreadCounts.like_fav : likeFavList.filter(m => !m.read).length,
      comment_reply: (categorized.unreadCounts && typeof categorized.unreadCounts.comment_reply === 'number') ? categorized.unreadCounts.comment_reply : commentReplyList.filter(m => !m.read).length,
      system: (categorized.unreadCounts && typeof categorized.unreadCounts.system === 'number') ? categorized.unreadCounts.system : systemList.filter(m => !m.read).length,
      track: (categorized.unreadCounts && typeof categorized.unreadCounts.track === 'number') ? categorized.unreadCounts.track : trackList.filter(m => !m.read).length,
      interactive: (categorized.unreadCounts && typeof categorized.unreadCounts.interactive === 'number') ? categorized.unreadCounts.interactive : interactiveList.filter(m => !m.read).length
    }

    const totalUnread = unreadCounts.order + unreadCounts.like_fav + unreadCounts.comment_reply + unreadCounts.system + (unreadCounts.track || 0)

    const buildLatestItem = list => {
      if (!list || list.length === 0) return null
      const top = list[0]
      return {
        summary: formatSummary(top),
        timeText: formatTime(top.time),
        raw: top
      }
    }

    // 朵朵标准模式：主页下方专职承载【追踪动态（Track Timeline）】
    // 评论回复、点赞收藏、派单和系统通知完全收拢在上方各分类入口中，职责清晰、零重复
    const recentMessages = trackList.slice(0, 50).map(item => {
      const isSystem = SYSTEM_TYPES.has(item.type)
      const actionText = formatSummary(item)
      const desc = item.bhfpl || item.plnr || item.ywnr || item.zbtitle || item.content || ''
      return {
        id: item.id || item._id,
        ssid: item.ssid,
        postId: item.postId,
        type: item.type,
        name: item.name || (isSystem ? '系统通知' : '同学'),
        photo: item.photo || (isSystem ? '/images/icon/feng.png' : '/images/message/touxiang1.png'),
        isSystem,
        timeText: formatTime(item.time),
        actionText,
        desc,
        isOrder: !!item.isorder,
        read: !!item.read,
        previewImage: (item.tp && item.tp[0]) || (item.images && item.images[0]) || '',
        raw: item
      }
    })

    this.setData({
      unreadCounts,
      totalUnread,
      latestMessages: {
        order: buildLatestItem(orderList),
        like_fav: buildLatestItem(likeFavList),
        comment_reply: buildLatestItem(commentReplyList),
        system: buildLatestItem(systemList),
        interactive: buildLatestItem(interactiveList)
      },
      recentMessages
    })

    // 同步刷新底部TabBar角标
    if (app.refreshMessageBadge) {
      app.refreshMessageBadge()
    }
  },

  navigateToCategory(e) {
    const tab = e.currentTarget.dataset.tab || 'interactive'
    wx.navigateTo({
      url: `/pages/message/xiaoxi/xiaoxi?tab=${tab}`
    })
  },

  // 点击单条动态：标为已读并精准跳转
  onMessageItemTap(e) {
    const item = e.currentTarget.dataset.item
    if (!item) return
    const raw = item.raw || item
    const type = raw.type
    const id = raw.id || item.id
    const targetPostId = raw.postId || raw.ssid || id

    // 标为已读：当前消息与对应帖子的所有消息均标为已读
    if ((!raw.read && id) || targetPostId) {
      if (id) messageService.markMessageLocallyRead(app.userInfo, id)
      if (targetPostId) messageService.markPostMessagesLocallyRead(app.userInfo, targetPostId)
      this.updateMessageData()
      const isLike = type === 'dianzan' || type === 'pldianzan' || type === 'shoucang' || raw.isLike
      const tab = isLike ? 'like_fav' : (SYSTEM_TYPES.has(type) ? 'system' : (raw.isorder ? 'order' : 'comment_reply'))
      callCloudFunction('login', { action: 'markMessageRead', id, postId: targetPostId, tab }).catch(err => {
        console.warn('标读失败', err)
      })
    }

    // 0. 帖子点赞或帖子收藏通知直接跳转对应帖子
    if (type === 'dianzan' || type === 'shoucang') {
      const schoolId = raw.schoolId
      if (!schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
      wx.navigateTo({
        url: utils.getPostTargetUrl({
          postId: targetPostId,
          postType: raw.postType || 'ss',
          source: 'message',
          schoolId
        })
      })
      return
    }

    // 1. 账号处罚/解限通知：跳转至专属【账号处罚与申诉详情】独立界面，并携带通知快照参数以精准对齐详情
    if (type === 'user_restriction') {
      const isUnban = raw.subType === 'unban' || raw.action === 'restoreRestriction'
      const isAppealRejected = raw.subType === 'appeal_rejected' || raw.appealDecision === 'rejected'
      const isAppealApproved = raw.subType === 'appeal_approved' || raw.appealDecision === 'approved'

      const noticeMode = isUnban ? 'unban' : isAppealRejected ? 'appeal_rejected' : isAppealApproved ? 'appeal_approved' : 'ban'
      const noticeReason = cleanViolationReason(raw.displayReason || raw.reason) || (isUnban ? '管理员已恢复正常权限' : '违反校园社区规范')
      const noticeScope = raw.displayScope || raw.scopeDesc || (isUnban ? '全部发帖与互动功能已恢复正常' : '校园社区互动与发帖功能受限中')
      const noticeDuration = raw.displayDuration || raw.durationText || ''
      const noticeTime = raw.time || ''
      const restrictionId = raw.restrictionId || ''

      const contextData = {
        noticeId: id,
        mode: noticeMode,
        reason: noticeReason,
        scopeText: noticeScope,
        durationText: noticeDuration,
        time: noticeTime,
        restrictionId
      }

      try {
        const appInstance = getApp()
        if (appInstance) {
          appInstance._currentAppealNoticeContext = contextData
        }
      } catch (_) {}

      const query = `noticeMode=${encodeURIComponent(noticeMode)}&noticeReason=${encodeURIComponent(noticeReason)}&noticeScope=${encodeURIComponent(noticeScope)}&noticeDuration=${encodeURIComponent(noticeDuration)}&noticeTime=${encodeURIComponent(noticeTime)}`
      wx.navigateTo({
        url: `/pages/my/appeal/appeal?${query}`
      })
      return
    }

    // 2. 帖子/评论违规/下架/恢复/申诉结果通知：跳转至“审核详情”独立界面，并携带 noticeMode 快照以精准区分下架与恢复
    if (targetPostId && ['jubao', 'post_moderation', 'comment_moderation'].includes(type)) {
      const isRestored = raw.moderationAction === 'restored' || raw.moderationAction === 'appeal_approved' || raw.status === 'approved'
      const isAppealRejected = raw.moderationAction === 'appeal_rejected' || raw.status === 'rejected'
      const noticeMode = isRestored ? 'restored' : isAppealRejected ? 'appeal_rejected' : 'violation'

      const reason = raw.moderationReason || raw.reason || raw.plnr || (isRestored ? '经人工复核内容符合规范，已恢复展示' : '违反校园社区规范')
      const action = raw.moderationAction || type
      const schoolId = raw.schoolId || ''
      const time = raw.time || ''
      const nr = type === 'comment_moderation' ? (raw.plnr || raw.content || '') : (raw.ywnr || raw.zbtitle || '')
      const targetType = type === 'comment_moderation' ? 'comment' : 'post'
      const commentId = raw.commentId || ''
      const postTitle = raw.postTitle || raw.ywnr || ''

      const contextData = {
        postId: targetPostId,
        targetType,
        commentId,
        postTitle,
        noticeMode,
        reason,
        action,
        schoolId,
        time,
        nr
      }
      try {
        const appInstance = getApp()
        if (appInstance) {
          appInstance._currentAuditNoticeContext = contextData
        }
      } catch (_) {}

      wx.navigateTo({
        url: `/package-post/pages/post/audit-detail/audit-detail?postId=${encodeURIComponent(targetPostId)}&targetType=${encodeURIComponent(targetType)}&commentId=${encodeURIComponent(commentId)}&postTitle=${encodeURIComponent(postTitle)}&noticeMode=${encodeURIComponent(noticeMode)}&reason=${encodeURIComponent(reason)}&action=${encodeURIComponent(action)}&schoolId=${encodeURIComponent(schoolId)}&time=${encodeURIComponent(time)}&nr=${encodeURIComponent(nr)}`
      })
      return
    }

    // 2.2 发帖/派单未完成或审核未通过通知：点击直接跳转回发布页并自动回填草稿
    if (type === 'post_audit_fail' || type === 'post_network_retry') {
      const isOrder = Boolean(raw.isorder || raw.postType === 'order')
      wx.navigateTo({
        url: isOrder ? '/package-post/pages/post/post?neworder=true' : '/package-post/pages/post/post'
      })
      return
    }

    // 3. 系统公告、主持人权责变动或考核通知：弹窗阅读
    if (type === 'host_assessment') {
      const revoked = raw.assessmentStatus === 'revoked'
      wx.showModal({
        title: raw.name || '主持人月度考核通知',
        content: raw.plnr || raw.content || '暂无详细内容',
        showCancel: !revoked,
        cancelText: '关闭',
        confirmText: revoked ? '知道了' : '查看考核',
        success: res => {
          if (res && res.confirm && !revoked) {
            wx.navigateTo({ url: '/package-admin/pages/admin-governance/admin-governance?tab=4' })
          }
        }
      })
      return
    }

    if (type === 'campus_auth') {
      wx.showModal({
        title: raw.name || '校园学籍认证通知',
        content: raw.plnr || raw.content || '暂无详细内容',
        cancelText: '关闭',
        confirmText: '查看认证',
        success: res => {
          if (res && res.confirm) {
            wx.navigateTo({ url: '/pages/my/campus-auth/campus-auth' })
          }
        }
      })
      return
    }

    if (type === 'announcement' || type === 'host_grant') {
      wx.showModal({
        title: raw.name || '系统公告',
        content: raw.plnr || raw.content || '暂无详细内容',
        showCancel: false,
        confirmText: '知道了'
      })
      return
    }

    // 4. 派单通知：关联具体帖子时直达帖子详情（查看接单信息与联系方式），无帖子时兜底进入派单消息分类列表
    if (raw.isorder || ['takeorder', 'order_reopened', 'order_completed', 'order_canceled'].includes(type)) {
      const orderPostId = raw.postId || raw.ssid || id
      const schoolId = raw.schoolId
      if (orderPostId && schoolId) {
        wx.navigateTo({
          url: utils.getPostTargetUrl({
            postId: orderPostId,
            postType: raw.postType || 'ss',
            source: 'message',
            schoolId
          })
        })
        return
      }
      wx.navigateTo({
        url: `/pages/message/xiaoxi/xiaoxi?tab=order`
      })
      return
    }

    // 5. 评论回复与马住帖子互动：精准定位到帖子评论区
    const postId = raw.postId || raw.ssid || id
    if (postId) {
      const postType = raw.postType || 'ss'
      const target = utils.getPostTarget({
        postId,
        postType,
        source: 'message',
        schoolId: raw.schoolId,
        commentId: raw.commentId || raw.pinglunID || ''
      }, postType)
      const targetUrl = utils.getPostTargetUrl(target)
      wx.navigateTo({
        url: targetUrl
      })
      return
    }

    // 默认兜底：进入对应的分类列表
    wx.navigateTo({ url: '/pages/message/xiaoxi/xiaoxi?tab=comment_reply' })
  },

  // 长按单条动态：弹窗删除，解决“一条一条搁在那儿无法删除”的痛点
  onMessageItemLongPress(e) {
    const item = e.currentTarget.dataset.item
    if (!item) return
    const raw = item.raw || item
    const id = raw.id || item.id
    if (!id) return

    const isLike = item.type === 'dianzan' || item.type === 'pldianzan' || item.type === 'shoucang' || raw.isLike
    const messageType = isLike ? 'dzmessage' : 'message'

    wx.showActionSheet({
      itemList: ['删除该消息'],
      itemColor: '#fa5051',
      success: (res) => {
        if (res.tapIndex === 0) {
          callCloudFunction('login', { action: 'removeMessage', messageType, id }).then(() => {
            app.removeVisibleMessage(messageType, id)
            this.updateMessageData()
            wx.showToast({ title: '已删除', icon: 'none', duration: 800 })
          }).catch(err => {
            console.error('删除通知失败', err)
            wx.showToast({ title: '删除失败', icon: 'none' })
          })
        }
      }
    })
  },

  // 全部标为已读
  async handleMarkAllRead() {
    if (this._isMarkingAllRead) return

    if (!app.userInfo || !app.userInfo.userId) {
      wx.showToast({
        title: '请先登录',
        icon: 'none',
        duration: 1200
      })
      return
    }

    if (this.data.totalUnread === 0) {
      wx.showToast({
        title: '当前无未读消息',
        icon: 'none',
        duration: 1200
      })
      return
    }

    this._isMarkingAllRead = true

    // 本地优先快速标读
    messageService.markAllMessagesLocallyRead(app.userInfo, 'all')
    this.updateMessageData()

    try {
      const res = await callCloudFunction('login', { action: 'markMessageRead', tab: 'all' })
      if (!res || !res.result || res.result.success === false) {
        throw new Error((res && res.result && res.result.errMsg) || '云端同步失败')
      }
      if (app.refreshMessageBadge) {
        app.refreshMessageBadge()
      }
      wx.showToast({
        title: '已全部标为已读',
        icon: 'none',
        duration: 800
      })
    } catch (err) {
      console.warn('全部标读同步失败，回滚本地', err)
      if (app.ensureCurrentUser) {
        try {
          await app.ensureCurrentUser({ refresh: true })
          this.updateMessageData()
        } catch (e) {}
      }
      wx.showToast({
        title: '同步失败，请重试',
        icon: 'none',
        duration: 1500
      })
    } finally {
      this._isMarkingAllRead = false
    }
  },

  // 朵朵同款：检测用户订阅权限
  checkSubscribeStatus() {
    try {
      const closedTime = wx.getStorageSync('subscribe_tip_closed_time')
      if (closedTime) {
        const last = new Date(closedTime)
        const now = new Date()
        if (last.getFullYear() === now.getFullYear() && last.getMonth() === now.getMonth() && last.getDate() === now.getDate()) {
          this.setData({ showSubscribeTip: false })
          return
        }
      }
    } catch (_) {}

    if (typeof wx !== 'undefined' && typeof wx.getSetting === 'function') {
      wx.getSetting({
        withSubscriptions: true,
        success: (res) => {
          const subSetting = res && res.subscriptionsSetting
          if (!subSetting) return
          const mainSwitch = subSetting.mainSwitch !== false
          const itemSettings = subSetting.itemSettings || {}
          const isCoreRejected = itemSettings['x618qUyiHurNjtnixS2OqLT_pIt1a5pq_R-Hkc9lKZ4'] === 'reject' ||
            itemSettings['L9TfKlfq883sHctGGwwPo_XkCxpClCkV192Wc6_bEZ8'] === 'reject' ||
            itemSettings['bPS1fnwzH5YsUQ8mYF_SELy7f15mFwNQXvJ62V2EFBw'] === 'reject'

          if (!mainSwitch || isCoreRejected) {
            this.setData({ showSubscribeTip: true })
          } else {
            this.setData({ showSubscribeTip: false })
          }
        },
        fail: () => {
          this.setData({ showSubscribeTip: false })
        }
      })
    }
  },

  openSubscribeSetting() {
    if (typeof wx !== 'undefined' && typeof wx.openSetting === 'function') {
      wx.openSetting({
        withSubscriptions: true,
        success: () => {
          this.checkSubscribeStatus()
        }
      })
    }
  },

  closeSubscribeTip() {
    this.setData({ showSubscribeTip: false })
    try {
      if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
        wx.setStorageSync('subscribe_tip_closed_time', Date.now())
      }
    } catch (_) {}
  },

  // 朵朵同款：取消追踪/继续追踪马住的帖子
  async onCancelTrack(e) {
    const postId = (e.currentTarget && e.currentTarget.dataset && (e.currentTarget.dataset.postId || e.currentTarget.dataset.id)) || ''
    if (!postId) return
    const schoolId = (e.currentTarget.dataset && e.currentTarget.dataset.schoolId) ||
      (app && app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
      (app && app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''

    const isCurrentlyUntracked = !!(this.data.untrackedPostMap && this.data.untrackedPostMap[postId])

    // A. 如果已处于取消追踪状态，点击则是“继续追踪”
    if (isCurrentlyUntracked) {
      try {
        wx.showLoading({ title: '处理中...', mask: true })
        if (schoolId) {
          await postService.toggleMazhu({ id: postId, schoolId })
        }
        const updatedMap = Object.assign({}, this.data.untrackedPostMap)
        delete updatedMap[postId]
        this.setData({ untrackedPostMap: updatedMap })
        wx.hideLoading()
        wx.showToast({ title: '已继续追踪', icon: 'success' })
      } catch (err) {
        wx.hideLoading()
        wx.showToast({ title: (err && err.message) || '追踪失败，请重试', icon: 'none' })
      }
      return
    }

    // B. 如果处于追踪状态，点击弹出确认框确认“取消追踪”
    wx.showModal({
      title: '取消追踪',
      content: '取消追踪后将不再接收该帖子的新回复动态，并将该动态移出列表，确认取消吗？',
      confirmText: '确定',
      confirmColor: '#3875f6',
      cancelText: '再想想',
      success: async (res) => {
        if (res.confirm) {
          try {
            wx.showLoading({ title: '处理中...', mask: true })
            if (schoolId) {
              await postService.toggleMazhu({ id: postId, schoolId })
            }
            // 1. 本地标记该帖子的所有互动消息为已读
            messageService.markPostMessagesLocallyRead(app.userInfo, postId)

            // 2. 标记本地内存状态
            const updatedMap = Object.assign({}, this.data.untrackedPostMap, { [postId]: true })

            // 3. 从全局可见消息源中移除对应消息
            const userMsgs = (app.userInfo && app.userInfo.message) || []
            userMsgs.forEach(m => {
              if (m && m.type === 'Mazhupinglun' && (m.postId === postId || m.ssid === postId)) {
                if (typeof app.removeVisibleMessage === 'function') {
                  app.removeVisibleMessage('message', m.id)
                }
              }
            })

            // 4. 云端同步清除追踪消息并标读（即使清缓存换手机也不会复原）
            callCloudFunction('login', { action: 'removeTrackMessages', postId }).catch(() => {})
            callCloudFunction('login', { action: 'markMessageRead', postId }).catch(() => {})

            this.setData({
              untrackedPostMap: updatedMap
            })
            this.updateMessageData()

            wx.hideLoading()
            wx.showToast({ title: '已取消追踪', icon: 'success' })
          } catch (err) {
            wx.hideLoading()
            wx.showToast({ title: (err && err.message) || '取消失败，请重试', icon: 'none' })
          }
        }
      }
    })
  }
})
