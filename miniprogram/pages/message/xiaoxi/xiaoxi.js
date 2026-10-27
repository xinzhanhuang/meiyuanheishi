const app = getApp()
const { callCloudFunction } = require('../../../utils/cloud-call')
const utils = require('../../../utils/util.js')
const messageService = require('../../../services/message-service')
const postService = require('../../../services/post-service')

Page({

  data: {
    activeTab: 'interactive', // 'interactive' | 'order' | 'system'
    counts: { interactive: 0, order: 0, system: 0 },
    categorized: { interactive: [], order: [], system: [] },
    message: [],
    slideButtons: [{
      text: '删除',
      type: 'warn',
      extClass: 'delete-btn'
    }],
    item: "",
    startX: 0, // 开始X坐标
    startY: 0, // 开始Y坐标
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
    this.loadMessages()
    app.ensureCurrentUser({ refresh: true }).then(() => this.loadMessages()).catch(err => console.error('刷新消息失败', err))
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

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab
    if (!tab || tab === this.data.activeTab) return
    const messages = (this.data.categorized && this.data.categorized[tab]) || []
    this.setData({
      activeTab: tab,
      message: messages
    })
    this.updateTitle(tab)
  },

  loadMessages() {
    const visible = messageService.getVisibleUserMessages(app.userInfo || {}, app)
    const categorized = visible.categorized || messageService.categorizeMessages(visible.message || [], visible.dzmessage || [])

    const userArticles = (app && app.userInfo && Array.isArray(app.userInfo.wenzhang)) ? app.userInfo.wenzhang : []
    const enrichViolationMessages = list => (list || []).map(item => {
      if (!item) return item
      if (['post_moderation', 'jubao', 'jubaoplus', 'reject'].includes(item.type)) {
        if (!item.ywnr && !item.nr && !item.zbtitle) {
          const pid = item.postId || item.ssid
          const matched = userArticles.find(a => a && (a.id === pid || a.postId === pid))
          if (matched) {
            const content = matched.nr || matched.ywnr || matched.zbtitle || matched.title || ''
            return Object.assign({}, item, { ywnr: content, nr: content })
          }
        }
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
      categorized: { order, like_fav, comment_reply, system, interactive },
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
    console.log('slide button tap', e.detail)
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

    callCloudFunction('login', { action: 'removeMessage', messageType, id }).then((res) => {
      console.log("删消息", res)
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

    const currentMsgItem = (this.data.message || []).find(m => m.id === id) || {}

    // 点击即触发单条已读
    if (id) {
      messageService.markMessageLocallyRead(app.userInfo, id)
      if (app.userInfo && (app.userInfo.message || app.userInfo.dzmessage)) {
        this.loadMessages()
        if (app.refreshMessageBadge) {
          app.refreshMessageBadge()
        }
      }
      callCloudFunction('login', { action: 'markMessageRead', id }).catch(() => {})
    }

    // 0. 帖子点赞或帖子收藏通知直接跳转对应帖子（评论被点赞 pldianzan 走底部带 commentId 的精准定位分支）
    if (type === 'dianzan' || type === 'shoucang') {
      const targetPostId = e.currentTarget.dataset.postId || ssid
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

    // 1. 帖子违规/封禁/处置通知：跳转至“帖子审核详情”新页面
    if (!e.currentTarget.dataset.isorder && postType === 'ss' &&
        ['jubao', 'jubaoplus', 'post_moderation', 'reject'].includes(type)) {
      const targetPostId = e.currentTarget.dataset.postId || ssid
      const reason = currentMsgItem.moderationReason || currentMsgItem.plnr || ''
      const action = currentMsgItem.moderationAction || type
      const schoolId = currentMsgItem.schoolId || e.currentTarget.dataset.schoolId || ''
      const time = currentMsgItem.time || ''
      const nr = currentMsgItem.ywnr || currentMsgItem.zbtitle || ''
      wx.navigateTo({
        url: `/pages/post/audit-detail/audit-detail?postId=${encodeURIComponent(targetPostId)}&reason=${encodeURIComponent(reason)}&action=${encodeURIComponent(action)}&schoolId=${encodeURIComponent(schoolId)}&time=${encodeURIComponent(time)}&nr=${encodeURIComponent(nr)}`
      })
      return
    }

    // 2. 账号处罚通知：弹窗直接呈现处罚原因与说明
    if (type === 'user_restriction') {
      const msgItem = currentMsgItem.id ? currentMsgItem : ((this.data.message || []).find(m => m.id === id) || {})
      wx.showModal({
        title: '账号状态提醒',
        content: msgItem.plnr || msgItem.content || '当前账号受到校园社区规范限制。如需咨询或申诉，请联系平台管理人员。',
        showCancel: false,
        confirmText: '我知道了'
      })
      return
    }

    // 3. 申诉结果通知：有 postId 则定位到帖子审核详情，无 postId 则弹窗提示
    if (type === 'appeal_result') {
      const targetPostId = e.currentTarget.dataset.postId || ssid
      if (targetPostId) {
        wx.navigateTo({ url: `/pages/post/audit-detail/audit-detail?postId=${encodeURIComponent(targetPostId)}` })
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

    this.setData({
      id: id
    })

    // EXCEPTION: Rejection notifications should be removed upon handling (editing)
    if (type === 'reject') {
      var that = this;
      var target = utils.getPostTarget({
        postId: e.currentTarget.dataset.postId || ssid,
        postType,
        source: 'message',
        schoolId: e.currentTarget.dataset.schoolId
      }, postType)
      callCloudFunction('login', { action: 'removeMessage', messageType: 'message', id }).then((res) => {
          app.removeVisibleMessage('message', id)
          that.loadMessages()
        }).catch(err => console.error('删除拒绝通知失败', err))

      wx.navigateTo({
        url: "../../post-zhoubian/post-zhoubian?id=" + encodeURIComponent(target.postId) + "&isEdit=true&schoolId=" + encodeURIComponent(target.schoolId)
      })
    } else {
      wx.navigateTo({
        url: utils.getPostTargetUrl(utils.getPostTarget({
          postId: e.currentTarget.dataset.postId || ssid,
          postType, commentId, replyId: e.currentTarget.dataset.replyId,
          source: 'message', liuyan,
          schoolId: e.currentTarget.dataset.schoolId
        }, postType))
      })
    }
  },

})
