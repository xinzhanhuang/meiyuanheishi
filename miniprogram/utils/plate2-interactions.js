const app = getApp();
const commentService = require('../services/comment-service');
const postService = require('../services/post-service');
const { errorMessage } = require('./cloud-call');

module.exports = {
  // 点赞评论（乐观即时更新 + 按评论ID独立状态机防重）
  async pldianzan(e) {
    var userId = app.userInfo && app.userInfo.userId;
    var id = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || this.data.id;
    var plid = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.plid;
    var index0 = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index0;

    var obj = wx.getLaunchOptionsSync ? wx.getLaunchOptionsSync() : {};
    if (obj && obj.scene == 1154) {
      wx.showToast({
        title: '前往小程序👇',
        icon: 'none',
        duration: 2000,
      });
      return;
    }

    // 未登录检查
    if (!this.checkFullLogin()) return;

    if (typeof this.isPostModeratedHidden === 'function' && this.isPostModeratedHidden()) {
      wx.showToast({ title: '该内容已被处理隐藏，暂不支持点赞', icon: 'none' });
      return;
    }

    // 定位目标评论
    const ss_xx = this.data.ss_xx;
    const huifunr = (ss_xx && ss_xx.ss_xx && Array.isArray(ss_xx.ss_xx.huifunr)) ? ss_xx.ss_xx.huifunr : [];
    let commentIndex = -1;
    let isPinned = false;
    let comment = null;

    let subIndex = -1;
    if (index0 === 'pinned' || (this.data.pinnedComment && (this.data.pinnedComment.commentId === plid || this.data.pinnedComment.pinglunID === plid))) {
      comment = this.data.pinnedComment;
      isPinned = true;
    } else if (index0 === 'located' || (this.data.locatedComment && plid && (this.data.locatedComment.commentId === plid || this.data.locatedComment.pinglunID === plid))) {
      comment = this.data.locatedComment;
    } else {
      if (plid) {
        commentIndex = huifunr.findIndex(c => c && (c.commentId === plid || c.pinglunID === plid || `${id}_${c.time}` === plid));
      }
      if (commentIndex === -1 && index0 !== undefined && index0 !== 'pinned' && huifunr[index0]) {
        commentIndex = Number(index0);
      }
      if (commentIndex !== -1) {
        comment = huifunr[commentIndex];
      }
      if (!comment && plid) {
        for (let i = 0; i < huifunr.length; i++) {
          const root = huifunr[i];
          if (root && Array.isArray(root.huifu)) {
            const sIdx = root.huifu.findIndex(r => r && (r.commentId === plid || r.pinglunID === plid || r._id === plid));
            if (sIdx !== -1) {
              comment = root.huifu[sIdx];
              commentIndex = i;
              subIndex = sIdx;
              break;
            }
          }
        }
      }
    }
    if (!comment) {
      return;
    }

    // 占位评论禁止点赞
    if (comment && (comment.isPlaceholder || comment.status === 'deleted_by_user')) {
      return;
    }

    const targetPlid = comment.commentId || comment.pinglunID || plid || `${id}_${commentIndex}`;

    // 1. 立即计算乐观状态
    const currentPllove = !!comment.pllove;
    const nextPllove = !currentPllove;
    const currentNb = Number(comment.pldianzannb || 0);
    const nextNb = nextPllove ? currentNb + 1 : Math.max(0, currentNb - 1);

    // 2. 0ms 立即更新本地状态与界面（不重新排序，保持现有位置稳定）
    comment.pllove = nextPllove;
    comment.pldianzannb = nextNb;
    if (Array.isArray(comment.dianzhanID)) {
      if (nextPllove) {
        if (!comment.dianzhanID.includes(userId)) comment.dianzhanID.push(userId);
      } else {
        const uIdx = comment.dianzhanID.indexOf(userId);
        if (uIdx !== -1) comment.dianzhanID.splice(uIdx, 1);
      }
    }

    const commentUpdates = {};
    if (isPinned) {
      commentUpdates['pinnedComment.pllove'] = nextPllove;
      commentUpdates['pinnedComment.pldianzannb'] = nextNb;
      if (nextPllove) {
        commentUpdates['pinnedComment.likeAnim'] = true;
        setTimeout(() => {
          if (!this._isPageUnloaded) {
            this.setData({
              'pinnedComment.likeAnim': false
            });
          }
        }, 500);
      }
    } else if (index0 === 'located' || (this.data.locatedComment && targetPlid && (this.data.locatedComment.commentId === targetPlid || this.data.locatedComment.pinglunID === targetPlid))) {
      commentUpdates['locatedComment.pllove'] = nextPllove;
      commentUpdates['locatedComment.pldianzannb'] = nextNb;
      if (nextPllove) {
        commentUpdates['locatedComment.likeAnim'] = true;
        setTimeout(() => {
          if (!this._isPageUnloaded) {
            this.setData({
              'locatedComment.likeAnim': false
            });
          }
        }, 500);
      }
    } else {
      if (subIndex !== -1) {
        commentUpdates[`ss_xx.ss_xx.huifunr[${commentIndex}].huifu[${subIndex}].pllove`] = nextPllove;
        commentUpdates[`ss_xx.ss_xx.huifunr[${commentIndex}].huifu[${subIndex}].pldianzannb`] = nextNb;
      } else {
        commentUpdates[`ss_xx.ss_xx.huifunr[${commentIndex}].pllove`] = nextPllove;
        commentUpdates[`ss_xx.ss_xx.huifunr[${commentIndex}].pldianzannb`] = nextNb;
      }
      if (nextPllove) {
        commentUpdates[`ss_xx.ss_xx.huifunr[${commentIndex}].likeAnim`] = true;
        setTimeout(() => {
          if (!this._isPageUnloaded) {
            this.setData({
              [`ss_xx.ss_xx.huifunr[${commentIndex}].likeAnim`]: false
            });
          }
        }, 500);
      }
    }
    this.setData(commentUpdates);

    commentService.notifyCommentState(targetPlid, {
      pllove: nextPllove,
      pldianzannb: nextNb
    });

    // 3. 按评论 ID 独立管理状态机任务（不同评论互不阻塞）
    this._commentLikeTasks = this._commentLikeTasks || {};
    let task = this._commentLikeTasks[targetPlid];
    if (!task) {
      task = this._commentLikeTasks[targetPlid] = {
        inFlight: false,
        desiredState: nextPllove,
        baselineState: currentPllove,
        baselineNb: currentNb,
        listVersion: this._detailReadVersion || 0
      };
    } else {
      task.desiredState = nextPllove;
    }

    if (task.inFlight) {
      // 当前评论已有网络请求在途中，待其完成后自动对齐 task.desiredState
      return;
    }

    task.inFlight = true;
    task.baselineState = currentPllove;
    task.baselineNb = currentNb;
    task.listVersion = this._detailReadVersion || 0;

    const pllzid = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.pllzid) || comment.plrid || '';
    const plnr = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.plnr) || comment.wbnr || '';
    const schoolId = this.data.schoolId || (this.data.ss_xx && (this.data.ss_xx.schoolId || (this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.schoolId))) || (app.globalData && app.globalData.schoolId) || '';

    // 辅助函数：定位并更新主列表中的一级或二级评论
    const updateCommentInList = (latestList, cId, liked, nb, uId) => {
      if (!Array.isArray(latestList)) return {};
      const updates = {};
      for (let i = 0; i < latestList.length; i++) {
        const root = latestList[i];
        if (!root) continue;
        if (root.commentId === cId || root.pinglunID === cId || `${id}_${root.time}` === cId) {
          root.pllove = liked;
          root.pldianzannb = nb;
          if (Array.isArray(root.dianzhanID) && uId) {
            if (liked) {
              if (!root.dianzhanID.includes(uId)) root.dianzhanID.push(uId);
            } else {
              const uIdx = root.dianzhanID.indexOf(uId);
              if (uIdx !== -1) root.dianzhanID.splice(uIdx, 1);
            }
          }
          updates[`ss_xx.ss_xx.huifunr[${i}].pllove`] = liked;
          updates[`ss_xx.ss_xx.huifunr[${i}].pldianzannb`] = nb;
          return updates;
        }
        if (Array.isArray(root.huifu)) {
          const sIdx = root.huifu.findIndex(r => r && (r.commentId === cId || r.pinglunID === cId || r._id === cId));
          if (sIdx !== -1) {
            const subItem = root.huifu[sIdx];
            subItem.pllove = liked;
            subItem.pldianzannb = nb;
            updates[`ss_xx.ss_xx.huifunr[${i}].huifu[${sIdx}].pllove`] = liked;
            updates[`ss_xx.ss_xx.huifunr[${i}].huifu[${sIdx}].pldianzannb`] = nb;
            return updates;
          }
        }
      }
      return updates;
    };

    let committedState = currentPllove;
    let committedNb = currentNb;

    const syncPromise = (async () => {
      try {
        while (true) {
          if (this._isPageUnloaded) break;

          const targetState = task.desiredState;
          let res;
          const isV2 = this.commentStorageVersion === 2 ||
            (this.data && this.data.commentStorageVersion === 2) ||
            Boolean(comment && (comment.commentId || comment.level === 2));
          if (isV2) {
            const commentId = comment.commentId || comment._id || targetPlid;
            res = await commentService.toggleLikeV2({
              schoolId: schoolId,
              postId: id,
              id: id,
              commentId: commentId,
              action: targetState ? 'like' : 'unlike'
            });
          } else {
            res = await commentService.toggleLike({
              schoolId: schoolId,
              id: id,
              dzrid: userId,
              plid: targetPlid,
              name: (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.username) || '',
              photo: (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.userphoto) || '',
              time: Date.now(),
              pllzid: pllzid,
              plnr: plnr
            });
          }

          if (this._isPageUnloaded) break;

          const currentListVersion = this._detailReadVersion || 0;
          const listRefreshed = currentListVersion !== task.listVersion;

          const serverLiked = res && res.liked !== undefined ? res.liked : targetState;
          committedState = serverLiked;
          if (serverLiked === task.baselineState) {
            committedNb = task.baselineNb;
          } else {
            committedNb = serverLiked ? task.baselineNb + 1 : Math.max(0, task.baselineNb - 1);
          }

          commentService.notifyCommentState(targetPlid, {
            pllove: serverLiked,
            pldianzannb: committedNb
          });

          // 如果在途期间用户再次点击，期望状态发生变化，继续下一次循环同步
          if (task.desiredState !== serverLiked) {
            continue;
          }

          // 同步完成：若列表未被整页重载，校准界面
          if (!listRefreshed) {
            if (this.data.pinnedComment && (this.data.pinnedComment.commentId === targetPlid || this.data.pinnedComment.pinglunID === targetPlid)) {
              this.data.pinnedComment.pllove = serverLiked;
              this.data.pinnedComment.pldianzannb = committedNb;
              this.setData({
                'pinnedComment.pllove': serverLiked,
                'pinnedComment.pldianzannb': committedNb
              });
            }
            if (this.data.locatedComment && (this.data.locatedComment.commentId === targetPlid || this.data.locatedComment.pinglunID === targetPlid)) {
              this.data.locatedComment.pllove = serverLiked;
              this.data.locatedComment.pldianzannb = committedNb;
              this.setData({
                'locatedComment.pllove': serverLiked,
                'locatedComment.pldianzannb': committedNb
              });
            }
            const latestHuifunr = (this.data.ss_xx && this.data.ss_xx.ss_xx && Array.isArray(this.data.ss_xx.ss_xx.huifunr)) ? this.data.ss_xx.ss_xx.huifunr : [];
            const listUpdates = updateCommentInList(latestHuifunr, targetPlid, serverLiked, committedNb, userId);
            if (Object.keys(listUpdates).length > 0) {
              this.setData(listUpdates);
              commentService.notifyCommentState(targetPlid, {
                pllove: serverLiked,
                pldianzannb: committedNb
              });
            }
          }
          break;
        }
      } catch (err) {
        const errCode = (err && (err.errCode || err.code)) || (err && err.result && (err.result.errCode || err.result.code)) || 'LIKE_FAILED';
        const errMsg = (err && (err.errMsg || err.message)) || (err && err.result && (err.result.errMsg || err.result.message)) || '点赞失败，请稍后重试';
        const cloudResult = (err && err.result) !== undefined ? err.result : null;
        const commentId = (comment && (comment.commentId || comment._id)) || targetPlid;
        const action = task.desiredState ? 'like' : 'unlike';

        if (typeof console.group === 'function') {
          console.group('[Comments V2 点赞失败]');
        }
        console.error('[Comments V2 点赞失败]');
        console.error('postId:', id);
        console.error('commentId:', commentId);
        console.error('schoolId:', schoolId);
        console.error('action:', action);
        console.error('errCode:', errCode);
        console.error('errMsg:', errMsg);
        if (cloudResult) {
          console.error('云函数返回 result:', cloudResult);
        }
        console.error('原始 Error 对象:', err);
        if (typeof console.groupEnd === 'function') {
          console.groupEnd();
        }
        // 请求失败回滚至最近有效提交状态
        commentService.notifyCommentState(targetPlid, {
          pllove: committedState,
          pldianzannb: committedNb
        });

        if (!this._isPageUnloaded) {
          const currentListVersion = this._detailReadVersion || 0;
          const listRefreshed = currentListVersion !== task.listVersion;
          if (!listRefreshed) {
            if (this.data.pinnedComment && (this.data.pinnedComment.commentId === targetPlid || this.data.pinnedComment.pinglunID === targetPlid)) {
              this.data.pinnedComment.pllove = committedState;
              this.data.pinnedComment.pldianzannb = committedNb;
              this.setData({
                'pinnedComment.pllove': committedState,
                'pinnedComment.pldianzannb': committedNb
              });
            }
            if (this.data.locatedComment && (this.data.locatedComment.commentId === targetPlid || this.data.locatedComment.pinglunID === targetPlid)) {
              this.data.locatedComment.pllove = committedState;
              this.data.locatedComment.pldianzannb = committedNb;
              this.setData({
                'locatedComment.pllove': committedState,
                'locatedComment.pldianzannb': committedNb
              });
            }
            const latestHuifunr = (this.data.ss_xx && this.data.ss_xx.ss_xx && Array.isArray(this.data.ss_xx.ss_xx.huifunr)) ? this.data.ss_xx.ss_xx.huifunr : [];
            const rollbackUpdates = updateCommentInList(latestHuifunr, targetPlid, committedState, committedNb, userId);
            if (Object.keys(rollbackUpdates).length > 0) {
              this.setData(rollbackUpdates);
            }
          }
          task.desiredState = committedState;
          wx.showToast({ title: errorMessage(err, '点赞失败，请重试'), icon: 'none' });
        }
      } finally {
        task.inFlight = false;
      }
    })();

    return syncPromise;
  },

  // 独立收藏功能 (乐观更新 + 期望状态机)
  async shoucang(e) {
    if (typeof this.isPostModeratedHidden === 'function' && this.isPostModeratedHidden()) {
      wx.showToast({ title: '该内容已被处理隐藏，暂不支持收藏', icon: 'none' });
      return;
    }
    if (!this.checkFullLogin()) return;
    if (this.data.previewMode === true && !this.data.detailVerified) {
      wx.showToast({ title: '加载中，请稍候', icon: 'none' });
      return;
    }

    const ssid = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || this.data.id;
    const currentFav = !!this.data.isFavorite;
    const nextFav = !currentFav;

    // 1. 本地立即乐观更新 UI 与全局缓存
    this.setData({ isFavorite: nextFav });
    postService.notifyPostState(ssid, { isFavorite: nextFav });
    wx.showToast({ title: nextFav ? '已收藏' : '已取消收藏', icon: 'none', duration: 1000 });

    // 2. 记录最新期望状态
    this._favDesiredState = nextFav;

    // 3. 防并发请求冲突，由进行中任务接续同步
    if (this._favInFlight) return;

    let committedState = currentFav;
    this._favInFlight = true;

    try {
      while (true) {
        const targetState = this._favDesiredState;
        const result = await postService.toggleFavorite({
          id: ssid,
          schoolId: this.data.schoolId,
          postType: this.data.postType || 'ss'
        });

        const serverFav = result && result.isFavorite !== undefined ? result.isFavorite : targetState;
        committedState = serverFav;

        if (this._favDesiredState !== serverFav) {
          continue;
        }

        if (this.data.isFavorite !== serverFav) {
          this.setData({ isFavorite: serverFav });
          postService.notifyPostState(ssid, { isFavorite: serverFav });
        }
        break;
      }
    } catch (err) {
      console.error('收藏失败，回滚状态:', err);
      this.setData({ isFavorite: committedState });
      postService.notifyPostState(ssid, { isFavorite: committedState });
      this._favDesiredState = committedState;
      wx.showToast({ title: errorMessage(err, '操作失败，请重试'), icon: 'none' });
    } finally {
      this._favInFlight = false;
    }
  },

  // 马住（保留原有 Mazhu 及后续通知，乐观更新 + 期望状态机）
  async mazhu(e) {
    if (typeof this.isPostModeratedHidden === 'function' && this.isPostModeratedHidden()) {
      wx.showToast({ title: '该内容已被处理隐藏，暂不支持马住', icon: 'none' });
      return;
    }
    var obj = wx.getLaunchOptionsSync ? wx.getLaunchOptionsSync() : {};
    if (obj && obj.scene == 1154) {
      wx.showToast({
        title: '前往小程序👇',
        icon: 'none',
        duration: 2000,
      });
      return;
    }

    if (!this.checkFullLogin()) return;

    if (app.userInfo && app.userInfo.userId && this.data.ss_xx && this.data.ss_xx.ss_xx && app.userInfo.userId == this.data.ss_xx.ss_xx.lzid) {
      wx.showToast({ title: '自己的帖子无需马住', icon: 'none' });
      return;
    }

    const ssid = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || this.data.id;
    const currentMazhu = !!this.data.PDMazhu;
    const nextMazhu = !currentMazhu;

    // 1. 本地立即乐观更新 UI 与全局缓存
    this.setData({ PDMazhu: nextMazhu });
    postService.notifyPostState(ssid, { bookmarked: nextMazhu });
    wx.showToast({ title: nextMazhu ? '已马' : '弃坑', icon: 'none', duration: 1000 });

    // 2. 记录最新期望状态
    this._mazhuDesiredState = nextMazhu;

    // 3. 防并发请求冲突，由进行中任务接续同步
    if (this._mazhuInFlight) return;

    let committedState = currentMazhu;
    this._mazhuInFlight = true;

    try {
      while (true) {
        const targetState = this._mazhuDesiredState;
        const result = await postService.bookmarkPost(ssid, this.data.schoolId);

        const serverBookmarked = result && result.bookmarked !== undefined ? result.bookmarked : targetState;
        committedState = serverBookmarked;

        if (this._mazhuDesiredState !== serverBookmarked) {
          continue;
        }

        if (this.data.PDMazhu !== serverBookmarked) {
          this.setData({ PDMazhu: serverBookmarked });
          postService.notifyPostState(ssid, { bookmarked: serverBookmarked });
        }
        break;
      }
    } catch (err) {
      console.error('码住失败，回滚状态:', err);
      this.setData({ PDMazhu: committedState });
      postService.notifyPostState(ssid, { bookmarked: committedState });
      this._mazhuDesiredState = committedState;
      wx.showToast({ title: errorMessage(err, '操作失败，请重试'), icon: 'none' });
    } finally {
      this._mazhuInFlight = false;
    }
  },


  // 点赞帖子（乐观更新 + 顺序防重控制）
  async dianzan(e) {
    if (typeof this.isPostModeratedHidden === 'function' && this.isPostModeratedHidden()) {
      wx.showToast({ title: '该内容已被处理隐藏，暂不支持点赞', icon: 'none' });
      return;
    }
    var id = app.userInfo && app.userInfo.userId;
    var ssid = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || this.data.id;
    var obj = wx.getLaunchOptionsSync ? wx.getLaunchOptionsSync() : {};
    if (obj && obj.scene == 1154) {
      wx.showToast({
        title: '前往小程序👇',
        icon: 'none',
        duration: 2000,
      });
      return;
    }

    // 未登录检查
    if (!this.checkFullLogin()) return;

    var time = Date.now();
    var name = (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.username) || '';
    var photo = (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.userphoto) || '';
    var lzid = (this.data.ss_xx && (this.data.ss_xx._openid || (this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.lzid))) || this.data.openid || '';
    var ywnr = (this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.nr) || '';

    // 1. 捕获当前状态并立即计算乐观目标状态
    const currentDianzan = !!this.data.dianzan;
    const nextDianzan = !currentDianzan;
    const currentDianzannb = Number(this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.dianzannb || 0);
    const nextDianzannb = nextDianzan ? currentDianzannb + 1 : Math.max(0, currentDianzannb - 1);

    // 2. 立即更新界面与本地状态（乐观更新，无需等待网络）
    const ss_xx = this.data.ss_xx;
    if (ss_xx && ss_xx.ss_xx) {
      ss_xx.ss_xx.dianzannb = nextDianzannb;
      const dianzanid = Array.isArray(ss_xx.ss_xx.dianzanid) ? [...ss_xx.ss_xx.dianzanid] : [];
      if (nextDianzan) {
        if (!dianzanid.includes(id)) dianzanid.push(id);
      } else {
        const idx = dianzanid.indexOf(id);
        if (idx !== -1) dianzanid.splice(idx, 1);
      }
      ss_xx.ss_xx.dianzanid = dianzanid;
    }
    app.ssinfo.lovenb = nextDianzannb;
    try { app.loveinfo = nextDianzan ? 'true' : 'false'; } catch (_) {}
    const postUpdates = {
      dianzan: nextDianzan,
      ss_xx: ss_xx
    };
    if (nextDianzan) {
      postUpdates.likeAnim = true;
      clearTimeout(this._likeAnimTimer);
      this._likeAnimTimer = setTimeout(() => {
        if (!this._isPageUnloaded) {
          this.setData({ likeAnim: false });
        }
      }, 500);
    }
    this.setData(postUpdates);
    postService.notifyPostState(ssid, {
      love: nextDianzan,
      dianzannb: nextDianzannb
    });

    // 3. 记录最新期望状态
    this._likeDesiredState = nextDianzan;

    // 4. 若已有网络请求在进行中，由当前进行中的任务在完成时自动对接最新期望状态，避免并发冲突
    if (this._likeInFlight) {
      return;
    }

    let committedState = currentDianzan;
    let committedNb = currentDianzannb;
    this._likeInFlight = true;

    try {
      while (true) {
        const targetState = this._likeDesiredState;
        const res = await postService.toggleLike({
          schoolId: this.data.schoolId,
          id: ssid,
          dzrid: id,
          name: name,
          photo: photo,
          time: time,
          lzid: lzid,
          ywnr: ywnr
        });

        // 获取服务端权威结果
        const serverLiked = res && res.liked !== undefined ? res.liked : targetState;
        committedState = serverLiked;
        committedNb = serverLiked
          ? (currentDianzan ? currentDianzannb : currentDianzannb + 1)
          : (currentDianzan ? Math.max(0, currentDianzannb - 1) : currentDianzannb);

        // 如果在请求在途期间用户再次点击，期望状态发生变化，继续下一次循环同步
        if (this._likeDesiredState !== serverLiked) {
          continue;
        }

        // 同步完成，如果服务端权威结果与当前 UI 状态存在偏差则校准
        if (this.data.dianzan !== serverLiked) {
          const curNb = Number(this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.dianzannb || 0);
          const calibratedNb = serverLiked ? curNb + 1 : Math.max(0, curNb - 1);
          if (this.data.ss_xx && this.data.ss_xx.ss_xx) {
            this.data.ss_xx.ss_xx.dianzannb = calibratedNb;
          }
          app.ssinfo.lovenb = calibratedNb;
          try { app.loveinfo = serverLiked ? 'true' : 'false'; } catch (_) {}
          this.setData({
            dianzan: serverLiked,
            ss_xx: this.data.ss_xx
          });
          postService.notifyPostState(ssid, {
            love: serverLiked,
            dianzannb: calibratedNb
          });
        }
        break;
      }
    } catch (err) {
      // 网络或接口异常时回滚至基准状态
      if (this.data.ss_xx && this.data.ss_xx.ss_xx) {
        this.data.ss_xx.ss_xx.dianzannb = committedNb;
      }
      app.ssinfo.lovenb = committedNb;
      try { app.loveinfo = committedState ? 'true' : 'false'; } catch (_) {}
      this.setData({
        dianzan: committedState,
        ss_xx: this.data.ss_xx
      });
      postService.notifyPostState(ssid, {
        love: committedState,
        dianzannb: committedNb
      });
      this._likeDesiredState = committedState;
      wx.showToast({ title: errorMessage(err, '点赞失败，请重试'), icon: 'none' });
    } finally {
      this._likeInFlight = false;
    }
  },
};
