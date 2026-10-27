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
const adminService = require('../../services/admin-service');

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
    identityList: [],
    showIdentitySheet: false,
    showCreateMaskModal: false,
    newMaskNickname: '',
    newMaskAvatar: '',
    selectedEmoji: '😄',
    selectedEmojiBg: '#FFEDD5',
    emojiPickerList: identityService.EMOJI_LIST || [],
    createMaskLoading: false,
    loadingHidden: false,
    id: "",
    ss_xx: {},
    authorSchoolVisible: false,
    authorSchoolLabel: '',
    isover: false,
    wbnr: "",
    _openid: "9999999",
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
    movehight: 500,
    movehight2: 500,
    takeorderid: false,
    keyboardwidth: false,

    DONOT: true,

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
    hostMenuAction: '',
    hostModerationRole: '', // 当前帖子对应的治理角色：'' | 'big_host' | 'small_host' | 'hq_admin'
    hostPostPreview: null,
    hostEntry: false,
    index: [0, 0],
    modalHidden111: true,
    cancelanniu: true, // 弹窗
    sortMethod: true,

    // 键盘弹起
    headHeight: 40,
    chatListHeight: 0,
    keyboardHeight: 0,
    showKeyboardMask: false,
    inutPanelHeight: 50,
    number: 1,
    option: {},
    already: false,
    colorIndex: "",
    percent: 0,
    already22: false,
    option11111: ["A", "B", "C", "D", "E"],
    istrue: false,

    // 订阅通知
    msgnb: [0, 0],
    // gao:750,
    tmplIds: ['hs60e8rl8z2e_dMIRqBgT5izdt7qw_e9O3Y8xWFh9pY'],

    alldibutitle: ['发帖前先搜索，是黑市的基本礼仪哦～', '遇到感兴趣的帖子可以先马住～', '评论可以发图，甚至是GIF动图哦～', '举报到一定数值，帖子自动粉碎哦～',]
  },


  /**
   * 统一身份验证：仅需 OpenID 账号，个人资料均可选。
   * @returns {boolean} true:通过 false:不通过(已弹窗)
   */
  checkFullLogin() {
    var ss_xxid = this.data.ss_xx._id;
    const contentSchoolId = this.data.schoolId;

    // 1. 登录
    if (app.userInfo.userinfo.login != true) {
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
            console.log('用户点击确定');
            app.setPendingPostTarget({ postId: ss_xxid, postType: 'ss', source: 'login', schoolId: contentSchoolId });
            app.ss_xxid = ss_xxid;
            wx.switchTab({
              url: "/pages/my/wd/wd"
            });
          }
        }
      });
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
    if (this.data.previewMode === true && !this.data.detailVerified) {
      wx.showToast({
        title: '内容加载中，请稍候',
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
    // 检测是否是自己的或具备主持/管理权限
    var mine = this.data.isAdmin === true || Boolean(this.data.hostModerationRole) || Boolean(this.data.hostMenuAction);
    var postLzid = this.data.ss_xx && this.data.ss_xx.ss_xx ? this.data.ss_xx.ss_xx.lzid : '';
    var isOwner = Boolean(this.data.isOwner || (this.data.ss_xx && (this.data.ss_xx.isOwner || this.data.ss_xx.isMine)) || (_id && postLzid && _id == postLzid));

    // 删除条件：2.自己的帖子。3.自己是管理员/主持人
    if (mine == true || isOwner) {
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
    if (!this.checkFullLogin()) return;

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
  openchangeinformation() {
    console.log("openchangeinformation called");
    var _id = (app.userInfo && (app.userInfo.userId || app.userInfo._id)) || '';
    // 检测是否是自己的或具备主持/管理权限
    var mine = this.data.isAdmin === true || Boolean(this.data.hostModerationRole) || Boolean(this.data.hostMenuAction);
    console.log("mine:", mine, "lzid:", this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.lzid, "myid:", _id);

    // 条件：2.自己的帖子。3.自己是管理员/主持人
    var postLzid = this.data.ss_xx && this.data.ss_xx.ss_xx ? this.data.ss_xx.ss_xx.lzid : '';
    var isOwner = Boolean(this.data.isOwner || (this.data.ss_xx && (this.data.ss_xx.isOwner || this.data.ss_xx.isMine)) || (_id && postLzid && _id == postLzid));

    if (mine == true || isOwner) {
      console.log("Permission granted, opening dialog");
      var s = this.data.ss_xx.ss_xx.nr ? this.data.ss_xx.ss_xx.nr.length : 0;
      var y = s + "/" + 599;

      this.setData({
        show: false,
        istrue: true,
        istrue1: true,
        sy: y
      }, () => {
        console.log("istrue set to true");
      });
    } else {
      console.log("Permission denied");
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
  kaishixuanze(e) {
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

    if (!this.checkFullLogin()) return;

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

    var _id = app.userInfo.userId;
    if (_id != this.data.ss_xx.ss_xx.lzid) {
      postService.getPost('ss', this.data.id, this.data.schoolId).then((post) => {
        var takeorder = post && post.ss_xx && post.ss_xx.orderdetail && post.ss_xx.orderdetail.takeorder;

        if (takeorder) {
          this.setData({
            'ss_xx.ss_xx.orderdetail.takeorder': true,
          });

          wx.showToast({
            title: '已接单',
            icon: 'none',
            duration: 1500
          });
          return;
        } else {
          userService.getSelfContact().then(phone => wx.showModal({
            title: "接单人联系方式",
            editable: true, // 显示输入框
            placeholderText: '请输入你的电话', // 显示输入框提示信息
            content: phone,

            success: res => {
              if (res.confirm) { // 点击了确认
                var takeorderphone = (res.content || '').trim();
                if (!takeorderphone) {
                  wx.showToast({ title: '请填写联系电话以便发单人联系', icon: 'none' });
                  return;
                }
                var _id = app.userInfo._id;
                var takeordername = app.userInfo.userinfo.username;

                // 时间
                var timestamp = Date.parse(new Date());
                timestamp = timestamp / 1000;
                console.log("当前时间戳为：" + timestamp);

                // 获取当前时间
                var n = timestamp * 1000;
                var date = new Date(n);
                // 年
                var Y = date.getFullYear();
                // 月
                var M = (date.getMonth() + 1 < 10 ? '0' + (date.getMonth() + 1) : date.getMonth() + 1);
                // 日
                var D = date.getDate() < 10 ? '0' + date.getDate() : date.getDate();
                // 时
                var h = date.getHours();
                // 分
                var m = date.getMinutes();
                // 秒
                // var s = date.getSeconds();

                var time = Y + "年" + M + "月" + D + "日" + h + ":" + m;

                var lzopenid = this.data.lzopenid;
                var orderid = this.data.ss_xx._id;
                var ordertitle = this.data.ss_xx.ss_xx.orderdetail.ordertitle;
                var liuyan = this.data.liuyan;
                var lzid = this.data.ss_xx.ss_xx.lzid;

                console.log("sssssddddfffff", lzid, liuyan, takeorderphone, time);
                postService.takeOrder({
                    schoolId: this.data.schoolId,
                    orderid,
                    lzopenid,
                    ordertitle,
                    takeordername,
                    takeorderphone,
                    takeorderphoto: app.userInfo.userinfo.userphoto,
                    liuyan,
                    lzid
                }).then((res) => {
                  app.shuaxin = true;
                  this.jiazai(this.data.id);
                  wx.showToast({ title: '接单成功！' });
                }).catch((err) => {
                  wx.showToast({ title: errorMessage(err, '接单失败'), icon: 'none' });
                });

              } else {
                console.log('用户点击了取消');
              }
            }
          })).catch(err => console.error('获取本人联系方式失败', err));
        }
      });
    } else {
      wx.showToast({
        title: '自己不能接单',
        icon: 'none',
        duration: 800
      });
    }
  },

  genghuan: function (e) {
    if (this.data.previewMode === true && !this.data.detailVerified) {
      wx.showToast({
        title: '正在同步投票数据，请稍候',
        icon: 'none'
      });
      return;
    }

    if (!this.data.already11) {
      let voteNumberPerPerson111 = e.currentTarget.dataset.num
      let isEnd111 = e.currentTarget.dataset.bool
      let option111 = e.currentTarget.dataset.obj

      this.setData({
        colorIndex: e.currentTarget.dataset.index,
        voteNumberPerPerson111,
        isEnd111,
        option111,
        already: true

      });
      console.log("xxxx", voteNumberPerPerson111,
        isEnd111,
        option111)
    }
  },

  // 进度条
  progress: function () {
    let that = this;
    let percent = 80; //获取percent
    that.setData({
      percent: percent
    })
  },





  /**
   * 跳转传参，传递板块名
   */
  tiaozhuan(e) {
    if (this.data.DONOT == "000") {
      var choosetitle = e.currentTarget.dataset.choosetitle;
      app.choosetitle1 = this.data.choosetitle1;
      console.log("ccccvvvvvvv", choosetitle);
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

    console.log("index:", index);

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

  async changanshanchu(e) {
    console.log("changanshanchu called with:", e.currentTarget.dataset);
    var _id = app.userInfo && app.userInfo.userId;
    // 检测评论作者
    var pdwb = e.currentTarget.dataset.id1 !== undefined ? e.currentTarget.dataset.id1 : e.currentTarget.dataset.id0;
    var post = this.data.ss_xx || {};
    var postDetail = post.ss_xx || {};
    var postOwnerId = postDetail.lzid || post.authorId || post.userId || '';

    var isCommentOwner = Boolean(_id && pdwb === _id);
    var isPostOwner = Boolean(_id && _id === postOwnerId);
    if (!isPostOwner && _id) {
      // 复用马甲身份反查逻辑，与 showCommentMenu 保持一致
      var postMaskId = post.identityId || postDetail.identityId || post.maskId || postDetail.maskId || (post.isMask ? postOwnerId : '');
      var masks = (app.userInfo && Array.isArray(app.userInfo.masks)) ? app.userInfo.masks : [];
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
      // 管理员治理违规评论：必须填写原因
      wx.showModal({
        title: '违规评论治理',
        content: '',
        placeholderText: '请填写删除理由（必填）',
        editable: true,
        confirmText: '确认删除',
        confirmColor: '#FF4D49',
        cancelText: '取消',
        cancelColor: '#8b8b8b',
        async success(res) {
          if (res.confirm) {
            var reason = (res.content || '').trim();
            if (!reason) {
              wx.showToast({ title: '请填写删除理由', icon: 'none' });
              return;
            }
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
                  return;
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
                that.setData(updatePayload);
                wx.showToast({ title: '治理删除成功', icon: 'none' });
                return;
              } catch (err) {
                console.error('管理员删除评论失败', err);
                wx.showToast({ title: errorMessage(err, '删除失败'), icon: 'none' });
                return;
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
            } catch (err) {
              console.error('管理员删除评论失败', err);
              wx.showToast({ title: errorMessage(err, '删除失败'), icon: 'none' });
              return;
            }

            // 更新界面与列表
            if (e.currentTarget.dataset.index1 === undefined) {
              ss_xx.huifunr.splice(index, 1);
            } else {
              ss_xx.huifunr[index].huifu.splice(index1, 1);
              ss_xx.huifunr[index].huifunb = Math.max(0, (ss_xx.huifunr[index].huifunb || 0) - 1);
            }

            that.setData({ "ss_xx.ss_xx": ss_xx });
            wx.showToast({ title: '治理删除成功', icon: 'none' });

            app.ssinfo.plnb = Math.max(0, app.ssinfo.plnb - 1 - jianqu);
            var xx = that.data.ss_xx;
            xx.ss_xx.huifunb = app.ssinfo.plnb;
            that.setData({ ss_xx: xx });
          }
        }
      });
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
   * 发送评论
   */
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

    const perfMetrics = {
      t_start: Date.now(),
      t_text_check_ms: 0,
      t_img_check_ms: 0,
      t_img_upload_ms: 0,
      t_fbpl_client_ms: 0,
      t_total_client_ms: 0
    };

    try {
      // 未登录
      if (!this.checkFullLogin()) return;

      var text = this.data.wbnr || '';
      var imgs = this.data.imgs || [];
      if (text.length == 0 && imgs.length == 0) {
        wx.showToast({
          title: '没说什么',
          icon: 'none',
          duration: 800,
        });
        return;
      }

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

      var that = this;
      that.setData({ Imgs: [] });

      // 并行执行文本检测与图片检测
      const textCheckStart = Date.now();
      const textCheckPromise = text.length > 0
        ? this.checkStr(text).then(ok => {
            perfMetrics.t_text_check_ms = Date.now() - textCheckStart;
            return ok;
          })
        : Promise.resolve(true);

      const imgCheckStart = Date.now();
      let imgCheckPromise = Promise.resolve(true);
      if (imgs.length > 0) {
        var index = imgs[0].lastIndexOf(".");
        var ext = imgs[0].substring(index + 1).toLowerCase();
        var isGif = (ext === 'gif');
        imgCheckPromise = (isGif ? that.GIFimgcheck() : that.imgcheck()).then(ok => {
          perfMetrics.t_img_check_ms = Date.now() - imgCheckStart;
          return ok;
        });
      }

      const [checkOk, imgOk] = await Promise.all([textCheckPromise, imgCheckPromise]);

      if (!checkOk) {
        wx.hideLoading();
        wx.showToast({
          title: '含有违法违规内容',
          icon: 'none',
          duration: 4000,
        });
        return;
      }

      if (!imgOk) {
        wx.hideLoading();
        wx.showToast({
          title: imgs[0] && imgs[0].toLowerCase().endsWith('.gif') ? '动图检测出现问题' : '图片检测出现问题',
          icon: 'none',
          duration: 2000,
        });
        return;
      }

      wx.showLoading({
        title: '快送到了..',
        mask: true
      });

      // 2. 读取发帖时的身份信息与当前选中的发评身份（主号 or 马甲）
    const postDetail = this.data.ss_xx && this.data.ss_xx.ss_xx || {};
    const postIsMask = Boolean(postDetail.isMask);
    const postIdentityId = postDetail.identityId || '';
    const isPostOwner = app.userInfo && app.userInfo.userId && app.userInfo.userId === postDetail.lzid;

    const currentActiveIdentity = this.data.activeIdentity || identityService.getActiveIdentity();
    const isMask = Boolean(currentActiveIdentity && !currentActiveIdentity.isPrimary && currentActiveIdentity.identityId && currentActiveIdentity.identityId !== (app.userInfo && app.userInfo.userId));

    // 只有发帖身份与当前发评身份完全对齐时，才认作楼主，避免马甲发帖用主号评论（或主号发帖用马甲评论）时暴露关联
    let louzhu = false;
    let niming = false;
    if (isPostOwner) {
      if (postIsMask && isMask && currentActiveIdentity.identityId === postIdentityId) {
        louzhu = true;
      } else if (!postIsMask && !isMask) {
        louzhu = true;
        niming = Boolean(postDetail.niming1);
      }
    }

    // 登录时已经取得该字段，无需在每次评论前再次直读 users 集合。
    var pinglunguode = app.userInfo && app.userInfo.pinglunguode || [];
    var first = Array.isArray(pinglunguode) && JSON.stringify(pinglunguode).includes(this.data.id);

    let commentName = '校园用户';
    let commentPhoto = '/images/message/touxiang1.png';

    if (isMask) {
      commentName = currentActiveIdentity.nickname || '马甲用户';
      commentPhoto = currentActiveIdentity.avatar || '/images/message/touxiang1.png';
    } else {
      commentName = app.userInfo.userinfo && app.userInfo.userinfo.username || '校园用户';
      commentPhoto = app.userInfo.userinfo && app.userInfo.userinfo.userphoto || '/images/message/touxiang1.png';
    }

    const authorSchoolId = (typeof app.getHomeSchoolId === 'function' ? app.getHomeSchoolId() : (app.homeSchoolId || (app.userInfo && app.userInfo.homeSchoolId))) || '';

    var pinglunnr = {
      isorder: Boolean(this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.orderdetail && this.data.ss_xx.ss_xx.orderdetail.ordertitle),
      dianzhanID: [], // 点赞人的id
      pldianzannb: 0, // 该帖点赞数量
      pinglunID: this.data.id + new Date().getTime(), // 评论的id
      liuyan: this.data.liuyan,
      title: this.data.ss_xx.title,
      photo: commentPhoto,
      gender: app.userInfo.userinfo && app.userInfo.userinfo.gender || '', // 性别
      name: commentName,
      authorSchoolId: authorSchoolId,
      time: new Date().getTime(), // 发布时间
      plrid: app.userInfo.userId, // 评论人我的id
      isMask: isMask,
      identityId: isMask ? currentActiveIdentity.identityId : app.userInfo.userId,
      bhfpl: this.data.xx ? this.data.xx.wbnr : '',  // 安全访问，防止xx为null
      wbnr: text,
      tp: [], // 图片数组
      ywnr: this.data.ss_xx.ss_xx.nr,
      zhuanye: app.userInfo.userinfo && app.userInfo.userinfo.zhuanye || '',
      louzhu: louzhu,
      niming: niming,
      ssid: this.data.id,
      lzid: this.data.ss_xx.ss_xx.lzid,
      lv: 0, // 表示对帖子的直接评论
      huifu: [],
      path: utils.getPostTargetUrl({ postId: this.data.id, postType: 'ss', source: 'comment', schoolId: this.data.schoolId, liuyan: this.data.liuyan }).replace(/^\//, '')
    };

    if (this.data.liuyan == true) {
      pinglunnr.ywnr = "【推文】" + this.data.ss_xx.title;
    }
    if (pinglunnr.ywnr.length == 0) {
      pinglunnr.ywnr = '分享的' + this.data.ss_xx.ss_xx.tp.length + '张图片';
    }
    var pd = [first, "", ""]; // 判断用，first,__openid(被评论的),__time(被评论的)
    var riqi = utils.dateFormat(pinglunnr.time, "yyyy-MM-dd hh:mm"); // 发送订阅消息所用日期格式
    pinglunnr.riqi = riqi;
    // 楼主才有此步骤，判断匿名
    var xx = this.data.xx; // 原回复
    // 说明点击了回复按钮
    if (xx && xx != "") {  // 同时检查xx不为null
      // 说明点击了回复按钮，此时不知回复层级
      pd[1] = xx.lv0;
      pd[2] = xx.time;
      var lv = xx.lv; // 其实被回复人lv
      pinglunnr.bhfpl = xx.wbnr; // 被回复的评论
      pinglunnr.bhfid = xx.id;
      pinglunnr.targetPinglunId = xx.targetPinglunId || xx.pinglunID || '';
      if (lv === 0 || lv === '0' || !lv) {
        // 回复lv0（一级评论）
        pinglunnr.lv = 1;
        pinglunnr.yuanname = commentName;
        pinglunnr.name = commentName;

        var index = this.data.index;
        var zhankai = "ss_xx.ss_xx.huifunr[" + index + "].zhankai";
        console.log('😄', zhankai);
        this.setData({
          [zhankai]: true,
        });
      } else {
        // 回复lv1,lv2（二级/三级评论）
        pinglunnr.lv = 2;
        pinglunnr.yuanname = commentName;
        pinglunnr.name = commentName + " 回复 " + xx.name;
      }
    }

    // 马住回复id合集

    // 上传图片
    var Imgs = that.data.Imgs;
    console.log("imgs:", Imgs);
    if (Imgs.length != 0) {
      var fileID = [];
      var time = new Date().getTime();

      const imgUploadStart = Date.now();
      // 并行上传所有图片
      const uploadPromises = Imgs.map((filePath, i) => {
          return new Promise((resolve, reject) => {
            // 获取文件扩展名
            let ext = filePath.substring(filePath.lastIndexOf(".") + 1).toLowerCase();
            // 如果没有扩展名或者扩展名不合法，默认使用 jpg
            if (!ext || ext.length > 4) {
              ext = "jpg";
            }

            const cloudPath = "ss_img1/" + app.userInfo._id + "-" + time + "-" + i.toString() + "." + ext;

            wx.cloud.uploadFile({
              cloudPath: cloudPath,
              filePath: filePath,
              success: res => {
                console.log('上传成功：', res);
                resolve(res.fileID);
              },
              fail: err => {
                console.error("上传失败：", err);
                reject(err);
              }
            });
          });
        });

        try {
          fileID = await Promise.all(uploadPromises);
          perfMetrics.t_img_upload_ms = Date.now() - imgUploadStart;
          pinglunnr.tp = fileID; // ！！！说说信息中的图片写入完毕
          console.log("说说图片", fileID);
          // 带图发帖
          const fbplStart = Date.now();
          var publishResult = await this.fbpl(pinglunnr, pd); // 云函数上传发表
          perfMetrics.t_fbpl_client_ms = Date.now() - fbplStart;
        } catch (err) {
          wx.hideLoading();
          wx.showToast({
            title: '图片上传失败',
            icon: 'none',
            duration: 2000
          });
          console.error("图片上传失败", err);
          return;
        }

      } else {
        // 纯文本发帖
        const fbplStart = Date.now();
        var publishResult = await this.fbpl(pinglunnr, pd); // 云函数上传发表
        perfMetrics.t_fbpl_client_ms = Date.now() - fbplStart;
      }

      perfMetrics.t_total_client_ms = Date.now() - perfMetrics.t_start;
      console.log('[PERF_METRICS] comment_submit:', {
        text_check_ms: perfMetrics.t_text_check_ms,
        img_check_ms: perfMetrics.t_img_check_ms,
        img_upload_ms: perfMetrics.t_img_upload_ms,
        fbpl_client_ms: perfMetrics.t_fbpl_client_ms,
        total_client_ms: perfMetrics.t_total_client_ms
      });

      if (!publishResult) {
        // this.fbpl 内部异常时已先行关闭 Loading 并弹出 Toast，此处直接退出避免二次 hideLoading 冲刷覆盖 Toast
        return;
      }

      wx.hideLoading();
      // 评论成功

      if (this.commentStorageVersion === 2) {
        let comment = (publishResult && publishResult.comment) ? publishResult.comment : null;
        if (!comment) {
          const commentId = (publishResult && (publishResult.commentId || publishResult._id)) || ('temp_' + Date.now());
          const isL2 = Boolean(this.data.huifub || (pd && pd[1] !== ""));
          comment = {
            commentId,
            _id: commentId,
            postId: this.data.id,
            level: isL2 ? 2 : 1,
            content: text,
            images: pinglunnr.tp || [],
            authorSnapshot: {
              nickname: commentName,
              avatar: commentPhoto,
              gender: (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.gender) || ''
            },
            authorSchoolId: pinglunnr.authorSchoolId || '',
            isLouzhu: Boolean(pinglunnr.louzhu),
            isMask: Boolean(pinglunnr.isMask),
            publicAuthorId: pinglunnr.isMask ? pinglunnr.identityId : (app.userInfo && app.userInfo.userId || ''),
            likeCount: 0,
            status: 'normal',
            createdAt: (publishResult && publishResult.createdAt) || Date.now()
          };
          if (isL2) {
            comment.rootCommentId = (this.data.huifub && this.data.huifub.rootCommentId) || (pd && pd[1]) || '';
            comment.replyToCommentId = (this.data.huifub && this.data.huifub.replyToCommentId) || comment.rootCommentId;
            if (this.data.huifub && this.data.huifub.replyToTarget) {
              comment.replyToTarget = this.data.huifub.replyToTarget;
            }
          }
        }
        const postContext = { schoolId: this.data.schoolId };
        const huifunr = (this.data.ss_xx && this.data.ss_xx.ss_xx && Array.isArray(this.data.ss_xx.ss_xx.huifunr))
          ? this.data.ss_xx.ss_xx.huifunr
          : [];

        // 帖子总回复计数递增
        app.ssinfo.plnb = Math.max(0, (app.ssinfo.plnb || 0) + 1);
        const xx = this.data.ss_xx;
        xx.ss_xx.huifunb = app.ssinfo.plnb;

        const isReply = (comment && comment.level === 2) || (pd && pd[1] !== "");
        if (isReply) {
          const targetRootId = (comment && comment.rootCommentId) || (this.data.huifub && this.data.huifub.rootCommentId);
          let parentIdx = this.data.index;
          const isTargetPinned = Boolean(this.data.pinnedComment && (
            (targetRootId && (targetRootId === this.data.pinnedComment.commentId || targetRootId === this.data.pinnedComment._id)) ||
            parentIdx === 'pinned'
          ));

          if (isTargetPinned) {
            const parentVm = this.data.pinnedComment;
            const adaptedReply = commentService.adaptReplyToViewModel(comment, parentVm, postContext);
            if (!Array.isArray(parentVm.huifu)) parentVm.huifu = [];
            parentVm.huifu.push(adaptedReply);
            parentVm.replyCount = Math.max(0, (parentVm.replyCount || parentVm.huifunb || 0) + 1);
            parentVm.huifunb = parentVm.replyCount;
            parentVm.zhankai = true;
            this.setData({ pinnedComment: parentVm });
          } else {
            if (targetRootId) {
              const foundIdx = huifunr.findIndex(c => (c.commentId || c._id) === targetRootId);
              if (foundIdx !== -1) parentIdx = foundIdx;
            }
            if (parentIdx !== undefined && huifunr[parentIdx]) {
              const parentVm = huifunr[parentIdx];
              const adaptedReply = commentService.adaptReplyToViewModel(comment, parentVm, postContext);
              if (!Array.isArray(parentVm.huifu)) parentVm.huifu = [];
              parentVm.huifu.push(adaptedReply);
              parentVm.replyCount = Math.max(0, (parentVm.replyCount || parentVm.huifunb || 0) + 1);
              parentVm.huifunb = parentVm.replyCount;
              parentVm.zhankai = true;
            }
          }
        } else {
          const adaptedComment = commentService.adaptCommentToViewModel(comment, postContext);
          let insertIdx = 0;
          const firstNonHotIdx = huifunr.findIndex(c => !c.isHot);
          if (firstNonHotIdx !== -1) {
            insertIdx = firstNonHotIdx;
          } else if (huifunr.some(c => c.isHot)) {
            insertIdx = huifunr.length;
          }
          huifunr.splice(insertIdx, 0, adaptedComment);
          if (app && app.ssinfo) {
            app.ssinfo.latestComments = huifunr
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
        }

        this.setData({
          "ss_xx.ss_xx.huifunr": huifunr,
          ss_xx: xx,
          wbnr: "",
          xx: "",
          huifub: null,
          imgs: [],
          input: "留下你的评论吧",
          activeReplyId: '',
          focus: false
        }, () => {
          var _this = this;
          wx.showModal({
            title: '',
            content: '评论成功👏',
            showCancel: false,
            confirmText: 'ok',
            confirmColor: '#FF4D49',
            cancelText: '否',
            cancelColor: '#8b8b8b',
            success(res) {
              if (res.confirm) {
                _this.allowup();
                return true;
              }
            }
          });
        });
        return;
      }

      var huifunr = this.data.ss_xx.ss_xx.huifunr;
      // 这里本地进行判断
      app.ssinfo.plnb++;
      console.log(app.ssinfo.plnb);
      var xx = this.data.ss_xx;
      xx.ss_xx.huifunb = app.ssinfo.plnb;
      this.setData({
        ss_xx: xx
      });
      if (pd[1] != "") {
        // 这是回复别人
        var index = this.data.index;
        huifunr[index].huifu.push(pinglunnr);
        huifunr[index].huifunb++;
      } else {
        huifunr.push(pinglunnr);
      }
      console.log("说说图片33333331", huifunr);

      this.setData({
        "ss_xx.ss_xx.huifunr": huifunr,
        wbnr: "",
        xx: "",
        huifub: null,
        imgs: [],
        input: "留下你的评论吧",
        activeReplyId: '',  // 清空高亮
        focus: false  // 收起键盘
      }, () => {
        // 推送订阅弹窗
        // 订阅通知
        var _this = this;
        wx.showModal({
          title: '',
          content: '评论成功👏',
          showCancel: false,
          confirmText: 'ok',
          confirmColor: '#FF4D49',
          cancelText: '否',
          cancelColor: '#8b8b8b',
          success(res) {
            if (res.confirm) {
              // console.log('用户点击确定')
              _this.allowup();
              return true;
            } else if (res.cancel) {
              // console.log('用户点击取消')
              return false;
            }
          }
        });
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
  },


  //失去焦点，收起键盘
  //键盘收起
  setChatListHeight() {
    this.setData({
      chatListHeight: app.globalData.sysHeight - app.globalData.statsuBarHeight - this.data.headHeight - this.data.keyboardHeight - this.data.inutPanelHeight
    })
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

  // 回到首页
  blackindex() {
    var obj = wx.getLaunchOptionsSync();
    if (obj.scene == 1154) {
      wx.showToast({
        title: '前往小程序👇',
        icon: 'none',
        duration: 2000,
      });
      return;
    }
    wx.switchTab({
      url: '/pages/index/index'
    });
  },

  // 点击键盘遮罩，收起键盘
  hideKeyboard() {
    // 判断输入框是否有内容（文本或草稿图片）
    const hasContent = (this.data.wbnr && this.data.wbnr.trim().length > 0) || (Array.isArray(this.data.imgs) && this.data.imgs.length > 0);

    // 如果输入框没有内容，且处于回复状态（placeholder包含"回复"），清空回复相关内容
    if (!hasContent && this.data.input && this.data.input.includes('回复')) {
      this.setData({
        focus: false,  // 移除输入框焦点，收起键盘
        input: '留下你的评论吧',  // 恢复默认placeholder
        xx: null,  // 清空回复对象
        huifub: null,  // 清空V2回复上下文
        index: null,  // 清空回复索引
        activeReplyId: ''  // 清空高亮
      });
    } else {
      // 只收起键盘，不清空回复状态（保留草稿内容与当前回复目标）
      this.setData({
        focus: false  // 移除输入框焦点，收起键盘
      });
    }
  },

  // 阻止遮罩层滚动
  preventTouchMove() { },

  loadIdentityState() {
    const activeIdentity = identityService.getActiveIdentity();
    const { primary, masks, all } = identityService.buildIdentities(app.userInfo);
    this.setData({
      activeIdentity: activeIdentity || primary,
      identityList: all,
      primaryIdentity: primary,
      maskList: masks
    });
  },

  syncIdentitiesQuietly() {
    if (typeof identityService !== 'undefined' && typeof identityService.fetchMyIdentities === 'function') {
      identityService.fetchMyIdentities(false).then(() => {
        if (!this._isPageUnloaded && typeof this.loadIdentityState === 'function') {
          this.loadIdentityState();
        }
      }).catch(() => {});
    }
  },

  openIdentitySheet() {
    const t0 = Date.now();
    if (!this.checkFullLogin()) return;

    // 1. 同步从内存/本地缓存准备身份列表
    const activeIdentity = identityService.getActiveIdentity();
    const { primary, masks, all } = identityService.buildIdentities(app.userInfo);
    const t1 = Date.now();

    this._identitySheetOpenCount = (this._identitySheetOpenCount || 0) + 1;
    const openCount = this._identitySheetOpenCount;
    const isFirstOpen = openCount === 1;

    // 2. 单次 setData 立即唤起弹窗并更新身份状态
    const t2 = Date.now();
    this.setData({
      showIdentitySheet: true,
      activeIdentity: activeIdentity || primary,
      identityList: all,
      primaryIdentity: primary,
      maskList: masks
    }, () => {
      const t3 = Date.now();
      console.log('[PERF][plate2][openIdentitySheet]', {
        page: 'plate2',
        openCount,
        isFirstOpen,
        clickStartTime: t0,
        dataReadyTime: t1,
        setDataStartTime: t2,
        renderCompleteTime: t3,
        prepDurationMs: t1 - t0,
        setDataWaitMs: t2 - t1,
        renderDurationMs: t3 - t2,
        totalDurationMs: t3 - t0
      });
    });

    // 3. 后台 SWR 静默拉取最新马甲列表（非阻塞校验与局部纠偏）
    identityService.fetchMyIdentities().then(() => {
      if (!this.data.showIdentitySheet) return;
      const latestActive = identityService.getActiveIdentity();
      const { primary: p, masks: m, all: a } = identityService.buildIdentities(app.userInfo);
      const currentMasksJson = JSON.stringify(this.data.maskList || []);
      const newMasksJson = JSON.stringify(m || []);
      const currentActiveId = this.data.activeIdentity && this.data.activeIdentity.identityId;
      const latestActiveId = latestActive && latestActive.identityId;

      if (currentMasksJson !== newMasksJson || currentActiveId !== latestActiveId) {
        this.setData({
          activeIdentity: latestActive || p,
          identityList: a,
          primaryIdentity: p,
          maskList: m
        });
      }
    }).catch(e => {
      console.warn('[plate2] 后台静默刷新马甲列表失败（使用本地缓存降级）:', e);
    });
  },


  closeIdentitySheet() {
    this.setData({ showIdentitySheet: false });
  },

  selectIdentity(e) {
    const identityId = e.currentTarget.dataset.identityId;
    if (!identityId) return;
    identityService.setActiveIdentityId(identityId);
    const { primary, masks, all } = identityService.buildIdentities(app.userInfo);
    const target = all.find(item => item.identityId === identityId) || primary;
    this.setData({
      activeIdentity: target,
      identityList: all,
      primaryIdentity: primary,
      maskList: masks,
      showIdentitySheet: false
    });
    wx.showToast({
      title: '已切换为 ' + (target ? target.nickname : ''),
      icon: 'none',
      duration: 1500
    });
  },

  openCreateMaskModal() {
    if (this.data.maskList && this.data.maskList.length >= 2) {
      wx.showToast({ title: '最多只能创建2个马甲', icon: 'none' });
      return;
    }
    const setup = identityService.getRandomEmojiSetup();
    this.setData({
      showCreateMaskModal: true,
      selectedEmoji: setup.emoji,
      selectedEmojiBg: setup.bg,
      newMaskNickname: setup.nickname,
      newMaskAvatar: setup.avatar,
      emojiPickerList: identityService.EMOJI_LIST,
      createMaskLoading: false
    });
  },

  randomizeMaskEmoji() {
    const setup = identityService.getRandomEmojiSetup();
    this.setData({
      selectedEmoji: setup.emoji,
      selectedEmojiBg: setup.bg,
      newMaskNickname: setup.nickname,
      newMaskAvatar: setup.avatar
    });
  },

  selectEmoji(e) {
    const emoji = e.currentTarget.dataset.emoji;
    if (!emoji) return;
    const avatar = identityService.generateEmojiAvatar(emoji, this.data.selectedEmojiBg);
    this.setData({
      selectedEmoji: emoji,
      newMaskAvatar: avatar
    });
  },

  closeCreateMaskModal() {
    this.setData({ showCreateMaskModal: false, createMaskLoading: false });
  },

  onMaskNicknameInput(e) {
    this.setData({ newMaskNickname: e.detail.value });
  },

  async submitCreateMask() {
    const nickname = (this.data.newMaskNickname || '').trim();
    if (!nickname) {
      wx.showToast({ title: '请填写马甲昵称', icon: 'none' });
      return;
    }
    this.setData({ createMaskLoading: true });
    try {
      wx.showLoading({ title: '创建中...', mask: true });
      await identityService.createMask(nickname, this.data.newMaskAvatar);
      wx.hideLoading();
      this.loadIdentityState();
      this.setData({
        showCreateMaskModal: false,
        showIdentitySheet: false,
        createMaskLoading: false
      });
      wx.showToast({ title: '创建成功并已切换', icon: 'success' });
    } catch (err) {
      wx.hideLoading();
      this.setData({ createMaskLoading: false });
      wx.showToast({ title: errorMessage(err, '创建失败，请重试'), icon: 'none' });
    }
  },

  deleteMaskItem(e) {
    const identityId = e.currentTarget.dataset.identityId;
    if (!identityId) return;
    const that = this;
    wx.showModal({
      title: '提示',
      content: '确定要删除此马甲吗？',
      success: async (res) => {
        if (res.confirm) {
          try {
            wx.showLoading({ title: '删除中...', mask: true });
            await identityService.deleteMask(identityId);
            wx.hideLoading();
            that.loadIdentityState();
            wx.showToast({ title: '已删除', icon: 'success' });
          } catch (err) {
            wx.hideLoading();
            wx.showToast({ title: errorMessage(err, '删除失败'), icon: 'none' });
          }
        }
      }
    });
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
