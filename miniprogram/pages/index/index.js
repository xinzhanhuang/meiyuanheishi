const app = getApp()
const { callCloudFunction } = require('../../utils/cloud-call')
const utils = require('../../utils/util')
const homeService = require('../../services/home-service')
const sessionMethods = require('../../utils/index-session')
const postService = require('../../services/post-service')
const homeMethods = require('../../utils/index-home')
const indexMoreMethods = require('../../utils/index-more')
const schoolSelectorFeature = require('../../config/school-selector-feature')

Page({
  ...sessionMethods,
  ...homeMethods,
  ...indexMoreMethods,
  /**
   * 页面的初始数据
   */
  data: {
    showList: false,
    loadingHidden: false,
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
    index: -1,
    yizhou: "",
    jiazaizhong: false,
    lastReadPostId: '',
    newPostCount: 0,

    // 页面显示相关
    navHeight: '',
    searchMarginTop: 0, // 搜索框上边距
    searchWidth: 0, // 搜索框宽度
    searchHeight: 0,// 搜索框高度
    istrue: false,
    choosetitle: [], // 初始化热门分类数据
    schoolSelectorVisible: false,
    currentSchoolName: '',
    schoolNavOffset: 0,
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
    this.setData({
      publishBanner: {
        visible,
        status: state.status || 'idle',
        message: state.message || '',
        progress: Number(state.progress) || 0,
        thumbnail: state.thumbnail || '/images/postnr.png'
      }
    })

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

  openSchoolSelector() {
    const currentPages = getCurrentPages()
    const route = currentPages.length ? currentPages[currentPages.length - 1].route : 'pages/index/index'
    wx.navigateTo({
      url: '/pages/school-selector/school-selector?returnUrl=' + encodeURIComponent(route)
    })
  },

  openSchoolHome() {
    if (!app.getCurrentSchoolId || !app.getCurrentSchoolId()) {
      wx.showToast({ title: '请先选择学校', icon: 'none' })
      return
    }
    wx.navigateTo({ url: '/pages/school-home/school-home' })
  },

  /**
   * 跳转到轮播图详情页
   * @param {Object} e 事件对象
   */
  toBannerDetail(e) {
    var type = e.currentTarget.dataset.type
    var Appid1 = e.currentTarget.dataset.appid
    var Appid = encodeURIComponent(Appid1)
    var title1 = e.currentTarget.dataset.title

    if (type == 0) {
      // 跳转到其他小程序
      wx.navigateToMiniProgram({
        appId: Appid,
        path: title1,
        extraData: {
          envVersion: 'release', // 设置为体验版
          targetOptions: {
            halfScreen: false // 设置为半屏展示
          }
        }
      });
    } else {
      // 跳转到内部详情页
      var title = encodeURIComponent(title1)
      wx.navigateTo({
        url: '/pages/bannerDetail/bannerDetail?title=' + title + "&type=" + type,
      })
    }
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad: function (options) {
    const isSharedEntry = !!(options && (options.fenxiang === 'true' || options.fenxiang === 'ture' || options.source === 'share'))
    Promise.resolve(app.refreshSchoolConfig()).then(() => {
      if (!app.getCurrentSchoolId() && !isSharedEntry) {
        wx.reLaunch({ url: '/pages/school-selector/school-selector' })
      }
    })
    this._publishPageReady = false
    if (app.subscribePublishState) {
      this._unsubscribePublishState = app.subscribePublishState(state => this.syncPublishState(state))
    }
    this.syncPublishState(app.getPublishState ? app.getPublishState() : null)
    this.updateSchoolSelectorState()
    var tjid = options.id
    var fenxiang = options.fenxiang
    var liuyan = options.liuyan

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

    // 获取系统配置
    if (app.system1 == "" || app.system1 == undefined) {
      homeService.getSystemConfig().then((config) => {
          if (!config) return
          app.system1 = config

          if (config.system.ADcheck) {
            app.bannerList2 = config.system.lunbotu
            app.bannerListtool = config.system.lunbotutool
            var bannerList2 = app.bannerList2.sort(() => Math.random() - 0.5);

          } else {
            app.bannerList2 = false
            app.bannerListtool = false
            var bannerList2 = false
          }

          this.setData({
            bannerList2: bannerList2
          })
        }).catch(err => console.error('获取首页系统配置失败', err))
    }

    // 初始化数据
    this.currentOnlineNum()
    this.hotsearckeys()
    app.fenxiang = "false"

    // 获取系统信息以适配导航栏
    const systeminfo = wx.getWindowInfo()
    const menuButtonInfo = wx.getMenuButtonBoundingClientRect()

    this.setData({
      movehight: systeminfo.windowHeight,
      movehight2: systeminfo.windowHeight - 80,
    })

    const { top, width, height, right } = menuButtonInfo
    const { statusBarHeight } = systeminfo
    const margin = top - statusBarHeight
    const baseNavHeight = height + statusBarHeight + (margin * 2)
    const navRowGap = 8
    const schoolNavOffset = schoolSelectorFeature.isEnabled() ? height + navRowGap : 0
    this.setData({
      // 院校与胶囊同一行，搜索/Tabs 下移，避免互相遮挡并为首页内容留出空间。
      navHeight: baseNavHeight + schoolNavOffset,
      schoolNavOffset,
      searchMarginTop: statusBarHeight + margin, // 状态栏 + 胶囊按钮边距
      searchHeight: height,  // 与胶囊按钮同高
      searchWidth: right - width - 20 // 胶囊按钮右边坐标 - 胶囊按钮宽度 = 按钮左边可使用宽度
    })

    // 公共帖子不等待用户会话，登录失败也不阻塞首屏。
    this.jiazai()
    this._publishPageReady = true
    app.ensureCurrentUser().then(user => {
      if (!user) return
      this.bindUserWatcher()
      this.logintime()
      this.checkred()
      if (typeof this.preloadHostAccess === 'function') this.preloadHostAccess()
    }).catch(err => console.warn('首页用户会话恢复失败', err))

    // 处理分享进入的参数
    if (tjid != "" && tjid != undefined && tjid != null) {
      const target = utils.getPostTarget({ id: tjid, liuyan, schoolId: options.schoolId, source: fenxiang ? 'share' : 'home' }, 'ss')
      if (target.schoolId) wx.navigateTo({ url: utils.getPostTargetUrl(target) })
      else wx.showToast({ title: '内容学校无法确定', icon: 'none' })
    }

    // 延迟显示列表
    setTimeout(() => {
      this.setData({
        showList: true,
        loadingHidden: true,
      });
    }, 1500);
  },

  /**
   * 页面滚动监听
   * 刚进页面及往上滑时展开加号+放大镜搜索按钮；往下滑时收起为单个加号发布按钮
   */
  onPageScroll: function (e) {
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
      newPostCount: 0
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
    this.loadHomePin()
    this.jiazai(shuaxin)
  },

  loadHomePin() {
    const schoolId = app.getCurrentSchoolId ? app.getCurrentSchoolId() : app.currentSchool && app.currentSchool.id
    if (!schoolId) { this.setData({ homePinPost: null }); return Promise.resolve(null) }
    if (this._homePinSchoolId !== schoolId) {
      clearTimeout(this._homePinTimer)
      this._homePinSchoolId = schoolId
      this.setData({ homePinPost: null })
    }
    return homeService.getHomePinPost().then(post => {
      const currentSchoolId = app.getCurrentSchoolId ? app.getCurrentSchoolId() : app.currentSchool && app.currentSchool.id
      if (currentSchoolId !== schoolId) return null
      if (post) {
        post.isFavorite = post.isFavorite !== undefined ? !!post.isFavorite : false
        const isMazhu = post.bookmarked !== undefined ? !!post.bookmarked : !!post.isMazhu
        post.bookmarked = isMazhu
        post.isMazhu = isMazhu
      }
      this.setData({ homePinPost: post })
      if (post && Number(post.homePinnedUntil) > Date.now()) {
        this._homePinTimer = setTimeout(() => this.setData({ homePinPost: null }), post.homePinnedUntil - Date.now())
      }
      return post
    }).catch(error => {
      console.warn('首页置顶帖加载失败', error)
      const currentSchoolId = app.getCurrentSchoolId ? app.getCurrentSchoolId() : app.currentSchool && app.currentSchool.id
      if (currentSchoolId === schoolId) this.setData({ homePinPost: null })
      return null
    })
  },

  /**
   * 生命周期函数--监听页面初次渲染完成
   */
  onReady: function () {
    // 计算一周前的时间戳
    var now = new Date().getTime() // 现在的时间
    var yizhou = (now - 3600 * 7000 * 24)
    this.setData({
      yizhou: yizhou
    })

    this.getBannerList();
  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow: function () {
    this.updateSchoolSelectorState()
    this.loadHomePin()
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

    this.checkNewPosts()
    clearInterval(this._newPostTimer)
    this._newPostTimer = setInterval(() => {
      this.checkNewPosts()
    }, 60000)

    if (app.userInfo._id) {
      this.bindUserWatcher()
      if (typeof this.preloadHostAccess === 'function') this.preloadHostAccess()
    }

    // 点赞页面返回更新点赞评论浏览状态
    var index = this.data.index
    var ss_xx = this.data.ss_xx
    var reping = app.ssinfo.reping

    if (index >= 0 && reping == 2222) {
      // Safety check to prevent crash if ss_xx[index] is undefined
      if (ss_xx && ss_xx[index]) {
        ss_xx[index].ss_xx.look = app.ssinfo.looknb
        var loveinfo = app.loveinfo
        if (loveinfo == 'true') {
          ss_xx[index].love = true
          app.loveinfo = ""
        } else if (loveinfo == 'false') {
          ss_xx[index].love = false
          app.loveinfo = ""
        }
        ss_xx[index].ss_xx.huifunb = app.ssinfo.plnb
        ss_xx[index].ss_xx.dianzannb = app.ssinfo.lovenb
        if (Array.isArray(app.ssinfo.latestComments)) {
          // 仅同步合法的 V2 评论预览，且最多 3 条，彻底防范旧版内嵌评论污染首页
          const validV2Comments = app.ssinfo.latestComments
            .filter(c => c && (c.commentId || (typeof c.pinglunID === 'string' && !/^\d+$/.test(c.pinglunID))))
            .slice(0, 3);
          ss_xx[index].ss_xx.huifunr = validV2Comments;
          app.ssinfo.latestComments = null;
        }
        this.setData({
          ss_xx: ss_xx,
        })
      } else {
        console.warn("Index out of bounds or ss_xx undefined:", index);
      }
    }

    // 跨页面状态同步 (点赞、收藏、马住等)
    if (Array.isArray(this.data.ss_xx) && this.data.ss_xx.length > 0) {
      const { changed, list } = postService.applyPostState(this.data.ss_xx)
      if (changed) {
        this.setData({ ss_xx: list })
      }
    }

    if (this.data.homePinPost && this.data.homePinPost._id) {
      const pinState = postService.getPostState(this.data.homePinPost._id)
      if (pinState) {
        const patch = {}
        if (pinState.bookmarked !== undefined && (this.data.homePinPost.bookmarked !== pinState.bookmarked || this.data.homePinPost.isMazhu !== pinState.bookmarked)) {
          patch['homePinPost.bookmarked'] = pinState.bookmarked
          patch['homePinPost.isMazhu'] = pinState.bookmarked
        }
        if (pinState.love !== undefined && this.data.homePinPost.love !== pinState.love) {
          patch['homePinPost.love'] = pinState.love
        }
        if (Object.keys(patch).length > 0) this.setData(patch)
      }
    }

    // 消息与红点由 app 的用户实时监听统一同步，避免每次显示首页再读取同一用户文档。
  },

  updateSchoolSelectorState() {
    const school = app.currentSchool || {}
    this.setData({
      schoolSelectorVisible: schoolSelectorFeature.isEnabled(),
      currentSchoolName: school.name || school.shortName || school.id || ''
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
   * 点击 tab 时触发（双击首页图标回到页面顶部）
   */
  onTabItemTap(item) {
    if (wx.vibrateShort) {
      wx.vibrateShort();
    }
    try {
      if (typeof wx.removeTabBarBadge === 'function') {
        wx.removeTabBarBadge({ index: 0 })
      }
      if (typeof wx.hideTabBarRedDot === 'function') {
        wx.hideTabBarRedDot({ index: 0 })
      }
    } catch (e) {}
    const now = Date.now();
    if (this._lastTabTapTime && (now - this._lastTabTapTime < 350)) {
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
    clearTimeout(this._publishBannerTimer)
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
        title = '在梅院黑市发现了一条动态，快来看看！';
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
      title: "刚刚在梅院黑市看到个帖子，真是绝了！",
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
        title = '在梅院黑市发现了一条动态，快来看看！';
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

    homeService.getPosts({ orderMode: zuixinorzuire, since: this.data.yizhou, skip: head })
      .then(async (posts) => {
        if (!posts.length) {
          this.setData({
            jiazaizhong: false
          })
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
          var plxx = ss_xx_new[i].ss_xx.huifunr
          if (plxx && plxx.length > 0) {
            plxx.sort(function (a, b) {
              return b.pldianzannb - a.pldianzannb
            });
          }
        }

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
        this.setData({
          ss_xx: ss_xx_new,
          lastReadPostId,
          jiazaizhong: false,
        })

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
        this.setData({
          jiazaizhong: false
        })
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
      const row = (this.data.ss_xx || []).concat(this.data.ss_xx1 || [], this.data.homePinPost || []).find(item => item._id === id)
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
  },

  /**
   * 处理点赞数据
   * 判断当前用户是否已点赞
   */
  async love(e) {
    var l = e.length
    for (var i = 0; i < l; i++) {
      var yn = typeof e[i].love === 'boolean' ? (e[i].love ? 0 : -1)
        : (e[i].ss_xx.dianzanid || []).indexOf(app.userInfo.userId)
      if (yn == -1) {
        e[i].love = false
      } else {
        e[i].love = true
      }
    }
    return e
  },




  /**
   * 点赞帖子
   */
  dianzan(e) {
    var _id = app.userInfo.userId
    var id = e.currentTarget.dataset.id
    var index = e.currentTarget.dataset.index
    var post = index === -1 ? this.data.homePinPost : this.data.ss_xx[index]
    if (!post || post._id !== id) return

    var obj = wx.getLaunchOptionsSync()

    if (obj.scene == 1154) {
      wx.showToast({
        title: '前往小程序👇',
        icon: 'none',
        duration: 2000,
      })
      return
    }

    if (app.userInfo.userinfo.login != true) {
      wx.showModal({
        title: '提示',
        content: '登录后才可进行此操作！是否进行授权登录？',
        showCancel: true,
        confirmText: '是',
        confirmColor: '#000000',
        cancelText: '否',
        cancelColor: '#FF4D49',
        success(res) {
          if (res.confirm) {
            wx.switchTab({ url: "../my/wd/wd" })
          }
        }
      })
      return
    }

    // 获取通知数据
    var time = new Date().getTime()
    var name = app.userInfo.userinfo.username
    var photo = app.userInfo.userinfo.userphoto
    var lzid = post._openid
    var ywnr = post.ss_xx.nr

    postService.toggleLike({
        id: id,
        schoolId: post.schoolId || post.ss_xx.schoolId,
        dzrid: _id,
        type: 'ss',
        name: name,
        photo: photo,
        time: time,
        lzid: lzid,
        ywnr: ywnr
    }).catch(err => console.error('点赞失败', err))

    const nextLove = !post.love
    const nextCount = Math.max(0, Number(post.ss_xx.dianzannb || 0) + (nextLove ? 1 : -1))
    const patch = {}
    const feedIndex = index === -1 ? (this.data.ss_xx || []).findIndex(item => item._id === id) : index
    if (feedIndex >= 0 && this.data.ss_xx[feedIndex] && this.data.ss_xx[feedIndex]._id === id) {
      patch[`ss_xx[${feedIndex}].love`] = nextLove
      patch[`ss_xx[${feedIndex}].ss_xx.dianzannb`] = nextCount
    }
    if (this.data.homePinPost && this.data.homePinPost._id === id) {
      patch['homePinPost.love'] = nextLove
      patch['homePinPost.ss_xx.dianzannb'] = nextCount
    }
    this.setData(patch)
  },

  /**
   * 监听数据变化处理函数
   */
  jiantingchuli(e) {
    if (!e || !Array.isArray(e)) {
      console.error('无效的消息数据');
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
   * 上传此次登陆的时间
   */
  logintime() {
    var now = new Date().getTime()
    return callCloudFunction('login', { action: 'setLoginTime', logintime: now })
  },

  add() {
    // 0. 若未登录，直接到登录页面
    if (app.userInfo.userinfo.login != true) {
      wx.switchTab({
        url: '/pages/my/wd/wd'
      })
      return
    }

    // 个人资料均为可选；发布入口只保留登录和封禁检查。
    var ban = app.userInfo.ban
    if (ban == true) {
      wx.showToast({
        title: '账号被封！',
        icon: 'none',
        duration: 7000
      })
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
  addnews() {
    this.setData({
      istrue: false
    })
    var tctitle = "选择话题"
    var posttitle = "说说今天的新鲜事 "
    var choosetitle = JSON.stringify(this.data.choosetitle)
    wx.navigateTo({
      url: '../post/post?choosetitle=' + choosetitle + "&tctitle=" + tctitle + "&posttitle=" + posttitle + "&choosetitle111=请选择话题"
    })
  },

  /**
   * 跳转新订单
   */
  neworder() {
    this.setData({
      istrue: false
    })

    var posttitle = "说说你需要什么帮助（选填）"
    var tctitle = "派单类型"
    wx.navigateTo({
      url: '../post/post?neworder=' + true + "&posttitle=" + posttitle + "&tctitle=" + tctitle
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

  onPostLike(e) {
    const { item, index } = e.detail;
    const dataset = {
      index: index,
      id: item._id
    };
    this.dianzan({
      currentTarget: { dataset }
    });
  },

  updateHomeFavorite(postId, isFavorite) {
    const patch = {}
    if (this.data.homePinPost && this.data.homePinPost._id === postId) {
      patch['homePinPost.isFavorite'] = isFavorite
    }
    const feedIndex = (this.data.ss_xx || []).findIndex(item => item._id === postId)
    if (feedIndex >= 0) patch[`ss_xx[${feedIndex}].isFavorite`] = isFavorite
    if (Object.keys(patch).length > 0) this.setData(patch)
  },

  onPostFavorite(e) {
    const { item, index } = e.detail;
    if (!item || !item._id) return;

    if (!app.userInfo || !app.userInfo.userinfo || app.userInfo.userinfo.login !== true) {
      wx.showModal({
        title: '💡',
        content: '登录可进行操作，是否授权登录？',
        showCancel: true,
        confirmText: '是',
        confirmColor: '#20e606',
        cancelText: '否',
        cancelColor: '#8d8d8d',
        success(res) {
          if (res.confirm) {
            wx.switchTab({ url: '/pages/my/wd/wd' });
          }
        }
      });
      return;
    }

    const schoolId = item.schoolId || (item.ss_xx && item.ss_xx.schoolId) || (app.currentSchool && app.currentSchool.schoolId) || '';
    const ss_xx = this.data.ss_xx;
    const currentItem = index === -1 ? this.data.homePinPost : ss_xx && ss_xx[index];
    if (!currentItem || currentItem._id !== item._id) return;
    const originalFav = currentItem.isFavorite !== undefined ? !!currentItem.isFavorite : !!currentItem.bookmarked;
    const newFav = !originalFav;

    this.updateHomeFavorite(item._id, newFav);
    postService.notifyPostState(item._id, { isFavorite: newFav });
    wx.showToast({ title: newFav ? '已收藏' : '已取消收藏', icon: 'none', duration: 1000 });

    this._favTasks = this._favTasks || {};
    let task = this._favTasks[item._id];
    if (!task) {
      task = this._favTasks[item._id] = { desired: newFav, inFlight: false, committed: originalFav };
    } else {
      task.desired = newFav;
    }

    if (task.inFlight) return;
    task.inFlight = true;

    (async () => {
      try {
        while (true) {
          const target = task.desired;
          const res = await postService.toggleFavorite({
            id: item._id,
            schoolId: schoolId,
            postType: item.postType || 'ss'
          });
          const serverFav = res && res.isFavorite !== undefined ? res.isFavorite : target;
          task.committed = serverFav;

          if (task.desired !== serverFav) continue;

          const nowItem = this.data.homePinPost && this.data.homePinPost._id === item._id
            ? this.data.homePinPost : (this.data.ss_xx || []).find(row => row._id === item._id);
          if (nowItem && nowItem.isFavorite !== serverFav) {
            this.updateHomeFavorite(item._id, serverFav);
            postService.notifyPostState(item._id, { isFavorite: serverFav });
          }
          break;
        }
      } catch (err) {
        console.error('首页收藏请求失败:', err);
        this.updateHomeFavorite(item._id, task.committed);
        postService.notifyPostState(item._id, { isFavorite: task.committed });
        task.desired = task.committed;
        wx.showToast({ title: '操作失败，请重试', icon: 'none' });
      } finally {
        task.inFlight = false;
      }
    })();
  },

  updateHomeMazhu(postId, bookmarked) {
    const patch = {}
    if (this.data.homePinPost && this.data.homePinPost._id === postId) {
      patch['homePinPost.bookmarked'] = bookmarked
      patch['homePinPost.isMazhu'] = bookmarked
    }
    const feedIndex = (this.data.ss_xx || []).findIndex(item => item._id === postId)
    if (feedIndex >= 0) {
      patch[`ss_xx[${feedIndex}].bookmarked`] = bookmarked
      patch[`ss_xx[${feedIndex}].isMazhu`] = bookmarked
    }
    if (Object.keys(patch).length > 0) this.setData(patch)
  },

  // 首页马住（与详情页 mazhu 行为一致：乐观更新 + 连击收敛 + 失败回滚）
  onPostMazhu(e) {
    const { item, index } = (e && e.detail) || {};
    if (!item || !item._id) return;

    const launch = wx.getLaunchOptionsSync ? wx.getLaunchOptionsSync() : {};
    if (launch && launch.scene == 1154) {
      wx.showToast({ title: '前往小程序👇', icon: 'none', duration: 2000 });
      return;
    }

    if (!app.userInfo || !app.userInfo.userinfo || app.userInfo.userinfo.login !== true) {
      wx.showModal({
        title: '💡',
        content: '登录可进行操作，是否授权登录？',
        showCancel: true,
        confirmText: '是',
        confirmColor: '#20e606',
        cancelText: '否',
        cancelColor: '#8d8d8d',
        success(res) {
          if (res.confirm) wx.switchTab({ url: '/pages/my/wd/wd' });
        }
      });
      return;
    }
    if (app.userInfo.ban === true) {
      wx.showToast({ title: '账号被封！', icon: 'none' });
      return;
    }

    const currentItem = index === -1 ? this.data.homePinPost : (this.data.ss_xx || [])[index];
    if (!currentItem || currentItem._id !== item._id) return;

    const lzid = currentItem.ss_xx && currentItem.ss_xx.lzid;
    if (app.userInfo.userId && lzid && app.userInfo.userId === lzid) {
      wx.showToast({ title: '自己的帖子无需马住', icon: 'none' });
      return;
    }

    const schoolId = utils.getPostSchoolId(currentItem) || (app.getCurrentSchoolId && app.getCurrentSchoolId()) || '';
    if (!schoolId) {
      wx.showToast({ title: '内容学校无法确定', icon: 'none' });
      return;
    }

    const original = !!(currentItem.bookmarked || currentItem.isMazhu);
    const next = !original;

    this.updateHomeMazhu(item._id, next);
    postService.notifyPostState(item._id, { bookmarked: next });
    wx.showToast({ title: next ? '已马' : '弃坑', icon: 'none', duration: 1000 });

    this._mazhuTasks = this._mazhuTasks || {};
    let task = this._mazhuTasks[item._id];
    if (!task) {
      task = this._mazhuTasks[item._id] = { desired: next, inFlight: false, committed: original };
    } else {
      task.desired = next;
    }
    if (task.inFlight) return;
    task.inFlight = true;

    (async () => {
      try {
        while (true) {
          const target = task.desired;
          // 云端 dianzan(type:'mazhu') 为切换语义，仅在期望与已提交状态不同时调用
          if (target === task.committed) break;
          const res = await postService.bookmarkPost(item._id, schoolId);
          const serverState = res && res.bookmarked !== undefined ? !!res.bookmarked : target;
          task.committed = serverState;
          if (task.desired !== serverState) continue;
          break;
        }
        this.updateHomeMazhu(item._id, task.committed);
        postService.notifyPostState(item._id, { bookmarked: task.committed });
      } catch (err) {
        console.error('首页马住失败，回滚状态:', err);
        this.updateHomeMazhu(item._id, task.committed);
        postService.notifyPostState(item._id, { bookmarked: task.committed });
        task.desired = task.committed;
        wx.showToast({ title: '操作失败，请重试', icon: 'none' });
      } finally {
        task.inFlight = false;
      }
    })();
  },


  onPostImageLoad(e) {
    // Component emits: { index0, index1 }
    // index.js expects: e.currentTarget.dataset.index0, .index1
    // Note: post-item emits index0 as the item index, and index1 as the image index
    const { index0, index1 } = e.detail;
    if (Number(index0) === -1) {
      const images = this.data.homePinPost && this.data.homePinPost.ss_xx && this.data.homePinPost.ss_xx.tp2
      if (Array.isArray(images) && images[index1]) {
        this.setData({ [`homePinPost.ss_xx.tp2[${index1}].loaded`]: true })
      }
      return
    }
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

  // 点击新帖悬浮气泡刷新
  refreshNewPosts() {
    this.scrollToTop()
    this.shuaxin()
  },

  // 平滑滚动回顶部
  scrollToTop() {
    if (typeof wx.pageScrollTo === 'function') {
      wx.pageScrollTo({ scrollTop: 0, duration: 300 })
    }
  },

})
