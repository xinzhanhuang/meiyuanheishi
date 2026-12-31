const app = typeof getApp === 'function' ? getApp() : {}
const utils = require('./util')
const postService = require('../services/post-service')
const referralService = require('../services/referral-service')
const slotService = require('../services/slot-service')
const placeholderModule = require('./plate2-comment-placeholder') || {}
const getRandomCommentPlaceholder = typeof placeholderModule.getRandomCommentPlaceholder === 'function'
  ? placeholderModule.getRandomCommentPlaceholder
  : () => '留下你的评论吧'

module.exports = {

  onLoad: function (options) {
    try { require('./theme').applyThemeToPage(this); } catch (_) {}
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
  // 后台静默预下载该校群聊二维码（覆盖正常进入及分享转发冷启动场景，点“进入群聊”时秒出图）
  try {
    const schoolService = require('../services/school-service');
    if (typeof schoolService.preloadCommunityQrCode === 'function') {
      schoolService.preloadCommunityQrCode(target.schoolId).then(localPath => {
        if (localPath && this && typeof this.setData === 'function') {
          this.setData({ heishiweixin: localPath });
        }
      }).catch(() => {});
    }
  } catch (_) {}
  this.commentId = target.replyId || target.commentId;
  this._locateTarget = {
    postId: target.postId,
    commentId: target.commentId,
    replyId: target.replyId,
    schoolId: target.schoolId
  };

  // 只要用户点进帖子了，该帖子的所有通知（系统通知与互动消息）默认标为已读
  const currentPostId = target.postId || (options && (options.id || options.postId)) || '';
  if (currentPostId) {
    try {
      const messageService = require('../services/message-service');
      const changed = messageService.markPostMessagesLocallyRead(app.userInfo, currentPostId);
      if (changed) {
        if (typeof app.refreshVisibleMessages === 'function') {
          app.refreshVisibleMessages(false);
        } else if (typeof app.refreshMessageBadge === 'function') {
          app.refreshMessageBadge();
        }
      }
      if (changed && typeof wx.cloud === 'object' && typeof wx.cloud.callFunction === 'function') {
        wx.cloud.callFunction({
          name: 'login',
          data: { action: 'markMessageRead', postId: currentPostId }
        }).catch(() => {});
      }
    } catch (_) {}
  }

  if (options.autoEdit === '1' || options.autoEdit === 'true') {
    this._autoEdit = true;
  }
  if (options.draftText) {
    const draftContent = decodeURIComponent(options.draftText);
    const isReply = options.isReply === '1' || options.isReply === 'true' || Boolean(options.replyContext) || Boolean(options.replyTargetName);
    let replyTargetName = options.replyTargetName ? decodeURIComponent(options.replyTargetName) : '';
    let replyContext = null;
    if (options.replyContext) {
      try {
        replyContext = JSON.parse(decodeURIComponent(options.replyContext));
      } catch (_) {}
    }
    if (!replyContext && app && app._pendingReplyDraftContext) {
      replyContext = app._pendingReplyDraftContext;
      app._pendingReplyDraftContext = null;
    }
    if (replyContext && replyContext.targetName && !replyTargetName) {
      replyTargetName = replyContext.targetName;
    }

    const draftState = {
      wbnr: draftContent,
      focus: true,
      currentCursor: draftContent.length
    };

    if (isReply) {
      const targetDisplayName = replyTargetName || (replyContext && replyContext.targetName) || '校园用户';
      draftState.input = '回复 ' + targetDisplayName;
      const rootCommentId = (replyContext && replyContext.rootCommentId) || (options.rootCommentId ? decodeURIComponent(options.rootCommentId) : '') || '';
      const replyToCommentId = (replyContext && replyContext.replyToCommentId) || (options.replyToCommentId ? decodeURIComponent(options.replyToCommentId) : '') || rootCommentId;

      draftState.xx = (replyContext && replyContext.xx) || {
        name: targetDisplayName,
        lv0: rootCommentId,
        id: replyToCommentId,
        targetPinglunId: replyToCommentId,
        lv: 1
      };
      draftState.huifub = (replyContext && replyContext.huifub) || {
        rootCommentId: rootCommentId,
        replyToCommentId: replyToCommentId,
        replyToTarget: (replyContext && replyContext.replyToTarget) || { nickname: targetDisplayName }
      };
      if (replyContext && replyContext.parentIdx !== undefined) {
        draftState.index = replyContext.parentIdx;
      }
      if (replyContext && replyContext.activeReplyId) {
        draftState.activeReplyId = replyContext.activeReplyId;
      }
      this._pendingDraftReplyContext = {
        rootCommentId,
        replyToCommentId,
        targetDisplayName,
        replyContext
      };
    } else {
      draftState.input = draftContent ? '修改草稿后发送...' : getRandomCommentPlaceholder();
    }

    this.setData(draftState);

    setTimeout(() => {
      try {
        wx.showToast({
          title: isReply ? `已恢复对 @${replyTargetName || '该用户'} 的回复草稿` : '已为您恢复评论草稿',
          icon: 'none',
          duration: 2000
        });
      } catch (_) {}
    }, 500);
  }
  if (typeof this.loadIdentityState === 'function') this.loadIdentityState();
  if (typeof this.syncIdentitiesQuietly === 'function') this.syncIdentitiesQuietly();
  // Initialize window metrics for top-based positioning
  const sys = (typeof wx.getSystemInfoSync === 'function') ? wx.getSystemInfoSync() : {};
  this.windowHeight = sys.windowHeight || 667;
  this.windowWidth = sys.windowWidth || 375;
  // Calculate input panel height (200rpx) in pixels
  this.inputPanelHeight = 200 * ((sys.windowWidth || 375) / 750);
  console.log('[Debug] WindowHeight:', this.windowHeight, 'PanelHeight:', this.inputPanelHeight);

  let statusBarHeight = sys.statusBarHeight || 20;
  let navTotalHeight = statusBarHeight + 44;
  if (typeof wx.getMenuButtonBoundingClientRect === 'function') {
    const rect = wx.getMenuButtonBoundingClientRect();
    if (rect && rect.top && rect.height) {
      const margin = Math.max(0, rect.top - statusBarHeight);
      navTotalHeight = statusBarHeight + rect.height + (margin * 2);
    }
  }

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

  // 兜底异步加载热帖（针对分享直达、扫码直达、通知直达等未携带缓存的场景）
  if (!zuiress_xx1 || zuiress_xx1.length <= 1) {
    try {
      const homeService = require('../services/home-service');
      if (homeService && typeof homeService.getPinnedPosts === 'function') {
        homeService.getPinnedPosts(Date.now() - 3600 * 7000 * 24).then(posts => {
          if (posts && posts.length > 0) {
            that.setData({ zuiress_xx1: posts });
            app.zuiress_xx1 = posts;
          }
        }).catch(() => {});
      }
    } catch (_) {}
  }

  if (options.choosetitle1) {
    var choosetitle1 = JSON.parse(decodeURIComponent(options.choosetitle1));
  } else {
    var choosetitle1 = app.choosetitle1 || false;
  }

  // 浏览计数已合并进 getPublicContent(action: 'detail', countView: true)，不再额外发起独立 look 云函数调用

  app.fxssid = id;
  app.fxSchoolId = target.schoolId;
  var fenxiang = options.fenxiang || 'false';
  app.fenxiang = fenxiang;
  var love = options.love || '';
  var reping = options.reping || '';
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

  // 分享携带的运营位或默认无广告（商业广告已全面升级至 Operation Slot System）
  var bannerList2 = false;
  if ((options.fenxiang === 'true' || options.fenxiang === 'ture') && options.bannerList2) {
    try {
      bannerList2 = JSON.parse(decodeURIComponent(options.bannerList2));
    } catch (_) {}
  }

  this.setData({
    bannerList2,
    dibutitle,
    movehight: systeminfo.windowHeight,
    movehight2: systeminfo.windowHeight - 150,
    heishiweixin,
    msgnb: app.userInfo.msgnb,
  });

  // 异步拉取多租户运营位投放体系 (Operation Slot System: post_detail_footer)
  try {
    const postSchoolId = target.schoolId || (app.getCurrentSchoolId && app.getCurrentSchoolId()) || '';
    slotService.getSlots(postSchoolId, 'post_detail_footer').then(slots => {
      if (Array.isArray(slots) && slots.length > 0) {
        this.setData({ bannerList2: slots });
      }
    }).catch(() => {});
  } catch (_) {}

  // 静默预拉取本校官方社群二维码，防止冷启动时点击群聊因时序读取不到
  try {
    const postSchoolId = target.schoolId || (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '') || '';
    if (!this.data.heishiweixin && postSchoolId) {
      const schoolService = require('../services/school-service');
      if (typeof schoolService.getSchoolById === 'function') {
        schoolService.getSchoolById(postSchoolId).then(sch => {
          if (sch && sch.communityQrCode && !this.data.heishiweixin) {
            this.setData({ heishiweixin: sch.communityQrCode });
          }
        }).catch(() => {});
      }
    }
  } catch (_) {}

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

  const initialSetData = {
    DONOT,
    choosetitle1,
    zuiress_xx1,
    zuiress_zhuanfa: zuiress_zhuanfa,
    navTotalHeight,
    fenxiang,
    openlocationtitle: options.openlocationtitle || '',
    takeorderid1: takeorderid1,
    dianzan: dianzan,
    isFavorite,
    bookmarked: PDMazhu,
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


    initialSetData.previewMode = true;
    initialSetData.detailVerified = false;
    initialSetData.commentsLoading = true;
    initialSetData.ss_xx = previewPost;
    initialSetData.loadingHidden = true;
    initialSetData.authorSchoolVisible = authorSchoolVisible;
    initialSetData.authorSchoolLabel = authorSchoolLabel;

    // 同步命中本地 30 天词库缓存时，与首屏预览合并为单次 setData，避免首屏二次渲染抖动
    if (typeof this.resolveAuthorCcWatermarkSync === 'function') {
      const syncLabels = this.resolveAuthorCcWatermarkSync(previewPost, target.schoolId);
      if (Array.isArray(syncLabels)) {
        initialSetData.authorCcWatermarks = syncLabels;
      }
    }
  }

  this.setData(initialSetData);
  if (previewPost && !initialSetData.authorCcWatermarks && typeof this.updateAuthorCcWatermark === 'function') {
    this.updateAuthorCcWatermark(previewPost);
  }

  // 分享入口可先看公开内容；学校上下文必须在请求前写入页面。
  if (options.fenxiang === 'true' || options.fenxiang === 'ture') {
    this._initialLoaded = true;
    this.jiazai(id);
  }

  // 键盘弹起 (内存优先缓存与防跳动机制)
  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      const cachedKbH = Number(wx.getStorageSync('duo_keyboard_height')) || 0;
      if (cachedKbH >= 180 && cachedKbH <= 500) {
        this.setData({ lastKeyboardHeight: cachedKbH });
      }
    }
  } catch (_) {}
  if (typeof this.setChatListHeight === 'function') {
    this.setChatListHeight();
  }
  this._isPageActive = true;
  this._keyboardHeightHandler = res => {
    // 若页面不在前台/已卸载，或当前打开了修改/举报/处置/马甲等弹窗，忽略全局键盘事件，避免把底部评论栏误带起
    if (
      this._isPageUnloaded ||
      this._isPageActive === false ||
      this.data.istrue ||
      this.data.showReportDialog ||
      this.data.showRestrictionModal ||
      this.data.showPostModerationModal ||
      this.data.showIdentitySheet ||
      this.data.showCreateMaskModal
    ) {
      return;
    }

    const nextH = Number(res && res.height) || 0;

    if (nextH > 0) {
      const consumePendingScroll = () => {
        if (!this._pendingScrollReplyId) return;
        const targetId = this._pendingScrollReplyId;
        this._pendingScrollReplyId = null;
        if (this._pendingScrollTimer) {
          clearTimeout(this._pendingScrollTimer);
          this._pendingScrollTimer = null;
        }
        if (typeof this.scrollToReplyTarget === 'function') {
          this.scrollToReplyTarget(targetId, nextH);
        }
      };

      // 若当前页面高度与状态已经完全对齐，跳过重复的大规模 setData
      if (this.data.isInputExpanded && this.data.keyboardHeight === nextH && this.data.showKeyboardMask && !this.data.showEmojiPanel) {
        consumePendingScroll();
        return;
      }
      const kbUpdate = {
        isInputExpanded: true,
        keyboardHeight: nextH,
        lastKeyboardHeight: nextH,
        keyboardwidth: true,
        showEmojiPanel: false,  // 软键盘弹起时收起表情面板
        usedEmojiCurrent: 0,    // 常用表情栏回到第 1 页
        showKeyboardMask: true  // 键盘弹起，显示遮罩
      };
      this.setData(kbUpdate, consumePendingScroll);
      // 异步持久化存储，绝不在触控关键动画帧争抢 JS 主线程
      setTimeout(() => {
        try {
          if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
            wx.setStorageSync('duo_keyboard_height', nextH);
          }
        } catch (_) {}
      }, 300);
    } else {
      // 1. 若当前处于回复拉起保护期内（600ms内，真机冷启动激活输入框时的初始 0 高度抖动），坚决忽略，严禁误清空高亮和回复状态
      if (Date.now() - (this._replyTriggerTs || 0) < 600) {
        return;
      }
      // 2. 若当前正处于表情面板模式、正在触碰滑动表情栏或正在由表情面板切回键盘，忽略软键盘收起回调的二次重排，防止输入框闪烁或先关后开
      if (this.data.showEmojiPanel || (Date.now() - (this._switchingToKeyboardTs || 0) < 500) || (Date.now() - (this._touchingEmojiBarTs || 0) < 800)) {
        if (this.data.keyboardHeight !== 0) {
          this.setData({ keyboardHeight: 0, keyboardwidth: false });
        }
        return;
      }
      // 3. 1:1 对齐朵朵：若处于输入面板展开态且遮罩打开，键盘偶发 0 高度（换行/输入法切换）绝不折叠面板或清除高亮
      if (this.data.isInputExpanded && this.data.showKeyboardMask) {
        if (this.data.keyboardHeight !== 0) {
          this.setData({ keyboardHeight: 0, keyboardwidth: false });
        }
        return;
      }
      // 4. 若键盘本来就没有弹出（keyboardHeight===0），且没有处于遮罩展开态，直接忽略
      if (this.data.keyboardHeight === 0 && !this.data.showKeyboardMask) {
        return;
      }
      this.setData({
        keyboardHeight: 0,
        keyboardwidth: false,
        focus: false,
        activeReplyId: '',  // 键盘关闭，清除高亮
        showKeyboardMask: false,
        isInputExpanded: false
      });
    }
  };
  if (typeof wx !== 'undefined' && typeof wx.onKeyboardHeightChange === 'function') {
    wx.onKeyboardHeightChange(this._keyboardHeightHandler);
  }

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
    this._isPageActive = true;
    try {
      const themeService = require('./theme');
      themeService.applyThemeToPage(this);
    } catch (_) {}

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

    // 4. 检查并恢复因注册流程暂存的评论草稿（若输入框已有内容则不覆盖）
    const draftKey = 'comment_draft_' + this.data.id;
    try {
      if (!this.data.wbnr && this.data.id) {
        const savedDraft = (postService && typeof postService.getCommentDraft === 'function')
          ? postService.getCommentDraft(this.data.id)
          : wx.getStorageSync(draftKey);
        if (savedDraft && (savedDraft.text || (savedDraft.imgs && savedDraft.imgs.length))) {
          this.setData({
            wbnr: savedDraft.text || '',
            imgs: savedDraft.imgs || []
          });
        }
      }
    } catch (_) {}
  },

  onHide: function () {
    this._isPageActive = false;
  },

  onUnload: function () {
    this._isPageActive = false;
    this._isPageUnloaded = true;
    if (this._keyboardHeightHandler && typeof wx !== 'undefined' && typeof wx.offKeyboardHeightChange === 'function') {
      try { wx.offKeyboardHeightChange(this._keyboardHeightHandler); } catch (_) {}
      this._keyboardHeightHandler = null;
    }
    if (this._highlightTimer) {
      clearTimeout(this._highlightTimer);
      this._highlightTimer = null;
    }
    this._locateToken = (this._locateToken || 0) + 1;

    // 离开页面时，通过统一 postService 状态机分发最新帖子状态给各信息流页面
    try {
      const postId = this.ssid || (this.data && this.data.ssid) || '';
      const ss_xx = this.data && this.data.ss_xx;
      if (postId && ss_xx && ss_xx.ss_xx) {
        const postService = require('../services/post-service');
        postService.notifyPostState(postId, {
          love: Boolean(this.data.dianzan),
          dianzannb: ss_xx.ss_xx.dianzannb,
          huifunb: ss_xx.ss_xx.huifunb,
          look: ss_xx.ss_xx.look,
          latestComments: Array.isArray(this.data.comments) ? this.data.comments : null
        });
      }
    } catch (_) {}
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
  },

  /**
   * 计算被回复评论平滑对齐在输入框上方所需的页面目标滚动距离
   */
  calculateReplyScrollTop(params) {
    if (!params || !params.rect) return null;
    const windowHeight = Number(params.windowHeight) || 667;
    const kbHeight = Number(params.keyboardHeight) || 0;
    const inputPanelHeight = Number(params.inputPanelHeight) || 56;
    const bottomMargin = Number(params.bottomMargin) || 14;
    const topSafeOffset = Number(params.topSafeOffset) || 45;
    const currentScrollTop = Number(params.scrollTop) || 0;

    const rect = params.rect;
    const elementBottom = currentScrollTop + rect.top + rect.height;
    const elementTop = currentScrollTop + rect.top;

    // 可视区域有效底边 = 视口高 - 键盘高 - 输入框高 - 间距
    const visibleBottom = windowHeight - kbHeight - inputPanelHeight - bottomMargin;

    // 仅在目标元素被输入框遮挡，或位于顶部热帖栏后方时平滑滚动
    if (rect.bottom > visibleBottom || rect.top < topSafeOffset) {
      let target = elementBottom - visibleBottom;
      if (rect.height > (visibleBottom - topSafeOffset)) {
        target = elementTop - topSafeOffset;
      }
      target = Math.max(0, Math.round(target));
      if (Math.abs(target - currentScrollTop) > 6) {
        return target;
      }
    }
    return null;
  }
}
