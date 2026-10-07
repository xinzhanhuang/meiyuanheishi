const app = getApp()
const { callCloudFunction } = require('../../../utils/cloud-call')
const utils = require('../../../utils/util.js')
const messageService = require('../../../services/message-service')

Page({

  data: {

    slideButtons: [{
      text: '删除',
      type: 'warn',
      extClass: 'delete-btn'
    }],
    item: "",
    startX: 0, // 开始X坐标
    startY: 0, // 开始Y坐标
  },


  async onLoad() {

    this.loadMessages()
  },

  onShow() {
    this.loadMessages()
    app.ensureCurrentUser({ refresh: true }).then(() => this.loadMessages()).catch(err => console.error('刷新消息失败', err))
  },

  loadMessages() {
    const visible = messageService.getVisibleUserMessages(app.userInfo || {}, app)
    const message = visible.message

    // Sort messages by time (newest first)
    if (message.length > 0) {
      message.sort((a, b) => {
        return new Date(b.time).getTime() - new Date(a.time).getTime();
      });
    }

    this.setData({
      message,

    })
    console.log("😄", message)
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
    //要查看的说说的id
    console.log("e:", e)
    var ssid = e.currentTarget.dataset.ssid
    var id = e.currentTarget.dataset.id
    var liuyan = e.currentTarget.dataset.liuyan
    var type = e.currentTarget.dataset.type
    var postType = e.currentTarget.dataset.postType || (type == 'zhoubiantype' ? 'zhoubian' : 'ss')
    var legacyCommentTypes = ['pinglun', 'huifu', 'zhoubiantype', 'Mazhupinglun']
    var commentId = e.currentTarget.dataset.commentId || (legacyCommentTypes.includes(type) ? id : '')

    console.log("id:", id, type)
    //console.log(ssid)
    this.setData({
      id: id
    })

    // Auto-delete removed per user request. 
    // Messages persist until explicitly deleted.

    // EXCEPTION: Rejection notifications should be removed upon handling (editing)
    if (type === 'reject') {
      var that = this;
      var target = utils.getPostTarget({
        postId: e.currentTarget.dataset.postId || ssid,
        postType,
        source: 'message',
        schoolId: e.currentTarget.dataset.schoolId
      }, postType)
      // Delete this message from DB
      callCloudFunction('login', { action: 'removeMessage', messageType: 'message', id }).then((res) => {
          console.log("删消息（已读-拒绝通知）", res)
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
