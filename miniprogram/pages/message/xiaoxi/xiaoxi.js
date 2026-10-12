const app = getApp()
const { callCloudFunction } = require('../../../utils/cloud-call')
const utils = require('../../../utils/util.js')
const messageService = require('../../../services/message-service')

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
    if (options && options.tab && ['interactive', 'order', 'system'].includes(options.tab)) {
      this.setData({ activeTab: options.tab })
    }
    this.loadMessages()
  },

  onShow() {
    this.loadMessages()
    app.ensureCurrentUser({ refresh: true }).then(() => this.loadMessages()).catch(err => console.error('刷新消息失败', err))
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab
    if (!tab || tab === this.data.activeTab) return
    const messages = (this.data.categorized && this.data.categorized[tab]) || []
    this.setData({
      activeTab: tab,
      message: messages
    })
  },

  loadMessages() {
    const visible = messageService.getVisibleUserMessages(app.userInfo || {}, app)
    const categorized = visible.categorized || messageService.categorizeMessages(visible.message || [])

    const sortByTime = list => (list || []).slice().sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
    const interactive = sortByTime(categorized.interactive)
    const order = sortByTime(categorized.order)
    const system = sortByTime(categorized.system)

    const counts = {
      interactive: interactive.length,
      order: order.length,
      system: system.length
    }

    const currentTab = this.data.activeTab || 'interactive'
    const activeList = currentTab === 'system' ? system : currentTab === 'order' ? order : interactive

    this.setData({
      categorized: { interactive, order, system },
      counts,
      message: activeList
    })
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
    console.log("hahhhhh", this.data.message)
    console.log(e.currentTarget.dataset.index)
    console.log(e.currentTarget.dataset.ssid)
    var id = e.currentTarget.dataset.id
    var that = this

    callCloudFunction('login', { action: 'removeMessage', messageType: 'message', id }).then((res) => {
        console.log("删消息（已读）", res)
        app.removeVisibleMessage('message', id)
        that.loadMessages()
      }).catch(err => console.error('删除消息失败', err))
  },



  alldelete(e) {

    var message = this.data.message
    if (message.length > 0) {

      callCloudFunction('login', { action: 'clearMessages', messageType: 'message' }).then((res) => {
          console.log("删消息（已读）", res)
          app.clearVisibleMessages('message')
          this.loadMessages()

          wx.showToast({
            title: 'ok',
            icon: 'none',
            duration: 800
          })
        }).catch(err => console.error('清空消息失败', err))



    } else {

      wx.showToast({
        title: '啥也没有了',
        icon: 'none',
        duration: 800
      })

    }
  },









  //查看评论的说说
  chakan(e) {
    var ssid = e.currentTarget.dataset.ssid
    var id = e.currentTarget.dataset.id
    var liuyan = e.currentTarget.dataset.liuyan
    var type = e.currentTarget.dataset.type
    var postType = e.currentTarget.dataset.postType || (type == 'zhoubiantype' ? 'zhoubian' : 'ss')

    // 1. 帖子封禁/恢复通知：精准携带 postId 跳转 plate3 并自动展示原因与申诉状态
    if (!e.currentTarget.dataset.isorder && postType === 'ss' &&
        ['jubao', 'jubaoplus', 'post_moderation'].includes(type)) {
      const targetPostId = e.currentTarget.dataset.postId || ssid
      wx.navigateTo({ url: `/pages/plate3/plate3?postId=${encodeURIComponent(targetPostId)}` })
      return
    }

    // 2. 账号处罚通知：跳转账号处罚与申诉页
    if (type === 'user_restriction') {
      wx.navigateTo({ url: '/pages/my/appeal/appeal' })
      return
    }

    // 3. 申诉结果通知：有 postId 则定位到已发布，否则跳转申诉中心
    if (type === 'appeal_result') {
      const targetPostId = e.currentTarget.dataset.postId || ssid
      if (targetPostId) {
        wx.navigateTo({ url: `/pages/plate3/plate3?postId=${encodeURIComponent(targetPostId)}` })
      } else {
        wx.navigateTo({ url: '/pages/my/appeal/appeal' })
      }
      return
    }

    // 4. 系统公告/活动通知：无目标页时提供完整文本可读弹窗兜底
    if (type === 'announcement') {
      const msgItem = (this.data.message || []).find(m => m.id === id) || {}
      wx.showModal({
        title: msgItem.name || '系统公告',
        content: msgItem.plnr || msgItem.content || '暂无详细内容',
        showCancel: false,
        confirmText: '知道了'
      })
      return
    }

    if (!e.currentTarget.dataset.schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
    var legacyCommentTypes = ['pinglun', 'huifu', 'zhoubiantype', 'Mazhupinglun']
    var commentId = e.currentTarget.dataset.commentId || (legacyCommentTypes.includes(type) ? id : '')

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
