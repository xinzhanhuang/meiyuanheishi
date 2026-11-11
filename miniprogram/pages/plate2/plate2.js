const app = getApp();
const utils = require('../../utils/util.js');
const { errorMessage } = require('../../utils/cloud-call');
const commentMethods = require('../../utils/plate2-comments');
const shareMethods = require('../../utils/plate2-share');
const lifecycleMethods = require('../../utils/plate2-lifecycle');
const managementMethods = require('../../utils/plate2-management');
const dataMethods = require('../../utils/plate2-data');
const imageMethods = require('../../utils/plate2-images');
const interactionMethods = require('../../utils/plate2-interactions');
const commentService = require('../../services/comment-service');
const postService = require('../../services/post-service');
const userService = require('../../services/user-service');
const identityService = require('../../services/identity-service');
const { createIdentityMaskMethods = () => ({}) } = require('../../utils/identity-mask-sheet') || {};
const adminService = require('../../services/admin-service');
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
  ...imageMethods,
  ...interactionMethods,
  /**
   * 页面的初始数据
   */
  data: {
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
    isover: false,
    wbnr: "",
    _id: "9999999",
    fenxiang: "false",
    dianzan: false,
    input: "留下你的评论吧",
    focus: false,
    xx: "",
    liuyan: false,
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
    modalHidden111: true,
    cancelanniu: true, // 弹窗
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
    tmplIds: ['hs60e8rl8z2e_dMIRqBgT5izdt7qw_e9O3Y8xWFh9pY'],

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
          wx.setStorageSync('comment_draft_' + ss_xxid, {
            text: draftText,
            imgs: draftImgs,
            time: Date.now()
          });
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
      if (!this.data.liuyan && this.data.id && this.data.schoolId &&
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
    // 获取当前数据 (之前是通过 form e.detail.value，现在是手动绑定)
    const detail = this.data.ss_xx.ss_xx.orderdetail;
    const textwbnr = this.data.ss_xx.ss_xx.nr;

    // 构造值对象
    const biaodan = {
      lianxi: detail.lianxi,
      weixin: detail.weixin,
      jg: detail.jg,
      ordertitle: detail.ordertitle,
      changewbnr: textwbnr
    };

    var ordertitle = biaodan.ordertitle;
    var phone = biaodan.lianxi;
    var jg = biaodan.jg;
    var weixin = biaodan.weixin;
    var openlocationtitle = this.data.ss_xx.ss_xx.orderdetail.openlocationtitle;
    if (!await this.checkFullLogin()) return;

    // 检测账号是否被封
    var ban = app.userInfo.ban;
    if (ban == true) {
      wx.showToast({
        title: '账号被封！',
        icon: 'none',
        duration: 7000
      });
      return;
    }

    wx.showLoading({
      title: '传送中...',
      mask: true
    });
    var text = textwbnr + ordertitle + weixin;
    var checkOk = await this.checkStr(text);
    // 审核不通过
    if (!checkOk) {
      wx.hideLoading(); // 审核不通过隐藏
      wx.showToast({
        title: '含有违法违规内容',
        icon: 'none',
        duration: 4000,
      });
      return; // 这个return返回，停止继续执行
    }
    wx.showLoading({
      title: '快送到了...',
      mask: true
    });

    if (!openlocationtitle && textwbnr.length == 0) {
      wx.hideLoading();
      wx.showToast({ title: '再多说点吧！', icon: 'none', duration: 800 });
      return;
    }
    if (openlocationtitle) {
      if (!phone && !weixin) {
        wx.hideLoading();
        wx.showToast({
          title: '至少一个联系方式',
          icon: 'none',
          duration: 800,
        });
        return; // 这个return返回，停止继续执行
      } else if (ordertitle.length < 1) {
        wx.hideLoading();
        wx.showToast({
          title: '标题',
          icon: 'none',
          duration: 800,
        });
        return; // 这个return返回，停止继续执行
      } else if (jg <= 2 && jg == "") {
        wx.hideLoading();
        wx.showToast({
          title: '赏金不小于2元',
          icon: 'none',
          duration: 800,
        });
        return; // 这个return返回，停止继续执行
      }

    }
    try {
      await postService.managePost('editPost', {
        schoolId: this.data.schoolId,
        postId: this.data.id,
        nr: textwbnr,
        ordertitle,
        lianxi: phone,
        jg,
        weixin
      });
      this.setData({ istrue: false });
      app.shuaxin = true;
      wx.showToast({ title: '修改成功' });
    } catch (err) {
      console.error('修改帖子失败', err);
      wx.showToast({ title: errorMessage(err, '修改失败，请重试'), icon: 'none' });
    } finally {
      wx.hideLoading();
    }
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
    if (this._takingOrder) return;
    if (this.isPostModeratedHidden()) {
      wx.showToast({
        title: '该内容已被处理隐藏，无法接单',
        icon: 'none'
      });
      return;
    }
    if (this.data.previewMode === true && !this.data.detailVerified) {
      wx.showToast({
        title: '订单加载中，请稍候',
        icon: 'none'
      });
      return;
    }
    var obj = wx.getLaunchOptionsSync();
    if (obj.scene == 1154) {
      wx.showToast({
        title: '前往小程序👇',
        icon: 'none',
        duration: 2000,
      });
      return;
    }

    if (!await this.checkFullLogin()) return;

    // 检测账号是否被封
    var ban = app.userInfo && app.userInfo.ban;
    if (ban == true) {
      wx.showToast({
        title: '账号被封！',
        icon: 'none',
        duration: 7000
      });
      return;
    }

    var _id = app.userInfo && app.userInfo.userId;
    var lzid = this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.lzid;
    if (_id == lzid) {
      wx.showToast({
        title: '自己不能接单',
        icon: 'none',
        duration: 800
      });
      return;
    }

    this._takingOrder = true;
    wx.showLoading({
      title: '查询中...',
      mask: true
    });

    try {
      const that = this;
      const [post, phone] = await Promise.all([
        postService.getPost('ss', this.data.id, this.data.schoolId).catch(() => null),
        userService.getSelfContact().catch(() => '')
      ]);

      wx.hideLoading();

      const takeorder = post && post.ss_xx && post.ss_xx.orderdetail && post.ss_xx.orderdetail.takeorder;
      if (takeorder) {
        this.setData({
          'ss_xx.ss_xx.orderdetail.takeorder': true,
        });
        wx.showToast({
          title: '手慢了，该单已被接走',
          icon: 'none',
          duration: 1800
        });
        return;
      }

      wx.showModal({
        title: "接单人联系方式",
        editable: true,
        placeholderText: '请输入你的电话',
        content: phone || '',
        success: async (res) => {
          if (res.confirm) {
            const takeorderphone = (res.content || '').trim();
            if (!takeorderphone) {
              wx.showToast({ title: '请填写联系电话以便发单人联系', icon: 'none' });
              return;
            }

            wx.showLoading({
              title: '抢单中...',
              mask: true
            });

            try {
              const takeordername = (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.username) || '接单同学';
              const lzopenid = that.data.lzopenid;
              const orderid = that.data.ss_xx && that.data.ss_xx._id;
              const ordertitle = that.data.ss_xx && that.data.ss_xx.ss_xx && that.data.ss_xx.ss_xx.orderdetail && that.data.ss_xx.ss_xx.orderdetail.ordertitle;
              const liuyan = that.data.liuyan;
              const lzid = that.data.ss_xx && that.data.ss_xx.ss_xx && that.data.ss_xx.ss_xx.lzid;

              await postService.takeOrder({
                schoolId: that.data.schoolId,
                orderid,
                lzopenid,
                ordertitle,
                takeordername,
                takeorderphone,
                takeorderphoto: (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.userphoto) || '/images/message/touxiang1.png',
                liuyan,
                lzid
              });

              wx.hideLoading();
              app.shuaxin = true;
              that.setData({
                'ss_xx.ss_xx.orderdetail.takeorder': true,
                'ss_xx.ss_xx.orderdetail.takeordername': takeordername,
                'ss_xx.ss_xx.orderdetail.takeorderphone': takeorderphone
              });
              if (typeof that.jiazai === 'function') that.jiazai(that.data.id);
              wx.showToast({ title: '接单成功！', icon: 'success' });
            } catch (err) {
              wx.hideLoading();
              wx.showToast({ title: errorMessage(err, '接单失败'), icon: 'none' });
            }
          }
        }
      });
    } catch (err) {
      wx.hideLoading();
      wx.showToast({
        title: errorMessage(err, '查询失败，请重试'),
        icon: 'none'
      });
    } finally {
      this._takingOrder = false;
    }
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
    const recommended = (this.data.ss_xx1 || []).find(item => item._id === id)
    const schoolId = e.currentTarget.dataset.schoolId || utils.getPostSchoolId(recommended)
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
    if (!dataset || !reason) return false;
    var that = this;
    var id = dataset.id0;
    var index = dataset.index;
    var ss_xx = that.data.ss_xx && that.data.ss_xx.ss_xx;
    var time = dataset.time;
    var index1 = dataset.index1;
    var id1 = dataset.id1;
    var time1 = dataset.time1;
    var jianqu = 0;
    var nb = dataset.huifunb;
    if (index1 === undefined && nb !== undefined && nb !== 0) {
      jianqu = nb;
    }

    if (that._commentDeleting) return false;
    that._commentDeleting = true;

    if (that.commentStorageVersion === 2) {
      const commentId = dataset.commentId;
      const isReply = dataset.index1 !== undefined;
      const index1 = dataset.index1;
      const isPinnedTarget = Boolean(
        dataset.isPinned === true ||
        index === 'pinned' ||
        (that.data.pinnedComment && (that.data.pinnedComment.commentId === commentId || that.data.pinnedComment._id === commentId))
      );
      try {
        const res = await adminService.deleteComment({
          postId: that.data.id,
          commentId: commentId,
          reason: reason,
          schoolId: that.data.schoolId
        });

        if (!res || res.success === false) {
          that._commentDeleting = false;
          wx.showToast({ title: (res && (res.message || res.errMsg)) || '删除失败', icon: 'none' });
          return false;
        }

        let pinnedCleared = false;
        if (isPinnedTarget) {
          pinnedCleared = true;
        }

        if (!isReply) {
          if (!isPinnedTarget) {
            let targetIdx = -1;
            const numIndex = Number(index);
            if (Number.isInteger(numIndex) && numIndex >= 0 && ss_xx.huifunr && numIndex < ss_xx.huifunr.length) {
              targetIdx = numIndex;
            } else if (Array.isArray(ss_xx.huifunr)) {
              targetIdx = ss_xx.huifunr.findIndex(c => c && (c.commentId === commentId || c._id === commentId));
            }
            if (targetIdx >= 0 && ss_xx.huifunr && ss_xx.huifunr[targetIdx]) {
              ss_xx.huifunr.splice(targetIdx, 1);
            }
          }
        } else {
          if (isPinnedTarget && that.data.pinnedComment && Array.isArray(that.data.pinnedComment.huifu)) {
            that.data.pinnedComment.huifu.splice(index1, 1);
            that.data.pinnedComment.replyCount = Math.max(0, (that.data.pinnedComment.replyCount || that.data.pinnedComment.huifunb || 0) - 1);
            that.data.pinnedComment.huifunb = that.data.pinnedComment.replyCount;
          } else {
            let rootIdx = -1;
            const numIndex = Number(index);
            if (Number.isInteger(numIndex) && numIndex >= 0 && ss_xx.huifunr && numIndex < ss_xx.huifunr.length) {
              rootIdx = numIndex;
            } else if (Array.isArray(ss_xx.huifunr)) {
              const rootCommentId = dataset.rootCommentId;
              rootIdx = ss_xx.huifunr.findIndex(c => c && (c.commentId === rootCommentId || c._id === rootCommentId));
            }
            if (rootIdx >= 0 && ss_xx.huifunr[rootIdx] && Array.isArray(ss_xx.huifunr[rootIdx].huifu)) {
              ss_xx.huifunr[rootIdx].huifu.splice(index1, 1);
              ss_xx.huifunr[rootIdx].replyCount = Math.max(0, (ss_xx.huifunr[rootIdx].replyCount || ss_xx.huifunr[rootIdx].huifunb || 0) - 1);
              ss_xx.huifunr[rootIdx].huifunb = ss_xx.huifunr[rootIdx].replyCount;
            }
          }
        }

        const removedCount = Number(res.removedCount !== undefined ? res.removedCount : 1);
        if (app && app.ssinfo) {
          app.ssinfo.plnb = Math.max(0, (app.ssinfo.plnb || Number(ss_xx.huifunb || 0)) - removedCount);
        }
        var xx = that.data.ss_xx;
        xx.ss_xx.huifunb = (app && app.ssinfo && app.ssinfo.plnb) || Math.max(0, Number(ss_xx.huifunb || 0) - removedCount);
        const updatePayload = {
          "ss_xx.ss_xx": ss_xx,
          ss_xx: xx
        };
        if (pinnedCleared) {
          updatePayload.pinnedComment = null;
        } else if (that.data.pinnedComment) {
          updatePayload.pinnedComment = that.data.pinnedComment;
        }
        that.setData(updatePayload);
        wx.showToast({ title: '治理删除成功', icon: 'none' });
        return true;
      } catch (err) {
        console.error('管理员删除评论失败', err);
        wx.showToast({ title: errorMessage(err, '删除失败'), icon: 'none' });
        return false;
      } finally {
        that._commentDeleting = false;
      }
    }

    try {
      await adminService.deleteComment({
        postId: that.data.id,
        id0: id,
        time: time,
        id1: id1,
        time1: time1,
        reason: reason,
        schoolId: that.data.schoolId
      });
      // 更新界面与列表
      if (index1 === undefined) {
        ss_xx.huifunr.splice(index, 1);
      } else {
        ss_xx.huifunr[index].huifu.splice(index1, 1);
        ss_xx.huifunr[index].huifunb = Math.max(0, (ss_xx.huifunr[index].huifunb || 0) - 1);
      }

      that.setData({ "ss_xx.ss_xx": ss_xx });
      wx.showToast({ title: '治理删除成功', icon: 'none' });

      if (app && app.ssinfo) {
        app.ssinfo.plnb = Math.max(0, app.ssinfo.plnb - 1 - jianqu);
      }
      var xx = that.data.ss_xx;
      xx.ss_xx.huifunb = (app && app.ssinfo && app.ssinfo.plnb) || Math.max(0, Number(ss_xx.huifunb || 0) - 1 - jianqu);
      that.setData({ ss_xx: xx });
      return true;
    } catch (err) {
      console.error('管理员删除评论失败', err);
      wx.showToast({ title: errorMessage(err, '删除失败'), icon: 'none' });
      return false;
    } finally {
      that._commentDeleting = false;
    }
  },

  async changanshanchu(e) {
    var _id = app.userInfo && app.userInfo.userId;
    // 检测评论作者
    var pdwb = e.currentTarget.dataset.id1 !== undefined ? e.currentTarget.dataset.id1 : e.currentTarget.dataset.id0;
    var authorUserId = e.currentTarget.dataset.authorUserId;
    var commentIdentityId = e.currentTarget.dataset.identityId;
    var post = this.data.ss_xx || {};
    var postDetail = post.ss_xx || {};
    var postOwnerId = postDetail.lzid || post.authorId || post.userId || '';
    var masks = (app.userInfo && Array.isArray(app.userInfo.masks)) ? app.userInfo.masks : [];

    var isCommentOwner = Boolean(
      (_id && ((pdwb && pdwb === _id) || (authorUserId && authorUserId === _id) || (commentIdentityId && commentIdentityId === _id))) ||
      (masks.length > 0 && masks.some(m => {
        if (!m) return false;
        var mId = m.identityId || m.maskId;
        if (!mId) return false;
        return (pdwb && pdwb === mId) || (commentIdentityId && commentIdentityId === mId) || (authorUserId && authorUserId === mId);
      }))
    );
    var isPostOwner = Boolean(_id && _id === postOwnerId);
    if (!isPostOwner && _id) {
      // 复用马甲身份反查逻辑，与 showCommentMenu 保持一致
      var postMaskId = post.identityId || postDetail.identityId || post.maskId || postDetail.maskId || (post.isMask ? postOwnerId : '');
      if (postMaskId && masks.some(m => m && (m.identityId === postMaskId || m.maskId === postMaskId))) {
        isPostOwner = true;
      }
    }

    // 检查管理员权限（HQ 或 本校大主持）
    var modRole = this.data.hostModerationRole || '';
    var canModerate = modRole === 'hq_admin' || modRole === 'big_host';

    // 若非作者且非楼主，且尚未识别管理身份，尝试异步复核缓存上下文
    if (!isCommentOwner && !isPostOwner && !canModerate) {
      try {
        const ctx = await adminService.getContextCached();
        const v2 = ctx.v2 || {};
        const grant = (v2.schools || []).find(item => item.schoolId === this.data.schoolId);
        const isHqAdmin = v2.isHqAdmin === true;
        const isBigHost = !isHqAdmin && grant && grant.role === 'big_host';
        canModerate = isHqAdmin || isBigHost;
        if (grant && grant.role === 'small_host' && !isHqAdmin) modRole = 'small_host';
      } catch (_) {}
    }

    // 权限校验拦截：非作者、非楼主且非管理员
    if (!isCommentOwner && !isPostOwner && !canModerate) {
      wx.showToast({
        title: modRole === 'small_host' ? '小主持人无权删除评论' : '无权删除',
        icon: 'none',
        duration: 800
      });
      return;
    }

    var index1 = "";
    var id1 = "";
    var time1 = "";
    var jianqu = 0;
    if (e.currentTarget.dataset.index1 !== undefined) {
      index1 = e.currentTarget.dataset.index1;
      id1 = e.currentTarget.dataset.id1;
      time1 = e.currentTarget.dataset.time1;
    } else {
      var nb = e.currentTarget.dataset.huifunb;
      if (nb !== undefined && nb !== 0) {
        jianqu = nb;
      }
    }

    var that = this;
    var isModAction = !isCommentOwner && !isPostOwner && canModerate;

    if (isModAction) {
      // 管理员治理违规评论：打开和举报一模一样的半屏多选弹窗
      const dataset = e.currentTarget.dataset || {};
      const commentId = dataset.commentId;
      const isMaskComment = Boolean(dataset.isMask || dataset.identityId);
      const isAnonymousComment = Boolean(dataset.isAnonymous);
      const restrictTargetUserId = (!isMaskComment && !isAnonymousComment)
        ? (dataset.authorUserId || (dataset.id1 !== undefined ? dataset.id1 : dataset.id0) || '')
        : '';

      let canRestrictUser = Boolean(this.data.canRestrictAuthor);
      if (!canRestrictUser) {
        try {
          const syncCtx = typeof adminService.getContextSync === 'function' ? adminService.getContextSync() : null;
          if (syncCtx && syncCtx.v2 && syncCtx.v2.isHqAdmin === true) {
            canRestrictUser = true;
          } else if (syncCtx && typeof adminService.hasSchoolPermission === 'function') {
            canRestrictUser = Boolean(adminService.hasSchoolPermission(syncCtx, this.data.schoolId, 'restrictUser'));
          } else if (syncCtx && typeof adminService.hasPermission === 'function') {
            canRestrictUser = Boolean(adminService.hasPermission(syncCtx.permissions, 'restrictUser'));
          }
        } catch (_) {}
      }

      this.setData({
        show: false,
        showReportDialog: true,
        reportDialogMode: 'moderate_delete_comment',
        reportDialogTitle: '删除违规评论',
        reportDialogSubtitle: '请选择违规原因（可多选），删除后将全校不可见并通知作者',
        reportSubmitBtnText: '确认删除',
        reportTargetType: 'comment',
        reportingCommentId: commentId,
        reportingCommentDataset: dataset,
        commentDeleteRestrictVisible: Boolean(canRestrictUser && restrictTargetUserId),
        commentDeleteRestrictDays: 0,
        commentDeleteRestrictUserId: restrictTargetUserId,
        checkedReportIndex: -1,
        selectedReportIndices: [],
        checkedReportMap: {},
        isSubmittingReport: false
      });
      return;
    } else {
      // 普通用户/楼主删除自己的评论或本贴评论：走原有逻辑
      wx.showModal({
        title: '提示💡',
        content: '删除后无法恢复！',
        confirmText: '确认删除',
        confirmColor: '#FF4D49',
        cancelText: '取消',
        cancelColor: '#8b8b8b',
        async success(res) {
          if (res.confirm) {
            var id = e.currentTarget.dataset.id0;
            var index = e.currentTarget.dataset.index;
            var ss_xx = that.data.ss_xx.ss_xx;
            var time = e.currentTarget.dataset.time;

            if (that._commentDeleting) return;
            that._commentDeleting = true;

            if (that.commentStorageVersion === 2) {
              const commentId = e.currentTarget.dataset.commentId;
              const isReply = e.currentTarget.dataset.index1 !== undefined;
              const index1 = e.currentTarget.dataset.index1;
              const isPinnedTarget = Boolean(
                e.currentTarget.dataset.isPinned === true ||
                index === 'pinned' ||
                (that.data.pinnedComment && (that.data.pinnedComment.commentId === commentId || that.data.pinnedComment._id === commentId))
              );

              let res;
              try {
                res = await commentService.deleteCommentV2({
                  postId: that.data.id,
                  commentId: commentId,
                  schoolId: that.data.schoolId
                });
              } catch (callErr) {
                that._commentDeleting = false;
                console.group('[Comments V2 删除评论失败 (云调用异常)]');
                console.error('错误码:', callErr && (callErr.errCode || callErr.code));
                console.error('错误信息:', callErr && (callErr.errMsg || callErr.message));
                console.error('堆栈:', callErr && callErr.stack);
                console.error('入参:', { postId: that.data.id, commentId, index, isPinned: e.currentTarget.dataset.isPinned });
                console.error('云端返回:', callErr && callErr.result);
                console.groupEnd();
                wx.showToast({ title: errorMessage(callErr, '删除失败'), icon: 'none' });
                return;
              }

              if (!res || res.success === false) {
                that._commentDeleting = false;
                console.group('[Comments V2 删除评论失败 (服务端判定未成功)]');
                console.error('服务端响应:', res);
                console.error('入参:', { postId: that.data.id, commentId, index, isPinned: e.currentTarget.dataset.isPinned });
                console.groupEnd();
                wx.showToast({ title: (res && (res.message || res.errMsg)) || '删除失败', icon: 'none' });
                return;
              }

              // 云端已成功删除，进入本地 UI 更新
              try {
                let pinnedCleared = false;
                let locatedCleared = false;
                if (that.data.locatedComment && (that.data.locatedComment.commentId === commentId || that.data.locatedComment._id === commentId)) {
                  locatedCleared = true;
                }

                if (!isReply) {
                  if (isPinnedTarget) {
                    const currentPinned = that.data.pinnedComment;
                    const hasLiveReplies = Boolean(
                      res.hasLiveReplies === true ||
                      (res.remainingReplies !== undefined ? res.remainingReplies > 0 : (currentPinned && currentPinned.huifu && currentPinned.huifu.length > 0)) ||
                      (currentPinned && (currentPinned.replyCount > 0 || (currentPinned.huifu && currentPinned.huifu.length > 0)))
                    );
                    if (hasLiveReplies && currentPinned) {
                      currentPinned.status = 'deleted_by_user';
                      currentPinned.isPlaceholder = true;
                      currentPinned.wbnr = '该评论已删除';
                      currentPinned.content = '该评论已删除';
                      currentPinned.name = '已删除';
                      currentPinned.photo = '/images/message/touxiang1.png';
                      currentPinned.pllove = false;
                      currentPinned.pldianzannb = 0;
                      currentPinned.likeCount = 0;
                      currentPinned.tp = [];
                      currentPinned.images = [];
                      currentPinned.louzhu = false;
                      currentPinned.isLouzhu = false;
                      currentPinned.schoolBadge = '';
                      currentPinned.authorSchoolVisible = false;
                      pinnedCleared = false;
                    } else {
                      pinnedCleared = true;
                    }
                  } else if (index === 'located' || locatedCleared) {
                    const currentItem = that.data.locatedComment;
                    const hasLiveReplies = Boolean(
                      res.hasLiveReplies === true ||
                      (res.remainingReplies !== undefined ? res.remainingReplies > 0 : (currentItem && currentItem.huifu && currentItem.huifu.length > 0)) ||
                      (currentItem && (currentItem.replyCount > 0 || (currentItem.huifu && currentItem.huifu.length > 0)))
                    );
                    if (hasLiveReplies && currentItem) {
                      currentItem.status = 'deleted_by_user';
                      currentItem.isPlaceholder = true;
                      currentItem.wbnr = '该评论已删除';
                      currentItem.content = '该评论已删除';
                      currentItem.name = '已删除';
                      currentItem.photo = '/images/message/touxiang1.png';
                      currentItem.pllove = false;
                      currentItem.pldianzannb = 0;
                      currentItem.likeCount = 0;
                      currentItem.tp = [];
                      currentItem.images = [];
                      currentItem.louzhu = false;
                      currentItem.isLouzhu = false;
                      currentItem.schoolBadge = '';
                      currentItem.authorSchoolVisible = false;
                    } else {
                      locatedCleared = true;
                    }
                  } else {
                    let targetIdx = -1;
                    const numIndex = Number(index);
                    if (Number.isInteger(numIndex) && numIndex >= 0 && ss_xx.huifunr && numIndex < ss_xx.huifunr.length) {
                      targetIdx = numIndex;
                    } else if (Array.isArray(ss_xx.huifunr)) {
                      targetIdx = ss_xx.huifunr.findIndex(c => c && (c.commentId === commentId || c._id === commentId));
                    }

                    if (targetIdx >= 0 && ss_xx.huifunr && ss_xx.huifunr[targetIdx]) {
                      const currentItem = ss_xx.huifunr[targetIdx];
                      const hasLiveReplies = Boolean(
                        res.hasLiveReplies === true ||
                        (res.remainingReplies !== undefined ? res.remainingReplies > 0 : (currentItem && currentItem.huifu && currentItem.huifu.length > 0)) ||
                        (currentItem && (currentItem.replyCount > 0 || (currentItem.huifu && currentItem.huifu.length > 0)))
                      );
                      if (hasLiveReplies) {
                        currentItem.status = 'deleted_by_user';
                        currentItem.isPlaceholder = true;
                        currentItem.wbnr = '该评论已删除';
                        currentItem.content = '该评论已删除';
                        currentItem.name = '已删除';
                        currentItem.photo = '/images/message/touxiang1.png';
                        currentItem.pllove = false;
                        currentItem.pldianzannb = 0;
                        currentItem.likeCount = 0;
                        currentItem.tp = [];
                        currentItem.images = [];
                        currentItem.louzhu = false;
                        currentItem.isLouzhu = false;
                        currentItem.schoolBadge = '';
                        currentItem.authorSchoolVisible = false;
                      } else {
                        ss_xx.huifunr.splice(targetIdx, 1);
                      }
                    }
                  }
                } else {
                  if (index === 'located' && that.data.locatedComment && Array.isArray(that.data.locatedComment.huifu)) {
                    that.data.locatedComment.huifu.splice(index1, 1);
                    that.data.locatedComment.replyCount = Math.max(0, (that.data.locatedComment.replyCount || that.data.locatedComment.huifunb || 0) - 1);
                    that.data.locatedComment.huifunb = that.data.locatedComment.replyCount;
                  } else if (isPinnedTarget && that.data.pinnedComment && Array.isArray(that.data.pinnedComment.huifu)) {
                    that.data.pinnedComment.huifu.splice(index1, 1);
                    that.data.pinnedComment.replyCount = Math.max(0, (that.data.pinnedComment.replyCount || that.data.pinnedComment.huifunb || 0) - 1);
                    that.data.pinnedComment.huifunb = that.data.pinnedComment.replyCount;
                  } else {
                    let rootIdx = -1;
                    const numIndex = Number(index);
                    if (Number.isInteger(numIndex) && numIndex >= 0 && ss_xx.huifunr && numIndex < ss_xx.huifunr.length) {
                      rootIdx = numIndex;
                    } else if (Array.isArray(ss_xx.huifunr)) {
                      const rootCommentId = e.currentTarget.dataset.rootCommentId;
                      rootIdx = ss_xx.huifunr.findIndex(c => c && (c.commentId === rootCommentId || c._id === rootCommentId));
                    }
                    if (rootIdx >= 0 && ss_xx.huifunr[rootIdx] && Array.isArray(ss_xx.huifunr[rootIdx].huifu)) {
                      ss_xx.huifunr[rootIdx].huifu.splice(index1, 1);
                      ss_xx.huifunr[rootIdx].replyCount = Math.max(0, (ss_xx.huifunr[rootIdx].replyCount || ss_xx.huifunr[rootIdx].huifunb || 0) - 1);
                      ss_xx.huifunr[rootIdx].huifunb = ss_xx.huifunr[rootIdx].replyCount;
                    }
                  }
                }

                const removedCount = Number(res.removedCount !== undefined ? res.removedCount : 1);
                app.ssinfo.plnb = Math.max(0, (app.ssinfo.plnb || Number(ss_xx.huifunb || 0)) - removedCount);
                var xx = that.data.ss_xx;
                xx.ss_xx.huifunb = app.ssinfo.plnb;
                const updatePayload = {
                  "ss_xx.ss_xx": ss_xx,
                  ss_xx: xx
                };
                if (pinnedCleared) {
                  updatePayload.pinnedComment = null;
                } else if (that.data.pinnedComment) {
                  updatePayload.pinnedComment = that.data.pinnedComment;
                }
                if (locatedCleared) {
                  updatePayload.locatedComment = null;
                } else if (that.data.locatedComment) {
                  updatePayload.locatedComment = that.data.locatedComment;
                }
                if (app && app.ssinfo && Array.isArray(ss_xx.huifunr)) {
                  app.ssinfo.latestComments = ss_xx.huifunr
                    .filter(c => c && !c.isPlaceholder && c.status !== 'deleted_by_user' && (c.commentId || (typeof c.pinglunID === 'string' && !/^\d+$/.test(c.pinglunID))))
                    .slice(0, 3)
                    .map(c => ({
                      pinglunID: c.commentId || c._id,
                      commentId: c.commentId || c._id,
                      name: c.name || '校园用户',
                      wbnr: c.content || c.wbnr || '',
                      content: c.content || c.wbnr || '',
                      tp: c.tp || [],
                      photo: c.photo || '/images/message/touxiang1.png',
                      gender: c.gender || '',
                      pldianzannb: c.likeCount || c.pldianzannb || 0,
                      likeCount: c.likeCount || c.pldianzannb || 0,
                      isLouzhu: !!c.isLouzhu,
                      louzhu: !!c.isLouzhu,
                      isMask: !!c.isMask,
                      createdAt: c.createdAt || c.time || 0,
                      time: c.createdAt || c.time || 0
                    }));
                }
                that.setData(updatePayload);
                wx.showToast({ title: '删除成功', icon: 'none' });
                return;
              } catch (uiErr) {
                console.group('[Comments V2 本地UI更新异常 (云端删除已确认成功)]');
                console.error('异常消息:', uiErr && (uiErr.errMsg || uiErr.message));
                console.error('异常堆栈:', uiErr && uiErr.stack);
                console.error('触发入参:', { commentId, index, isPinned: e.currentTarget.dataset.isPinned });
                console.groupEnd();
                // 云端已删除成功，绝不提示“删除失败”误导用户，提示“删除成功”并自动静默刷新恢复一致性
                wx.showToast({ title: '删除成功', icon: 'none' });
                if (typeof that.refreshComments === 'function') {
                  that.refreshComments();
                } else if (typeof that.jiazai === 'function') {
                  that.jiazai(that.data.id, { silent: true });
                }
                return;
              } finally {
                that._commentDeleting = false;
              }
            }

            var _data = {
              id0: id,
              id1: id1,
              time: time,
              time1: time1,
              id: that.data.id,
              schoolId: that.data.schoolId,
              liuyan: that.data.liuyan
            };
            try {
              await commentService.deleteComment(_data);
            } catch (err) {
              console.error('删除评论失败', err);
              wx.showToast({ title: errorMessage(err, '删除失败'), icon: 'none' });
              return;
            }

            if (e.currentTarget.dataset.index1 === undefined) {
              ss_xx.huifunr.splice(index, 1);
            } else {
              ss_xx.huifunr[index].huifu.splice(index1, 1);
              ss_xx.huifunr[index].huifunb = Math.max(0, (ss_xx.huifunr[index].huifunb || 0) - 1);
            }

            that.setData({ "ss_xx.ss_xx": ss_xx });
            wx.showToast({ title: '删除成功', icon: 'none' });

            app.ssinfo.plnb = Math.max(0, app.ssinfo.plnb - 1 - jianqu);
            var xx = that.data.ss_xx;
            xx.ss_xx.huifunb = app.ssinfo.plnb;
            that.setData({ ss_xx: xx });

            var haiyou = JSON.stringify(ss_xx.huifunr).includes(app.userInfo.userId);
            if (!haiyou) {
              userService.runUserAction('removeCommentHistory', {
                postId: that.data.id
              }).catch(err => console.error('清理评论记录失败', err));
            }
          }
        }
      });
    }
  },

  /**
   * 文本内容合法性检测
   */
  async checkStr(text) {
    try {
      return await commentService.checkText(text);
    } catch (err) {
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
      if (postId) wx.removeStorageSync('comment_draft_' + postId);
    } catch (_) {}
    const serverCommentId = (publishResult && (publishResult.commentId || (publishResult.comment && publishResult.comment.commentId) || publishResult._id)) || ('c_' + Date.now());
    const currentList = (this.data.ss_xx && this.data.ss_xx.ss_xx && Array.isArray(this.data.ss_xx.ss_xx.huifunr))
      ? [...this.data.ss_xx.ss_xx.huifunr]
      : [];

    if (isReply) {
      if (targetPinned && this.data.pinnedComment && Array.isArray(this.data.pinnedComment.huifu)) {
        const pinnedVm = Object.assign({}, this.data.pinnedComment);
        pinnedVm.huifu = pinnedVm.huifu.map(r => {
          if (r.commentId === pendingId || r._id === pendingId) {
            return Object.assign({}, r, { commentId: serverCommentId, _id: serverCommentId, status: 'normal' });
          }
          return r;
        });
        this.setData({ pinnedComment: pinnedVm });
      } else if (parentIdx !== undefined && currentList[parentIdx] && Array.isArray(currentList[parentIdx].huifu)) {
        const parentVm = Object.assign({}, currentList[parentIdx]);
        parentVm.huifu = parentVm.huifu.map(r => {
          if (r.commentId === pendingId || r._id === pendingId) {
            return Object.assign({}, r, { commentId: serverCommentId, _id: serverCommentId, status: 'normal' });
          }
          return r;
        });
        currentList[parentIdx] = parentVm;
        this.setData({ "ss_xx.ss_xx.huifunr": currentList });
      }
    } else {
      const updated = currentList.map(c => {
        if (c.commentId === pendingId || c._id === pendingId) {
          return Object.assign({}, c, { commentId: serverCommentId, _id: serverCommentId, status: 'normal' });
        }
        return c;
      });
      this.setData({ "ss_xx.ss_xx.huifunr": updated });
    }
  },

  _handleOptimisticCommentFailure(pendingId, isReply, targetPinned, parentIdx, text, imgs, reason, replyContext) {
    const currentList = (this.data.ss_xx && this.data.ss_xx.ss_xx && Array.isArray(this.data.ss_xx.ss_xx.huifunr))
      ? [...this.data.ss_xx.ss_xx.huifunr]
      : [];

    if (isReply) {
      if (targetPinned && this.data.pinnedComment && Array.isArray(this.data.pinnedComment.huifu)) {
        const pinnedVm = Object.assign({}, this.data.pinnedComment);
        pinnedVm.huifu = pinnedVm.huifu.filter(r => r.commentId !== pendingId && r._id !== pendingId);
        pinnedVm.replyCount = Math.max(0, (pinnedVm.replyCount || 1) - 1);
        pinnedVm.huifunb = pinnedVm.replyCount;
        this.setData({ pinnedComment: pinnedVm });
      } else if (parentIdx !== undefined && currentList[parentIdx] && Array.isArray(currentList[parentIdx].huifu)) {
        const parentVm = Object.assign({}, currentList[parentIdx]);
        parentVm.huifu = parentVm.huifu.filter(r => r.commentId !== pendingId && r._id !== pendingId);
        parentVm.replyCount = Math.max(0, (parentVm.replyCount || 1) - 1);
        parentVm.huifunb = parentVm.replyCount;
        currentList[parentIdx] = parentVm;
        this.setData({ "ss_xx.ss_xx.huifunr": currentList });
      }
    } else {
      const filtered = currentList.filter(c => c.commentId !== pendingId && c._id !== pendingId);
      this.setData({ "ss_xx.ss_xx.huifunr": filtered });
    }

    if (app && app.ssinfo) {
      app.ssinfo.plnb = Math.max(0, (app.ssinfo.plnb || 1) - 1);
    }
    const postData = Object.assign({}, this.data.ss_xx);
    if (postData.ss_xx) {
      postData.ss_xx.huifunb = Math.max(0, (postData.ss_xx.huifunb || 1) - 1);
      this.setData({ ss_xx: postData });
    }

    // 原地秒级恢复草稿至输入框，自动调起软键盘重新聚焦
    this.setData({
      wbnr: text || '',
      tp: (imgs && Array.isArray(imgs)) ? imgs : (this.data.tp || []),
      currentCursor: (text || '').length,
      focus: true
    });

    wx.showToast({
      title: `内容${reason}，已保留草稿`,
      icon: 'none',
      duration: 3000
    });

    // type: 'comment_audit_fail' - 同步发评即时拦截原地闭环，由页面输入框直接承载草稿，无需向系统通知推送冗余假消息
    const postTitle = (this.data.ss_xx && (this.data.ss_xx.title || (this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.nr))) || '原帖内容';
    const targetName = (replyContext && replyContext.targetName) || '';
    const notice = {
      id: 'audit_fail_' + Date.now(),
      type: 'comment_audit_fail',
      name: isReply ? `回复审核未通过` : '评论审核未通过',
      photo: '/images/menu/msg_system.png',
      time: Date.now(),
      read: false,
      schoolId: this.data.schoolId,
      postId: this.data.id,
      postTitle: postTitle,
      ywnr: postTitle,
      content: text,
      plnr: text,
      draftText: text,
      reason: reason,
      imgs: imgs || [],
      isReply: Boolean(isReply),
      replyTargetName: targetName,
      rootCommentId: (replyContext && replyContext.rootCommentId) || '',
      replyToCommentId: (replyContext && replyContext.replyToCommentId) || '',
      replyContext: replyContext || null
    };
    // 同步拦截已当场还原草稿至输入框，无需向消息中心推送未读通知
    // if (app && typeof app.addAuditFailNotice === 'function') {
    //   app.addAuditFailNotice(notice);
    // }
  },

  async fasong() {
    if (this._fasongSubmitting) return;
    if (this.isPostModeratedHidden()) {
      wx.showToast({
        title: '该内容已被处理隐藏，暂不支持发表评论',
        icon: 'none'
      });
      return;
    }
    if (this.data.previewMode === true && !this.data.detailVerified) {
      wx.showToast({
        title: '内容加载中，请稍后发表',
        icon: 'none'
      });
      return;
    }
    this._fasongSubmitting = true;

    try {
      if (!await this.checkFullLogin()) return;

      const text = this.data.wbnr || '';
      const imgs = this.data.imgs || [];
      const rawUploadImgs = [...(this.data.Imgs || this.data.imgs || [])];
      if (text.length == 0 && imgs.length == 0) {
        wx.showToast({
          title: '没说什么',
          icon: 'none',
          duration: 800,
        });
        return;
      }

      // 立刻锁定清空状态并记录已发送内容，绝不让失焦时的残留 bindinput 逆向回填旧文字
      this._isClearingWbnr = true;
      this._lastSentText = text;
      this._lastSentTime = Date.now();
      // 显式彻底收起微信系统软键盘与自定义输入面板
      if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
        try { wx.hideKeyboard(); } catch (_) {}
      }
      this.setData({
        wbnr: "",
        currentCursor: 0,
        focus: false,
        keyboardHeight: 0,
        showEmojiPanel: false,
        showKeyboardMask: false
      });
      setTimeout(() => {
        if (this.data.wbnr !== "") {
          this.setData({ wbnr: "", currentCursor: 0 });
        }
      }, 100);
      setTimeout(() => {
        this._isClearingWbnr = false;
      }, 1200);

      const ban = app.userInfo && app.userInfo.ban;
      if (ban == true) {
        wx.showToast({
          title: '账号被封！',
          icon: 'none',
          duration: 7000
        });
        return;
      }

      if (typeof wx !== 'undefined' && typeof wx.showLoading === 'function') {
        wx.showLoading({ title: '正在审核', mask: true });
      }

      const that = this;
      const postObj = this.data.ss_xx || {};
      const postDetail = (postObj && postObj.ss_xx) || {};
      const postIsMask = Boolean(postObj.isMask || postDetail.isMask);
      const postIdentityId = postObj.identityId || postDetail.identityId || postObj.maskId || postDetail.maskId || '';
      const postOwnerUserId = postObj.authorId || postObj.userId || postDetail.lzid || '';
      const currentUserId = (app.userInfo && (app.userInfo.userId || app.userInfo._id)) || '';
      const isPostOwner = Boolean(currentUserId && currentUserId === postOwnerUserId);

      const currentActiveIdentity = this.data.activeIdentity || (typeof identityService !== 'undefined' && identityService.getActiveIdentity && identityService.getActiveIdentity());
      const isMask = Boolean(currentActiveIdentity && !currentActiveIdentity.isPrimary && currentActiveIdentity.identityId && currentActiveIdentity.identityId !== currentUserId);
      const commentIdentityId = isMask ? (currentActiveIdentity && currentActiveIdentity.identityId) : currentUserId;

      let louzhu = false;
      let niming = false;
      // 严格公开身份一致性判定：马甲对马甲，主号对主号；绝不跨身份认主
      if (postIsMask) {
        if (isMask && commentIdentityId && commentIdentityId === postIdentityId) {
          louzhu = true;
        }
      } else {
        if (!isMask && isPostOwner && commentIdentityId && commentIdentityId === postOwnerUserId) {
          louzhu = true;
          niming = Boolean(postDetail.niming1);
        }
      }

      const pinglunguode = (app.userInfo && app.userInfo.pinglunguode) || [];
      const first = Array.isArray(pinglunguode) && JSON.stringify(pinglunguode).includes(this.data.id);

      let commentName = '校园用户';
      let commentPhoto = '/images/message/touxiang1.png';
      if (isMask) {
        commentName = currentActiveIdentity.nickname || '马甲用户';
        commentPhoto = currentActiveIdentity.avatar || '/images/message/touxiang1.png';
      } else {
        commentName = (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.username) || '校园用户';
        commentPhoto = (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.userphoto) || '/images/message/touxiang1.png';
      }

      const authorSchoolId = (typeof app.getHomeSchoolId === 'function' ? app.getHomeSchoolId() : (app.homeSchoolId || (app.userInfo && app.userInfo.homeSchoolId))) || '';

      const pendingCommentId = 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const pinglunnr = {
        isorder: Boolean(this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.orderdetail && this.data.ss_xx.ss_xx.orderdetail.ordertitle),
        dianzhanID: [],
        pldianzannb: 0,
        pinglunID: pendingCommentId,
        liuyan: this.data.liuyan,
        title: this.data.ss_xx.title,
        photo: commentPhoto,
        gender: (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.gender) || '',
        name: commentName,
        authorSchoolId: authorSchoolId,
        time: Date.now(),
        plrid: app.userInfo && app.userInfo.userId,
        isMask: isMask,
        identityId: isMask ? currentActiveIdentity.identityId : (app.userInfo && app.userInfo.userId),
        bhfpl: this.data.xx ? this.data.xx.wbnr : '',
        wbnr: text,
        tp: imgs,
        ywnr: this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.nr || '',
        zhuanye: (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.zhuanye) || '',
        louzhu: louzhu,
        niming: niming,
        ssid: this.data.id,
        lzid: this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.lzid,
        lv: 0,
        huifu: [],
        path: utils.getPostTargetUrl({ postId: this.data.id, postType: 'ss', source: 'comment', schoolId: this.data.schoolId, liuyan: this.data.liuyan }).replace(/^\//, '')
      };

      if (this.data.liuyan == true) {
        pinglunnr.ywnr = "【推文】" + this.data.ss_xx.title;
      }
      if (!pinglunnr.ywnr) {
        pinglunnr.ywnr = '分享的' + ((this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.tp && this.data.ss_xx.ss_xx.tp.length) || 0) + '张图片';
      }

      const pd = [first, "", ""];
      pinglunnr.riqi = utils.dateFormat(pinglunnr.time, "yyyy-MM-dd hh:mm");

      const xx = this.data.xx;
      const huifub = this.data.huifub;
      const replyingParentIndex = this.data.index;
      if (xx && xx != "") {
        pd[1] = xx.lv0;
        pd[2] = xx.time;
        const lv = xx.lv;
        pinglunnr.bhfpl = xx.wbnr;
        pinglunnr.bhfid = xx.id;
        pinglunnr.targetPinglunId = xx.targetPinglunId || xx.pinglunID || '';
        if (lv === 0 || lv === '0' || !lv) {
          pinglunnr.lv = 1;
          pinglunnr.yuanname = commentName;
          pinglunnr.name = commentName;
        } else {
          pinglunnr.lv = 2;
          pinglunnr.yuanname = commentName;
          pinglunnr.name = commentName + " 回复 " + xx.name;
        }
      }

      const isReply = Boolean(huifub || (pd && pd[1] !== "") || (xx && xx != ""));
      const targetRootId = (huifub && huifub.rootCommentId) || (pd && pd[1]) || (xx && xx.lv0);
      const postContext = { schoolId: this.data.schoolId };

      const replyTargetDisplayName = (huifub && huifub.replyToTarget && huifub.replyToTarget.nickname) ||
        (xx && (xx.name || xx.yuanname)) ||
        ((this.data.input || '').replace(/^回复\s*/, '')) || '校园用户';

      const replyContextSnapshot = isReply ? {
        isReply: true,
        rootCommentId: targetRootId,
        replyToCommentId: (huifub && huifub.replyToCommentId) || (xx && (xx.id || xx.commentId || xx._id)) || targetRootId,
        targetName: replyTargetDisplayName,
        replyToTarget: (huifub && huifub.replyToTarget) || null,
        parentIdx: replyingParentIndex,
        activeReplyId: this.data.activeReplyId || '',
        xx: xx ? Object.assign({}, xx) : null,
        huifub: huifub ? Object.assign({}, huifub) : null
      } : null;

      let targetPinned = false;
      let targetParentIdx = replyingParentIndex;

      // 阶段一：同步合规审查（文本敏感词与图片检测）
      const textCheckPromise = text.length > 0 ? that.checkStr(text) : Promise.resolve(true);
      let imgCheckPromise = Promise.resolve(true);
      if (imgs.length > 0) {
        const index = imgs[0].lastIndexOf(".");
        const ext = imgs[0].substring(index + 1).toLowerCase();
        const isGif = (ext === 'gif');
        imgCheckPromise = isGif ? that.GIFimgcheck() : that.imgcheck();
      }

      const [checkOk, imgOk] = await Promise.all([textCheckPromise, imgCheckPromise]);
      if (!checkOk || !imgOk) {
        try { if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') wx.hideLoading(); } catch (_) {}
        const failReason = !checkOk ? '含有违法违规或敏感内容' : '图片检测未通过';
        that._handleOptimisticCommentFailure(pendingCommentId, isReply, targetPinned, targetParentIdx, text, imgs, failReason, replyContextSnapshot);
        return;
      }

      // 阶段二：上传图片（如有）
      let fileID = [];
      if (rawUploadImgs.length > 0) {
        if (typeof wx !== 'undefined' && typeof wx.showLoading === 'function') {
          wx.showLoading({ title: '正在上传图片...', mask: true });
        }
        const uploadTime = Date.now();
        const uploadPromises = rawUploadImgs.map((filePath, i) => {
          return new Promise((resolve, reject) => {
            let ext = filePath.substring(filePath.lastIndexOf(".") + 1).toLowerCase();
            if (!ext || ext.length > 4) ext = "jpg";
            const cloudPath = "ss_img1/" + (app.userInfo && app.userInfo._id || 'user') + "-" + uploadTime + "-" + i.toString() + "." + ext;
            wx.cloud.uploadFile({
              cloudPath: cloudPath,
              filePath: filePath,
              success: res => resolve(res.fileID),
              fail: err => reject(err)
            });
          });
        });
        try {
          fileID = await Promise.all(uploadPromises);
          pinglunnr.tp = fileID;
        } catch (upErr) {
          try { if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') wx.hideLoading(); } catch (_) {}
          wx.showToast({ title: '图片上传失败，请重试', icon: 'none' });
          return;
        }
      }

      // 阶段三：云函数安全入库
      if (typeof wx !== 'undefined' && typeof wx.showLoading === 'function') {
        wx.showLoading({ title: '发布中..', mask: true });
      }
      const publishResult = await that.fbpl(pinglunnr, pd);
      try { if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') wx.hideLoading(); } catch (_) {}
      if (!publishResult) {
        return;
      }

      // 阶段四：入库成功，将已确认真实数据更新上屏并清空输入框
      const finalCommentId = (publishResult && (publishResult.commentId || (publishResult.comment && publishResult.comment.commentId) || publishResult._id)) || pendingCommentId;
      const optimisticRaw = {
        commentId: finalCommentId,
        _id: finalCommentId,
        postId: this.data.id,
        level: isReply ? 2 : 1,
        content: text,
        images: pinglunnr.tp || imgs,
        authorSnapshot: {
          nickname: commentName,
          avatar: commentPhoto,
          gender: (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.gender) || ''
        },
        authorSchoolId: authorSchoolId,
        isLouzhu: Boolean(louzhu),
        isMask: Boolean(isMask),
        publicAuthorId: isMask ? currentActiveIdentity.identityId : ((app.userInfo && app.userInfo.userId) || ''),
        likeCount: 0,
        status: 'normal',
        createdAt: Date.now()
      };
      if (isReply) {
        optimisticRaw.rootCommentId = targetRootId;
        optimisticRaw.replyToCommentId = (huifub && huifub.replyToCommentId) || targetRootId;
        if (huifub && huifub.replyToTarget) optimisticRaw.replyToTarget = huifub.replyToTarget;
      }

      const huifunr = (this.data.ss_xx && this.data.ss_xx.ss_xx && Array.isArray(this.data.ss_xx.ss_xx.huifunr))
        ? [...this.data.ss_xx.ss_xx.huifunr]
        : [];

      if (app && app.ssinfo) {
        app.ssinfo.plnb = Math.max(0, (app.ssinfo.plnb || 0) + 1);
      }
      const postData = Object.assign({}, this.data.ss_xx);
      if (!postData.ss_xx) postData.ss_xx = {};
      postData.ss_xx.huifunb = (app && app.ssinfo && app.ssinfo.plnb) || (postData.ss_xx.huifunb || 0) + 1;

      if (isReply) {
        const isTargetPinned = Boolean(this.data.pinnedComment && (
          (targetRootId && (targetRootId === this.data.pinnedComment.commentId || targetRootId === this.data.pinnedComment._id)) ||
          replyingParentIndex === 'pinned'
        ));
        if (isTargetPinned) {
          targetPinned = true;
          const parentVm = Object.assign({}, this.data.pinnedComment);
          const adaptedReply = commentService.adaptReplyToViewModel(optimisticRaw, parentVm, postContext);
          if (!Array.isArray(parentVm.huifu)) parentVm.huifu = [];
          parentVm.huifu.push(adaptedReply);
          parentVm.replyCount = Math.max(0, (parentVm.replyCount || parentVm.huifunb || 0) + 1);
          parentVm.huifunb = parentVm.replyCount;
          parentVm.zhankai = true;
          this.setData({ pinnedComment: parentVm });
        } else {
          if (targetRootId) {
            const foundIdx = huifunr.findIndex(c => (c.commentId || c._id) === targetRootId);
            if (foundIdx !== -1) targetParentIdx = foundIdx;
          }
          if (targetParentIdx !== undefined && huifunr[targetParentIdx]) {
            const parentVm = Object.assign({}, huifunr[targetParentIdx]);
            const adaptedReply = commentService.adaptReplyToViewModel(optimisticRaw, parentVm, postContext);
            if (!Array.isArray(parentVm.huifu)) parentVm.huifu = [];
            parentVm.huifu.push(adaptedReply);
            parentVm.replyCount = Math.max(0, (parentVm.replyCount || parentVm.huifunb || 0) + 1);
            parentVm.huifunb = parentVm.replyCount;
            parentVm.zhankai = true;
            huifunr[targetParentIdx] = parentVm;
          }
        }
      } else {
        const adaptedComment = commentService.adaptCommentToViewModel(optimisticRaw, postContext);
        let insertIdx = 0;
        const firstNonHotIdx = huifunr.findIndex(c => !c.isHot);
        if (firstNonHotIdx !== -1) {
          insertIdx = firstNonHotIdx;
        } else if (huifunr.some(c => c.isHot)) {
          insertIdx = huifunr.length;
        }
        huifunr.splice(insertIdx, 0, adaptedComment);
      }

      this._isClearingWbnr = true;
      this._lastSentText = text;
      this._lastSentTime = Date.now();
      this.setData({
        "ss_xx.ss_xx.huifunr": huifunr,
        ss_xx: postData,
        wbnr: "",
        currentCursor: 0,
        xx: "",
        huifub: null,
        imgs: [],
        Imgs: [],
        input: "留下你的评论吧",
        activeReplyId: '',
        showEmojiPanel: false,
        usedEmojiCurrent: 0,
        showKeyboardMask: false,
        focus: false
      });
      setTimeout(() => {
        this._isClearingWbnr = false;
      }, 1000);

      that._handleOptimisticCommentSuccess(pendingCommentId, publishResult, isReply, targetPinned, targetParentIdx);
      wx.showModal({
        title: '提示',
        content: '内容已发布', // 已发布，审核中
        showCancel: false,
        confirmText: '确定',
        confirmColor: '#FF4D49',
        success: (res) => {
          if (res.confirm) {
            that.allowup();
          }
        }
      });

    } finally {
      this._fasongSubmitting = false;
    }
  },

  /**
   * 增加授权
   */
  allowup(e) {
    var dier = 'hs60e8rl8z2e_dMIRqBgT5izdt7qw_e9O3Y8xWFh9pY';
    var tmplIds = this.data.tmplIds;

    var that = this;
    wx.requestSubscribeMessage({
      tmplIds: tmplIds,
      success(res) {
        console.log("订阅消息API调⽤成功：", res, "up");

        var msgnb = that.data.msgnb;
        console.log(res[dier]);

        if (res[dier] == 'accept') {
          // 第二个模板,回复
          msgnb[1]++;
        } else if (res[dier] == 'reject') {
          wx.showToast({
            title: '您拒绝回复通知',
            icon: 'none',
            duration: 1000
          });
        }

        userService.runUserAction('setMessageBadge', { msgnb }).catch(err => {
          console.error('保存订阅消息状态失败', err)
        });
        console.log('增加了所有授权');
      },

      fail(res) {
        console.log("订阅消息API调⽤失败：", res);
        var errCode = res.errCode;
        if (errCode == 20004) {
          wx.showToast({
            title: '您拒绝接收消息',
            icon: 'none'
          });
          this.turrenoff();
        }
      }
    });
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

    // 占位评论禁止回复 (规则二第 5 条)
    if (xx && (xx.isPlaceholder || xx.status === 'deleted_by_user')) {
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
    const isV2 = this.commentStorageVersion === 2 || Boolean(xx.commentId || (xx1 && xx1.commentId));

    if (isV2) {
      // V2 模式回复目标提取（独立构造回复上下文，绝不修改原评论对象 xx / xx1）
      const rootCommentId = xx.commentId || xx._id || xx.pinglunID || '';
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
    } else {
      // V1 兼容分支：使用副本对象，绝不修改原评论对象 xx / xx1
      replySnapshot = Object.assign({}, xx);
      if (index1 == undefined || index1 === null) {
        targetName = xx.name || '校园用户';
        replySnapshot.id = xx.plrid;
        replySnapshot.lv0 = xx.plrid;
        replySnapshot.targetPinglunId = xx.pinglunID || '';
        replySnapshot.lv = 0;
      } else if (xx1) {
        replySnapshot.wbnr = xx1.wbnr;
        replySnapshot.id = xx1.plrid;
        replySnapshot.lv0 = xx.plrid;
        replySnapshot.targetPinglunId = xx.pinglunID || '';
        replySnapshot.lv = xx1.lv;
        if (xx1.lv == 1) {
          targetName = xx1.name || '校园用户';
        } else {
          targetName = xx1.yuanname || xx1.name || '校园用户';
        }
      }
      replySnapshot.name = targetName;
    }

    // 计算高亮ID - 适用于所有评论类型
    let activeReplyId = '';
    if (index1 == undefined || index1 === null) {
      // 主评论
      activeReplyId = (xx.commentId ? 'c_' + xx.commentId : '') || 'comment-content-' + index0;
    } else if (xx1) {
      // 子评论（包括展开的）
      activeReplyId = (xx1.commentId ? 'r_' + xx1.commentId : '') || 'sub-comment-' + index0 + '-' + index1;
    }

    // 保存待滚动定位的回复目标 ID
    this._pendingScrollReplyId = activeReplyId;

    // 拉起键盘进行回复
    this.setData({
      input: "回复 " + targetName,
      focus: true, // 拉起键盘
      xx: replySnapshot,
      huifub: huifub,
      index: index0,
      activeReplyId: activeReplyId, // 设置高亮
      wbnr: '' // 清空之前的输入内容，避免误发送到新的回复对象
    });

    // 若键盘已处于打开态，立刻平滑定位；否则等键盘高度在 onCommentInputFocus 明确时平滑定位
    if (this.data.keyboardHeight > 0 || this.data.showKeyboardMask) {
      this.scrollToReplyTarget(activeReplyId, this.data.keyboardHeight);
      this._pendingScrollReplyId = null;
    } else {
      // 保护性微定时器：应对部分真机 focus 延迟或不触发 bindfocus 的边缘情况
      setTimeout(() => {
        if (this._pendingScrollReplyId) {
          this.scrollToReplyTarget(this._pendingScrollReplyId);
          this._pendingScrollReplyId = null;
        }
      }, 260);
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
            duration: 250
          });
        }
      });
    } catch (e) {
      // 容错降级
    }
  },

  /**
   * 点击确认
   */
  modalConfirm: function () {
    this.setData({
      modalHidden111: true
    });
  },

  // 提示关注公众号
  noticet() {
    this.setData({
      modalHidden111: false
    });
  },

  // 去轮播图详情页
  toBannerDetail(e) {
    var type = e.currentTarget.dataset.type;
    var Appid1 = e.currentTarget.dataset.appid;
    var Appid = encodeURIComponent(Appid1);
    var title1 = e.currentTarget.dataset.title;

    // console.log('sssssss',title)

    if (type == 0) {
      wx.navigateToMiniProgram({
        appId: Appid,
        path: title1,
        extraData: {
          envVersion: 'release', // 设置为体验版
          targetOptions: {
            halfScreen: false // 设置为半屏展示
          }
        },
        success(res) {
          // 跳转成功的逻辑
        },
        fail(err) {
          // 跳转失败的逻辑
        }
      });
    } else {
      var title = encodeURIComponent(title1);
      wx.navigateTo({
        url: '/pages/bannerDetail/bannerDetail?title=' + title + "&type=" + type,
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
        focus: false,  // 移除输入框焦点，收起键盘
        keyboardHeight: 0,
        showEmojiPanel: false, // 收起表情面板
        usedEmojiCurrent: 0,
        usedEmojiList: list,
        usedEmojiGroups: groups,
        showKeyboardMask: false,
        input: '留下你的评论吧',  // 恢复默认placeholder
        xx: null,  // 清空回复对象
        huifub: null,  // 清空V2回复上下文
        index: null,  // 清空回复索引
        activeReplyId: ''  // 清空高亮
      });
    } else {
      // 只收起键盘和表情面板，不清空回复状态（保留草稿内容与当前回复目标）
      this.setData({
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
    if (isAlreadyExpanded && (kbH === 0 || this.data.keyboardHeight === kbH)) {
      return;
    }
    const wasClosed = !this.data.showKeyboardMask && !this.data.showEmojiPanel && !(this.data.keyboardHeight > 0);
    const nextState = {
      focus: true,
      showEmojiPanel: false,
      usedEmojiCurrent: 0,
      showKeyboardMask: true
    };
    if (kbH > 0) {
      nextState.keyboardHeight = kbH;
      nextState.lastKeyboardHeight = kbH;
    }
    if (wasClosed && (!this.data.usedEmojiList || this.data.usedEmojiList.length === 0)) {
      const list = getUsedEmojis();
      nextState.usedEmojiList = list;
      nextState.usedEmojiGroups = getUsedEmojiGroups(list);
    }
    this.setData(nextState);

    // 聚焦键盘抬起时，若存在待回复目标，平滑滚动至输入框上方
    const targetScrollId = this._pendingScrollReplyId || this.data.activeReplyId;
    if (targetScrollId) {
      this._pendingScrollReplyId = null;
      setTimeout(() => this.scrollToReplyTarget(targetScrollId, kbH || this.data.keyboardHeight), 40);
    }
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
  }

})
