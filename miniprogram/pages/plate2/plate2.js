const app = getApp();
const utils = require('../../utils/util.js');
const { errorMessage } = require('../../utils/cloud-call');
const commentMethods = require('../../utils/plate2-comments');
const shareMethods = require('../../utils/plate2-share');
const lifecycleMethods = require('../../utils/plate2-lifecycle');
const managementMethods = require('../../utils/plate2-management');
const dataMethods = require('../../utils/plate2-data');
const imageMethods = require('../../utils/plate2-images');
const interactionMethods = require('../../utils/plate2-interactions')
const commentRecovery = require('../../utils/plate2-comment-recovery')
const commentSend = require('../../utils/plate2-comment-send')
const commentManage = require('../../utils/plate2-comment-manage');
const commentService = require('../../services/comment-service');
const postService = require('../../services/post-service');
const userService = require('../../services/user-service');
const identityService = require('../../services/identity-service');
const subscribeService = require('../../services/subscribe-service');
const consciousnessCodeService = require('../../services/consciousness-code-service');
const { createIdentityMaskMethods = () => ({}) } = require('../../utils/identity-mask-sheet') || {};
const adminService = require('../../services/admin-service');
const uiModal = require('../../utils/ui-modal');
const placeholderModule = require('../../utils/plate2-comment-placeholder') || {};
const getRandomCommentPlaceholder = typeof placeholderModule.getRandomCommentPlaceholder === 'function'
  ? placeholderModule.getRandomCommentPlaceholder
  : () => '留下你的评论吧';
const isDefaultCommentPlaceholder = typeof placeholderModule.isDefaultCommentPlaceholder === 'function'
  ? placeholderModule.isDefaultCommentPlaceholder
  : (txt) => !txt || txt === '留下你的评论吧';
const emojiData = require('../../utils/emoji-data.js') || {};
const EMOJI_LIST = emojiData.EMOJI_LIST || [];
const getUsedEmojis = typeof emojiData.getUsedEmojis === 'function' ? emojiData.getUsedEmojis : () => ['😂', '🥺', '😭', '🤣', '😍', '👍', '🔥', '❤️', '🙏', '🥳'];
const getUsedEmojiGroups = typeof emojiData.getUsedEmojiGroups === 'function'
  ? emojiData.getUsedEmojiGroups
  : (list) => {
      const src = Array.isArray(list) && list.length >= 10 ? list.slice(0, 10) : ['😂', '🥺', '😭', '🤣', '😍', '👍', '🔥', '❤️', '🙏', '🥳'];
      return [src.slice(0, 5), src.slice(5, 10)];
    };
const recordUsedEmoji = typeof emojiData.recordUsedEmoji === 'function' ? emojiData.recordUsedEmoji : () => [];
const insertEmojiAtCursor = typeof emojiData.insertEmojiAtCursor === 'function'
  ? emojiData.insertEmojiAtCursor
  : (text, emoji) => ({ text: (text || '') + (emoji || ''), cursor: ((text || '') + (emoji || '')).length });
const deleteAtCursor = typeof emojiData.deleteAtCursor === 'function'
  ? emojiData.deleteAtCursor
  : (text) => {
      const next = (text || '').slice(0, -1);
      return { text: next, cursor: next.length };
    };

