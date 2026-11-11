const app = getApp()
const { callCloudFunction } = require('../../../utils/cloud-call')
const utils = require('../../../utils/util.js')
const messageService = require('../../../services/message-service')
const postService = require('../../../services/post-service')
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

Page({

  data: {
    activeTab: 'interactive', // 'interactive' | 'order' | 'system'
    counts: { interactive: 0, order: 0, system: 0 },
    message: [],
    slideButtons: [{
      text: '删除',
      type: 'warn',
      extClass: 'delete-btn'
    }],
    untrackedPostMap: {}
  },

  async onLoad(options) {
    const validTabs = ['order', 'like_fav', 'comment_reply', 'system', 'interactive']
    if (options && options.tab && validTabs.includes(options.tab)) {
      this.setData({ activeTab: options.tab })
    }
    this.updateTitle(this.data.activeTab)
    this.loadMessages()
  },

  onShow() {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    this.loadMessages()
    app.ensureCurrentUser({ refresh: true }).then(() => this.loadMessages()).catch(err => console.error('刷新消息失败', err))
  },

  async onPullDownRefresh() {
    try {
      if (app.ensureCurrentUser) {
        await app.ensureCurrentUser({ refresh: true })
      }
      this.loadMessages()
    } catch (err) {
      console.warn('下拉刷新消息失败', err)
    } finally {
      wx.stopPullDownRefresh()
    }
  },

  updateTitle(tab) {
    const titles = {
      order: '派单通知',
      like_fav: '赞和收藏',
      comment_reply: '评论与回复',
      system: '系统通知',
      interactive: '互动消息'
    }
    const title = titles[tab] || '消息详情'
    if (typeof wx.setNavigationBarTitle === 'function') {
      try {
        const p = wx.setNavigationBarTitle({ title })
        if (p && typeof p.catch === 'function') p.catch(() => {})
      } catch (e) {}
    }
  },

  loadMessages() {
    const visible = messageService.getVisibleUserMessages(app.userInfo || {}, app)
    const categorized = visible.categorized || messageService.categorizeMessages(visible.message || [], visible.dzmessage || [])

    const userArticles = (app && app.userInfo && Array.isArray(app.userInfo.wenzhang)) ? app.userInfo.wenzhang : []
    const enrichViolationMessages = list => (list || []).map(item => {
      if (!item) return item

      // 1. 账号处罚/解限/申诉结果通知：彻底拆解“处理原因”、“处罚说明”与“管控范围”，防止内容重复
      if (item.type === 'user_restriction') {
        const isApprove = item.subType === 'appeal_approved' || item.appealDecision === 'approved' || item.subType === 'unban'
        let rawReason = item.moderationReason || item.reason || (typeof item.plnr === 'string' ? item.plnr.replace(/^账号受到限制：|^账号已被紧急冻结[^：:]*[：:]|^您的账号申诉未通过[：:]|^您的账号限制已解除[：:]/, '') : '') || (isApprove ? '管理员已恢复正常权限' : '违反校园社区规范')

        const isEmergencyFreeze = item.restrictionType === 'emergency_freeze' ||
          (typeof item.plnr === 'string' && item.plnr.includes('紧急冻结')) ||
          (typeof item.reason === 'string' && item.reason.includes('紧急冻结'))

        let penaltyDuration = item.durationText || ''
        // 若无显式 durationText，尝试从 expiresAt 计算或从 plnr / reason 中提取
        if (!penaltyDuration && !isApprove) {
          if (item.expiresAt) {
            if (item.expiresAt > 4000000000000 || item.expiresAt - (item.startsAt || item.time || 0) > 3650 * 24 * 3600 * 1000) {
              penaltyDuration = '永久封禁'
            } else {
              const start = item.startsAt || item.time || (item.createdAt ? new Date(item.createdAt).getTime() : 0)
              const diff = Math.max(0, item.expiresAt - (start || Date.now()))
              const hours = Math.max(1, Math.round(diff / (3600 * 1000)))
              if (isEmergencyFreeze && hours <= 48) {
                penaltyDuration = `紧急冻结${hours}小时`
              } else {
                const days = Math.round(diff / (24 * 60 * 60 * 1000))
                if (days >= 1) {
                  penaltyDuration = `封禁${days}天`
                } else {
                  penaltyDuration = `封禁${hours}小时`
                }
              }
            }
          } else {
            const match = (rawReason + ' ' + (item.plnr || '')).match(/(?:维持)?(?:紧急冻结|封禁|冻结)(?:[\(（])?(\d+天|\d+小时|永久)(?:[\)）])?/)
            if (match) {
              penaltyDuration = match[0].replace(/[\(（\)）]/g, '')
            } else {
              penaltyDuration = isEmergencyFreeze ? '紧急冻结24小时' : '封禁管控中'
            }
          }
        }

        // 清理 rawReason 中的括号后缀与重复前缀，保持原因纯净
        if (rawReason && typeof rawReason === 'string') {
          rawReason = cleanViolationReason(rawReason.replace(/[\(（](?:维持)?(?:封禁|冻结).*?[\)）]/g, '').trim())
        }

        let scopeText = item.scopeDesc || ''
        if (!scopeText) {
          if (isApprove) {
            scopeText = '全部发帖与互动功能已恢复正常'
          } else {
            scopeText = item.scopeSchoolId === '*' ? '全平台互动与发布功能受限中' : '校园社区互动与发帖功能受限中'
          }
        }
        return Object.assign({}, item, {
          displayReason: rawReason.trim() || '违反校园社区规范',
          displayScope: scopeText,
          displayDuration: isApprove ? '' : penaltyDuration
        })
      }

      // 2. 帖子违规/恢复/申诉通知：彻底拆解“处理原因/恢复说明”与“笔记正文内容”，防止两者内容重复
      if (['post_moderation', 'jubao', 'jubaoplus', 'reject'].includes(item.type)) {
        let postContent = item.postText || item.ywnr || item.nr || item.zbtitle || ''
        if (!postContent) {
          const pid = item.postId || item.ssid
          const matched = userArticles.find(a => a && (a.id === pid || a.postId === pid))
          if (matched) {
            postContent = matched.nr || matched.ywnr || matched.zbtitle || matched.title || ''
          }
        }
        const reasonText = (item.moderationReason || item.reason || (item.plnr && item.plnr !== postContent ? item.plnr : '') || (item.moderationAction === 'restored' || item.moderationAction === 'appeal_approved' ? '经复核内容符合规范，已恢复展示' : '含有敏感或违规内容')).trim()
        const noteText = postContent || ((item.imgs && item.imgs.length > 0) || (item.tp && item.tp.length > 0) ? '[配图分享]' : '原笔记内容详情')
        return Object.assign({}, item, {
          displayReason: reasonText,
          displayContent: noteText,
          ywnr: postContent || item.ywnr || '',
          nr: postContent || item.nr || ''
        })
      }
      return item
    })

    const sortByTime = list => enrichViolationMessages(list).sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
    const order = sortByTime(categorized.order)
    const like_fav = sortByTime(categorized.like_fav)
    const comment_reply = sortByTime(categorized.comment_reply)
    const system = sortByTime(categorized.system)
    const interactive = sortByTime(categorized.interactive)

    const counts = {
      order: (categorized.unreadCounts && typeof categorized.unreadCounts.order === 'number') ? categorized.unreadCounts.order : order.filter(m => !m.read).length,
      like_fav: (categorized.unreadCounts && typeof categorized.unreadCounts.like_fav === 'number') ? categorized.unreadCounts.like_fav : like_fav.filter(m => !m.read).length,
      comment_reply: (categorized.unreadCounts && typeof categorized.unreadCounts.comment_reply === 'number') ? categorized.unreadCounts.comment_reply : comment_reply.filter(m => !m.read).length,
      system: (categorized.unreadCounts && typeof categorized.unreadCounts.system === 'number') ? categorized.unreadCounts.system : system.filter(m => !m.read).length,
      interactive: (categorized.unreadCounts && typeof categorized.unreadCounts.interactive === 'number') ? categorized.unreadCounts.interactive : interactive.filter(m => !m.read).length
    }

    const currentTab = this.data.activeTab || 'order'
    let activeList = []
    if (currentTab === 'order') activeList = order
    else if (currentTab === 'like_fav') activeList = like_fav
    else if (currentTab === 'comment_reply') activeList = comment_reply
    else if (currentTab === 'system') activeList = system
    else activeList = interactive

    this.setData({
      counts,
      message: activeList
    })

    // 针对缺失正文的违规提示，异步尝试查询原帖内容回填
    if (currentTab === 'system' || currentTab === 'interactive') {
      const missingItems = activeList.filter(m => m && ['post_moderation', 'jubao', 'jubaoplus', 'reject'].includes(m.type) && !m.ywnr && !m.nr && !m.zbtitle)
      if (missingItems.length > 0 && postService && typeof postService.getPost === 'function') {
        const currentSchoolId = (app && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) || ''
        missingItems.forEach(m => {
          const pid = m.postId || m.ssid
          const sid = m.schoolId || currentSchoolId
          if (!pid || !sid) return
          postService.getPost('ss', pid, sid).then(p => {
            if (!p) return
            const detail = p.ss_xx || {}
            const content = detail.nr || p.title || ''
            if (content) {
              const updatedMsg = (this.data.message || []).map(row => {
                if (row && (row.postId === pid || row.ssid === pid)) {
                  return Object.assign({}, row, { ywnr: content, nr: content })
                }
                return row
              })
              this.setData({ message: updatedMsg })
            }
          }).catch(() => {})
        })
      }
    }
  },

  /* WeUI Slideview Button Tap */
  slideButtonTap(e) {
    // index 0 is the delete button
    if (e.detail.index === 0) {
      this.delete(e);
    }
  },

  delete(e) {
    var id = e.currentTarget.dataset.id
    var msgItem = (this.data.message || []).find(m => m.id === id)
    var isLike = msgItem && (msgItem.type === 'dianzan' || msgItem.type === 'pldianzan' || msgItem.type === 'shoucang' || msgItem.isLike)
    var messageType = isLike ? 'dzmessage' : 'message'
    var that = this

    callCloudFunction('login', { action: 'removeMessage', messageType, id }).then(() => {
      app.removeVisibleMessage(messageType, id)
      that.loadMessages()
    }).catch(err => console.error('删除消息失败', err))
  },

  async alldelete(e) {
    if (this._isMarkingRead) return
    var message = this.data.message
    if (!message || message.length === 0) {
      wx.showToast({
        title: '暂无消息',
        icon: 'none',
        duration: 800
      })
      return
    }

    const tab = this.data.activeTab || 'all'
    const unreadInTab = (this.data.counts && this.data.counts[tab]) || 0
    if (unreadInTab === 0) {
      wx.showToast({
        title: '当前分类无未读',
        icon: 'none',
        duration: 800
      })
      return
    }

    this._isMarkingRead = true
    messageService.markAllMessagesLocallyRead(app.userInfo, tab)
    this.loadMessages()
    if (app.refreshMessageBadge) {
      app.refreshMessageBadge()
    }

    try {
      const res = await callCloudFunction('login', { action: 'markMessageRead', tab })
      if (!res || !res.result || res.result.success === false) {
        throw new Error((res && res.result && res.result.errMsg) || '标读失败')
      }
      wx.showToast({
        title: '已全部标为已读',
        icon: 'none',
        duration: 800
      })
    } catch (err) {
      console.error('标读失败', err)
      if (app.ensureCurrentUser) {
        try {
          await app.ensureCurrentUser({ refresh: true })
          this.loadMessages()
          if (app.refreshMessageBadge) {
            app.refreshMessageBadge()
          }
        } catch (e) {}
      }
      wx.showToast({
        title: '已读状态同步失败，请重试',
        icon: 'none',
        duration: 1500
      })
    } finally {
      this._isMarkingRead = false
    }
  },

  //查看评论的说说
  chakan(e) {
    var ssid = e.currentTarget.dataset.ssid
    var id = e.currentTarget.dataset.id
    var liuyan = e.currentTarget.dataset.liuyan
    var type = e.currentTarget.dataset.type
    var postType = e.currentTarget.dataset.postType || (type == 'zhoubiantype' ? 'zhoubian' : 'ss')

    const currentMsgItem = (this.data.message || []).find(m => (id && m.id === id) || (ssid && (m.ssid === ssid || m.postId === ssid))) || {}
    const msgId = id || currentMsgItem.id
    const targetPostId = currentMsgItem.postId || currentMsgItem.ssid || e.currentTarget.dataset.postId || ssid

    // 点击即触发单条已读与关联帖子通知已读
    if (msgId || targetPostId) {
      if (msgId) messageService.markMessageLocallyRead(app.userInfo, msgId)
      if (targetPostId) messageService.markPostMessagesLocallyRead(app.userInfo, targetPostId)
      if (app.userInfo && (app.userInfo.message || app.userInfo.dzmessage)) {
        this.loadMessages()
        if (app.refreshMessageBadge) {
          app.refreshMessageBadge()
        }
      }
      callCloudFunction('login', { action: 'markMessageRead', id: msgId, postId: targetPostId }).catch(() => {})
    }

    // 0. 帖子点赞或帖子收藏通知直接跳转对应帖子（评论被点赞 pldianzan 走底部带 commentId 的精准定位分支）
    if (type === 'dianzan' || type === 'shoucang') {
      const schoolId = e.currentTarget.dataset.schoolId
      if (!schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
      wx.navigateTo({
        url: utils.getPostTargetUrl({
          postId: targetPostId,
          postType: e.currentTarget.dataset.postType || 'ss',
          source: 'message',
          schoolId
        })
      })
      return
    }

    // 1. 帖子/评论违规/下架/恢复通知：跳转至“审核详情”独立界面，并携带 noticeMode 快照以精准区分下架与恢复
    if ((!e.currentTarget.dataset.isorder && postType === 'ss' &&
        ['jubao', 'jubaoplus', 'post_moderation', 'reject'].includes(type)) || type === 'comment_moderation') {
      const isRestored = currentMsgItem.moderationAction === 'restored' || currentMsgItem.moderationAction === 'appeal_approved'
      const isAppealRejected = currentMsgItem.moderationAction === 'appeal_rejected'
      const noticeMode = isRestored ? 'restored' : isAppealRejected ? 'appeal_rejected' : 'violation'

      const reason = currentMsgItem.moderationReason || currentMsgItem.reason || currentMsgItem.plnr || (isRestored ? '经人工复核内容符合规范，已恢复展示' : '')
      const action = currentMsgItem.moderationAction || type
      const schoolId = currentMsgItem.schoolId || e.currentTarget.dataset.schoolId || ''
      const time = currentMsgItem.time || ''
      const nr = type === 'comment_moderation' ? (currentMsgItem.plnr || currentMsgItem.content || '') : (currentMsgItem.ywnr || currentMsgItem.zbtitle || '')
      const targetType = type === 'comment_moderation' ? 'comment' : 'post'
      const commentId = currentMsgItem.commentId || e.currentTarget.dataset.commentId || ''
      const postTitle = currentMsgItem.postTitle || currentMsgItem.ywnr || ''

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

    // 2. 账号处罚/解限通知：直接跳转至专属【账号处罚与申诉详情】独立界面，并携带通知快照参数以精准对齐详情
    if (type === 'user_restriction') {
      const isUnban = currentMsgItem.subType === 'unban' || currentMsgItem.action === 'restoreRestriction'
      const isAppealRejected = currentMsgItem.subType === 'appeal_rejected' || currentMsgItem.appealDecision === 'rejected'
      const isAppealApproved = currentMsgItem.subType === 'appeal_approved' || currentMsgItem.appealDecision === 'approved'

      const noticeMode = isUnban ? 'unban' : isAppealRejected ? 'appeal_rejected' : isAppealApproved ? 'appeal_approved' : 'ban'
      const noticeReason = currentMsgItem.displayReason || currentMsgItem.reason || (isUnban ? '管理员已恢复正常权限' : '违反校园社区规范')
      const noticeScope = currentMsgItem.displayScope || currentMsgItem.scopeDesc || (isUnban ? '全部发帖与互动功能已恢复正常' : '校园社区互动与发帖功能受限中')
      const noticeDuration = currentMsgItem.displayDuration || currentMsgItem.durationText || ''
      const noticeTime = currentMsgItem.time || ''
      const restrictionId = currentMsgItem.restrictionId || ''

      const contextData = {
        noticeId: msgId,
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

    // 2.1 评论/回复审核未通过通知：点击直接跳转帖子并回填草稿重新编辑（完整保留一级评论与二级回复上下文）
    if (type === 'comment_audit_fail') {
      const msgItem = currentMsgItem.id ? currentMsgItem : ((this.data.message || []).find(m => m.id === id) || {})
      const targetPostId = msgItem.postId || msgItem.ssid || ssid || id
      const schoolId = msgItem.schoolId || e.currentTarget.dataset.schoolId || ''
      const draftText = msgItem.draftText || msgItem.content || ''
      let url = `/pages/plate2/plate2?id=${encodeURIComponent(targetPostId)}&postId=${encodeURIComponent(targetPostId)}&schoolId=${encodeURIComponent(schoolId)}&draftText=${encodeURIComponent(draftText)}&source=message`
      if (msgItem.isReply || msgItem.replyContext) {
        url += `&isReply=1`
        if (msgItem.replyTargetName) url += `&replyTargetName=${encodeURIComponent(msgItem.replyTargetName)}`
        if (msgItem.rootCommentId) url += `&rootCommentId=${encodeURIComponent(msgItem.rootCommentId)}`
        if (msgItem.replyToCommentId) url += `&replyToCommentId=${encodeURIComponent(msgItem.replyToCommentId)}`
        if (msgItem.replyContext) {
          try {
            const ctxStr = typeof msgItem.replyContext === 'string' ? msgItem.replyContext : JSON.stringify(msgItem.replyContext)
            url += `&replyContext=${encodeURIComponent(ctxStr)}`
          } catch (_) {}
          try {
            const app = getApp()
            if (app) app._pendingReplyDraftContext = msgItem.replyContext
          } catch (_) {}
        }
      }
      wx.navigateTo({ url })
      return
    }

    // 2.2 发帖/派单审核未通过或网络待重试通知：点击直接跳转回发布页并自动回填草稿重新编辑
    if (type === 'post_audit_fail' || type === 'post_network_retry') {
      const datasetItem = e.currentTarget.dataset.item || {}
      const msgItem = currentMsgItem.id ? currentMsgItem : ((this.data.message || []).find(m => m.id === id) || datasetItem)
      const isOrder = Boolean(msgItem.isorder || msgItem.postType === 'order' || e.currentTarget.dataset.isorder || datasetItem.isorder)
      wx.navigateTo({
        url: isOrder ? '/package-post/pages/post/post?neworder=true' : '/package-post/pages/post/post'
      })
      return
    }

    // 3. 申诉结果通知：精准携带复核快照并跳转帖子审核详情
    if (type === 'appeal_result') {
      const targetPostId = e.currentTarget.dataset.postId || ssid
      if (targetPostId) {
        const isApproved = currentMsgItem.status === 'approved' || currentMsgItem.moderationAction === 'appeal_approved'
        const noticeMode = isApproved ? 'restored' : 'appeal_rejected'
        const reason = currentMsgItem.moderationReason || currentMsgItem.plnr || currentMsgItem.content || (isApproved ? '经复核内容符合规范，已恢复展示' : '申诉未通过')
        const action = isApproved ? 'restored' : 'rejected'
        const schoolId = currentMsgItem.schoolId || e.currentTarget.dataset.schoolId || ''
        const time = currentMsgItem.time || ''
        const nr = currentMsgItem.ywnr || currentMsgItem.zbtitle || ''

        const contextData = {
          postId: targetPostId,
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
          url: `/package-post/pages/post/audit-detail/audit-detail?postId=${encodeURIComponent(targetPostId)}&noticeMode=${encodeURIComponent(noticeMode)}&reason=${encodeURIComponent(reason)}&action=${encodeURIComponent(action)}&schoolId=${encodeURIComponent(schoolId)}&time=${encodeURIComponent(time)}&nr=${encodeURIComponent(nr)}`
        })
      } else {
        const msgItem = currentMsgItem.id ? currentMsgItem : ((this.data.message || []).find(m => m.id === id) || {})
        wx.showModal({
          title: '申诉复核反馈',
          content: msgItem.plnr || msgItem.content || '您的申诉已有复核结果，请留意帖子状态。',
          showCancel: false,
          confirmText: '我知道了'
        })
      }
      return
    }

    // 4. 系统公告/活动通知：无目标页时提供完整文本可读弹窗兜底
    if (type === 'announcement' || type === 'host_assessment') {
      const msgItem = currentMsgItem.id ? currentMsgItem : ((this.data.message || []).find(m => m.id === id) || {})
      wx.showModal({
        title: msgItem.name || '系统公告',
        content: msgItem.plnr || msgItem.content || '暂无详细内容',
        showCancel: false,
        confirmText: '知道了'
      })
      return
    }

    if (!e.currentTarget.dataset.schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
    var legacyCommentTypes = ['pinglun', 'huifu', 'zhoubiantype', 'Mazhupinglun', 'pldianzan']
    var commentId = e.currentTarget.dataset.commentId || currentMsgItem.commentId || (legacyCommentTypes.includes(type) ? id : '')

    wx.navigateTo({
      url: utils.getPostTargetUrl(utils.getPostTarget({
        postId: e.currentTarget.dataset.postId || ssid,
        postType, commentId, replyId: e.currentTarget.dataset.replyId,
        source: 'message', liuyan,
        schoolId: e.currentTarget.dataset.schoolId
      }, postType))
    })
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

            // 3. 方案 B：直接将该项从消息列表中移走
            const currentList = this.data.message || []
            const updatedList = currentList.filter(item => {
              const pid = item.postId || item.ssid || item.id
              return pid !== postId
            })

            // 4. 从全局可见消息源中移除对应消息
            const userMsgs = (app.userInfo && app.userInfo.message) || []
            userMsgs.forEach(m => {
              if (m && m.type === 'Mazhupinglun' && (m.postId === postId || m.ssid === postId)) {
                if (typeof app.removeVisibleMessage === 'function') {
                  app.removeVisibleMessage('message', m.id)
                }
              }
            })

            // 5. 云端同步清除追踪消息并标读（即使清缓存换手机也不会复原）
            callCloudFunction('login', { action: 'removeTrackMessages', postId }).catch(() => {})
            callCloudFunction('login', { action: 'markMessageRead', postId }).catch(() => {})

            this.setData({
              untrackedPostMap: updatedMap,
              message: updatedList
            })
            this.loadMessages()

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
