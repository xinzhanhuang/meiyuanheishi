//app.js
const app = getApp()
const { getCloudEnvId } = require('./config/cloud-env')
const { DEFAULT_SCHOOL_ID } = require('./config/schools')
const { callCloudFunction } = require('./utils/cloud-call')
const schoolContext = require('./services/school-context-service')
const messageService = require('./services/message-service')
const referralService = require('./services/referral-service')
App({
  onLaunch: function (options) {
    referralService.capture(options)
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力')
    } else {
      wx.cloud.init({
        env: getCloudEnvId(),
        traceUser: true,
      })
    }
    this.kbs = {
      cookies: "",
      money: "0.00"
    }
    this.system1 = ""
    this.hongdian = false//标记当前tabar上是否有红点、文本
    this.messageTabIndex = 1
    this.myTabIndex = 2
    this.currentSchool = schoolContext.get(this)
    this.currentSchoolId = this.currentSchool ? this.currentSchool.id : ''
    this.homeSchoolId = ''
    this.mainSchoolId = ''
    this.schools = schoolContext.list(this)
    this.schoolConfigReady = false
    this.refreshSchoolConfig()
    this.shuaxin = false
    // 发布页与首页之间只传递轻量状态；草稿仍由 post-service 持久化。
    const cachedPublishState = wx.getStorageSync('publishState')
    const cachedPublishInterrupted = cachedPublishState && cachedPublishState.status === 'loading'
    this.publishState = cachedPublishInterrupted
      ? { status: 'failed', phase: 'failed', progress: 100, message: '发布中断，帖子已存草稿', updatedAt: Date.now() }
      : cachedPublishState && cachedPublishState.updatedAt &&
        Date.now() - cachedPublishState.updatedAt < 30 * 60 * 1000
        ? cachedPublishState
        : { status: 'idle', phase: '', progress: 0, message: '', updatedAt: 0 }
    if (cachedPublishInterrupted) wx.setStorageSync('publishState', this.publishState)
    this.publishStateListeners = new Set()
    this.fenxiang = "false"
    this.fxssid = ""
    this.pendingPostTarget = null
    this.userWatcherUnavailable = false
    this.userWatcherListeners = new Set()
    this.jianting = false


    this.message = []
    this.globalData = {}
    this.systeminfo = ""
    this.loveinfo = ""
    this.ssinfo = {
      lovenb: "",
      plnb: "",
      looknb: ""
    }

    this.userInfo = {
      userId: '',
      ban: false,
      msgnb: [0, 0],
      _id: "",
      wenzhang: [],
      message: [],
      pinglunguode: [],
      userinfo: {
        userphoto: "/images/message/touxiang1.png",
        username: "未登陆",
        anonymous: "",
        isVIP: false,
        login: "未知",
      },



    }

    // 消息来自服务端当前用户白名单，按用户身份缓存。
    this._messageSource = { message: [], dzmessage: [] }
    schoolContext.subscribe(this, () => this.refreshVisibleMessages())
    this.ensureCurrentUser({ create: true }).catch(err => console.warn('静默建立用户身份失败', err))


    //   {
    //     "pagePath": "pages/tools/tools",
    //     "text": "周边点评",
    //     "iconPath": "images/tabBar/tools0.png",
    //     "selectedIconPath": "images/tabBar/tools1.png"
    // },


  },
  onShow() {
    this.ensureCurrentUser({ create: true, refresh: true }).catch(err => console.warn('刷新当前用户失败', err))
    this.checkUpdate()
    this.updateOnlineState(true)
  },

  //不在小程序中就下线
  onHide() {
    this.stopUserWatcher()
    this.updateOnlineState(false)
  },

  onReady() {
  },

  onUnload() {
    this.stopUserWatcher()
  },

  updateOnlineState(online) {
    return callCloudFunction('login', { action: 'setOnline', online }).catch((err) => {
      console.warn('更新在线状态失败', err)
    })
  },

  refreshMessageBadge() {
    var sourceUser = this.userInfo || this._messageSource || {}
    var visible = messageService.getVisibleUserMessages(sourceUser, this)
    var categorized = visible.categorized || messageService.categorizeMessages(visible.message || [], visible.dzmessage || [])
    var total = typeof categorized.totalUnread === 'number'
      ? categorized.totalUnread
      : ((categorized.unreadCounts && (categorized.unreadCounts.interactive + categorized.unreadCounts.order + categorized.unreadCounts.system)) || 0)
    var targetIndex = this.messageTabIndex !== undefined ? this.messageTabIndex : 1
    if (total > 0) {
      wx.setTabBarBadge({
        index: targetIndex,
        text: total > 99 ? '99+' : total.toString(),
        fail: (err) => console.warn('setTabBarBadge failed:', err)
      })
    } else {
      try {
        wx.removeTabBarBadge({ index: targetIndex })
      } catch (e) {}
    }
    try {
      wx.removeTabBarBadge({ index: this.myTabIndex || 2 })
    } catch (e) {}
    this.hongdian = total > 0
    wx.setStorageSync('badgeCount', total)
    return total
  },

  refreshVisibleMessages(notify = true) {
    const visible = messageService.getVisibleUserMessages(this._messageSource, this)
    this.message = visible.message
    if (this.userInfo && typeof this.userInfo === 'object') {
      this.userInfo.message = visible.message
      this.userInfo.dzmessage = visible.dzmessage
    }
    this.refreshMessageBadge()
    if (notify && this.userInfo && this.userInfo._id) {
      this.userWatcherListeners.forEach(listener => listener(this.userInfo))
    }
    return visible
  },

  removeVisibleMessage(messageType, id) {
    const field = messageType === 'dzmessage' ? 'dzmessage' : 'message'
    this._messageSource[field] = messageService.removeMessage(this._messageSource[field], id, this)
    return this.refreshVisibleMessages(false)
  },

  clearVisibleMessages(messageType) {
    const field = messageType === 'dzmessage' ? 'dzmessage' : 'message'
    this._messageSource[field] = messageService.clearMessages(this._messageSource[field], this)
    return this.refreshVisibleMessages(false)
  },

  getCurrentSchoolId() {
    const school = schoolContext.get(this)
    return school ? school.id : ''
  },

  getSchools() {
    return schoolContext.list(this)
  },

  refreshSchoolConfig() {
    if (this.schoolConfigPromise) return this.schoolConfigPromise
    this.schoolConfigPromise = schoolContext.refresh(this).finally(() => { this.schoolConfigPromise = null })
    return this.schoolConfigPromise
  },

  setCurrentSchoolId(schoolId, options) {
    return schoolContext.set(this, schoolId, options)
  },

  getMainSchool() {
    const userService = require('./services/user-service')
    return userService.getMainSchool().then(schoolId => {
      this.homeSchoolId = schoolId || ''
      this.mainSchoolId = this.homeSchoolId
      if (this.userInfo && this.userInfo._id) this.userInfo.homeSchoolId = this.homeSchoolId
      return this.mainSchoolId
    })
  },

  setMainSchool(schoolId) {
    const userService = require('./services/user-service')
    return userService.setMainSchool(schoolId).then(nextSchoolId => {
      this.homeSchoolId = nextSchoolId || ''
      this.mainSchoolId = this.homeSchoolId
      if (this.userInfo && this.userInfo._id) this.userInfo.homeSchoolId = this.homeSchoolId
      return this.mainSchoolId
    })
  },

  // ID aliases keep the service usable by the future selector without coupling it to UI.
  getMainSchoolId() {
    return this.homeSchoolId || ''
  },

  setMainSchoolId(schoolId) {
    return this.setMainSchool(schoolId)
  },

  getPublishState() {
    return this.publishState || { status: 'idle', phase: '', progress: 0, message: '', updatedAt: 0 }
  },

  setPublishState(nextState) {
    const current = this.getPublishState()
    this.publishState = Object.assign({}, current, nextState, { updatedAt: Date.now() })
    wx.setStorageSync('publishState', this.publishState)
    this.publishStateListeners.forEach(listener => listener(this.publishState))
    return this.publishState
  },

  clearPublishState() {
    this.publishState = { status: 'idle', phase: '', progress: 0, message: '', updatedAt: 0 }
    wx.removeStorageSync('publishState')
    this.publishStateListeners.forEach(listener => listener(this.publishState))
  },

  subscribePublishState(listener) {
    if (typeof listener !== 'function') return () => {}
    this.publishStateListeners.add(listener)
    listener(this.getPublishState())
    return () => this.publishStateListeners.delete(listener)
  },

  subscribeSchoolContext(listener) {
    return schoolContext.subscribe(this, listener)
  },

  applyCurrentUser(user) {
    if (!user) return null
    const previousUserId = this.userInfo && this.userInfo.userId
    const identityService = require('./services/identity-service')
    if (previousUserId && (previousUserId !== user.userId ||
        this.userInfo.registrationCompleted !== user.registrationCompleted)) {
      require('./services/admin-service').clearContextCache()
      identityService.resetUserIdentities()
    }
    require('./services/user-service').bindCurrentUser(user._id)
    require('./services/config-service').bindCurrentUser(user._id)
    var defaults = this.userInfo || {}
    this.userInfo = Object.assign({}, defaults, user, {
      userinfo: Object.assign({ userphoto: '/images/message/touxiang1.png', username: '校园用户' }, user.userinfo || {})
    })
    delete this.userInfo._openid
    delete this.userInfo.phone
    this.homeSchoolId = user.homeSchoolId || user.schoolId || ''
    this.mainSchoolId = this.homeSchoolId
    this.userInfo.homeSchoolId = this.homeSchoolId
    const currentSource = this._messageSource || { message: [], dzmessage: [] }
    this._messageSource = {
      message: Object.prototype.hasOwnProperty.call(user, 'message') ? user.message : currentSource.message,
      dzmessage: Object.prototype.hasOwnProperty.call(user, 'dzmessage') ? user.dzmessage : currentSource.dzmessage
    }

    this.refreshVisibleMessages(false)
    if (this.userInfo.userId) {
      require('./services/admin-service').getContextCached().catch(() => {})
      identityService.preloadIdentities().catch(() => {})
    }
    return this.userInfo
  },

  clearCurrentUser() {
    this.stopUserWatcher()
    const identityService = require('./services/identity-service')
    identityService.resetUserIdentities()
    require('./services/admin-service').clearContextCache()
    this.userInfo = {
      userId: '',
      ban: false,
      msgnb: [0, 0],
      _id: '',
      wenzhang: [],
      message: [],
      pinglunguode: [],
      userinfo: {
        userphoto: '/images/message/touxiang1.png',
        username: '未登陆',
        anonymous: '',
        isVIP: false,
        login: '未知'
      }
    }
    this._messageSource = { message: [], dzmessage: [] }
    this.refreshVisibleMessages(false)
  },


  ensureCurrentUser(options = {}) {
    var userService = require('./services/user-service')
    if (this.userSessionPromise) return this.userSessionPromise
    var create = options.create === true
    var refresh = options.refresh === true
    if (!refresh && this.userInfo && this.userInfo._id && this.userInfo.userId && this.userInfo.userinfo && this.userInfo.userinfo.login === true) {
      this.startUserWatcher()
      return Promise.resolve(this.userInfo)
    }
    var request
    if (create) request = userService.ensureUser()
    else request = userService.getCurrentUser()
    this.userSessionPromise = request.then(user => {
      if (!user) return null
      this.applyCurrentUser(user)
      this.startUserWatcher()
      return this.userInfo
    }).finally(() => { this.userSessionPromise = null })
    return this.userSessionPromise
  },

  setPendingPostTarget(target) {
    if (!target || !target.postId) return
    this.pendingPostTarget = Object.assign({}, target, {
      schoolId: target.schoolId || (target.postType === 'zhoubian' ? this.getCurrentSchoolId() : ''),
      expiresAt: Date.now() + 30 * 60 * 1000
    })
    wx.setStorageSync('pendingPostTarget', this.pendingPostTarget)
  },

  consumePendingPostTarget() {
    const target = this.pendingPostTarget || wx.getStorageSync('pendingPostTarget')
    this.pendingPostTarget = null
    wx.removeStorageSync('pendingPostTarget')
    return target && target.postId && target.expiresAt > Date.now() ? target : null
  },

  subscribeUserWatcher(listener) {
    if (typeof listener !== 'function') return () => {}
    this.userWatcherListeners.add(listener)
    if (this.userInfo && this.userInfo._id) listener(this.userInfo)
    return () => this.userWatcherListeners.delete(listener)
  },

  startUserWatcher() {
    var userId = this.userInfo && this.userInfo.userId
    if (!userId || (this.userWatcher && this.userWatcherId === userId) || (this.userWatcherRetryTimer && this.userWatcherId === userId)) return
    this.stopUserWatcher()
    this.userWatcherId = userId
    this.jianting = true
    this.userWatcherUnavailable = false
    var that = this
    this.userWatcher = messageService.subscribeCurrentUser(
      userId,
      user => {
        that.applyCurrentUser(user)
        that.userWatcherUnavailable = false
        that.userWatcherListeners.forEach(listener => listener(that.userInfo))
      },
      err => {
        console.error('用户消息监听出现问题！', err)
        that.userWatcherUnavailable = true
      }
    )
  },

  stopUserWatcher() {
    if (this.userWatcherRetryTimer) clearTimeout(this.userWatcherRetryTimer)
    this.userWatcherRetryTimer = null
    if (this.userWatcher) this.userWatcher.close()
    this.userWatcher = null
    this.userWatcherId = ''
    this.jianting = false
  },

  checkUpdate: function () {
    var n = wx.getUpdateManager();
    n.onCheckForUpdate(function (t) {
      console.log("检查更新：", t)
      t.hasUpdate && (n.onUpdateReady(function () {
        wx.showModal({
          title: "更新提示",
          content: "新版本已经准备好，请重启应用",
          showCancel: !1,
          confirmColor: "#00cc11",
          success: function (t) {
            t.confirm && n.applyUpdate();
          }
        });
      }), n.onUpdateFailed(function (n) {
        wx.showModal({
          title: "已经有新版本了嗷",
          content: "自动更新失败，请重启试试~"
        });
      }));
    });
  },


})
