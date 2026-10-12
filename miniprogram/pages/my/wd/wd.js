// miniprogram/pages/wd/wd.js
const app = getApp()
const utils = require('../../../utils/util.js')
const { callCloudFunction } = require('../../../utils/cloud-call')
const userMethods = require('../../../utils/wd-user')
const userService = require('../../../services/user-service')
const adminService = require('../../../services/admin-service')
const messageService = require('../../../services/message-service')

Page({
  ...userMethods,
  /**
   * 页面的初始数据
   */
  data: {
    username: "游客",
    login: "未知",
    zhuanye: "",
    isgl: false, // 是否是管理员
    messagenumber: 0,
    systemmessagenumber: 0,
    dzmessagenumber: 0 // 点赞消息数量
  },

  resumePendingPost() {
    const target = app.consumePendingPostTarget()
    if (!target) return false
    if (!target.schoolId && target.postType !== 'zhoubian') { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return true }
    wx.navigateTo({ url: utils.getPostTargetUrl(target) })
    return true
  },

  goAppeal() { wx.navigateTo({ url: '../appeal/appeal' }) },

  goToRegistration(user) {
    // 仅明确标记为未完成注册的用户进入资料页；旧用户缺字段不强制补录。
    if (!user || user.registrationCompleted !== false) return false
    wx.navigateTo({ url: '/pages/my/set/set' })
    return true
  },

  /** 管理入口每次从服务端权限上下文刷新，撤职后不沿用旧缓存。 */
  getgl() {
    const userId = app.userInfo && app.userInfo.userId
    this.setData({ isgl: false })
    if (!userId) return Promise.resolve()
    return adminService.getContextCached().then(ctx => {
      if (app.userInfo && app.userInfo.userId === userId)
        this.setData({ isgl: Boolean(ctx && (ctx.role === 'super_admin' || ctx.role === 'school_admin' ||
          ctx.role === 'school_moderator' || ctx.role === 'hq_admin' ||
          ctx.role === 'big_host' || ctx.role === 'small_host' ||
          ctx.v2 && (ctx.v2.isHqAdmin || ctx.v2.schools && ctx.v2.schools.length))) })
    }).catch(() => { if (app.userInfo && app.userInfo.userId === userId) this.setData({ isgl: false }) })
  },

  /**
   * 仅使用 OpenID 登录，头像、昵称和手机号均为可选资料。
   */
  async getather() {
    var ss_xxid = app.ss_xxid ? app.ss_xxid : 'nothing'
    wx.showLoading({
      title: '登陆中',
    })

    try {
      const user = await app.ensureCurrentUser({ create: true, refresh: true })
      if (!user) throw new Error('login did not return user')
      this.applyUserState(user)
      this.bindUserWatcher()
      this.getgl()
      wx.hideLoading()
      wx.showToast({ title: '登录成功', icon: 'success' })

      if (this.goToRegistration(user)) return
      if (this.resumePendingPost()) return
      if (ss_xxid !== 'nothing') {
        if (!app.fxSchoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
        wx.navigateTo({ url: utils.getPostTargetUrl({ postId: ss_xxid, postType: 'ss', source: 'login', schoolId: app.fxSchoolId }) })
      }
    } catch (err) {
      console.error('登录或创建用户失败', err)
      wx.hideLoading()
      wx.showToast({ title: '登录失败，请稍后重试', icon: 'none' })
    }
  },



  /**
   * 未登录状态下的重试/自动登录
   */
  weidengluchongshi() {
    var ss_xxid = this.data.ss_xxid
    return app.ensureCurrentUser().then(user => {
      if (!user || !user.userinfo || user.userinfo.login !== true) {
        this.setData({ login: false })
        return
      }
      this.applyUserState(user)
      this.bindUserWatcher()
      this.getgl()
      this.checkred()
      this.logintime()
      if (this.goToRegistration(user)) return
      if (this.resumePendingPost()) return
      if (app.fenxiang == "ture" || app.fenxiang == "true") {
        app.fenxiang = "false"
        if (!app.fxSchoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
        wx.navigateTo({ url: utils.getPostTargetUrl({ postId: app.fxssid, postType: 'ss', source: 'login', schoolId: app.fxSchoolId }) })
      } else if (app.zhoubianfenxiang == "true" || app.zhoubianfenxiang == "ture") {
        app.zhoubianfenxiang = "false"
        wx.navigateTo({ url: utils.getPostTargetUrl({ postId: app.fxssid, postType: 'zhoubian', source: 'login' }) })
      } else if (ss_xxid) {
        if (!app.fxSchoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
        wx.navigateTo({ url: utils.getPostTargetUrl({ postId: ss_xxid, postType: 'ss', source: 'login', schoolId: app.fxSchoolId }) })
      }
    }).catch(err => {
      this.setData({ login: false })
      console.error('用户会话恢复失败', err)
    })
  },

  /**
   * 查看我的头像
   */
  chakantouxiang() {
    var url = app.userInfo.userinfo.userphoto
    wx.previewImage({
      urls: [url],
    })
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad: function () {
    var heishiweixin = app.heishiweixin
    this.setData({
      heishiweixin
    })

    this.onPullDownRefresh()
    this.weidengluchongshi()
  },

  /**
   * 生命周期函数--监听页面卸载
   */
  onUnload: function () {
    this.unbindUserWatcher()
  },

  /**
   * 生命周期函数--监听页面隐藏
   */
  onHide: function () {
    this.unbindUserWatcher()
  },

  /**
   * 点击 tab 时触发
   */
  onTabItemTap(item) {
    wx.vibrateShort();
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow: function () {
    this.applyUserState(app.userInfo)
    this.bindUserWatcher()
    this.checkred()
    this.getgl()
  },

  /**
   * 监听数据变化处理函数
   * @param {Array} e 消息数组
   */
  jiantingchuli(e) {
    if (!e || !Array.isArray(e)) {
      console.error('无效的消息数据');
      return;
    }

    this.checkred();
  },

  /**
   * 页面相关事件处理函数--监听用户下拉动作
   */
  onPullDownRefresh: function () {
    if (!app.userInfo._id) {
      wx.stopPullDownRefresh();
      return;
    }
    this.refreshCurrentUser(true).then(() => this.checkred()).catch(err => {
      console.error('刷新用户信息失败', err)
      wx.showToast({ title: '刷新失败', icon: 'none' })
    }).finally(() => wx.stopPullDownRefresh())
  },

  /**
   * 刷新消息红点
   * 用于更新非tabar页面未设置的红点，以及更新页面内的数字显示
   */
  checkred() {
    var message = app.message || (app.userInfo && app.userInfo.message) || [];
    var dzmessage = app.userInfo && app.userInfo.dzmessage || []; // 获取点赞消息

    var visible = messageService.getVisibleUserMessages(app.userInfo || {}, app);
    var categorized = visible.categorized || messageService.categorizeMessages(visible.message || []);

    var interactiveWeidu = (categorized.interactive || []).length + (categorized.order || []).length;
    var systemWeidu = (categorized.system || []).length;
    var dzweidu = (visible.dzmessage || []).length;
    var totalWeidu = (visible.message || []).length + dzweidu; // 总未读数量

    if (app.userInfo && app.userInfo.userinfo) {
      var LCU = app.userInfo.userinfo.LCU == true;
      this.setData({
        userphoto: app.userInfo.userinfo.userphoto,
        username: app.userInfo.userinfo.username,
        anonymous: app.userInfo.userinfo.anonymous,
        isVIP: app.userInfo.userinfo.isVIP,
        login: app.userInfo.userinfo.login,
        wenzhang: app.userInfo.wenzhang,
        zhuanye: app.zhuanye,
        gender: app.userInfo.userinfo.gender,
        LCU: LCU
      })
    }

    // 更新页面数据
    this.setData({
      messagenumber: interactiveWeidu > 0 ? interactiveWeidu.toString() : 0,
      systemmessagenumber: systemWeidu > 0 ? systemWeidu.toString() : 0,
      dzmessagenumber: dzweidu > 0 ? dzweidu.toString() : 0
    })

    if (totalWeidu != 0) {
      // 有未读消息，设置底部导航栏红点
      wx.setTabBarBadge({
        index: app.myTabIndex,
        text: totalWeidu.toString()
      })
      app.hongdian = true
    } else {
      // 没有未读消息时，强制移除红点
      try {
        wx.removeTabBarBadge({ index: app.myTabIndex })
        app.hongdian = false
      } catch (e) {
        app.hongdian = false
      }
    }
  },

  /**
   * 上传此次登陆的时间
   */
  logintime() {
    var now = new Date().getTime()
    if (app.userInfo._id) {
      return callCloudFunction('login', { action: 'setLoginTime', logintime: now })
    }
  },

})
