const utils = require('../../../utils/util')
const adminService = require('../../../services/admin-service')



Page({

  /**
   * 页面的初始数据
   */
  data: {
    status: true,
    contextReady: false,
    permissions: {},
    restriction: {},
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad(options) {
    adminService.getContext().then(ctx => {
      if (!ctx || ctx.success === false) throw new Error('无管理权限')
      const p = ctx.permissions || {}
      const can = name => adminService.hasPermission(p, name)
      this.setData({ contextReady: true, permissions: p, postId: options.postId || '', canRestrictPost: can('restrictUser'), canRestrictComment: can('restrictUser'), canFreeze: Boolean(options.postId) && can('emergencyFreeze'), canGlobalBan: can('createGlobalBanRequest') })
      this.jiazai(options.id)
    }).catch(err => { wx.showToast({ title: err.message || '无权限访问', icon: 'none' }); setTimeout(() => wx.navigateBack({ delta: 1 }), 500) })
  },



  //加载对应说说id的内容
  // 加载对应说说id的内容
  jiazai(id) {
    adminService.getUserById(id).then((user) => {
      if (!user) throw new Error('用户不存在')
      var userdata = [user];

      // 判断权限
      var switch1Checked = userdata[0].ban === true
      var quanxian = switch1Checked

      this.setData({
        userdata,
        quanxian,
        switch1Checked,
        restriction: userdata[0].restriction || {}, postCount: Number(user.postCount || 0), commentCount: Number(user.commentCount || 0), violationCount: Number(user.violationCount || 0)
      });
      return adminService.listUserRestrictions(user.userId).then(list => this.setData({ userRestrictions: list, postRestriction: list.find(item => item.active && item.type === 'post'), commentRestriction: list.find(item => item.active && item.type === 'comment') }))
    }).catch(err => {
      console.error('获取用户信息失败', err)
      wx.showToast({ title: '获取用户信息失败', icon: 'none' })
    })
  },

  //灯  26  high1 low1
  switch1Change(e) {
    //拿到状态
    var switch1Checked = e.detail.value
    var userdata = this.data.userdata
    var user = userdata && userdata[0]
    if (!user) return

    wx.showModal({ title: switch1Checked ? '确认禁言？' : '确认解除禁言？', editable: true, placeholderText: '请输入操作理由', success: modal => {
      if (!modal.confirm || !String(modal.content || '').trim()) { this.setData({ switch1Checked: !switch1Checked }); return }
      const active = this.data.commentRestriction
      if (!switch1Checked && !active) return wx.showToast({ title: '当前没有禁言限制', icon: 'none' })
      const request = switch1Checked ? adminService.setUserRestriction(user.userId, { comment: true }, String(modal.content).trim()) : adminService.restoreRestriction(active._id, String(modal.content).trim())
      request.then(() => {
        this.setData({ switch1Checked, quanxian: switch1Checked })
      wx.showToast({ title: switch1Checked ? '已封' : '解封' })
      }).catch(err => {
      console.error(switch1Checked ? '封号失败' : '解封失败', err)
      this.setData({ switch1Checked: !switch1Checked, quanxian: !switch1Checked })
      wx.showToast({ title: '操作失败', icon: 'none' })
      })
    }})
  },

  restrictionAction(e) {
    const type = e.currentTarget.dataset.type
    const user = this.data.userdata && this.data.userdata[0]
    if (!user) return
    const title = type === 'freeze' ? '确认紧急冻结？' : type === 'post' ? '确认切换发帖限制？' : '提交全局封禁申请？'
    wx.showModal({ title, editable: true, placeholderText: '请输入理由（必填）', success: modal => {
      const reason = String(modal.content || '').trim()
      if (!modal.confirm || !reason) return wx.showToast({ title: '必须填写理由', icon: 'none' })
      if (type === 'freeze' && !this.data.postId) return wx.showToast({ title: '缺少证据帖子', icon: 'none' })
      const activePost = this.data.postRestriction
      const request = type === 'freeze' ? adminService.emergencyFreeze(user.userId, reason, this.data.postId) : type === 'post' ? (activePost ? adminService.restoreRestriction(activePost._id, reason) : adminService.setUserRestriction(user.userId, { post: true }, reason)) : adminService.submitGlobalBan(user.userId, reason, [this.data.postId].filter(Boolean))
      request.then(() => wx.showToast({ title: type === 'freeze' ? '已紧急冻结' : '申请已提交' })).catch(() => wx.showToast({ title: '操作失败', icon: 'none' }))
    }})
  },

  /////////////////////详情
  //点击跳到详情！！！！！！！！！！！！！！
  xiangqing(e) {
    var id = e.currentTarget.dataset.id

    var lzid = e.currentTarget.dataset.lzid
    var openid = e.currentTarget.dataset.openid
    var love = e.currentTarget.dataset.love
    var index = e.currentTarget.dataset.index
    var reping = e.currentTarget.dataset.reping

    var takeorderid = e.currentTarget.dataset.takeorderid
    var openlocationtitle = e.currentTarget.dataset.openlocationtitle



    console.log("index:", index)
    if (love) {
      love = 'true'
    } else {
      love = 'false'
    }
    const schoolId = e.currentTarget.dataset.schoolId
    if (!schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
    wx.navigateTo({
      url: utils.getPostTargetUrl({ postId: id, postType: 'ss', source: 'profile', schoolId })
    })
    this.setData({
      index: index
    })
  },

  copyUserInfo: function (e) {
    const userInfo = e.currentTarget.dataset.info;
    wx.setClipboardData({
      data: userInfo,
      success: function () {
        wx.showToast({
          title: '已复制到剪贴板',
          icon: 'success',
          duration: 2000
        });
      }
    });
  },



  /**
   * 生命周期函数--监听页面初次渲染完成
   */
  onReady() {

  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow() {

  },

  /**
   * 生命周期函数--监听页面隐藏
   */
  onHide() {

  },

  /**
   * 生命周期函数--监听页面卸载
   */
  onUnload() {

  },

  /**
   * 页面相关事件处理函数--监听用户下拉动作
   */
  onPullDownRefresh() {

  },

  /**
   * 页面上拉触底事件的处理函数
   */
  onReachBottom() {

  },

  /**
   * 用户点击右上角分享
   */
  onShareAppMessage() {

  }
})
