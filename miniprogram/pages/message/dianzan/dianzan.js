const app = getApp()
const utils = require('../../../utils/util.js')
const { callCloudFunction } = require('../../../utils/cloud-call')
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
        app.ensureCurrentUser({ refresh: true }).then(() => this.loadMessages()).catch(err => console.error('刷新点赞消息失败', err))
    },

    loadMessages() {
        const visible = messageService.getVisibleUserMessages(app.userInfo || {}, app)
        const message = visible.dzmessage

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

        callCloudFunction('login', { action: 'removeMessage', messageType: 'dzmessage', id }).then((res) => {
                console.log("删消息（已读）", res)
                app.removeVisibleMessage('dzmessage', id)
                this.loadMessages()

            }).catch(err => console.error('删除点赞消息失败', err))
    },



    alldelete(e) {

        var message = this.data.message
        if (message.length > 0) {

            callCloudFunction('login', { action: 'clearMessages', messageType: 'dzmessage' }).then((res) => {
                    console.log("删消息（已读）", res)
                    app.clearVisibleMessages('dzmessage')
                    this.loadMessages()

                    wx.showToast({
                        title: 'ok',
                        icon: 'none',
                        duration: 800
                    })
                }).catch(err => console.error('清空点赞消息失败', err))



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
        var subtype = e.currentTarget.dataset.subtype
        var postType = e.currentTarget.dataset.postType || (subtype == 'tianmeizhoubian' ? 'zhoubian' : 'ss')
        if (!e.currentTarget.dataset.schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }

        console.log("id:", id, type)
        //console.log(ssid)
        this.setData({
            id: id
        })

        // Auto-delete removed per request.

        wx.navigateTo({
            url: utils.getPostTargetUrl(utils.getPostTarget({
                postId: e.currentTarget.dataset.postId || ssid,
                postType, commentId: e.currentTarget.dataset.commentId,
                replyId: e.currentTarget.dataset.replyId,
                source: 'message', liuyan,
                schoolId: e.currentTarget.dataset.schoolId
            }, postType))
        })
    },

})
