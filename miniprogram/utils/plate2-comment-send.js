const placeholderModule = require('./plate2-comment-placeholder') || {};
const subscribeService = require('../services/subscribe-service');
const getRandomCommentPlaceholder = typeof placeholderModule.getRandomCommentPlaceholder === 'function'
  ? placeholderModule.getRandomCommentPlaceholder
  : () => '留下你的评论吧';

async function fasong(deps) {
  const app = getApp()
  const { commentService, identityService, utils } = deps || {}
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
      const imgs = Array.isArray(this.data.imgs) ? [...this.data.imgs] : [];
      const checkedImgs = Array.isArray(this.data.Imgs) && this.data.Imgs.length > 0 ? this.data.Imgs : [];
      const rawUploadImgs = [...(checkedImgs.length > 0 ? checkedImgs : imgs)];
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
        showKeyboardMask: false,
        isInputExpanded: false
      });
      if (this._clearWbnrTimer) clearTimeout(this._clearWbnrTimer);
      if (this._clearWbnrLockTimer) clearTimeout(this._clearWbnrLockTimer);
      this._clearWbnrTimer = setTimeout(() => {
        this._clearWbnrTimer = null;
        if (this._isClearingWbnr && this.data.wbnr !== "") {
          this.setData({ wbnr: "", currentCursor: 0 });
        }
      }, 100);
      this._clearWbnrLockTimer = setTimeout(() => {
        this._clearWbnrLockTimer = null;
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

      const that = this;

      // 提前弹出 loading，并立即与订阅弹窗并行启动合规审核（复用 60s 内同内容已通过的审核缓存）
      if (typeof wx !== 'undefined' && typeof wx.showLoading === 'function') {
        wx.showLoading({ title: '正在排队', mask: true });
      }
      const reviewKey = text + '|' + imgs.join(',');
      const cachedReview = this._lastCommentReviewCache;
      const hitReviewCache = Boolean(
        cachedReview &&
        cachedReview.key === reviewKey &&
        cachedReview.passed === true &&
        Date.now() < cachedReview.expiresAt
      );
      let reviewSettled = hitReviewCache;
      const reviewAllPromise = hitReviewCache
        ? Promise.resolve([true, true])
        : Promise.all([
            text.length > 0 ? that.checkStr(text) : Promise.resolve(true),
            imgs.length > 0
              ? (imgs[0].substring(imgs[0].lastIndexOf(".") + 1).toLowerCase() === 'gif' ? that.GIFimgcheck() : that.imgcheck())
              : Promise.resolve(true)
          ]).then(res => {
            reviewSettled = true;
            if (res[0] && res[1]) {
              that._lastCommentReviewCache = {
                key: reviewKey,
                passed: true,
                expiresAt: Date.now() + 60 * 1000
              };
            }
            return res;
          });

      // 对标朵朵原版：发送评论/回复时先完成 SUBSCRIBE_MESSAGE 订阅
      const subscribeBack = (typeof this.selectComponent === 'function')
        ? this.selectComponent('#subscribe_back')
        : null;
      const subRes = await subscribeService.promiseRequestSubscribe([subscribeService.SUBSCRIBE_MESSAGE], subscribeBack, {}, this);

      // 若用户点击“开启通知”跳去系统设置页，返回后暂停发送并恢复输入框内容，等待用户再次点击发送（下次直接复用上述并行审核缓存）
      if (subRes && subRes.openedSetting) {
        try { if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') wx.hideLoading(); } catch (_) {}
        if (this._clearWbnrTimer) { clearTimeout(this._clearWbnrTimer); this._clearWbnrTimer = null; }
        if (this._clearWbnrLockTimer) { clearTimeout(this._clearWbnrLockTimer); this._clearWbnrLockTimer = null; }
        this._isClearingWbnr = false;
        this.setData({
          wbnr: text,
          imgs: [...imgs],
          tp: [...imgs],
          currentCursor: text.length,
          keyboardHeight: 0,
          showEmojiPanel: false,
          isInputExpanded: false,
          showKeyboardMask: false,
          focus: false
        });
        if (subRes.enabled && typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
          wx.showToast({ title: '通知已开启，请再次点击发送', icon: 'none', duration: 2000 });
        }
        return;
      }

      // 若订阅返回时审核尚未结束，再切为“正在审核”loading；若已结束则 0ms 直接继续
      if (!reviewSettled && typeof wx !== 'undefined' && typeof wx.showLoading === 'function') {
        wx.showLoading({ title: '正在审核', mask: true });
      }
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
        path: utils.getPostTargetUrl({ postId: this.data.id, postType: 'ss', source: 'comment', schoolId: this.data.schoolId }).replace(/^\//, '')
      };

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

      // 阶段一：等待已并行启动的合规审查结果
      const [checkOk, imgOk] = await reviewAllPromise;
      try { if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') wx.hideLoading(); } catch (_) {}
      if (!checkOk || !imgOk) {
        if (this._clearWbnrTimer) { clearTimeout(this._clearWbnrTimer); this._clearWbnrTimer = null; }
        if (this._clearWbnrLockTimer) { clearTimeout(this._clearWbnrLockTimer); this._clearWbnrLockTimer = null; }
        this._isClearingWbnr = false;
        const failReason = !checkOk ? '含有违法违规或敏感内容' : '图片检测未通过';
        this.setData({
          wbnr: text,
          imgs: [...imgs],
          tp: [...imgs],
          currentCursor: text.length,
          isInputExpanded: true,
          showKeyboardMask: true,
          focus: true
        });
        wx.showToast({ title: `内容${failReason}，已保留草稿`, icon: 'none', duration: 2600 });
        return;
      }

      // 阶段二：合规通过立即乐观上屏（0ms 体感瞬发），后台静默传图与入库
      const optimisticRaw = {
        commentId: pendingCommentId,
        _id: pendingCommentId,
        pinglunID: pendingCommentId,
        postId: this.data.id,
        level: isReply ? 2 : 1,
        content: text,
        images: imgs,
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
        input: getRandomCommentPlaceholder(),
        activeReplyId: '',
        showEmojiPanel: false,
        usedEmojiCurrent: 0,
        showKeyboardMask: false,
        isInputExpanded: false,
        focus: false
      });
      setTimeout(() => {
        this._isClearingWbnr = false;
      }, 1000);

      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({
          title: isReply ? '回复成功' : '评论成功',
          icon: 'success',
          duration: 1000
        });
      }

      // 阶段三：后台静默上传图片（如有）并调云函数入库；失败自动撤回乐观评论并恢复草稿
      (async () => {
        try {
          const uploadList = (Array.isArray(that.data.Imgs) && that.data.Imgs.length > 0)
            ? [...that.data.Imgs]
            : rawUploadImgs;
          if (uploadList.length > 0) {
            const uploadTime = Date.now();
            const uploadPromises = uploadList.map((filePath, i) => {
              // 已是云存储或公网链接时直接复用，否则必须上传到云存储，严禁把 wxfile:// 本地临时路径入库
              if (typeof filePath === 'string' && (/^cloud:\/\//i.test(filePath) || (/^https?:\/\//i.test(filePath) && !/^https?:\/\/tmp\//i.test(filePath)))) {
                return Promise.resolve(filePath);
              }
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
            pinglunnr.tp = await Promise.all(uploadPromises);
          }

          const publishResult = await that.fbpl(pinglunnr, pd);
          if (!publishResult) {
            const failMsg = that._lastCommentErrorMsg || '发送失败';
            that._lastCommentErrorMsg = '';
            that._handleOptimisticCommentFailure(pendingCommentId, isReply, targetPinned, targetParentIdx, text, imgs, failMsg, replyContextSnapshot);
            return;
          }

          that._handleOptimisticCommentSuccess(pendingCommentId, publishResult, isReply, targetPinned, targetParentIdx);

          // 若该帖包含进行中的评论抽奖，留评成功后自动尝试入池
          try {
            const lotteryComp = that.selectComponent && that.selectComponent('#lottery-box');
            if (lotteryComp && typeof lotteryComp.autoJoinAfterComment === 'function') {
              lotteryComp.autoJoinAfterComment();
            }
          } catch (_) {}
        } catch (bgErr) {
          console.error('后台评论入库异常，已自动撤回:', bgErr);
          that._handleOptimisticCommentFailure(pendingCommentId, isReply, targetPinned, targetParentIdx, text, imgs, '发送失败', replyContextSnapshot);
        }
      })();

    } finally {
      this._fasongSubmitting = false;
    }
}

async function changewbnrtijiao(deps) {
  const app = getApp()
  const { postService } = deps || {}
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
}

module.exports = { fasong, changewbnrtijiao }
