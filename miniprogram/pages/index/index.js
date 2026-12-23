const app = getApp()
const { callCloudFunction } = require('../../utils/cloud-call')
const utils = require('../../utils/util')
const homeService = require('../../services/home-service')
const slotService = require('../../services/slot-service')
const sessionMethods = require('../../utils/index-session')
const postService = require('../../services/post-service')
const homeMethods = require('../../utils/index-home')
const indexMoreMethods = require('../../utils/index-more')
const schoolSelectorFeature = require('../../config/school-selector-feature')
const themeService = require('../../utils/theme')
const userService = require('../../services/user-service')
const feedInteraction = require('../../utils/post-feed-interaction')
const feedInteractionMethods = feedInteraction.createFeedInteraction({ listKey: 'ss_xx' })

Page({
  ...feedInteractionMethods,
  ...sessionMethods,
  ...homeMethods,
  ...indexMoreMethods,
  /**
   * 页面的初始数据
   */
  data: {
    showList: true,
    showWordSplash: true,
    splashLoadingPaused: false,
    isPostsLoading: true,
    ss_xx: [],
    ss_xx1: [],
    homePinPost: null,
    _ss_xx: [],
    yincang: false,
    showSearchFab: true,
    shuaxin: "",
    search: "",
    zuixinorzuire: 0,
    movehight: 500,
    movehight2: 500,
    fabX: 500,
    fabReady: false,
    index: -1,
    yizhou: "",
    jiazaizhong: false,
    lastReadPostId: '',
    newPostCount: 0,

    // 页面显示相关
    navHeight: '',
    secondRowTop: 0,
    tabsHeight: 32,
    searchMarginTop: 0, // 搜索框上边距
    searchWidth: 0, // 搜索框宽度
    searchHeight: 0,// 搜索框高度
    homePinPosts: [],
    istrue: false,
    choosetitle: [], // 初始化热门分类数据
    bannerList2: false,
    schoolHomeBanners: [],
    showFeedBannerAd: false, // 临时关闭首页信息流之间的轮播广告区，后续改为 true 即可恢复
    currentSchoolName: '',
    publishBanner: {
      visible: false,
      status: 'idle',
      message: '',
      progress: 0,
      thumbnail: '/images/postnr.png'
    },

    // 帖子右上角更多操作面板与举报弹窗（对齐详情页）
    showMoreModal: false,
    showReportDialog: false,
    moreActivePost: null,
    moreActiveIndex: -1,
    moreIsOwner: false,
    moreIsAdmin: false,
    hostMenuAction: '',
    hostModerationRole: '',
    hostCanPin: false,
    hostPinMenuMode: 'loading',
    canRestrictAuthor: false,
    canFreezeAuthor: false,
    reportReasons: [
      '违反法律或校规',
      '低俗、色情或暴力',
      '侮辱谩骂或引战',
      '商业牟利或营销引流',
      '侵犯隐私或人肉搜索'
    ],
    checkedReportIndex: -1,
    selectedReportIndices: [],
    checkedReportMap: {},
    isSubmittingReport: false
  },

  syncPublishState(state) {
    state = state || (app.getPublishState ? app.getPublishState() : { status: 'idle' })
    const visible = ['loading', 'success', 'failed'].indexOf(state.status) !== -1

    // 清理上一轮退场或缓进定时器
    if (this._publishLeaveTimer) {
      clearTimeout(this._publishLeaveTimer)
      this._publishLeaveTimer = null
    }
    if (!visible) {
      if (this._publishTrickleTimer) {
        clearInterval(this._publishTrickleTimer)
        this._publishTrickleTimer = null
      }
      if (this.data.publishBanner && this.data.publishBanner.visible && !this.data.publishBanner.leaving) {
        this.setData({ 'publishBanner.leaving': true })
        this._publishLeaveTimer = setTimeout(() => {
          this.setData({
            publishBanner: {
              visible: false,
              leaving: false,
              status: 'idle',
              message: '',
              progress: 0,
              thumbnail: '/images/postnr.png'
            }
          })
        }, 240)
      } else {
        this.setData({
          publishBanner: {
            visible: false,
            leaving: false,
            status: 'idle',
            message: '',
            progress: 0,
            thumbnail: '/images/postnr.png'
          }
        })
      }
      return
    }

    const rawProgress = Math.max(0, Math.min(100, Number(state.progress) || 0))
    const prevBanner = this.data.publishBanner || {}
    // loading 阶段进度单调递增不回退，避免缓进动画与真实回调交叉抖动
    const nextProgress = state.status === 'loading'
      ? Math.max(rawProgress, prevBanner.status === 'loading' ? (Number(prevBanner.progress) || 0) : 0, 8)
      : (state.status === 'success' ? 100 : rawProgress)

    this.setData({
      publishBanner: {
        visible: true,
        leaving: false,
        status: state.status || 'idle',
        message: state.message || '',
        progress: nextProgress,
        thumbnail: state.thumbnail || '/images/postnr.png'
      }
    })

    // loading 阶段开启微步缓进（平滑逼近 92%），避免真实回调间隙进度条长时间停滞
    if (state.status === 'loading') {
      if (!this._publishTrickleTimer) {
        this._publishTrickleTimer = setInterval(() => {
          const curBanner = this.data.publishBanner || {}
          if (!curBanner.visible || curBanner.status !== 'loading') {
            clearInterval(this._publishTrickleTimer)
            this._publishTrickleTimer = null
            return
          }
          const curP = Number(curBanner.progress) || 0
          if (curP >= 92) return
          const step = Math.max(0.8, (92 - curP) * 0.08)
          const bumped = Math.min(92, Math.round((curP + step) * 10) / 10)
          this.setData({ 'publishBanner.progress': bumped })
        }, 240)
      }
    } else if (this._publishTrickleTimer) {
      clearInterval(this._publishTrickleTimer)
      this._publishTrickleTimer = null
    }

    if (state.status === 'success' && this._publishPageReady && state.updatedAt !== this._lastPublishHandledAt) {
      this._lastPublishHandledAt = state.updatedAt
      app.shuaxin = false
      this.shuaxin()
    }
    if (state.status === 'failed' && state.updatedAt !== this._lastPublishToastAt) {
      this._lastPublishToastAt = state.updatedAt
      wx.showToast({ title: '发布失败，帖子已存草稿', icon: 'none', duration: 2400 })
    }
    if (visible && state.status !== 'loading') {
      clearTimeout(this._publishBannerTimer)
      const updatedAt = state.updatedAt
      this._publishBannerTimer = setTimeout(() => {
        const current = app.getPublishState ? app.getPublishState() : { status: 'idle' }
        if (current.updatedAt === updatedAt) app.clearPublishState()
      }, state.status === 'failed' ? 4000 : 2600)
    }
  },

  /**
   * 展开搜索页面
   */
  zhankaisearch: function () {
    var e = JSON.stringify(this.data.choosetitle);
    var m = JSON.stringify(this.data.hotsearckeys);
    wx.navigateTo({
      url: "/pages/plate4/plate4?choosetitle=" + e + "&hotsearckeys=" + m
    })
  },

  openSchoolHome() {
    const schoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) || (app.currentSchool && (app.currentSchool.id || app.currentSchool.schoolId)) || (app.userInfo && app.userInfo.homeSchoolId)
    if (!schoolId) {
      wx.navigateTo({ url: '/pages/school-selector/school-selector' })
      return
    }
    wx.navigateTo({ url: `/pages/school-home/school-home?schoolId=${encodeURIComponent(schoolId)}` })
  },

  /**
   * 跳转到轮播图详情页（兼容外部小程序与内部 web-view H5 推文）
   * @param {Object} e 事件对象
   */
  toBannerDetail(e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const rawType = dataset.type
    const rawAppId = dataset.appid || dataset.appId || dataset.Appid || ''
    const rawTarget = dataset.targeturl || dataset.url || dataset.title || ''
    const target = String(rawTarget).trim()

    // 0 或 '0' 或 'miniprogram' 均判定为跳转外部小程序
    const isMiniProgram = rawType === 0 || rawType === '0' || rawType === 'miniprogram'

    if (isMiniProgram) {
      if (!rawAppId || rawAppId === '1') {
        console.warn('跳转小程序缺少有效 appId')
        return
      }
      wx.navigateToMiniProgram({
        appId: rawAppId,
        path: target,
        extraData: {
          envVersion: 'release',
          targetOptions: { halfScreen: false }
        },
        fail: (err) => {
          console.error('跳转小程序失败', err)
        }
      })
    } else {
      // 网页或公众号推文：使用 web-view 详情页打开
      if (!target || !target.startsWith('http')) {
        console.warn('跳转链接无效:', target)
        return
      }
      wx.navigateTo({
        url: '/pages/bannerDetail/bannerDetail?title=' + encodeURIComponent(target) + '&type=1'
      })
    }
  },

  /**
   * 初始化冷启动背单词首屏加载遮罩调度器
   * 规则：
   * 1. 至少保留 1.5 秒（1500ms），给用户充裕时间阅读单词
   * 2. 1.5 秒后：若首页已拿到内容（ss_xx.length > 0），立即平滑淡出；若尚未拿到内容，继续屏保等待
   * 3. 极端情况（如 5 秒后仍未拿到数据，或请求失败）：屏保不关闭，动图切换为静止帧（splashLoadingPaused: true）
   */
  _initWordSplashSchedule() {
    this._wordSplashMinTimePassed = false
    this.setData({ splashLoadingPaused: false })

    // 最小展示时长：严格 1.5 秒（1500ms）
    setTimeout(() => {
      this._wordSplashMinTimePassed = true
      this._tryDismissWordSplash()
    }, 1500)

    // 极端情况超时保护：5 秒后若仍无内容，动图转为静止帧，屏保不关闭
    if (this._wordSplashMaxTimer) clearTimeout(this._wordSplashMaxTimer)
    this._wordSplashMaxTimer = setTimeout(() => {
      if (this.data.showWordSplash && (!this.data.ss_xx || !this.data.ss_xx.length)) {
        this.setData({ splashLoadingPaused: true })
      }
    }, 5000)
  },

  /**
   * 尝试关闭背单词遮罩（需同时满足：最小展示时间 1.5 秒已到 且 首页已确切拿到帖子数据）
   */
  _tryDismissWordSplash() {
    if (!this.data.showWordSplash) return
    const hasContent = Boolean(this.data.ss_xx && this.data.ss_xx.length > 0)
    const feedSettled = Boolean(this._initialFeedSettled)
    if (this._wordSplashMinTimePassed && (hasContent || feedSettled)) {
      this.setData({
        showWordSplash: false,
        splashLoadingPaused: false
      })
      if (this._wordSplashMaxTimer) {
        clearTimeout(this._wordSplashMaxTimer)
        this._wordSplashMaxTimer = null
      }
    }
  },

  onWordSplashDismiss() {
    // 遮罩淡出卸载回调
  },

  /**
   * 用户轻触静止动图重试加载
   */
  onSplashRetry() {
    if (!this.data.showWordSplash) return
    this.setData({ splashLoadingPaused: false })
    if (typeof this.huoqushuju === 'function') {
      this.huoqushuju(true)
    }
  },

  /**
   * 解析当前用户已绑定的学校 ID（优先取主身份绑定学校）
   */
  resolveUserBoundSchoolId(user) {
    if (app && typeof app.resolveBoundSchoolId === 'function') {
      return app.resolveBoundSchoolId(user)
    }
    const u = user || (app && app.userInfo) || {}
    const info = u.userinfo || {}
    return u.homeSchoolId || u.schoolId || info.homeSchoolId || info.schoolId ||
      (app && typeof app.getMainSchoolId === 'function' ? app.getMainSchoolId() : '') ||
      (app && app.homeSchoolId) ||
      (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' ? wx.getStorageSync('userHomeSchoolId') : '') ||
      ''
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad: function (options) {
    this._initWordSplashSchedule()
    options = options || {}
    const isSharedEntry = !!(options && (options.fenxiang === 'true' || options.fenxiang === 'ture' || options.source === 'share'))
    const initialBoundSchoolId = this.resolveUserBoundSchoolId()
    if (initialBoundSchoolId && (!app.getCurrentSchoolId() || !app._hasSelectedBrowseSchoolInSession) && !isSharedEntry) {
      if (typeof app.setCurrentSchoolId === 'function') {
        app.setCurrentSchoolId(initialBoundSchoolId, { reason: 'index-launch-bound-school', clearCache: false })
      }
    }

    const refreshPromise = typeof app.refreshSchoolConfig === 'function'
      ? Promise.resolve(app.refreshSchoolConfig()).catch(() => null)
      : Promise.resolve(null)
    const userPromise = typeof app.ensureCurrentUser === 'function'
      ? Promise.resolve(app.ensureCurrentUser()).catch(err => {
          console.warn('首页用户会话恢复失败', err)
          return null
        })
      : Promise.resolve(null)

    Promise.all([refreshPromise, userPromise]).then(([, user]) => {
      let boundSchoolId = this.resolveUserBoundSchoolId(user)
      const catalog = (typeof app.getSchools === 'function' ? app.getSchools() : app.schools) || {}
      const selectableSchools = Object.values(catalog).filter(s => s && s.id && ['active', 'preparing', 'paused'].includes(s.status))
      const singleSchoolId = selectableSchools.length === 1 ? selectableSchools[0].id : ''
      if (boundSchoolId && app.schoolConfigReady === true && !catalog[boundSchoolId]) {
        boundSchoolId = ''
      }
      const rawCurrentId = (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '') || ''
      const cachedBrowseSchoolId = (rawCurrentId && (app.schoolConfigReady !== true || catalog[rawCurrentId]))
        ? rawCurrentId
        : ''
      const resolvedLandingSchoolId = boundSchoolId || cachedBrowseSchoolId || singleSchoolId
      if (resolvedLandingSchoolId) {
        // 已绑定学校，或全平台仅有一所唯一院校：自动对齐到该学校并加载内容，不跳选校页
        const currentId = typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : ''
        if ((!currentId || !app._hasSelectedBrowseSchoolInSession) && !isSharedEntry) {
          if (currentId !== resolvedLandingSchoolId && typeof app.setCurrentSchoolId === 'function') {
            app.setCurrentSchoolId(resolvedLandingSchoolId, { reason: boundSchoolId ? 'user-home-school' : 'single-school-auto' })
          }
          const activeId = (typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) || resolvedLandingSchoolId
          this.updateSchoolSelectorState()
          if (!this._initialFeedRequested || this._lastLoadedSchoolId !== activeId) {
            this._initialFeedRequested = true
            this._lastLoadedSchoolId = activeId
            this.getBannerList()
            this.loadHomePin()
            this.jiazai(true)
          }
        } else {
          this.updateSchoolSelectorState()
        }
      } else if (!app._hasSelectedBrowseSchoolInSession && !isSharedEntry) {
        // 未绑定学校：若非本次会话主动选校浏览且非分享进入，跳出选择学校页面
        const hasFallbackMockSchool = typeof app.ensureCurrentUser !== 'function' && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()
        if (!hasFallbackMockSchool) {
          wx.reLaunch({ url: '/pages/school-selector/school-selector' })
          return
        }
      }

      if (user) {
        this.bindUserWatcher()
        this.logintime()
        this.checkred()
      }
    })
    this._publishPageReady = false
    if (app.subscribePublishState) {
      this._unsubscribePublishState = app.subscribePublishState(state => this.syncPublishState(state))
    }
    if (app.subscribeSchoolContext) {
      this._unsubscribeSchoolContext = app.subscribeSchoolContext(context => {
        const nextId = context && context.schoolId
        if (this._lastLoadedSchoolId && nextId && this._lastLoadedSchoolId !== nextId) {
          this._lastLoadedSchoolId = nextId
          this.updateSchoolSelectorState()
          this.loadHomePin()
          this.shuaxin()
        }
      })
    }
    this.syncPublishState(app.getPublishState ? app.getPublishState() : null)
    this.updateSchoolSelectorState()
    var tjid = options.id
    var fenxiang = options.fenxiang

    // 优先读取缓存红点
    var badgeCount = wx.getStorageSync('badgeCount')
    if (badgeCount > 0) {
      wx.setTabBarBadge({
        index: app.messageTabIndex !== undefined ? app.messageTabIndex : 1,
        text: badgeCount.toString(),
        fail: (err) => {
          console.error("onLoad setTabBarBadge failed:", err);
        }
      })
    }

    // 优先拉取当前校区专属的信息流插屏运营位 (Operation Slot: feed_interstitial)
    try {
      const activeSchoolId = (app.currentSchool && (app.currentSchool.id || app.currentSchool.schoolId)) || (app.getCurrentSchoolId && app.getCurrentSchoolId()) || '';
      slotService.getSlots(activeSchoolId, 'feed_interstitial').then(slots => {
        if (Array.isArray(slots) && slots.length > 0) {
          app.bannerList2 = slots
          this.setData({ bannerList2: slots })
        }
      }).catch(() => {})
    } catch (_) {}

    // 初始化数据（热搜与在线人数已并入 getBannerList 的同一次请求）
    app.fenxiang = "false"

    // 获取系统信息以适配导航栏
    const systeminfo = wx.getWindowInfo()
    const menuButtonInfo = wx.getMenuButtonBoundingClientRect()

    this.setData({
      movehight: systeminfo.windowHeight,
      movehight2: systeminfo.windowHeight - 80,
      fabX: Math.max(0, Math.round(systeminfo.windowWidth * 620 / 750)),
      fabReady: true
    })

    const { top, width, height, right } = menuButtonInfo
    const { statusBarHeight } = systeminfo
    const margin = top - statusBarHeight
    const baseNavHeight = height + statusBarHeight + (margin * 2)

    // 首页顶部双层导航：第一行院校胶囊+搜索框（严格对齐微信胶囊高度32px）+ 第二行全部/派单Tabs
    const secondRowGap = 6
    const tabsHeight = 32
    const secondRowTop = top + height + secondRowGap
    const navBottomPadding = 6
    const totalNavHeight = secondRowTop + tabsHeight + navBottomPadding

    this.setData({
      navHeight: totalNavHeight,
      secondRowTop: secondRowTop,
      tabsHeight: tabsHeight,
      schoolNavOffset: 0,
      searchMarginTop: top, // 第一行院校胶囊与搜索框：严格与右上角微信胶囊垂直平齐
      searchHeight: height,  // 与胶囊按钮严格同高
      searchWidth: right - width - 20 // 胶囊按钮左边可用宽度
    })

    // 若已确认绑定学校（或本次会话已选定浏览学校 / 分享进入），立即加载对应学校首屏内容；
    // 若尚未确认绑定学校，则由上方 Promise.all 核验云端用户绑定状态后再加载或跳转选校页。
    const canLoadImmediately = Boolean(
      initialBoundSchoolId ||
      app._hasSelectedBrowseSchoolInSession ||
      isSharedEntry ||
      (typeof app.ensureCurrentUser !== 'function' && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId())
    )
    if (canLoadImmediately && (typeof app.getCurrentSchoolId !== 'function' || app.getCurrentSchoolId())) {
      this._initialFeedRequested = true
      this._lastLoadedSchoolId = typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : initialBoundSchoolId
      this.getBannerList()
      this.loadHomePin()
      this.jiazai()
    } else {
      this._initialFeedRequested = false
    }
    this._publishPageReady = true

    // 处理分享进入的参数
    if (tjid != "" && tjid != undefined && tjid != null) {
      const target = utils.getPostTarget({ id: tjid, schoolId: options.schoolId, source: fenxiang ? 'share' : 'home' }, 'ss')
      if (target.schoolId) wx.navigateTo({ url: utils.getPostTargetUrl(target) })
      else wx.showToast({ title: '内容学校无法确定', icon: 'none' })
    }

    // 页面内容立即呈现
    this.setData({
      showList: true,
      loadingHidden: true,
    });
  },

  /**
   * 页面滚动监听
   * 刚进页面及往上滑时展开加号+放大镜搜索按钮；往下滑时收起为单个加号发布按钮
   */
  onPageScroll: function (e) {
    if (!this._newPostTimer && typeof this._startNewPostTimer === 'function') {
      this._startNewPostTimer()
    } else if (this._newPostIdlePollCount) {
      this._newPostIdlePollCount = 0
    }
    const scrollTop = Math.max(0, Number(e && e.scrollTop) || 0)
    const prevScrollTop = typeof this._lastScrollTop === 'number' ? this._lastScrollTop : 0
    const delta = scrollTop - prevScrollTop
    this._lastScrollTop = scrollTop

    const nextYincang = scrollTop > 210
    let nextShowSearchFab = this.data.showSearchFab
    if (scrollTop <= 10) {
      nextShowSearchFab = true
    } else if (delta > 4) {
      nextShowSearchFab = false
    } else if (delta < -4) {
      nextShowSearchFab = true
    }

    if (nextYincang !== this.data.yincang || nextShowSearchFab !== this.data.showSearchFab) {
      this.setData({
        yincang: nextYincang,
        showSearchFab: nextShowSearchFab
      })
    }
  },

  /**
   * 管理员封贴功能
   */
  guanlifengtiezi(e) {
    const targetId = e.currentTarget.dataset.id
    const targetRow = (this.data.ss_xx || []).concat(this.data.ss_xx1 || []).find(item => item._id === targetId)
    const targetSchoolId = e.currentTarget.dataset.schoolId || utils.getPostSchoolId(targetRow)
    if (!targetSchoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
    if (app.userInfo.userinfo.login != true) {
      return // 没登录
    }
    var ban = app.userInfo.ban
    if (ban == true) {
      wx.showToast({
        title: '账号被封！',
        icon: 'none',
        duration: 7000
      })
      return
    }

    // 复制帖子ID（内容治理统一收敛至帖子右上角菜单）
    const copyId = e.currentTarget.dataset.ids || e.currentTarget.dataset.id
    if (copyId) {
      wx.setClipboardData({
        data: String(copyId),
        success: () => {
          wx.showToast({ title: '帖子ID已复制', icon: 'none' })
        }
      })
    }
  },

  /**
   * 一键回到顶部
   */
  goTop: function (e) {
    this._lastScrollTop = 0
    if (this.data.yincang || !this.data.showSearchFab) {
      this.setData({
        yincang: false,
        showSearchFab: true
      })
    }
    if (wx.pageScrollTo) {
      wx.pageScrollTo({
        scrollTop: 0,
        duration: 300
      })
    } else {
      wx.showModal({
        title: '提示',
        content: '当前微信版本过低，无法使用该功能，请升级到最新微信版本后重试。'
      })
    }
  },

  /**
   * 刷新页面数据
   */
  shuaxin() {
    // 记录刷新前的首条帖子 ID 作为“上次看到这里”分水岭锚点
    if (this.data.ss_xx && this.data.ss_xx.length > 0 && this.data.ss_xx[0] && this.data.ss_xx[0]._id) {
      this._pendingLastReadId = this.data.ss_xx[0]._id
      try {
        wx.setStorageSync('last_read_post_id', this.data.ss_xx[0]._id)
      } catch (e) {}
    }
    this.setData({
      shuaxin: "",
      search: "",
      ss_xx: [],
      newPostCount: 0,
      isPostsLoading: true,
      jiazaizhong: false
    })
    try {
      if (typeof wx.removeTabBarBadge === 'function') {
        wx.removeTabBarBadge({ index: 0 })
      }
      if (typeof wx.hideTabBarRedDot === 'function') {
        wx.hideTabBarRedDot({ index: 0 })
      }
    } catch (e) {}
    var shuaxin = true
    this._homePinFetchedAt = 0
    this._bypassFeedCacheOnce = true
    this.loadHomePin({ force: true })
    this.jiazai(shuaxin)
  },

  formatHomePinList(rawList) {
    const now = Date.now()
    const list = Array.isArray(rawList) ? rawList : (rawList ? [rawList] : [])
    const normalized = []
    for (const post of list) {
      if (!post || !post._id || !post.ss_xx || typeof post.ss_xx !== 'object') continue
      if (Number(post.homePinnedUntil) > 0 && Number(post.homePinnedUntil) <= now) continue
      const item = Object.assign({}, post)
      item.isFavorite = item.isFavorite !== undefined ? !!item.isFavorite : false
      const isMazhu = item.bookmarked !== undefined ? !!item.bookmarked : !!item.isMazhu
      item.bookmarked = isMazhu
      item.isMazhu = isMazhu
      item.ss_xx = Object.assign({}, item.ss_xx)
      item.ss_xx.tp = Array.isArray(item.ss_xx.tp) ? item.ss_xx.tp : []
      item.ss_xx.huifunr = Array.isArray(item.ss_xx.huifunr) ? item.ss_xx.huifunr : []
      item.ss_xx.tp2 = Array.isArray(item.ss_xx.tp2)
        ? item.ss_xx.tp2
        : item.ss_xx.tp.map(() => ({ loaded: false }))
      const rawText = String(item.ss_xx.nr || item.nr || item.title || '').replace(/\s+/g, ' ').trim()
      const hasLottery = Boolean(item.lottery && item.lottery.enabled)
      const fallbackText = item.ss_xx.tp.length > 0 ? '[图片] 校园动态' : '置顶动态'
      item.pinTitle = (hasLottery ? '[抽奖] ' : '') + (rawText || fallbackText)
      normalized.push(item)
      if (normalized.length >= 3) break
    }
    return normalized
  },

  scheduleHomePinExpiry(list) {
    clearTimeout(this._homePinTimer)
    if (!Array.isArray(list) || !list.length) return
    const now = Date.now()
    const nextExpiry = list.reduce((minVal, p) => {
      const exp = Number(p && p.homePinnedUntil) || 0
      if (exp <= now) return minVal
      return minVal === 0 ? exp : Math.min(minVal, exp)
    }, 0)
    if (nextExpiry > now) {
      const delay = Math.min(nextExpiry - now + 200, 2147483647)
      this._homePinTimer = setTimeout(() => {
        const alive = this.formatHomePinList(this.data.homePinPosts || [])
        this.setData({ homePinPosts: alive, homePinPost: alive[0] || null })
        this.scheduleHomePinExpiry(alive)
      }, delay)
    }
  },

  onPinBarTap(e) {
    const index = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index)
    const list = Array.isArray(this.data.homePinPosts) ? this.data.homePinPosts : []
    const item = Number.isInteger(index) && index >= 0 ? list[index] : null
    if (!item || !item._id) return
    if (typeof this.onPostTap === 'function') {
      this.onPostTap({ detail: { item, index: -1 } })
    }
  },

  loadHomePin(options = {}) {
    const force = Boolean(options && options.force)
    const schoolId = app.getCurrentSchoolId ? app.getCurrentSchoolId() : app.currentSchool && app.currentSchool.id
    if (!schoolId) { this.setData({ homePinPost: null, homePinPosts: [] }); return Promise.resolve([]) }
    const HOME_PIN_STORAGE_TTL_MS = 10 * 60 * 1000
    const pinCacheKey = `home_pin_cache_v2_${schoolId}`
    // 同校 10 分钟内优先复用内存或本地缓存，下拉刷新或管理员置顶/取消置顶时传 { force: true } 强制更新
    if (!force && this._homePinInFlight && this._homePinSchoolId === schoolId) return this._homePinInFlight
    if (!force && this._homePinFetchedAt && this._homePinSchoolId === schoolId && Date.now() - this._homePinFetchedAt < HOME_PIN_STORAGE_TTL_MS) {
      return Promise.resolve(this.data.homePinPosts || [])
    }
    if (!force && typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      try {
        const cachedPin = wx.getStorageSync(pinCacheKey)
        if (cachedPin && cachedPin.savedAt && Date.now() - cachedPin.savedAt < HOME_PIN_STORAGE_TTL_MS) {
          const cachedList = this.formatHomePinList(cachedPin.posts || (cachedPin.post ? [cachedPin.post] : []))
          const rawCount = Array.isArray(cachedPin.posts) ? cachedPin.posts.length : (cachedPin.post ? 1 : 0)
          if (cachedList.length === rawCount) {
            this._homePinSchoolId = schoolId
            this._homePinFetchedAt = cachedPin.savedAt
            this.setData({ homePinPosts: cachedList, homePinPost: cachedList[0] || null })
            this.scheduleHomePinExpiry(cachedList)
            return Promise.resolve(cachedList)
          }
        }
      } catch (_) {}
    }
    if (this._homePinSchoolId !== schoolId) {
      clearTimeout(this._homePinTimer)
      this._homePinSchoolId = schoolId
      this.setData({ homePinPost: null, homePinPosts: [] })
    }
    const fetchPins = typeof homeService.getHomePinPosts === 'function'
      ? homeService.getHomePinPosts(3)
      : homeService.getHomePinPost().then(p => (p ? [p] : []))
    const request = fetchPins.then(rows => {
      const currentSchoolId = app.getCurrentSchoolId ? app.getCurrentSchoolId() : app.currentSchool && app.currentSchool.id
      if (currentSchoolId !== schoolId) return []
      const list = this.formatHomePinList(rows)
      this.setData({ homePinPosts: list, homePinPost: list[0] || null })
      this.scheduleHomePinExpiry(list)
      const savedAt = Date.now()
      this._homePinFetchedAt = savedAt
      if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
        try {
          wx.setStorageSync(pinCacheKey, { savedAt, posts: list })
        } catch (_) {}
      }
      return list
    }).catch(error => {
      console.warn('首页置顶帖加载失败', error)
      const currentSchoolId = app.getCurrentSchoolId ? app.getCurrentSchoolId() : app.currentSchool && app.currentSchool.id
      if (currentSchoolId === schoolId) this.setData({ homePinPost: null, homePinPosts: [] })
      return []
    }).finally(() => { this._homePinInFlight = null })
    this._homePinInFlight = request
    return request
  },

  /**
   * 生命周期函数--监听页面初次渲染完成
   */
  onReady: function () {
    // 计算一周前的时间戳（getBannerList 已由 onLoad 学校就绪后统一触发，避免冷启动重复请求）
    var now = new Date().getTime() // 现在的时间
    var yizhou = (now - 3600 * 7000 * 24)
    this.setData({
      yizhou: yizhou
    })
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow: function () {
    try {
      const currentTheme = themeService.getCurrentTheme()
      themeService.applySystemTabBar(currentTheme)
      themeService.applyNavigationBarColor(currentTheme)
      themeService.applyThemeToPage(this)
    } catch (_) {}

    const activeSchoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) || (app.currentSchool && (app.currentSchool.id || app.currentSchool.schoolId)) || ''
    const schoolChanged = Boolean(this._lastLoadedSchoolId && activeSchoolId && this._lastLoadedSchoolId !== activeSchoolId)
    this._lastLoadedSchoolId = activeSchoolId
    this.updateSchoolSelectorState()
    this.loadHomePin()

    if (schoolChanged) {
      // 切换学校后自动刷新首页，替换成对应学校的数据
      this.shuaxin()
    }

    const publishState = app.getPublishState ? app.getPublishState() : null
    this.syncPublishState(publishState)
    // 优先读取缓存红点
    var badgeCount = wx.getStorageSync('badgeCount')
    if (badgeCount > 0) {
      wx.setTabBarBadge({
        index: app.messageTabIndex !== undefined ? app.messageTabIndex : 1,
        text: badgeCount.toString(),
        fail: (err) => {
          console.error("onShow setTabBarBadge failed:", err);
        }
      })
    }

    this.checkred()

    // 发帖成功后刷新
    var shuaxin = app.shuaxin
    if (shuaxin && (!publishState || publishState.status !== 'success')) {
      this.shuaxin()
      app.shuaxin = false
    }

    // 距上次列表加载或新帖探测超过 5 分钟才在 onShow 自动探测，避免频繁进出详情页重复查库
    const nowTs = Date.now()
    const lastCheckAnchor = Math.max(this._lastFeedLoadedAt || 0, this._lastNewPostCheckedAt || 0)
    if (!lastCheckAnchor || nowTs - lastCheckAnchor >= 300000) {
      this._lastNewPostCheckedAt = nowTs
      this.checkNewPosts()
    }
    if (typeof this._startNewPostTimer === 'function') {
      this._startNewPostTimer()
    }

    if (app.userInfo._id) {
      this.bindUserWatcher()
    }

    // 跨页面统一状态同步 (点赞、收藏、马住、评论数、浏览量等)
    if (Array.isArray(this.data.ss_xx) && this.data.ss_xx.length > 0) {
      const { changed, list } = postService.applyPostState(this.data.ss_xx)
      if (changed) {
        this.setData({ ss_xx: list, index: -1 })
      }
    }

    // 消息与红点由 app 的用户实时监听统一同步，避免每次显示首页再读取同一用户文档。
  },

  _startNewPostTimer() {
    clearInterval(this._newPostTimer)
    this._newPostIdlePollCount = 0
    // 新帖角标轮询：5 分钟一次，停在首页无操作最多轮询 3 次（15 分钟）自动暂停防挂机空烧；
    // 用户滑动页面、下拉刷新或切回首页时立即恢复。
    this._newPostTimer = setInterval(() => {
      this._newPostIdlePollCount = (this._newPostIdlePollCount || 0) + 1
      this.checkNewPosts()
      if (this._newPostIdlePollCount >= 3) {
        clearInterval(this._newPostTimer)
        this._newPostTimer = null
      }
    }, 300000)
    if (this._newPostTimer && typeof this._newPostTimer.unref === 'function') {
      this._newPostTimer.unref()
    }
  },

  updateSchoolSelectorState() {
    const school = app.currentSchool || {}
    const catalog = (typeof app.getSchools === 'function' ? app.getSchools() : app.schools) || {}
    const resolved = (school.id && catalog[school.id]) ? catalog[school.id] : school
    const selectableCount = Object.values(catalog).filter(s => s && s.id && ['active', 'preparing', 'paused'].includes(s.status)).length
    const canSwitchSchool = selectableCount > 1
    let displayName = ''
    let fullName = ''
    if (resolved && resolved.status !== 'pending') {
      fullName = resolved.name || resolved.shortName || ''
      displayName = fullName
    }
    if ((!displayName || !fullName) && typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      try {
        const cached = String(wx.getStorageSync('currentSchoolName') || '').trim()
        if (cached && cached !== resolved.id) {
          if (!displayName) displayName = cached
          if (!fullName) fullName = cached
        }
      } catch (_) {}
    }
    const schoolHomeBanners = Array.isArray(resolved && resolved.homeBanners) ? resolved.homeBanners : []
    this.setData({
      schoolSelectorVisible: schoolSelectorFeature.isEnabled() && canSwitchSchool,
      canSwitchSchool,
      currentSchoolName: displayName || (resolved && resolved.name !== resolved.id ? resolved.name : '') || '',
      currentSchoolFullName: fullName || (resolved && resolved.name !== resolved.id ? resolved.name : '') || '',
      schoolHomeBanners
    })
  },

  onTapPrintReceiptEntry() {
    wx.navigateTo({
      url: '/package-print/pages/receipt-print/receipt-print'
    })
  },

  onTapExhibitionCallEntry() {
    const schoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) || (app.currentSchool && app.currentSchool.id) || 'artfzu'
    wx.navigateTo({
      url: utils.getPostTargetUrl({
        postId: 'd16fd6bf6b2a545600f14e534f7fa3a2',
        postType: 'ss',
        source: 'index',
        schoolId
      })
    })
  },

  onTapSchoolBanner(e) {
    const idx = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index)
    const list = Array.isArray(this.data.schoolHomeBanners) ? this.data.schoolHomeBanners : []
    const item = list[idx]
    if (!item || !item.image) return
    if (item.postId) {
      const schoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) || (app.currentSchool && app.currentSchool.id) || ''
      wx.navigateTo({
        url: utils.getPostTargetUrl({ postId: item.postId, postType: 'ss', source: 'index', schoolId })
      })
      return
    }
    if (item.appId || item.targetUrl) {
      this.toBannerDetail({
        currentTarget: {
          dataset: {
            appid: item.appId,
            targeturl: item.targetUrl,
            title: item.title || item.targetUrl,
            type: item.type || '1'
          }
        }
      })
      return
    }
    const urls = list.map(b => b && b.image).filter(Boolean)
    wx.previewImage({
      current: item.image,
      urls: urls.length ? urls : [item.image]
    })
  },

  /**
   * 刷新消息红点
   * 用于更新非tabar页面未设置的红点
   */
  checkred() {
    if (app.refreshMessageBadge) {
      app.refreshMessageBadge();
    }
  },

  /**
   * 生命周期函数--监听页面隐藏
   */
  onHide: function () {
    this.unbindUserWatcher()
    clearInterval(this._newPostTimer)
  },

  /**
   * 点击 tab 时触发（双击首页图标回到顶部；在有新帖红点时点击，回到顶部并刷新）
   */
  onTabItemTap(item) {
    if (wx.vibrateShort) {
      wx.vibrateShort();
    }
    const now = Date.now();
    const isDoubleTap = this._lastTabTapTime && (now - this._lastTabTapTime < 350);
    const hasNewPosts = Boolean(this.data.newPostCount && this.data.newPostCount > 0);

    if (hasNewPosts) {
      this._lastTabTapTime = 0;
      this.goTop();
      try {
        if (typeof this.shuaxin === 'function') {
          this.shuaxin();
        }
      } catch (err) {}
    } else if (isDoubleTap) {
      this._lastTabTapTime = 0;
      this.goTop();
    } else {
      this._lastTabTapTime = now;
    }
  },

  /**
   * 生命周期函数--监听页面卸载
   */
  onUnload: function () {
    this.unbindUserWatcher()
    clearInterval(this._newPostTimer)
    if (this._unsubscribePublishState) this._unsubscribePublishState()
    if (this._unsubscribeSchoolContext) this._unsubscribeSchoolContext()
    clearTimeout(this._publishBannerTimer)
    clearTimeout(this._publishLeaveTimer)
    clearInterval(this._publishTrickleTimer)
    clearTimeout(this._homePinTimer)
  },

  /**
   * 用户点击右上角分享或卡片内转发按钮
   */
  onShareAppMessage: function (options) {
    if (options && options.from === 'button') {
      const target = options.target || {};
      const dataset = target.dataset || {};
      const post = dataset.post || this._lastSharePost || {};
      const postId = dataset.id || post._id || this._lastSharePostId || '';
      const postDetail = post.ss_xx || {};
      const order = postDetail.orderdetail || {};
      const schoolId = post.schoolId || utils.getPostSchoolId(post) || (typeof this.getCurrentSchoolId === 'function' ? this.getCurrentSchoolId() : (app.getCurrentSchoolId && app.getCurrentSchoolId())) || '';

      let title = '';
      if (order && order.ordertitle) {
        title = order.jg ? `派单${order.jg}元｜${order.ordertitle}` : order.ordertitle;
      } else if (postDetail.nr) {
        const cleanText = String(postDetail.nr).replace(/\s+/g, ' ').trim();
        title = cleanText.length > 32 ? cleanText.substring(0, 32) + '...' : cleanText;
      }
      if (!title) {
        title = '在集美Hi市发现了一条动态，快来看看！';
      }

      let imageUrl = '';
      if (Array.isArray(postDetail.tp) && postDetail.tp.length > 0) {
        imageUrl = postDetail.tp[0];
      }

      let detailPath = utils.getPostTargetUrl({
        postId,
        postType: 'ss',
        source: 'share',
        schoolId
      }) + '&fenxiang=true';
      if (!order.ordertitle && app.userInfo && /^usr_[0-9a-f]{32}$/.test(app.userInfo.userId || '')) {
        detailPath += `&inviterUserId=${encodeURIComponent(app.userInfo.userId)}`;
      }

      return {
        title,
        imageUrl,
        path: detailPath
      };
    }

    return {
      title: "刚刚在集美Hi市看到个帖子，真是绝了！",
      path: "/pages/index/index"
    };
  },

  /**
   * 分享到朋友圈
   */
  onShareTimeline: function () {
    const post = this._lastSharePost || (this.data && this.data.moreActivePost) || null;
    if (post && post._id) {
      const postDetail = post.ss_xx || {};
      const order = postDetail.orderdetail || {};
      let title = '';
      if (order && order.ordertitle) {
        title = order.jg ? `派单${order.jg}元｜${order.ordertitle}` : order.ordertitle;
      } else if (postDetail.nr) {
        const cleanText = String(postDetail.nr).replace(/\s+/g, ' ').trim();
        title = cleanText.length > 32 ? cleanText.substring(0, 32) + '...' : cleanText;
      }
      if (!title) {
        title = '在集美Hi市发现了一条动态，快来看看！';
      }
      const imageUrl = (Array.isArray(postDetail.tp) && postDetail.tp.length > 0) ? postDetail.tp[0] : '';
      return {
        title,
        imageUrl,
        path: '/pages/index/index'
      };
    }
    return {
      title: "刚刚在天美社区看到个帖子，真是绝了！",
      path: "/pages/index/index"
    }
  },

  /**
   * 页面上拉触底事件的处理函数
   */
  onReachBottom: function () {
    if (this.data.jiazaizhong == false) {
      this.setData({
        jiazaizhong: true
      })
      this.jiazai()
    }
  },

  /**
   * 跳转传参，传递板块名
   */
  tiaozhuan(e) {
    var choosetitle = e.currentTarget.dataset.choosetitle
    app.choosetitle1 = this.data.choosetitle
    wx.navigateTo({
      url: "../plate1/plate1?choosetitle=" + choosetitle
    })
  },

  /**
   * 加载数据
   * @param {Boolean} shuaxin 是否刷新
   */
  jiazai(shuaxin) {
    var zuixinorzuire = this.data.zuixinorzuire
    var shuaxin2 = this.data.shuaxin
    shuaxin = shuaxin2 == "" ? shuaxin : shuaxin2

    var head = 0
    if (shuaxin == true) {
      head = 0
    } else {
      head = this.data.ss_xx.length
    }

    this.setData({
      jiazaizhong: !shuaxin,
      isPostsLoading: (shuaxin === true || !this.data.ss_xx.length)
    })

    const bypassCache = Boolean(this._bypassFeedCacheOnce)
    this._bypassFeedCacheOnce = false
    homeService.getPosts({ orderMode: zuixinorzuire, since: this.data.yizhou, skip: head, bypassCache })
      .then(async (posts) => {
        this._lastFeedLoadedAt = Date.now()
        if (!posts.length) {
          this._initialFeedSettled = true
          this.setData({
            jiazaizhong: false,
            isPostsLoading: false,
            splashLoadingPaused: false
          })
          this._tryDismissWordSplash()
          wx.stopPullDownRefresh({})
          return
        }

        var ss_xx_new = []
        var postStartIndex = 0
        if (shuaxin == true) {
          // 真刷新状态
          ss_xx_new = await this.love(posts)
        } else {
          // 加载并加入
          var ss_xx = this.data.ss_xx
          var xx = await this.love(posts)
          postStartIndex = ss_xx.length
          ss_xx.push.apply(ss_xx, xx)
          ss_xx_new = ss_xx
        }

        // 已加载的帖子此前已排过序；加载更多时只处理新增帖子。
        for (var i = postStartIndex; i < ss_xx_new.length; i++) {
          var currentPost = ss_xx_new[i]
          if (currentPost && currentPost.ss_xx) {
            if (Array.isArray(currentPost.ss_xx.tp) && !Array.isArray(currentPost.ss_xx.tp2)) {
              currentPost.ss_xx.tp2 = currentPost.ss_xx.tp.map(function () { return { loaded: false } })
            }
            var plxx = currentPost.ss_xx.huifunr
            if (plxx && plxx.length > 0) {
              plxx.sort(function (a, b) {
                return b.pldianzannb - a.pldianzannb
              });
            }
          }
        }

        // 数据兜底：任何缺 ss_xx / 数组字段异常的帖子都不能进入 WXML，
        // 否则组件创建时会抛 "Cannot read property '0' of undefined"。
        ss_xx_new = (ss_xx_new || []).filter(item => item && item.ss_xx && typeof item.ss_xx === 'object')
          .map(item => {
            item.ss_xx.tp = Array.isArray(item.ss_xx.tp) ? item.ss_xx.tp : []
            item.ss_xx.huifunr = Array.isArray(item.ss_xx.huifunr) ? item.ss_xx.huifunr : []
            item.ss_xx.tp2 = Array.isArray(item.ss_xx.tp2)
              ? item.ss_xx.tp2
              : item.ss_xx.tp.map(() => ({ loaded: false }))
            return item
          })

        const lastReadPostId = (shuaxin == true)
          ? (this._pendingLastReadId || wx.getStorageSync('last_read_post_id') || '')
          : (this.data.lastReadPostId || '')
        this._pendingLastReadId = ''

        if (ss_xx_new[0] && ss_xx_new[0].time) {
          const topTime = Number(ss_xx_new[0].time) || 0
          if (topTime > 0) {
            this._lastSeenPostTime = topTime
            try { wx.setStorageSync('home_last_seen_post_time', topTime) } catch (e) {}
          }
        }

        // 更新数据
        this._initialFeedSettled = true
        this.setData({
          ss_xx: ss_xx_new,
          lastReadPostId,
          jiazaizhong: false,
          isPostsLoading: false,
          splashLoadingPaused: false
        })
        this._tryDismissWordSplash()

        if (shuaxin == true) {
          wx.stopPullDownRefresh({})
          wx.showToast({
            title: '刷新成功',
            icon: 'none',
            duration: 800
          })
        }
      }).catch((err) => {
        console.error('首页列表加载失败', err)
        const hasContent = Boolean(this.data.ss_xx && this.data.ss_xx.length > 0)
        this.setData({
          jiazaizhong: false,
          isPostsLoading: false,
          splashLoadingPaused: !hasContent
        })
        if (hasContent) {
          this._tryDismissWordSplash()
        }
        wx.stopPullDownRefresh({})
      })
  },

  /**
   * 跳转到帖子详情页
   */
  xiangqing(e) {
    var id = e.currentTarget.dataset.id
    var title1 = e.currentTarget.dataset.title
    var title = encodeURIComponent(title1)
    var index = e.currentTarget.dataset.index
    var jumptype = e.currentTarget.dataset.jumptype
    app.choosetitle1 = this.data.choosetitle

    if (jumptype == 111) {
      // 轮播图跳转
      var type = e.currentTarget.dataset.type
      wx.navigateTo({
        url: '/pages/bannerDetail/bannerDetail?title=' + title + "&type=" + type
      })
    } else {
      const row = (this.data.ss_xx || []).concat(this.data.ss_xx1 || [], this.data.homePinPosts || []).find(item => item._id === id)
      const schoolId = e.currentTarget.dataset.schoolId || utils.getPostSchoolId(row)
      if (!schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }

      if (row && postService && typeof postService.setPreviewPost === 'function') {
        const currentUserId = (app.userInfo && (app.userInfo.userId || app.userInfo._id)) || ''
        postService.setPreviewPost(row, schoolId, currentUserId)
      }

      wx.navigateTo({
        url: utils.getPostTargetUrl({ postId: id, postType: 'ss', source: 'index', schoolId }),
      })
      this.setData({
        index: index
      })
    }
  },

  /**
   * Tabs组件切换监听
   */
  changetitle(e) {
    var zuixinorzuire = this.data.zuixinorzuire
    if (e.detail != zuixinorzuire) {
      // 暂存待机位
      var zhongjian = this.data._ss_xx
      // 赋值待机位
      var _ss_xx = this.data.ss_xx
      var ss_xx = zhongjian

      this.setData({
        zuixinorzuire: e.detail,
        ss_xx: ss_xx,
        _ss_xx: _ss_xx,
      })
      if (ss_xx.length == 0) {
        this.jiazai()
      }
    }
  },

  /**
   * 下拉动作-刷新
   */
  onPullDownRefresh: function () {
    this.shuaxin()
    try {
      const activeSchoolId = (app.currentSchool && (app.currentSchool.id || app.currentSchool.schoolId)) || (app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''
      slotService.getSlots(activeSchoolId, 'feed_interstitial', { forceRefresh: true }).then(slots => {
        if (Array.isArray(slots) && slots.length > 0) {
          app.bannerList2 = slots
          this.setData({ bannerList2: slots })
        }
      }).catch(() => {})
    } catch (_) {}
  },

  /**
   * 处理点赞数据
   * 判断当前用户是否已点赞
   */
  async love(e) {
    var l = e.length
    for (var i = 0; i < l; i++) {
      if (!e[i] || !e[i].ss_xx || typeof e[i].ss_xx !== 'object') continue
      e[i].love = Boolean(e[i].love || e[i].isLiked)
    }
    return e
  },




  /**
   * 监听数据变化处理函数 (由 index-session.js 用户监听器回调驱动)
   */
  jiantingchuli(e) {
    if (!e || !Array.isArray(e)) {
      return;
    }
    this.checkred()
  },

  /**
   * 图片预加载
   */
  imageOnLoad2(e) {
    var index0 = e.currentTarget.dataset.index0;
    var index1 = e.currentTarget.dataset.index1;
    var xx = 'ss_xx[' + index0 + '].ss_xx.tp2[' + index1 + '].loaded'
    this.setData({
      [xx]: true
    })
  },

  /**
   * 在线人数功能已下线，保留空方法兼容历史调用
   */
  logintime() {
    return Promise.resolve(null)
  },

  async resolveActiveUser() {
    let user = (app && app.userInfo) || (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' && wx.getStorageSync('cached_user_profile')) || {}
    const isUnready = !user.userId || !user.userinfo || user.userinfo.username === '未登陆'
    if (isUnready && app && typeof app.ensureCurrentUser === 'function') {
      try {
        const fetched = await app.ensureCurrentUser({ create: true })
        if (fetched) user = fetched
      } catch (_) {}
    }
    return user
  },

  async add() {
    // 0. 封禁检查
    var ban = (app && app.userInfo && app.userInfo.ban)
    if (ban == true) {
      wx.showToast({
        title: '账号被封！',
        icon: 'none',
        duration: 7000
      })
      return
    }

    // 1. 检查资料完整性（头像、昵称、电话、学校）
    const user = await this.resolveActiveUser()
    const profileStatus = (userService && typeof userService.checkRequiredProfile === 'function')
      ? userService.checkRequiredProfile(user)
      : { isComplete: true }

    if (!profileStatus.isComplete) {
      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({
          title: '请先完善个人信息',
          icon: 'none',
          duration: 2000
        })
      }
      if (typeof wx !== 'undefined' && typeof wx.navigateTo === 'function') {
        wx.navigateTo({
          url: '/pages/my/set/set'
        })
      }
      return
    }

    this.setData({
      istrue: true
    })
  },

  /**
   * 关闭弹窗
   */
  closeDialog: function () {
    this.setData({
      istrue: false
    })
  },

  /**
   * 发布新帖
   */
  async addnews() {
    this.setData({
      istrue: false
    })

    const user = await this.resolveActiveUser()
    const profileStatus = (userService && typeof userService.checkRequiredProfile === 'function')
      ? userService.checkRequiredProfile(user)
      : { isComplete: true }

    if (!profileStatus.isComplete) {
      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({
          title: '请先完善个人信息',
          icon: 'none',
          duration: 2000
        })
      }
      if (typeof wx !== 'undefined' && typeof wx.navigateTo === 'function') {
        wx.navigateTo({
          url: '/pages/my/set/set'
        })
      }
      return
    }

    var tctitle = "选择话题"
    var posttitle = "说说今天的新鲜事 "
    var choosetitle = JSON.stringify(this.data.choosetitle)
    wx.navigateTo({
      url: '/package-post/pages/post/post?choosetitle=' + choosetitle + "&tctitle=" + tctitle + "&posttitle=" + posttitle + "&choosetitle111=请选择话题"
    })
  },

  /**
   * 跳转新订单
   */
  async neworder() {
    this.setData({
      istrue: false
    })

    const user = await this.resolveActiveUser()
    const profileStatus = (userService && typeof userService.checkRequiredProfile === 'function')
      ? userService.checkRequiredProfile(user)
      : { isComplete: true }

    if (!profileStatus.isComplete) {
      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({
          title: '请先完善个人信息',
          icon: 'none',
          duration: 2000
        })
      }
      if (typeof wx !== 'undefined' && typeof wx.navigateTo === 'function') {
        wx.navigateTo({
          url: '/pages/my/set/set'
        })
      }
      return
    }

    var posttitle = "说说你需要什么帮助（选填）"
    var tctitle = ""  // 派单弹窗不再显示标题
    wx.navigateTo({
      url: '/package-post/pages/post/post?neworder=' + true + "&posttitle=" + posttitle + "&tctitle=" + tctitle
    })
  },

  /**
   * 跳转热贴
   */
  zuiretiezi() {
    app.choosetitle1 = this.data.choosetitle
    wx.navigateTo({
      url: '../zuiretiezi/zuiretiezi',
    })
  },

  // Adapter methods for post-item component
  onPostShare(e) {
    const { item, id, index } = (e && e.detail) || {};
    this._lastSharePost = item || null;
    this._lastSharePostId = id || (item ? item._id : '');
    this._lastShareIndex = index;
  },

  onPostTap(e) {
    const { item, index } = e.detail;
    const dataset = {
      id: item._id,
      schoolId: utils.getPostSchoolId(item),
      index
    };

    this.xiangqing({
      currentTarget: { dataset }
    });
  },

  onPostAvatarLongPress(e) {
    const { item } = e.detail;
    const dataset = {
      id: item._id,
      tp: item.ss_xx.tp ? item.ss_xx.tp.length : 0,
      nr: item.ss_xx.nr
    };
    this.guanlifengtiezi({
      currentTarget: { dataset }
    });
  },

  onPostTopicTap(e) {
    const { choosetitle } = e.detail;
    const dataset = { choosetitle };
    this.tiaozhuan({
      currentTarget: { dataset }
    });
  },

  // 点赞：仅保留首页特有的「广告场景」守卫，其余交给通用交互层
  onPostLike(e) {
    const launch = (typeof wx.getLaunchOptionsSync === 'function') ? wx.getLaunchOptionsSync() : null
    if (launch && launch.scene == 1154) {
      wx.showToast({ title: '前往小程序👇', icon: 'none', duration: 2000 })
      return
    }
    return feedInteractionMethods.onPostLike.call(this, e)
  },

  // 收藏：直接复用通用交互层（乐观更新 + 连击收敛 + 失败回滚）
  onPostFavorite(e) {
    return feedInteractionMethods.onPostFavorite.call(this, e)
  },

  // 马住：保留首页特有的「广告场景」与「学校无法确定」守卫
  onPostMazhu(e) {
    const detail = (e && e.detail) || {}
    const launch = (typeof wx.getLaunchOptionsSync === 'function') ? wx.getLaunchOptionsSync() : null
    if (launch && launch.scene == 1154) {
      wx.showToast({ title: '前往小程序👇', icon: 'none', duration: 2000 })
      return
    }
    const item = detail.item
    if (!item || !item._id) return
    const currentItem = detail.index === -1 ? this.data.homePinPost : (this.data.ss_xx || [])[detail.index]
    if (!currentItem || currentItem._id !== item._id) return
    const schoolId = utils.getPostSchoolId(currentItem) || (app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''
    if (!schoolId) {
      wx.showToast({ title: '内容学校无法确定', icon: 'none' })
      return
    }
    return feedInteractionMethods.onPostMazhu.call(this, e)
  },

  onPostImageLoad(e) {
    // Component emits: { index0, index1 }
    // index.js expects: e.currentTarget.dataset.index0, .index1
    // Note: post-item emits index0 as the item index, and index1 as the image index
    const { index0, index1 } = e.detail;
    const dataset = { index0, index1 };
    this.imageOnLoad2({
      currentTarget: { dataset }
    });
  },

  // 探测是否有新帖子（朵朵同款新帖数字角标提醒）
  checkNewPosts() {
    // 严格以当前列表首条帖子的发布时间为基准；列表为空时绝不盲目探测，防止脏缓存误显
    const topPost = (this.data.ss_xx && this.data.ss_xx[0]) || null
    const topTime = (topPost && Number(topPost.time)) || 0
    const sinceTime = topTime > 0 ? topTime : (this._lastSeenPostTime || 0)
    if (!sinceTime || sinceTime <= 0) return

    homeService.checkNewPosts(sinceTime).then(count => {
      if (count > 0 && count !== this.data.newPostCount) {
        this.setData({ newPostCount: count })
        try {
          if (typeof wx.setTabBarBadge === 'function') {
            wx.setTabBarBadge({
              index: 0,
              text: count > 999 ? '999+' : String(count)
            })
          }
        } catch (e) {}
      } else if (count === 0 && this.data.newPostCount > 0) {
        this.setData({ newPostCount: 0 })
        try {
          if (typeof wx.removeTabBarBadge === 'function') {
            wx.removeTabBarBadge({ index: 0 })
          }
        } catch (e) {}
      }
    }).catch(() => {})
  },

  // 平滑滚动回顶部
  scrollToTop() {
    if (typeof wx.pageScrollTo === 'function') {
      wx.pageScrollTo({ scrollTop: 0, duration: 300 })
    }
  },

  // 朵朵同款：点击“查看各版热门内容”
  toHotTopic() {
    wx.navigateTo({
      url: '/pages/zuiretiezi/zuiretiezi'
    })
  },

})
