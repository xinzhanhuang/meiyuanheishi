// miniprogram/pages/wd/wd.js
const app = getApp()
const utils = require('../../../utils/util.js')
const { callCloudFunction } = require('../../../utils/cloud-call')
const userMethods = require('../../../utils/wd-user')
const userService = require('../../../services/user-service')
const adminService = require('../../../services/admin-service')
const messageService = require('../../../services/message-service')
const schoolService = require('../../../services/school-service')
const themeService = require('../../../utils/theme')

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
    dzmessagenumber: 0, // 点赞消息数量
    postCount: 0,
    orderCount: 0,
    favCount: 0,
    postCountArr: [0],
    orderCountArr: [0],
    favCountArr: [0],
    allNum: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    schoolLabel: '',
    schoolLogo: '',
    communityQrCode: ''
  },

  resolveCurrentSchoolId() {
    return (app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
      (app.getMainSchoolId && app.getMainSchoolId()) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''
  },

  loadCommunityQrCode() {
    const seq = (this._qrLoadSeq || 0) + 1
    this._qrLoadSeq = seq
    const schoolId = this.resolveCurrentSchoolId()
    const catalog = typeof app.getSchools === 'function' ? (app.getSchools() || {}) : {}
    const localSchool = (schoolId && catalog[schoolId]) || app.currentSchool || null
    const rawUrl = (localSchool && localSchool.communityQrCode) || ''

    if (schoolId) {
      const cachedLocal = typeof schoolService.getCachedCommunityQrCode === 'function'
        ? schoolService.getCachedCommunityQrCode(schoolId, rawUrl)
        : ''
      const instantQr = cachedLocal || rawUrl || app.heishiweixin || ''
      if (instantQr && instantQr !== this.data.communityQrCode) {
        this.setData({ communityQrCode: instantQr })
      }
      if (typeof schoolService.preloadCommunityQrCode === 'function') {
        schoolService.preloadCommunityQrCode(schoolId, rawUrl).then(resolved => {
          if (seq !== this._qrLoadSeq) return
          const nextQr = resolved || rawUrl || app.heishiweixin || ''
          if (nextQr && nextQr !== this.data.communityQrCode) {
            this.setData({ communityQrCode: nextQr })
          }
        }).catch(() => {})
      }
      return
    }

    const fallbackQr = app.heishiweixin || ''
    if (fallbackQr && fallbackQr !== this.data.communityQrCode) {
      this.setData({ communityQrCode: fallbackQr })
    }
  },

  resolveSchoolLogo() {
    const homeSchoolId = (app.getMainSchoolId && app.getMainSchoolId()) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''
    const currentSchoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''
    const catalog = typeof app.getSchools === 'function' ? (app.getSchools() || {}) : {}
    const homeSchool = homeSchoolId ? catalog[homeSchoolId] : null
    const browseSchool = (currentSchoolId && catalog[currentSchoolId]) || app.currentSchool || null
    return (homeSchool && homeSchool.logo) || (browseSchool && browseSchool.logo) || ''
  },

  resumePendingPost() {
    const target = app.consumePendingPostTarget()
    if (!target) return false
    if (!target.schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return true }
    wx.navigateTo({ url: utils.getPostTargetUrl(target) })
    return true
  },

  goToRegistration(user) {
    // 仅明确标记为未完成注册的用户进入资料页；旧用户缺字段不强制补录。
    if (!user || user.registrationCompleted !== false) return false
    wx.navigateTo({ url: '/pages/my/set/set' })
    return true
  },

  /** 管理入口每次从服务端权限上下文刷新，撤职后不沿用旧缓存。 */
  getgl() {
    const userId = app.userInfo && app.userInfo.userId
    this.setData({ isgl: false, roleTitle: '', adminRole: '' })
    if (!userId) return Promise.resolve()
    return adminService.getContextCached().then(ctx => {
      // 诊断日志：定位「总部管理员入口不显示」时，看这里能直接确认服务端返回了什么
      console.info('[我的] 权限上下文', {
        userId,
        role: ctx && ctx.role,
        isHqAdmin: Boolean(ctx && ctx.v2 && ctx.v2.isHqAdmin),
        schools: ctx && ctx.v2 && Array.isArray(ctx.v2.schools) ? ctx.v2.schools.map(item => item && item.schoolId) : []
      })
      if (app.userInfo && app.userInfo.userId === userId) {
        const info = (adminService.parseRoleInfo ? adminService.parseRoleInfo(ctx) : null) || {}
        const hasValidRole = Boolean(ctx && ctx.v2 &&
          (ctx.v2.isHqAdmin || ctx.v2.schools && ctx.v2.schools.length))
        this.setData({
          isgl: Boolean(info.hasRole || hasValidRole),
          adminRole: info.role || (ctx && ctx.role) || '',
          roleTitle: info.roleTitle || (hasValidRole ? '管理员' : '')
        })
      }
    }).catch(error => {
      // 诊断日志：PERMISSION_DENIED 表示服务端没有识别到有效授权；其它错误多为部署/网络问题
      console.warn('[我的] 权限上下文获取失败', {
        userId,
        errCode: error && (error.errCode || error.code),
        errMsg: error && (error.errMsg || error.message),
        debug: error && error.result && error.result.debug
      })
      if (app.userInfo && app.userInfo.userId === userId) {
        this.setData({ isgl: false, roleTitle: '', adminRole: '' })
      }
    })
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
    if (!this.data.login || this.data.username === '未登陆') {
      this.getather()
      return
    }
    const userphoto = this.data.userphoto || (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.userphoto) || ''
    wx.showActionSheet({
      itemList: ['查看我的公开主页', '查看头像大图', '修改个人资料'],
      success: (res) => {
        if (res.tapIndex === 0) {
          this.toMyPublicHome()
        } else if (res.tapIndex === 1) {
          if (userphoto) {
            wx.previewImage({
              current: userphoto,
              urls: [userphoto]
            })
          }
        } else if (res.tapIndex === 2) {
          wx.navigateTo({ url: '../set/set' })
        }
      }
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
    this.loadCommunityQrCode()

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
   * 点击 tab 时触发震动反馈
   */
  onTabItemTap(item) {
    if (wx.vibrateShort) {
      wx.vibrateShort();
    }
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow: function () {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    this.applyUserState(app.userInfo)
    this.bindUserWatcher()
    this.checkred()
    this.getgl()
    this.loadUserAssets()
    this.loadCommunityQrCode()
  },

  /**
   * 格式化数字为每一位独立数组（用于老虎机数字滚轮翻滚动效）
   */
  formatNumberArr(val) {
    const n = Math.max(0, Number(val) || 0)
    return String(n).split('').map(d => parseInt(d, 10))
  },

  /**
   * 加载发帖、派单与收藏数据资产统计（朵朵同款：纯数据驱动 1:1 自然翻滚）
   */
  loadUserAssets() {
    userService.getUserAssetsCount().then(stats => {
      const homeSchoolId = (app.getMainSchoolId && app.getMainSchoolId()) ||
        (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''
      const catalog = typeof app.getSchools === 'function' ? app.getSchools() : {}
      const homeSchool = homeSchoolId && (catalog[homeSchoolId] || null)
      const browseSchool = app.currentSchool || null
      const schoolLabel = (homeSchool && (homeSchool.shortName || homeSchool.name)) ||
        (browseSchool && (browseSchool.shortName || browseSchool.name)) || ''
      const schoolLogo = this.resolveSchoolLogo()

      const postCount = stats.postCount || 0
      const orderCount = stats.orderCount || 0
      const favCount = stats.favCount || 0

      const targetPostArr = this.formatNumberArr(postCount)
      const targetOrderArr = this.formatNumberArr(orderCount)
      const targetFavArr = this.formatNumberArr(favCount)

      this.setData({
        postCount,
        orderCount,
        favCount,
        schoolLabel,
        schoolLogo,
        postCountArr: targetPostArr,
        orderCountArr: targetOrderArr,
        favCountArr: targetFavArr
      })
    }).catch(e => {})
  },

  toSchoolHome() {
    if (!app.getCurrentSchoolId || !app.getCurrentSchoolId()) {
      wx.showToast({ title: '请先选择学校', icon: 'none' })
      return
    }
    wx.navigateTo({ url: '/pages/school-home/school-home' })
  },

  toCampusAuth() {
    wx.navigateTo({ url: '/pages/my/campus-auth/campus-auth' })
  },

  /**
   * 查看本人公开主页
   */
  toMyPublicHome() {
    const u = app.userInfo || {}
    const userId = u.userId || u._id || u._openid
    if (!userId) {
      wx.showToast({ title: '请先登录', icon: 'none' })
      return
    }
    wx.navigateTo({
      url: `/pages/user-home/user-home?userId=${encodeURIComponent(userId)}`
    })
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

    var unreadCounts = categorized.unreadCounts || {};
    var interactiveWeidu = typeof unreadCounts.interactive === 'number'
      ? unreadCounts.interactive
      : (categorized.interactive || []).filter(m => !m.read).length;
    var orderWeidu = typeof unreadCounts.order === 'number'
      ? unreadCounts.order
      : (categorized.order || []).filter(m => !m.read).length;
    var systemWeidu = typeof unreadCounts.system === 'number'
      ? unreadCounts.system
      : (categorized.system || []).filter(m => !m.read).length;
    var dzweidu = (visible.dzmessage || []).filter(m => !m.read).length;
    var totalWeidu = interactiveWeidu + orderWeidu + systemWeidu; // 总未读数量

    if (app.userInfo && app.userInfo.userinfo) {
      var LCU = app.userInfo.userinfo.LCU == true;
      var mbti = (app.userInfo && app.userInfo.mbti) || app.userInfo.userinfo.mbti || ''
      var hometown = (app.userInfo && app.userInfo.hometown) || app.userInfo.userinfo.hometown || ''
      var mbtiBadgeStyle = utils.getMbtiBadgeStyle(mbti)
      this.setData({
        userphoto: app.userInfo.userinfo.userphoto,
        username: app.userInfo.userinfo.username,
        anonymous: app.userInfo.userinfo.anonymous,
        isVIP: app.userInfo.userinfo.isVIP,
        login: app.userInfo.userinfo.login,
        wenzhang: app.userInfo.wenzhang,
        zhuanye: app.zhuanye,
        gender: app.userInfo.userinfo.gender,
        mbti: mbti,
        hometown: hometown,
        mbtiBadgeStyle: mbtiBadgeStyle,
        LCU: LCU
      })
    }

    // 更新页面数据
    this.setData({
      schoolLogo: this.resolveSchoolLogo(),
      messagenumber: interactiveWeidu > 0 ? interactiveWeidu.toString() : 0,
      ordermessagenumber: orderWeidu > 0 ? orderWeidu.toString() : 0,
      systemmessagenumber: systemWeidu > 0 ? systemWeidu.toString() : 0,
      dzmessagenumber: dzweidu > 0 ? dzweidu.toString() : 0
    })

    var targetIndex = app.messageTabIndex !== undefined ? app.messageTabIndex : 1;
    if (totalWeidu != 0) {
      // 有未读消息，设置底部消息导航栏红点
      wx.setTabBarBadge({
        index: targetIndex,
        text: totalWeidu > 99 ? '99+' : totalWeidu.toString()
      })
      app.hongdian = true
    } else {
      // 没有未读消息时，强制移除红点
      try {
        wx.removeTabBarBadge({ index: targetIndex })
        app.hongdian = false
      } catch (e) {
        app.hongdian = false
      }
    }
    // 确保我的页面没有红点残留
    try {
      wx.removeTabBarBadge({ index: app.myTabIndex || 2 })
    } catch (e) {}
  },

  resolveShareSchool() {
    const homeSchoolId = (app.getMainSchoolId && app.getMainSchoolId()) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''
    const currentSchoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''
    const catalog = typeof app.getSchools === 'function' ? (app.getSchools() || {}) : {}
    const school = (homeSchoolId && catalog[homeSchoolId]) ||
      (currentSchoolId && catalog[currentSchoolId]) ||
      app.currentSchool || null
    const schoolId = (school && (school.id || school.schoolId)) || homeSchoolId || currentSchoolId || ''
    const schoolName = (school && (school.fullName || school.name || school.shortName)) || ''
    return { schoolId, schoolName }
  },

  /**
   * 邀请校友 / 右上角转发给朋友
   */
  onShareAppMessage() {
    const { schoolId, schoolName } = this.resolveShareSchool()
    const query = ['source=invite']
    if (schoolId) {
      query.push(`schoolId=${encodeURIComponent(schoolId)}`)
    }
    const userId = app.userInfo && app.userInfo.userId
    if (userId && /^usr_[0-9a-f]{32}$/.test(userId)) {
      query.push(`inviterUserId=${encodeURIComponent(userId)}`)
    }
    const title = schoolName
      ? `邀你加入${schoolName}校园墙，一起逛逛本校日常～`
      : '邀你加入校园社区，一起逛逛校园日常～'
    return {
      title,
      path: `/pages/index/index?${query.join('&')}`
    }
  },

  /**
   * 在线人数功能已下线，保留空方法兼容历史调用
   */
  logintime() {
    return Promise.resolve(null)
  },

})
