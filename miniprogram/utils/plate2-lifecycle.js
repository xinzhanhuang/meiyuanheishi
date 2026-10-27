const app = getApp()
const utils = require('./util')
const postService = require('../services/post-service')
const referralService = require('../services/referral-service')

module.exports = {

  onLoad: function (options) {
  referralService.capture(options)
  const target = utils.getPostTarget(options, 'ss');
  if (!target.schoolId) {
    target.schoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) || (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || '';
  }
  if (!target.schoolId) {
    wx.showToast({ title: '内容学校无法确定', icon: 'none' });
    return;
  }
  if (target.source === 'share' && app.setCurrentSchoolId && app.getCurrentSchoolId() !== target.schoolId) {
    app.setCurrentSchoolId(target.schoolId, { reason: 'share' });
  }
  this.commentId = target.replyId || target.commentId;
  this._locateTarget = {
    postId: target.postId,
    commentId: target.commentId,
    replyId: target.replyId,
    schoolId: target.schoolId
  };
  if (options.autoEdit === '1' || options.autoEdit === 'true') {
    this._autoEdit = true;
  }
  if (typeof this.loadIdentityState === 'function') this.loadIdentityState();
  if (typeof this.syncIdentitiesQuietly === 'function') this.syncIdentitiesQuietly();
  // Initialize window metrics for top-based positioning
  const sys = wx.getSystemInfoSync();
  this.windowHeight = sys.windowHeight;
  this.windowWidth = sys.windowWidth;
  // Calculate input panel height (200rpx) in pixels
  this.inputPanelHeight = 200 * (sys.windowWidth / 750);
  console.log('[Debug] WindowHeight:', this.windowHeight, 'PanelHeight:', this.inputPanelHeight);

  var that = this;
  let alldibutitle = this.data.alldibutitle;
  let randomIndex = Math.floor(Math.random() * alldibutitle.length);
  var dibutitle = alldibutitle[randomIndex];
  var id = target.postId;

  if (options.zuiress_xx1) {
    var zuiress_xx1 = JSON.parse(decodeURIComponent(options.zuiress_xx1));
  } else {
    var zuiress_xx1 = app.zuiress_xx1 || false;
  }

  if (options.choosetitle1) {
    var choosetitle1 = JSON.parse(decodeURIComponent(options.choosetitle1));
  } else {
    var choosetitle1 = app.choosetitle1 || false;
  }

  postService.incrementView(id, target.liuyan ? 'tj' : 'ss')
    .catch(error => console.warn('浏览计数更新失败', error));

  app.fxssid = id;
  app.fxSchoolId = target.schoolId;
  var fenxiang = options.fenxiang || 'false';
  app.fenxiang = fenxiang;
  var love = options.love || '';
  var reping = options.reping || '';
  var liuyan = options.liuyan || 'false';
  var takeorderid1 = options.takeorderid || '';
  var lzopenid = options.openid || '';
  var lzid = options.lzid || '';
  var DONOT = options.DONOT === undefined ? this.data.DONOT : options.DONOT;
  var systeminfo = wx.getWindowInfo();

  if (options.heishiweixin) {
    var heishiweixin = options.heishiweixin;
  } else {
    var heishiweixin = app.heishiweixin || '';
  }

  // 使用 sort 方法和 Math.random 打乱数组顺序
  if ((options.fenxiang === 'true' || options.fenxiang === 'ture') && options.bannerList2) {
    var bannerList2 = JSON.parse(decodeURIComponent(options.bannerList2));
  } else {
    var bannerList1 = app.bannerList2;
    if (bannerList1) {
      var bannerList2 = bannerList1.sort(() => Math.random() - 0.5);
    } else {
      var bannerList2 = false;
    }
  }

  this.setData({
    bannerList2,
    dibutitle,
    movehight: systeminfo.windowHeight,
    movehight2: systeminfo.windowHeight - 150,
    heishiweixin,
    msgnb: app.userInfo.msgnb,
  });

  if (liuyan == 'true') {
    console.log('留言真');
    this.setData({
      liuyan: true,
      ku: 'tj'
    });
  }
  // 分享参数仅用于导航，不参与权限判断；详情接口会返回可信授权状态。
  var orderlzid = false;

  const cachedPostState = (postService && typeof postService.getPostState === 'function') ? postService.getPostState(id) : null;
  if (love == 'true') {
    var dianzan = true;
  } else if (love == 'false') {
    var dianzan = false;
  } else if (cachedPostState && cachedPostState.love !== undefined) {
    var dianzan = cachedPostState.love;
  } else {
    var dianzan = -1;
  }

  if (fenxiang == 'false') {
    var zuiress_zhuanfa = options.zuiress_xx1 || false;
  } else {
    var zuiress_zhuanfa = false;
  }

  const isFavorite = (cachedPostState && cachedPostState.isFavorite !== undefined) ? cachedPostState.isFavorite : false;
  let PDMazhu = (cachedPostState && cachedPostState.bookmarked !== undefined) ? cachedPostState.bookmarked : false;

  const currentUserId = (app.userInfo && (app.userInfo.userId || app.userInfo._id)) || '';
  const previewPost = (postService && typeof postService.consumePreviewPost === 'function')
    ? postService.consumePreviewPost(id, target.schoolId, currentUserId)
    : null;

  let previewMode = false;
  let detailVerified = false;
  let commentsLoading = true;
  let authorSchoolVisible = false;
  let authorSchoolLabel = '';
  let previewOptions = [];

  const initialSetData = {
    DONOT,
    choosetitle1,
    zuiress_xx1,
    zuiress_zhuanfa: zuiress_zhuanfa,
    fenxiang,
    openlocationtitle: options.openlocationtitle || '',
    takeorderid1: takeorderid1,
    dianzan: dianzan,
    isFavorite,
    PDMazhu,
    id,
    reping,
    openid: lzopenid,
    lzid,
    orderlzid,
    lzopenid,
    schoolId: target.schoolId,
    hostEntry: target.source === 'admin',
    source: target.source || 'home',
    previewMode,
    detailVerified,
    commentsLoading
  };
  this.source = target.source || 'home';

  if (previewPost) {
    previewMode = true;
    detailVerified = false;
    commentsLoading = true;

    if (dianzan === -1 && previewPost.love !== undefined) {
      dianzan = previewPost.love;
      initialSetData.dianzan = dianzan;
    }
    if ((!cachedPostState || cachedPostState.bookmarked === undefined) && previewPost.bookmarked !== undefined) {
      PDMazhu = previewPost.bookmarked;
      initialSetData.PDMazhu = PDMazhu;
    }

    const authorSchoolId = utils.getAuthorSchoolId(previewPost);
    const currentBrowsingSchoolId = target.schoolId || (app && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) || '';
    const isSameSchool = Boolean(currentBrowsingSchoolId && authorSchoolId === currentBrowsingSchoolId);
    authorSchoolVisible = Boolean(authorSchoolId) && !isSameSchool;
    authorSchoolLabel = authorSchoolVisible ? utils.getSchoolLabel(authorSchoolId) : '';

    if (Array.isArray(previewPost.voteOption) && previewPost.voteOption.length > 0) {
      previewOptions = previewPost.voteOption.map((opt, idx) => ({
        voteOption: typeof opt === 'object' && opt ? opt : { option: String(opt || '') },
        voteNumber: 0,
        _id: `preview_${idx}`
      }));
    }

    initialSetData.previewMode = true;
    initialSetData.detailVerified = false;
    initialSetData.commentsLoading = true;
    initialSetData.ss_xx = previewPost;
    initialSetData.loadingHidden = true;
    initialSetData.authorSchoolVisible = authorSchoolVisible;
    initialSetData.authorSchoolLabel = authorSchoolLabel;
    if (previewOptions.length > 0) {
      initialSetData.options = previewOptions;
    }
  }

  this.setData(initialSetData);

  // 分享入口可先看公开内容；学校上下文必须在请求前写入页面。
  if (options.fenxiang === 'true' || options.fenxiang === 'ture') {
    this._initialLoaded = true;
    this.jiazai(id);
  }

  // 键盘弹起
  this.setChatListHeight();
  wx.onKeyboardHeightChange(res => {
    console.log(res.height, 'kkkk');

    if (res.height > 0) {
      this.setData({
        keyboardHeight: res.height,
        keyboardwidth: true,
        showKeyboardMask: true  // 键盘弹起，显示遮罩
      });
    } else {
      this.setData({
        keyboardHeight: res.height,
        keyboardwidth: false,
        activeReplyId: '',  // 键盘关闭，清除高亮
        showKeyboardMask: false  // 键盘收起，隐藏遮罩
      });
    }

    this.setChatListHeight();
  });

  const applyUserState = () => {
    this.setData({
      _openid: '',
      id,
      _id: app.userInfo._id,
      isAdmin: false
    });
  };

  // 判断是否为分享来的
  if (options.fenxiang === "true" || options.fenxiang === "ture") {
    if (app.userInfo._id) {
      applyUserState();
    } else {
      app.ensureCurrentUser({ create: true }).then((user) => {
          if (user) {
            app.applyCurrentUser(user);
            app.startUserWatcher();
          }
          if (app.userInfo._id) return applyUserState();
          app.setPendingPostTarget(Object.assign({}, target, { source: target.source || 'share' }));
          wx.showToast({ title: '还未登录', icon: 'none', duration: 1500 });
        }).catch((err) => {
          app.setPendingPostTarget(Object.assign({}, target, { source: target.source || 'share' }));
          console.warn('分享入口登录状态读取失败', err);
        });
    }
  } else {
    applyUserState();
    this._initialLoaded = true;
    this.jiazai(id);
  }

},

  onShow: function () {
    // 1. 检查是否存在必要的显式刷新标记（如外部管理操作或强制刷新信号）
    const shouldRefresh = Boolean(
      this._needRefreshOnShow ||
      (app && app.needRefreshPostDetail && (app.needRefreshPostDetail === this.data.id || app.needRefreshPostDetail === true))
    );

    // 2. 检查是否已有当前帖子有效数据
    const hasExistingData = Boolean(
      this.data.ss_xx &&
      this.data.ss_xx !== 0 &&
      (this.data.ss_xx._id === this.data.id || (this.data.ss_xx.ss_xx && this.data.ss_xx._id === this.data.id))
    );

    if (shouldRefresh) {
      // 消费刷新标记
      this._needRefreshOnShow = false;
      if (app && app.needRefreshPostDetail) {
        if (app.needRefreshPostDetail === this.data.id || app.needRefreshPostDetail === true) {
          app.needRefreshPostDetail = null;
        }
      }
      // 明确需要刷新时采用静默更新，保留现有列表，不让评论区切换到 loading 态
      if (this.data.id && this.data.schoolId) {
        this.jiazai(this.data.id, { silent: true });
      }
    } else if (!hasExistingData && !this._initialLoaded && !this._detailShown && this.data.id && this.data.schoolId) {
      // 仅在首次展示且此前未经过 onLoad 发起加载时兜底触发（普通从二级页面返回时已有数据，直接跳过 jiazai）
      this._initialLoaded = true;
      this.jiazai(this.data.id);
    }

    this._detailShown = true;

    // 3. 保留已有的身份状态与马甲同步逻辑
    if (typeof this.loadIdentityState === 'function') this.loadIdentityState();
    if (typeof this.syncIdentitiesQuietly === 'function') this.syncIdentitiesQuietly();
  },

  onUnload: function () {
    this._isPageUnloaded = true;
    if (this._highlightTimer) {
      clearTimeout(this._highlightTimer);
      this._highlightTimer = null;
    }
    this._locateToken = (this._locateToken || 0) + 1;
  },

  onPageScroll(e) {
    if (this.data.focus) {
      // Throttle log? For debugging now, just log.
      console.log('[Debug] Scroll:', e.scrollTop, 'KeyboardH:', this.data.keyboardHeight);
    }
  },

  /**
   * 按进入来源安全定向返回 (PROJECT.md 6.3 规范)
   */
  navigateBackBySource() {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
      return;
    }
    const source = this.source || (this.data && this.data.source) || 'home';
    if (source === 'message') {
      wx.switchTab({ url: '/pages/message/index/index' });
    } else if (source === 'profile' || source === 'favorite') {
      wx.switchTab({ url: '/pages/my/wd/wd' });
    } else {
      wx.switchTab({ url: '/pages/index/index' });
    }
  }
}