Page({
  ...commentMethods,
  ...shareMethods,
  ...lifecycleMethods,
  ...managementMethods,
  ...dataMethods,
  resolveAuthorCcWatermarkSync: function (post, fallbackSchoolId) {
    const res = consciousnessCodeService.resolvePostWatermarkLabels(post, {
      maxCount: 2,
      fallbackSchoolId: fallbackSchoolId || this.data.schoolId || ''
    });
    return (!res.pending && Array.isArray(res.syncLabels)) ? res.syncLabels : null;
  },
  updateAuthorCcWatermark: function (post) {
    const currentKey = (this.data.authorCcWatermarks || []).join('|');
    const res = consciousnessCodeService.resolvePostWatermarkLabels(post, {
      maxCount: 2,
      fallbackSchoolId: this.data.schoolId || '',
      onAsync: (labels, postId) => {
        const liveId = String((this.data.ss_xx && this.data.ss_xx._id) || this.data.id || '');
        if (liveId && liveId !== postId) return;
        const liveKey = (this.data.authorCcWatermarks || []).join('|');
        if (labels.join('|') !== liveKey) {
          this.setData({ authorCcWatermarks: labels });
        }
      }
    });
    if (!res.pending && Array.isArray(res.syncLabels) && res.syncLabels.join('|') !== currentKey) {
      this.setData({ authorCcWatermarks: res.syncLabels });
    }
    return Array.isArray(res.syncLabels) ? res.syncLabels : [];
  },
  ...imageMethods,
  ...interactionMethods,
  /**
   * 页面的初始数据
   */
  data: {
    showDetailBottomAd: false, // 临时关闭帖子详情页底部广告区，后续改为 true 即可恢复
    isFavorite: false,
    activeIdentity: null,
    primaryIdentity: null,
    maskList: [],
    showIdentitySheet: false,
    showCreateMaskModal: false,
    newMaskNickname: '',
    newMaskAvatar: '',
    selectedEmoji: '😄',
    emojiPickerList: identityService.EMOJI_LIST || [],
    createMaskLoading: false,
    loadingHidden: false,
    id: "",
    ss_xx: {},
    authorSchoolVisible: false,
    authorSchoolLabel: '',
    authorCcWatermarks: [],
    isover: false,
    wbnr: "",
    _id: "9999999",
    fenxiang: "false",
    dianzan: false,
    input: getRandomCommentPlaceholder(),
    focus: false,
    isInputExpanded: false,
    xx: "",
    ku: 'ss',
    reping: "",
    orderlzid: false,
    keyboardwidth: false,
    DONOT: true,
    isAdmin: false, // 是否是管理员
    showDialog: false, // 评论菜单显示 (mp-actionSheet)
    groups: [], // 菜单选项
    selectedComment: null, // 当前选中的评论数据

    imgs: [],
    Imgs: [],

    show: false,
    showReportDialog: false,
    reportReasons: [
      '违反法律或校规',
      '低俗、色情或暴力',
      '侮辱谩骂或引战',
      '商业牟利或营销引流',
      '侵犯隐私或人肉搜索'
    ],
    checkedReportIndex: -1,
    isSubmittingReport: false,
    commentDeleteRestrictVisible: false,
    commentDeleteRestrictDays: 0,
    commentDeleteRestrictUserId: '',
    hostMenuAction: '',
    hostModerationRole: '', // 当前帖子对应的治理角色：'' | 'big_host' | 'small_host' | 'hq_admin'
    hostPostPreview: null,
    hostEntry: false,
    index: [0, 0],
    sortMethod: true,

    // 键盘与表情面板
    keyboardHeight: 0,
    lastKeyboardHeight: 280,
    currentCursor: -1,
    showKeyboardMask: false,
    showEmojiPanel: false,
    usedEmojiCurrent: 0,
    usedEmojiList: getUsedEmojis(),
    usedEmojiGroups: getUsedEmojiGroups(),
    appleEmojiList: EMOJI_LIST,
    number: 1,
    option: {},
    istrue: false,

    // 订阅通知
    msgnb: [0, 0],
    // gao:750,
    tmplIds: ['x618qUyiHurNjtnixS2OqLT_pIt1a5pq_R-Hkc9lKZ4'],

    alldibutitle: ['发帖前先搜索，是黑市的基本礼仪哦～', '遇到感兴趣的帖子可以先马住～', '评论可以发图，甚至是GIF动图哦～', '举报到一定数值，帖子自动粉碎哦～',]
  },


  /**
   * 统一身份验证：检查登录与注册信息是否完善
   * @returns {boolean} true:通过 false:不通过(已弹窗暂停发送并保留草稿)
   */
  async checkFullLogin() {
    const ss_xxid = (this.data.ss_xx && this.data.ss_xx._id) || this.data.id || '';
    const contentSchoolId = this.data.schoolId || '';
    let user = (app && app.userInfo) || (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' && wx.getStorageSync('cached_user_profile')) || {};
    let info = (user && user.userinfo) || {};

    if ((!user.userId || !info.login || info.login === '未知' || info.username === '未登陆') && app && typeof app.ensureCurrentUser === 'function') {
      try {
        const fetched = await app.ensureCurrentUser({ create: true });
        if (fetched) {
          user = fetched;
          info = (user && user.userinfo) || {};
        }
      } catch (_) {}
    }
    const isLogged = info.login === true;
    
    // 检查必填项：头像、昵称、电话、学校
    const profileStatus = (userService && typeof userService.checkRequiredProfile === 'function')
      ? userService.checkRequiredProfile(user)
      : { isComplete: Boolean(user.registrationCompleted === true || user.schoolId || user.homeSchoolId) };

    // 未登录或未完成必填项
    if (!isLogged || !profileStatus.isComplete) {
      // 1. 暂存当前评论草稿（文本与图片），双重保障绝不丢失
      const draftText = this.data.wbnr || '';
      const draftImgs = this.data.imgs || [];
      if (ss_xxid && (draftText || (draftImgs && draftImgs.length > 0))) {
        try {
          if (postService && typeof postService.saveCommentDraft === 'function') {
            postService.saveCommentDraft(ss_xxid, {
              text: draftText,
              imgs: draftImgs,
              time: Date.now()
            });
          } else {
            wx.setStorageSync('comment_draft_' + ss_xxid, {
              text: draftText,
              imgs: draftImgs,
              time: Date.now()
            });
          }
        } catch (_) {}
      }

      // 2. 暂停发送并弹窗提醒
      let content = '请先完善个人注册信息（头像、昵称、电话、学校为必填项），填写后即可发表评论';
      if (!isLogged) {
        content = '请先登录并完善个人资料，完成后即可发表评论';
      } else if (profileStatus.missingText) {
        content = `请先完善必填信息【${profileStatus.missingText}】，完成后即可发表评论`;
      }

      if (typeof wx !== 'undefined' && typeof wx.showModal === 'function') {
        wx.showModal({
          title: '提示',
          content: content,
          showCancel: true,
          confirmText: '去完善',
          confirmColor: '#384f8f',
          cancelText: '取消',
          cancelColor: '#8d8d8d',
          success(res) {
            if (res.confirm && typeof wx.navigateTo === 'function') {
              // 使用 navigateTo 跳转个人信息页，保留当前页面栈与输入框草稿！
              wx.navigateTo({
                url: '/pages/my/set/set'
              });
            }
          }
        });
      } else if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: content, icon: 'none' });
      }
      return false;
    }

    return true;
  },


  isPostModeratedHidden() {
    const post = this.data.ss_xx;
    return Boolean(
      this.data.isModeratedHidden ||
      (post && (post.isModeratedHidden || (post.ss_xx && post.ss_xx.isModeratedHidden) || post.status === 'hidden' || post.moderationStatus === 'hidden'))
    );
  },

  handleActionDisabled(e) {
    const type = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.type) || 'action';
    const actionNameMap = {
      share: '分享',
      mazhu: '马住',
      collect: '收藏',
      like: '点赞',
      comment: '评论'
    };
    const act = actionNameMap[type] || '操作';
    wx.showToast({
      title: `该内容已被处理隐藏，暂不支持${act}`,
      icon: 'none'
    });
  },

  /**
   * 右上角弹窗显示/隐藏
   */
  show: function () {
    if (this.isPostModeratedHidden()) {
      wx.showToast({
        title: '该内容已被处理隐藏，不支持更多操作',
        icon: 'none'
      });
      return;
    }
    // 如果show值为true，则更改为false 反之设置true
    if (this.data.show) {
      this.setData({
        show: false
      });
    } else {
      this.setData({
        show: true
      });
      if (this.data.id && this.data.schoolId &&
          this.data.ss_xx && this.data.ss_xx.ss_xx &&
          !(this.data.ss_xx.ss_xx.orderdetail || {}).openlocationtitle) this.loadHostMenuAccess();
    }
  },

  /**
   * 状态修改（活动结束/删除）
   */
  deleteistrue: function () {
    var _id = (app.userInfo && (app.userInfo.userId || app.userInfo._id)) || '';
    // 仅允许发帖人本人或总部管理员修改状态/删除；大小主持人不可借此入口修改他人原帖状态
    var isHq = this.data.isAdmin === true || this.data.hostModerationRole === 'hq_admin';
    var postLzid = this.data.ss_xx && this.data.ss_xx.ss_xx ? this.data.ss_xx.ss_xx.lzid : '';
    var isOwner = Boolean(this.data.isOwner || (this.data.ss_xx && (this.data.ss_xx.isOwner || this.data.ss_xx.isMine)) || (_id && postLzid && _id == postLzid));

    if (isHq || isOwner) {
      let groups = [];
      // 判断是 跑腿/订单 还是 普通帖子/活动
      const openlocationtitle = this.data.ss_xx.ss_xx.orderdetail.openlocationtitle;

      if (openlocationtitle) {
        // 订单逻辑 takingorder
        const isTaken = this.data.ss_xx.ss_xx.orderdetail.takeorder;
        groups.push({
          text: isTaken ? '恢复派单' : '派单结束',
          value: 'toggle_status'
        });
      } else {
        // 活动逻辑 isover
        const isOver = this.data.ss_xx.ss_xx.isover;
        groups.push({
          text: isOver ? '活动恢复' : '活动结束',
          value: 'toggle_status'
        });
      }

      // 删除选项
      groups.push({ text: '删除帖子', type: 'warn', value: 'delete_post' });

      this.setData({
        showDialog: true,
        groups: groups,
        show: false
      });

      if (typeof wx !== 'undefined' && typeof wx.showActionSheet === 'function') {
        wx.showActionSheet({
          itemList: groups.map(g => g.text),
          showCancel: false,
          success: (res) => {
            const selected = groups[res.tapIndex];
            if (selected) {
              this.btnClick({ detail: selected });
            }
          },
          fail: () => {
            this.setData({ showDialog: false });
          }
        });
      }

    } else {
      this.show();
      wx.showToast({
        title: '无权修改',
        icon: 'none',
        duration: 800
      });
    }
  },

  /**
   * 修改信息提交
   */
  /**
   * 通用输入绑定
   */
  bindFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value;
    const path = `ss_xx.ss_xx.orderdetail.${field}`;
    this.setData({
      [path]: value
    });
  },

  /**
   * 修改信息提交
   */
  async changewbnrtijiao() {
    return commentSend.changewbnrtijiao.call(this, { commentService, postService, userService, identityService, adminService, utils })
  },


  /**
   * 关闭弹窗
   */
  closeDialog: function () {
    this.setData({
      istrue1: false,

    });

    // 2️⃣ 0.5 秒后移除 DOM
    setTimeout(() => {
      this.setData({
        istrue: false
      });
    }, 400); // 👈 0.3 秒
  },

  /**
   * 打开修改信息弹窗
   */
  async openchangeinformation() {
    var _id = (app.userInfo && (app.userInfo.userId || app.userInfo._id)) || '';
    // 仅允许发帖人本人或总部管理员唤起原帖编辑弹窗；大小主持人走违规处置而不改写原帖
    var mine = this.data.isAdmin === true || this.data.hostModerationRole === 'hq_admin';

    // 条件：2.自己的帖子。3.自己是管理员/主持人
    var postLzid = this.data.ss_xx && this.data.ss_xx.ss_xx ? this.data.ss_xx.ss_xx.lzid : '';
    var isOwner = Boolean(this.data.isOwner || (this.data.ss_xx && (this.data.ss_xx.isOwner || this.data.ss_xx.isMine)) || (_id && postLzid && _id == postLzid));

    // 如果未判定为作者本人且页面数据尚未置入管理员状态，异步兜底检查是否为总部管理员
    if (!mine && !isOwner) {
      try {
        const adminService = require('../../services/admin-service');
        const syncCtx = typeof adminService.getContextSync === 'function' ? adminService.getContextSync() : null;
        let v2 = syncCtx && syncCtx.v2;
        if (!v2 && typeof adminService.getContextCached === 'function') {
          const ctx = await adminService.getContextCached();
          v2 = ctx && ctx.v2;
        }
        if (v2 && v2.isHqAdmin === true) {
          mine = true;
          this.setData({ isAdmin: true, hostModerationRole: 'hq_admin' });
        }
      } catch (err) {
        console.warn('openchangeinformation 校验管理员权限异常', err);
      }
    }

    if (mine == true || isOwner) {
      var s = this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.nr ? this.data.ss_xx.ss_xx.nr.length : 0;
      var y = s + "/" + 599;

      this.setData({
        show: false,
        istrue: true,
        istrue1: true,
        sy: y
      });
    } else {
      wx.showToast({
        title: '不是你的帖子',
        icon: 'none',
        duration: 800
      });
      this.setData({
        show: false,
      });
    }
  },

  /**
   * 实时获取input,写到data中储存为wbnr
   */
  changewbnr(e) {
    var s = e.detail.value.length;
    var y = s + "/" + 599;
    this.setData({
      changewbnr: e.detail.value,
      'ss_xx.ss_xx.nr': e.detail.value,
      sy: y
    });
  },

  /**
   * 接单按钮
   */
  async kaishixuanze(e) {
    return commentManage.kaishixuanze.call(this, { commentService, postService, userService, identityService, adminService, utils }, e)
  },

  /**
   * 跳转传参，传递板块名
   */
  tiaozhuan(e) {
    if (this.data.DONOT == "000") {
      var choosetitle = e.currentTarget.dataset.choosetitle;
      app.choosetitle1 = this.data.choosetitle1;
      wx.navigateTo({
        url: "/pages/plate1/plate1?choosetitle=" + choosetitle
      });
    }
  },

  /**
   * 点击跳到详情
   */
  xiangqing(e) {
    var id = e.currentTarget.dataset.id;
    var lzid = e.currentTarget.dataset.lzid;
    var openid = e.currentTarget.dataset.openid;
    var love = e.currentTarget.dataset.love;
    var index = e.currentTarget.dataset.index;
    var reping = e.currentTarget.dataset.reping;

    if (love) {
      love = 'true';
    } else {
      love = 'false';
    }
    const hotPool = [].concat(this.data.zuiress_xx1 || [], this.data.ss_xx1 || []);
    const recommended = hotPool.find(item => item && item._id === id);
    const schoolId = e.currentTarget.dataset.schoolId
      || utils.getPostSchoolId(recommended)
      || this.data.schoolId
      || (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '');
    if (!schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
    var detailUrl = utils.getPostTargetUrl({ postId: id, postType: 'ss', source: 'recommendation', schoolId })
    wx.navigateTo({
      url: detailUrl + "&love=" + love + "&reping=" + encodeURIComponent(reping || '') + "&openid=" + encodeURIComponent(openid || '') + "&lzid=" + encodeURIComponent(lzid || ''),
    });
    this.setData({
      index: index
    });
  },

  async executeModerateDeleteComment(dataset, reason) {
    return commentManage.executeModerateDeleteComment.call(this, { commentService, postService, userService, identityService, adminService, utils }, dataset, reason)
  },

  async changanshanchu(e) {
    return commentManage.changanshanchu.call(this, { commentService, postService, userService, identityService, adminService, utils }, e)
  },

  /**
   * 文本内容合法性检测
   */
  async checkStr(text) {
    const cleanStr = String(text || '').replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '').trim();
    if (!cleanStr) return true;
    try {
      const ok = await commentService.checkText(cleanStr);
      if (!ok) {
        // [FEATURE_FLAG: STRICT_PROFILE_CHECK]
        const appConfig = require('../../config/app-config');
        if (appConfig && appConfig.ENABLE_STRICT_CONTENT_SECURITY === false) {
          console.warn('[DEV_SECURITY_BYPASS] 评论文字安全审核未通过或无权限，开发测试模式自动放行');
          return true;
        }
      }
      return ok;
    } catch (err) {
      // [FEATURE_FLAG: STRICT_PROFILE_CHECK]
      const appConfig = require('../../config/app-config');
      if (appConfig && appConfig.ENABLE_STRICT_CONTENT_SECURITY === false) {
        console.warn('[DEV_SECURITY_BYPASS] 评论文字安全审核失败或无权限，开发测试模式自动放行:', (err && err.message) || err);
        return true;
      }
      console.log(err);
      return false;
    }
  },

  /**
   * 发送评论与乐观更新
   */
  _handleOptimisticCommentSuccess(pendingId, publishResult, isReply, targetPinned, parentIdx) {
    try {
      const postId = (this.data.ss_xx && this.data.ss_xx._id) || this.data.id || '';
      if (postId) {
        if (postService && typeof postService.clearCommentDraft === 'function') {
          postService.clearCommentDraft(postId);
        } else {
          wx.removeStorageSync('comment_draft_' + postId);
        }
      }
    } catch (_) {}
    const serverCommentId = (publishResult && (publishResult.commentId || (publishResult.comment && publishResult.comment.commentId) || publishResult._id)) || ('c_' + Date.now());
    const currentList = (this.data.ss_xx && this.data.ss_xx.ss_xx && Array.isArray(this.data.ss_xx.ss_xx.huifunr))
      ? [...this.data.ss_xx.ss_xx.huifunr]
      : [];

    if (isReply) {
      if (targetPinned && this.data.pinnedComment && Array.isArray(this.data.pinnedComment.huifu)) {
        const pinnedVm = Object.assign({}, this.data.pinnedComment);
        pinnedVm.huifu = pinnedVm.huifu.map(r => {
          if (r.commentId === pendingId || r._id === pendingId || r.pinglunID === pendingId) {
            return Object.assign({}, r, { commentId: serverCommentId, _id: serverCommentId, pinglunID: serverCommentId, status: 'normal' });
          }
          return r;
        });
        this.setData({ pinnedComment: pinnedVm });
      } else if (parentIdx !== undefined && currentList[parentIdx] && Array.isArray(currentList[parentIdx].huifu)) {
        const parentVm = Object.assign({}, currentList[parentIdx]);
        parentVm.huifu = parentVm.huifu.map(r => {
          if (r.commentId === pendingId || r._id === pendingId || r.pinglunID === pendingId) {
            return Object.assign({}, r, { commentId: serverCommentId, _id: serverCommentId, pinglunID: serverCommentId, status: 'normal' });
          }
          return r;
        });
        currentList[parentIdx] = parentVm;
        this.setData({ "ss_xx.ss_xx.huifunr": currentList });
      }
    } else {
      const updated = currentList.map(c => {
        if (c.commentId === pendingId || c._id === pendingId || c.pinglunID === pendingId) {
          return Object.assign({}, c, { commentId: serverCommentId, _id: serverCommentId, pinglunID: serverCommentId, status: 'normal' });
        }
        return c;
      });
      this.setData({ "ss_xx.ss_xx.huifunr": updated });
    }
  },

  _handleOptimisticCommentFailure(pendingId, isReply, targetPinned, parentIdx, text, imgs, reason, replyContext) {
    return commentRecovery.handleOptimisticCommentFailure.call(this, pendingId, isReply, targetPinned, parentIdx, text, imgs, reason, replyContext)
  },

  async fasong() {
    return commentSend.fasong.call(this, { commentService, postService, userService, identityService, adminService, utils })
  },

  /**
   * 增加授权（1:1 复刻朵朵 promiseRequestSubscribe 订阅机制）
   */
  allowup(e) {
    const tmplIds = (this.data && Array.isArray(this.data.tmplIds) && this.data.tmplIds.length > 0)
      ? this.data.tmplIds
      : [subscribeService.SUBSCRIBE_MESSAGE];
    const subscribeBack = (typeof this.selectComponent === 'function')
      ? this.selectComponent('#subscribe_back')
      : null;
    return subscribeService.promiseRequestSubscribe(tmplIds, subscribeBack, {}, this);
  },

  /**
   * 回复用户的评论
   */
  huifu(e) {
    if (this.isPostModeratedHidden && this.isPostModeratedHidden()) {
      wx.showToast({ title: '该内容已被处理隐藏，暂不支持回复', icon: 'none' });
      return;
    }
    if (!e || !e.currentTarget || !e.currentTarget.dataset) return;
    const ds = e.currentTarget.dataset;
    const index1 = ds.index1;
    const index0 = ds.index;
    const xx = ds.xx;
    const xx1 = ds.xx1;

    if (!xx) return;

    // 占位评论禁止回复；但若一级评论已删，别人回复存活的二级评论 (xx1 存在且未删) 则不受影响
    const isReplyingToLiveSub = Boolean(xx1 && !xx1.isPlaceholder && xx1.status !== 'deleted_by_user');
    if (!isReplyingToLiveSub && xx && (xx.isPlaceholder || xx.status === 'deleted_by_user')) {
      wx.showToast({ title: '已删除评论不可回复', icon: 'none' });
      return;
    }
    if (xx1 && (xx1.isPlaceholder || xx1.status === 'deleted_by_user')) {
      wx.showToast({ title: '已删除评论不可回复', icon: 'none' });
      return;
    }

    let targetName = '校园用户';
    let huifub = null;
    let replySnapshot = null;
    // V2 回复目标使用稳定评论 ID；仅构造上下文副本，不修改原评论对象 xx / xx1。
    const rootCommentId = xx.commentId || xx._id || '';
    let replyToCommentId = rootCommentId;
    let replyToTarget = null;

    if (index1 == undefined || index1 === null) {
        // 回复一级根评论（包含普通一级、楼主置顶一级、跨页定位一级）
        targetName = xx.name || (xx.authorSnapshot && xx.authorSnapshot.nickname) || '校园用户';
        replyToCommentId = rootCommentId;
        const publicAuthorId = xx.publicAuthorId || (xx.isMask ? (xx.identityId || '') : (xx.identityId || xx.plrid || ''));
        const authorUserId = xx.isMask ? publicAuthorId : (xx.authorUserId || xx.plrid || publicAuthorId);
        replyToTarget = {
          nickname: targetName,
          publicAuthorId: publicAuthorId,
          authorUserId: authorUserId
        };
        replySnapshot = Object.assign({}, xx, {
          name: targetName,
          lv0: rootCommentId,
          rootCommentId: rootCommentId,
          replyToCommentId: rootCommentId,
          replyToTarget: replyToTarget
        });
    } else if (xx1) {
        // 回复二级子评论
        targetName = xx1.rawNickname || xx1.name || (xx1.authorSnapshot && xx1.authorSnapshot.nickname) || '校园用户';
        if (targetName.includes(' 回复 ')) {
          targetName = targetName.split(' 回复 ')[0];
        }
        replyToCommentId = xx1.commentId || xx1._id || xx1.pinglunID || '';
        // 马甲隐私保护：马甲二级回复仅对外提供马甲 identityId，严禁泄漏真实作者 userId
        const publicAuthorId = xx1.isMask
          ? (xx1.identityId || xx1.publicAuthorId || '')
          : (xx1.publicAuthorId || xx1.identityId || xx1.plrid || '');
        const authorUserId = xx1.isMask
          ? publicAuthorId
          : (xx1.authorUserId || xx1.plrid || publicAuthorId);

        replyToTarget = {
          nickname: targetName,
          publicAuthorId: publicAuthorId,
          authorUserId: authorUserId
        };
        replySnapshot = Object.assign({}, xx1, {
          name: targetName,
          lv0: rootCommentId,
          rootCommentId: rootCommentId,
          replyToCommentId: replyToCommentId,
          replyToTarget: replyToTarget
        });
    }

    huifub = {
      rootCommentId: rootCommentId,
      replyToCommentId: replyToCommentId,
      replyToTarget: replyToTarget
    };

    // 计算高亮ID - 适用于所有评论类型
    let activeReplyId = '';
    if (index1 == undefined || index1 === null) {
      // 主评论
      activeReplyId = (xx.commentId ? 'c_' + xx.commentId : '') || 'comment-content-' + index0;
    } else if (xx1) {
      // 子评论（包括展开的）
      activeReplyId = (xx1.commentId ? 'r_' + xx1.commentId : '') || 'sub-comment-' + index0 + '-' + index1;
    }

    // 在 setData 之前记录键盘是否原本就已处于展开态，避免刚 setData showKeyboardMask=true 就误判导致双滚打架
    const wasKeyboardOpen = this.data.keyboardHeight > 0 || this.data.showKeyboardMask;

    // 保存待滚动定位的回复目标 ID 与触发时间戳（真机冷启动防抖锁）
    this._pendingScrollReplyId = activeReplyId;
    this._replyTriggerTs = Date.now();
    if (this._pendingScrollTimer) {
      clearTimeout(this._pendingScrollTimer);
      this._pendingScrollTimer = null;
    }

    // 拉起键盘进行回复
    this.setData({
      isInputExpanded: true,
      showKeyboardMask: true,
      input: "回复 " + targetName,
      focus: true, // 拉起键盘
      xx: replySnapshot,
      huifub: huifub,
      index: index0,
      activeReplyId: activeReplyId, // 设置高亮
      wbnr: '' // 清空之前的输入内容，避免误发送到新的回复对象
    });

    // 若键盘原本已处于打开态，直接平滑定位 1 次；否则等真实键盘高度到达后一次性平滑定位，绝不双滚
    if (wasKeyboardOpen) {
      this._pendingScrollReplyId = null;
      this.scrollToReplyTarget(activeReplyId, this.data.keyboardHeight || this.data.lastKeyboardHeight);
    } else {
      // 保护性微定时器：应对部分真机 focus 延迟或不触发 bindfocus 的边缘情况
      this._pendingScrollTimer = setTimeout(() => {
        this._pendingScrollTimer = null;
        if (this._pendingScrollReplyId) {
          const idToScroll = this._pendingScrollReplyId;
          this._pendingScrollReplyId = null;
          this.scrollToReplyTarget(idToScroll, this.data.keyboardHeight || this.data.lastKeyboardHeight);
        }
      }, 220);
    }
  },


  /**
   * 智能平滑定位：确保被回复的评论节点平滑滚动展示在升起的输入框正上方
   * 采用 createSelectorQuery 一次性边界计算 + 微信原生 pageScrollTo 动画
   * 无多余 setData，杜绝卡顿
   */
  scrollToReplyTarget(targetId, keyboardHeight) {
    if (!targetId || typeof wx === 'undefined') return;
    try {
      const sys = wx.getWindowInfo ? wx.getWindowInfo() : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : null);
      const windowHeight = (sys && sys.windowHeight) || 667;
      const kbHeight = Number(keyboardHeight) || Number(this.data.keyboardHeight) || Number(this.data.lastKeyboardHeight) || 280;

      const query = wx.createSelectorQuery();
      query.select('#' + targetId).boundingClientRect();
      query.selectViewport().scrollOffset();
      query.exec((res) => {
        if (!res || !res[0] || !res[1]) return;
        const rect = res[0];
        const scroll = res[1];
        if (!rect || !scroll) return;

        const targetScrollTop = lifecycleMethods.calculateReplyScrollTop({
          windowHeight,
          keyboardHeight: kbHeight,
          inputPanelHeight: 96,
          bottomMargin: 16,
          topSafeOffset: 50,
          rect,
          scrollTop: Number(scroll.scrollTop) || 0
        });

        if (typeof targetScrollTop === 'number' && typeof wx.pageScrollTo === 'function') {
          wx.pageScrollTo({
            scrollTop: targetScrollTop,
            duration: 180
          });
        }
      });
    } catch (e) {
      // 容错降级
    }
  },

  // 提示关注校内群聊二维码
  async noticet() {
    const schoolId = (this.data.ss_xx && (this.data.ss_xx.schoolId || (this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.schoolId)))
      || this.data.schoolId
      || (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
      || '';
    let schoolService = null;
    try { schoolService = require('../../services/school-service'); } catch (_) {}

    // 1. 优先使用已预下载到本地的临时文件（0ms 秒出图）
    const cachedLocalQr = schoolId && schoolService && typeof schoolService.getCachedCommunityQrCode === 'function'
      ? schoolService.getCachedCommunityQrCode(schoolId)
      : '';
    if (cachedLocalQr) {
      if (this.data.heishiweixin !== cachedLocalQr) this.setData({ heishiweixin: cachedLocalQr });
      return this._openGroupChatModal(cachedLocalQr);
    }

    let imageUrl = this.data.heishiweixin || (app && app.heishiweixin) || '';

    // 2. 内存未命中时从本地学校目录读取
    if (!imageUrl && schoolId) {
      try {
        const { getSchool } = require('../../config/schools');
        const school = getSchool(schoolId);
        if (school && school.communityQrCode) {
          imageUrl = school.communityQrCode;
        }
      } catch (_) {}
    }

    // 3. 若已有链接：如果是尚未下完的 cloud://，先复用后台预下载任务拿到本地临时文件再弹抽屉，杜绝先弹空白再跳高度
    if (imageUrl) {
      const isCloudUrl = typeof imageUrl === 'string' && /^cloud:\/\//i.test(imageUrl);
      if (isCloudUrl && schoolId && schoolService && typeof schoolService.preloadCommunityQrCode === 'function') {
        if (typeof wx.showLoading === 'function') wx.showLoading({ title: '加载中…' });
        try {
          const localPath = await schoolService.preloadCommunityQrCode(schoolId, imageUrl);
          if (localPath) imageUrl = localPath;
        } catch (_) {}
        if (typeof wx.hideLoading === 'function') wx.hideLoading();
      } else if (schoolId && schoolService && typeof schoolService.preloadCommunityQrCode === 'function') {
        schoolService.preloadCommunityQrCode(schoolId, imageUrl).catch(() => {});
      }
      if (this.data.heishiweixin !== imageUrl) {
        this.setData({ heishiweixin: imageUrl });
      }
      return this._openGroupChatModal(imageUrl);
    }

    // 4. 冷启动或分享页刚打开尚未下完：复用预加载任务，避免重复请求
    if (schoolId && schoolService) {
      if (typeof wx.showLoading === 'function') {
        wx.showLoading({ title: '加载中…' });
      }
      try {
        const resolved = typeof schoolService.preloadCommunityQrCode === 'function'
          ? await schoolService.preloadCommunityQrCode(schoolId)
          : (typeof schoolService.getSchoolById === 'function'
            ? ((await schoolService.getSchoolById(schoolId)) || {}).communityQrCode || ''
            : '');
        if (typeof wx.hideLoading === 'function') wx.hideLoading();
        if (resolved) {
          this.setData({ heishiweixin: resolved });
          return this._openGroupChatModal(resolved);
        }
      } catch (_) {
        if (typeof wx.hideLoading === 'function') wx.hideLoading();
      }
    }

    // 5. 彻底未配置时友好提示
    wx.showToast({
      title: '暂未配置校内群聊二维码',
      icon: 'none'
    });
  },

  _openGroupChatModal(imageUrl) {
    const modalComp = this.selectComponent('#custom-modal');
    if (modalComp && typeof modalComp.openImageDrawer === 'function') {
      return modalComp.openImageDrawer(imageUrl).catch(() => {});
    }
    if (modalComp && typeof modalComp.openDrawer === 'function') {
      return modalComp.openDrawer({
        title: '',
        content: '',
        imageUrl: imageUrl,
        showClose: false,
        showFooter: false
      }).catch(() => {});
    }
    if (modalComp && typeof modalComp.openModal === 'function') {
      return modalComp.openModal({
        title: '',
        content: '',
        imageUrl: imageUrl,
        showCancel: false,
        confirmText: '关闭'
      }).catch(() => {});
    }
    return uiModal.showModal({
      title: '',
      content: '',
      imageUrl: imageUrl,
      showCancel: false,
      confirmText: '关闭'
    }).catch(() => {});
  },

  // 去轮播图详情页（兼容小程序跳转与 web-view）
  toBannerDetail(e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const rawType = dataset.type;
    const rawAppId = dataset.appid || dataset.appId || dataset.Appid || '';
    const rawTarget = dataset.targeturl || dataset.url || dataset.title || '';
    const target = String(rawTarget).trim();

    const isMiniProgram = rawType === 0 || rawType === '0' || rawType === 'miniprogram';

    if (isMiniProgram) {
      if (!rawAppId || rawAppId === '1') {
        console.warn('跳转小程序缺少有效 appId');
        return;
      }
      wx.navigateToMiniProgram({
        appId: rawAppId,
        path: target,
        extraData: {
          envVersion: 'release',
          targetOptions: { halfScreen: false }
        },
        fail: (err) => {
          console.error('跳转小程序失败', err);
        }
      });
    } else {
      if (!target || !target.startsWith('http')) {
        console.warn('跳转链接无效:', target);
        return;
      }
      wx.navigateTo({
        url: '/pages/bannerDetail/bannerDetail?title=' + encodeURIComponent(target) + '&type=1',
      });
    }
  },

  // 举报帖子
  // 长名字显示处理









  // 处理点赞数据
  async pllove(e) {
    if (!Array.isArray(e)) return e;
    var l = e.length;
    for (var i = 0; i < l; i++) {
      var item = e[i];
      if (!item) continue;
      var yn = item.pllove === true ? 0 : -1;
      // console.log(yn,"jjjjjjjjjjjjjjjjj")
      if (yn == -1) {
        item.pllove = false;
      } else {
        item.pllove = true;
      }
      const commentId = item.pinglunID;
      if (commentId && commentService && typeof commentService.getCommentState === 'function') {
        const cached = commentService.getCommentState(commentId);
        if (cached) {
          if (cached.pllove !== undefined) item.pllove = cached.pllove;
          if (cached.pldianzannb !== undefined) item.pldianzannb = cached.pldianzannb;
        }
      }
    }
    return e;
  },

  // 点击键盘遮罩，收起键盘与表情面板
  hideKeyboard() {
    this._pendingScrollReplyId = null;
    this._commentInputLineCount = 1;
    if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
      try { wx.hideKeyboard(); } catch (_) {}
    }
    const list = getUsedEmojis();
    const groups = getUsedEmojiGroups(list);
    // 判断输入框是否有内容（文本或草稿图片）
    const hasContent = (this.data.wbnr && this.data.wbnr.trim().length > 0) || (Array.isArray(this.data.imgs) && this.data.imgs.length > 0);

    // 如果输入框没有内容，且处于回复状态（placeholder包含"回复"），清空回复相关内容
    if (!hasContent && this.data.input && this.data.input.includes('回复')) {
      this.setData({
        isInputExpanded: false,
        focus: false,  // 移除输入框焦点，收起键盘
        keyboardHeight: 0,
        showEmojiPanel: false, // 收起表情面板
        usedEmojiCurrent: 0,
        usedEmojiList: list,
        usedEmojiGroups: groups,
        showKeyboardMask: false,
        input: getRandomCommentPlaceholder(),  // 恢复默认随机placeholder
        xx: null,  // 清空回复对象
        huifub: null,  // 清空V2回复上下文
        index: null,  // 清空回复索引
        activeReplyId: ''  // 清空高亮
      });
    } else {
      // 只收起键盘和表情面板，不清空回复状态（保留草稿内容与当前回复目标）
      this.setData({
        isInputExpanded: false,
        focus: false,  // 移除输入框焦点，收起键盘
        keyboardHeight: 0,
        showEmojiPanel: false,
        usedEmojiCurrent: 0,
        usedEmojiList: list,
        usedEmojiGroups: groups,
        showKeyboardMask: false
      });
    }
  },

  // 输入框聚焦（性能优化：合并防抖 + 内存缓存，避免首次升起密集 setData 卡顿）
  onCommentInputFocus(e) {
    this._switchingToKeyboardTs = Date.now();
    const kbH = Number(e && e.detail && e.detail.height) || 0;
    const isAlreadyExpanded = this.data.focus && this.data.showKeyboardMask && !this.data.showEmojiPanel;
    const needsHighlightSelfHeal = Boolean(this._pendingScrollReplyId && !this.data.activeReplyId);
    const consumePendingScroll = () => {
      if (!this._pendingScrollReplyId) return;
      const targetScrollId = this._pendingScrollReplyId;
      this._pendingScrollReplyId = null;
      if (this._pendingScrollTimer) {
        clearTimeout(this._pendingScrollTimer);
        this._pendingScrollTimer = null;
      }
      const nextKbH = kbH || this.data.keyboardHeight || this.data.lastKeyboardHeight;
      if (typeof wx !== 'undefined' && typeof wx.nextTick === 'function') {
        wx.nextTick(() => this.scrollToReplyTarget(targetScrollId, nextKbH));
      } else {
        setTimeout(() => this.scrollToReplyTarget(targetScrollId, nextKbH), 16);
      }
    };

    if (isAlreadyExpanded && (kbH === 0 || this.data.keyboardHeight === kbH)) {
      if (needsHighlightSelfHeal) {
        this.setData({ activeReplyId: this._pendingScrollReplyId });
      }
      consumePendingScroll();
      return;
    }
    const wasClosed = !this.data.showKeyboardMask && !this.data.showEmojiPanel && !(this.data.keyboardHeight > 0);
    const nextState = {
      isInputExpanded: true,
      focus: true,
      showEmojiPanel: false,
      usedEmojiCurrent: 0,
      showKeyboardMask: true
    };
    if (kbH > 0) {
      nextState.keyboardHeight = kbH;
      nextState.lastKeyboardHeight = kbH;
    }
    // 状态自愈：真机键盘升起时，若存在待回复目标且 activeReplyId 异常丢失，自动恢复高亮
    if (this._pendingScrollReplyId && !this.data.activeReplyId) {
      nextState.activeReplyId = this._pendingScrollReplyId;
    }
    if (wasClosed && (!this.data.usedEmojiList || this.data.usedEmojiList.length === 0)) {
      const list = getUsedEmojis();
      nextState.usedEmojiList = list;
      nextState.usedEmojiGroups = getUsedEmojiGroups(list);
    }
    this.setData(nextState, consumePendingScroll);
  },

  // 记录输入框失焦时的光标位置
  onCommentInputBlur(e) {
    const update = { focus: false };
    if (e && e.detail && typeof e.detail.cursor === 'number') {
      update.currentCursor = e.detail.cursor;
      this.data.currentCursor = e.detail.cursor;
      this.data.currentSelectionEnd = e.detail.cursor;
    }
    this.setData(update);
  },

  // 监听输入框行数变化（对齐朵朵：记录行数，最多自适应撑高 4 行）
  onCommentLineChange(e) {
    const lineCount = (e && e.detail && typeof e.detail.lineCount === 'number') ? e.detail.lineCount : 1;
    this._commentInputLineCount = Math.min(lineCount, 4);
  },

  // 实时捕获用户点击文字中间移动光标或选区事件，彻底杜绝表情包插在末尾的问题
  onCommentSelectionChange(e) {
    if (e && e.detail && typeof e.detail.selectionStart === 'number') {
      const start = e.detail.selectionStart;
      const end = typeof e.detail.selectionEnd === 'number' ? e.detail.selectionEnd : start;
      this.data.currentCursor = start;
      this.data.currentSelectionEnd = end;
    }
  },

  // 预览输入框内已选评论图片 (1:1 朵朵 previewImg)
  previewSelectedCommentImg() {
    const imgs = this.data.imgs || [];
    if (!imgs.length) return;
    wx.previewImage({
      current: imgs[0],
      urls: imgs
    });
  },

  // 朵朵 1:1 风格：切换键盘与表情面板（单底槽等高架构，切换时输入框高度 0 变化、0 闪烁）
  toggleEmojiPanel() {
    if (this.data.showEmojiPanel) {
      this._switchingToKeyboardTs = Date.now();
      this.setData({
        isInputExpanded: true,
        showEmojiPanel: false,
        usedEmojiCurrent: 0,
        focus: true,
        showKeyboardMask: true
      });
    } else {
      this._touchingEmojiBarTs = Date.now();
      if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
        try { wx.hideKeyboard(); } catch (_) {}
      }
      const wasClosed = !this.data.showKeyboardMask && !this.data.focus && !(this.data.keyboardHeight > 0);
      const nextState = {
        isInputExpanded: true,
        focus: false,
        keyboardHeight: 0,
        showEmojiPanel: true,
        usedEmojiCurrent: 1,
        showKeyboardMask: true
      };
      if (wasClosed) {
        const list = getUsedEmojis();
        nextState.usedEmojiList = list;
        nextState.usedEmojiGroups = getUsedEmojiGroups(list);
      }
      this.setData(nextState);
    }
  },

  // 1:1 朵朵 UsedEmoji 触摸手势捕获：防止触碰瞬间软键盘失焦关掉输入框，并支持左右滑动丝滑切换键盘与表情面板
  onEmojiBarTouchStart(e) {
    this._touchingEmojiBarTs = Date.now();
    const touch = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]);
    this._emojiTouchStartX = touch && typeof touch.pageX === 'number' ? touch.pageX : 0;
    this._emojiTouchDx = 0;
  },

  onEmojiBarTouchMove(e) {
    this._touchingEmojiBarTs = Date.now();
    const touch = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]);
    if (touch && typeof touch.pageX === 'number' && typeof this._emojiTouchStartX === 'number') {
      this._emojiTouchDx = touch.pageX - this._emojiTouchStartX;
    }
  },

  onEmojiBarTouchEnd() {
    this._touchingEmojiBarTs = Date.now();
    const dx = Number(this._emojiTouchDx) || 0;
    this._emojiTouchStartX = 0;
    this._emojiTouchDx = 0;
    const min = 5;
    if (dx < -min) {
      if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
        try { wx.hideKeyboard(); } catch (_) {}
      }
      this.setData({
        focus: false,
        keyboardHeight: 0,
        showEmojiPanel: true,
        showKeyboardMask: true,
        usedEmojiCurrent: 1
      });
    } else if (dx > min) {
      this._switchingToKeyboardTs = Date.now();
      this.setData({
        showEmojiPanel: false,
        usedEmojiCurrent: 0,
        focus: true,
        showKeyboardMask: true
      });
    }
  },

  // 常用表情栏横滑翻页（1:1 朵朵 onUsedEmojiCurrentChange：左滑到第2页打开表情面板，右滑回第1页切回软键盘）
  onUsedEmojiSwiperChange(e) {
    if (!e || !e.detail) return;
    if (e.detail.source && e.detail.source !== 'touch') return;
    this._touchingEmojiBarTs = Date.now();
    const current = typeof e.detail.current === 'number' ? e.detail.current : 0;
    if (current === 1) {
      if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
        try { wx.hideKeyboard(); } catch (_) {}
      }
      this.setData({
        focus: false,
        keyboardHeight: 0,
        showEmojiPanel: true,
        showKeyboardMask: true,
        usedEmojiCurrent: 1
      });
    } else if (current === 0) {
      this._switchingToKeyboardTs = Date.now();
      this.setData({
        showEmojiPanel: false,
        usedEmojiCurrent: 0,
        focus: true,
        showKeyboardMask: true
      });
    }
  },

  // 选择 Emoji 并按光标位置插入到输入框 (支持在文字中间精准插入或选区替换，同时持久化最近常用表情)
  onSelectEmoji(e) {
    const emoji = e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.emoji : '';
    if (!emoji) return;
    const currentText = this.data.wbnr || '';
    const cursor = (typeof this.data.currentCursor === 'number' && this.data.currentCursor >= 0)
      ? this.data.currentCursor
      : currentText.length;
    const endCursor = (typeof this.data.currentSelectionEnd === 'number' && this.data.currentSelectionEnd >= cursor)
      ? this.data.currentSelectionEnd
      : cursor;
    const { text: nextText, cursor: nextCursor } = insertEmojiAtCursor(currentText, emoji, cursor, endCursor);
    recordUsedEmoji(emoji);
    this.data.currentCursor = nextCursor;
    this.data.currentSelectionEnd = nextCursor;
    this.setData({
      wbnr: nextText,
      currentCursor: nextCursor
    });
  },

  // 退格删除光标前的一个字符或 Emoji (支持在文字中间精准退格)
  onDeleteEmoji() {
    const currentText = this.data.wbnr || '';
    if (!currentText) return;
    const cursor = (typeof this.data.currentCursor === 'number' && this.data.currentCursor >= 0)
      ? this.data.currentCursor
      : currentText.length;
    const { text: updatedText, cursor: nextCursor } = deleteAtCursor(currentText, cursor);
    this.data.currentCursor = nextCursor;
    this.data.currentSelectionEnd = nextCursor;
    this.setData({
      wbnr: updatedText,
      currentCursor: nextCursor
    });
  },

  // 阻止遮罩层滚动
  preventTouchMove() { },

  ...createIdentityMaskMethods({
    getApp: () => app,
    pageName: 'plate2',
    getOpenSheetExtraData: () => ({
      isInputExpanded: false,
      focus: false,
      keyboardHeight: 0,
      showEmojiPanel: false,
      showKeyboardMask: false
    })
  }),

  openIdentitySheet() {
    if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
      try { wx.hideKeyboard(); } catch (_) {}
    }
    return createIdentityMaskMethods({
      getApp: () => app,
      pageName: 'plate2',
      getOpenSheetExtraData: () => ({
        isInputExpanded: false,
        focus: false,
        keyboardHeight: 0,
        showEmojiPanel: false,
        showKeyboardMask: false
      })
    }).openIdentitySheet.call(this);
  },

  onCommentAvatarError(e) {
    const idx = e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.index0 : undefined;
    if (idx !== undefined && this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.huifunr) {
      const key = `ss_xx.ss_xx.huifunr[${idx}].photo`;
      this.setData({ [key]: '/images/message/touxiang1.png' });
    }
  },

  onSubReplyAvatarError(e) {
    const target = e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset : {};
    const idx0 = target.index0;
    const idx1 = target.index1;
    if (idx0 !== undefined && idx1 !== undefined && this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.huifunr) {
      const key = `ss_xx.ss_xx.huifunr[${idx0}].huifu[${idx1}].photo`;
      this.setData({ [key]: '/images/message/touxiang1.png' });
    }
  },

  // 朵朵 1:1 点击发帖定位胶囊，唤起微信内置地图预览与导航
  onLocationTap(e) {
    const detail = this.data.ss_xx || {};
    const loc = (detail.ss_xx && detail.ss_xx.location) || detail.location || {};
    const lat = Number(loc.latitude) || 0;
    const lng = Number(loc.longitude) || 0;
    const name = loc.name || (detail.ss_xx && detail.ss_xx.locationName) || '标记位置';
    const address = loc.address || name;

    if (lat && lng && typeof wx.openLocation === 'function') {
      wx.openLocation({
        latitude: lat,
        longitude: lng,
        name: name,
        address: address,
        scale: 18
      });
    } else {
      wx.showToast({
        title: name,
        icon: 'none'
      });
    }
  }

})
