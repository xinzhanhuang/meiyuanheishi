async function changanshanchu(deps, e) {
  const app = getApp()
  const { commentService, adminService } = deps || {}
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
      const isAiComment = Boolean(dataset.isAi);
      const restrictTargetUserId = (!isMaskComment && !isAnonymousComment)
        ? (dataset.authorUserId || (dataset.id1 !== undefined ? dataset.id1 : dataset.id0) || '')
        : '';
      // 马甲评论：按 identityId 反查主账号处罚（主账号处罚后所有马甲同时失效）
      const restrictTargetIdentityId = isMaskComment && !isAiComment
        ? (dataset.identityId || dataset.maskId || '')
        : '';

      let canRestrictUser = Boolean(this.data.canRestrictAuthor);
      let syncContextReady = canRestrictUser;
      if (!canRestrictUser) {
        try {
          const syncCtx = typeof adminService.getContextSync === 'function' ? adminService.getContextSync() : null;
          if (syncCtx && (syncCtx.v2 || syncCtx.permissions)) syncContextReady = true;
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
        // 能定位到作者且（有权限 或 权限上下文尚未加载）时展示联动模块；
        // 上下文未加载时先展示，最终由服务端 restrictUser 校验，避免入口被藏掉
        commentDeleteRestrictVisible: Boolean((restrictTargetUserId || restrictTargetIdentityId) && (canRestrictUser || !syncContextReady)),
        commentDeleteRestrictAi: isAiComment,
        commentDeleteRestrictDays: 0,
        commentDeleteRestrictUserId: restrictTargetUserId,
        commentDeleteRestrictIdentityId: restrictTargetIdentityId,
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
            var index = e.currentTarget.dataset.index;
            var ss_xx = that.data.ss_xx.ss_xx;

            if (that._commentDeleting) return;
            that._commentDeleting = true;

            if (that.commentStorageVersion !== 2) {
              that._commentDeleting = false;
              wx.showToast({ title: '评论数据尚未加载完成', icon: 'none' });
              return;
            }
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
        }
      });
    }
}

async function executeModerateDeleteComment(deps, dataset, reason) {
  const app = getApp()
  const { adminService } = deps || {}
    if (!dataset || !reason) return false;
    var that = this;
    var index = dataset.index;
    var ss_xx = that.data.ss_xx && that.data.ss_xx.ss_xx;
    var index1 = dataset.index1;

    if (that._commentDeleting) return false;
    that._commentDeleting = true;

    if (that.commentStorageVersion !== 2) {
      that._commentDeleting = false;
      return false;
    }
      const commentId = dataset.commentId;
      const isReply = dataset.index1 !== undefined;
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

async function kaishixuanze(deps, e) {
  const app = getApp()
  const { postService, userService } = deps || {}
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
              const lzid = that.data.ss_xx && that.data.ss_xx.ss_xx && that.data.ss_xx.ss_xx.lzid;

              await postService.takeOrder({
                schoolId: that.data.schoolId,
                orderid,
                lzopenid,
                ordertitle,
                takeordername,
                takeorderphone,
                takeorderphoto: (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.userphoto) || '/images/message/touxiang1.png',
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
}

module.exports = { changanshanchu, executeModerateDeleteComment, kaishixuanze }
