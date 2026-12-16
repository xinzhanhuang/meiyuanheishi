const app = typeof getApp === 'function' ? getApp() : null
const utils = require('./util')
const postService = require('../services/post-service')
const userService = require('../services/user-service')
const commentService = require('../services/comment-service')

module.exports = {

  jiazai(id, options = {}) {
    if (!id) {
      this.setData({ ss_xx: 0, loadingHidden: true });
      return;
    }
    const isSilent = Boolean(options && options.silent);
    var ku = this.data.ku;
    const readVersion = this._detailReadVersion = (this._detailReadVersion || 0) + 1;
    const currentPost = this.data.ss_xx;
    const hasCurrentPost = Boolean(currentPost && currentPost !== 0 && (currentPost._id === id || (currentPost.ss_xx && currentPost._id === id)));

    if (!hasCurrentPost && !isSilent) {
      // 冷启动或切换帖子：保持 loadingHidden: false，不提前设 ss_xx 为 0，避免闪烁“动态消失了”
      this.setData({ loadingHidden: false, orderlzid: false, hostPostPreview: null, hostMenuAction: '' });
    } else {
      // 已有相同帖子数据（如从马甲主页返回）或静默更新：保留当前内容无感刷新
      this.setData({ orderlzid: false, hostPostPreview: null, hostMenuAction: '' });
    }

    const t_req_start = Date.now();

    // 并行预发评论请求：进入详情页时已确定 postId 与 schoolId，不必等待 getPost 返回和主帖 setData 完成再发起网络请求
    const initialSchoolId = this.data.schoolId || '';
    const initialSortBy = this.data.sortMethod ? 'like' : 'time';
    let prefetchedCommentsPromise = null;
    if (initialSchoolId && commentService && typeof commentService.getComments === 'function') {
      prefetchedCommentsPromise = commentService.getComments({
        postId: id,
        schoolId: initialSchoolId,
        sortBy: initialSortBy,
        pageSize: 20
      }).then(
        res => ({ ok: true, res }),
        err => ({ ok: false, err })
      );
    }

    // 跨页评论定位并行预拉：若从消息页带 commentId 进入，与首屏请求并发预拉 locateComment，消除两轮串行等待
    this._prefetchedLocate = null;
    if (!isSilent && !this.hasJumpedToComment && initialSchoolId && this.commentId && commentService && typeof commentService.locateComment === 'function') {
      const locateTarget = this._locateTarget || {};
      const matchId = String(this.commentId).trim();
      const commentIdParam = locateTarget.commentId || matchId;
      const replyIdParam = locateTarget.replyId || (locateTarget.commentId && locateTarget.commentId !== matchId ? matchId : '');
      const locateKey = `${id}|${initialSchoolId}|${commentIdParam}|${replyIdParam}`;
      const locatePromise = commentService.locateComment({
        postId: id,
        commentId: commentIdParam,
        replyId: replyIdParam,
        schoolId: initialSchoolId
      });
      // 防止首屏命中后未消费该 Promise 时触发 unhandledRejection
      locatePromise.catch(() => {});
      this._prefetchedLocate = { key: locateKey, promise: locatePromise };
    }

    postService.getPost(ku, id, this.data.schoolId, { countView: !isSilent }).then(async (post) => {
      const t_detail_req_ms = Date.now() - t_req_start;
      if (this._isPageUnloaded || readVersion !== this._detailReadVersion) return;

      if (post == undefined) {
        this.setData({
          ss_xx: 0,
          loadingHidden: true,
          previewMode: false,
          detailVerified: false,
          commentsLoading: false
        });
        return;
      }

      var ss_xx = utils.normalizePost(post);
      const currentUserId = (app && app.userInfo && (app.userInfo.userId || app.userInfo._id)) || '';
      const isPostOwner = Boolean(post.isOwner || (currentUserId && (currentUserId === post.userId || currentUserId === (post.ss_xx && post.ss_xx.lzid))));
      const isUserAdmin = Boolean(this.data.isAdmin || (app && app.userInfo && (app.userInfo.role === 'admin' || app.userInfo.isAdmin)));

      if (post.ss_xx && post.ss_xx.jubao && Array.isArray(post.ss_xx.jubao) && post.ss_xx.jubao[1] >= 10) {
        if (!isPostOwner && !isUserAdmin && !post.isModeratedHidden) {
          this.setData({
            ss_xx: 0,
            loadingHidden: true,
            previewMode: false,
            detailVerified: false,
            commentsLoading: false
          });
          return;
        }
      }

      // --- 阶段一：优先更新主帖必要字段（不等待评论处理）---
      const t_post_start = Date.now();
      let updates = {};

      if (post.isModeratedHidden) {
        updates.isModeratedHidden = true;
        updates['ss_xx.isModeratedHidden'] = true;
        updates['ss_xx.moderationNotice'] = post.moderationNotice || '该内容已被管理员处理，当前仅自己与管理人员可见';
        if (typeof wx !== 'undefined' && typeof wx.hideShareMenu === 'function') {
          wx.hideShareMenu({ fail() {} });
        }
      } else {
        updates.isModeratedHidden = false;
        updates['ss_xx.isModeratedHidden'] = false;
        updates['ss_xx.moderationNotice'] = '';
      }

      var postSchoolId = utils.getPostSchoolId(ss_xx);
      if (postSchoolId && postSchoolId !== this.data.schoolId) {
        updates.schoolId = postSchoolId;
      }
      var authorSchoolId = utils.getAuthorSchoolId(ss_xx);
      var currentBrowsingSchoolId = this.data.schoolId || (app && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) || '';
      var isSameSchool = Boolean(currentBrowsingSchoolId && authorSchoolId === currentBrowsingSchoolId);
      var authorSchoolVisible = Boolean(authorSchoolId) && !isSameSchool;
      var authorSchoolLabel = authorSchoolVisible ? utils.getSchoolLabel(authorSchoolId) : '';
      updates.authorSchoolVisible = authorSchoolVisible;
      updates.authorSchoolLabel = authorSchoolLabel;

      // 初始化主帖图片加载状态
      if (ss_xx.ss_xx.tp && ss_xx.ss_xx.tp.length > 0) {
        let oldPost = this.data.ss_xx && this.data.ss_xx.ss_xx;
        ss_xx.ss_xx.tp2 = utils.createImageLoadStates(ss_xx.ss_xx.tp, oldPost);
      }

      // 帖子评论存储版本判定：
      // 黑市 2.0 完全停用旧版内嵌评论，所有评论统一使用 Comments V2 (post_comments) 独立加载
      const storageVersion = 2;
      this.commentStorageVersion = storageVersion;
      updates.commentStorageVersion = storageVersion;

      // 主帖对象的 huifunr 先保持当前轻量已有列表或空数组，极大减轻主帖 setData 体积
      const existingHuifunr = (this.data.ss_xx && this.data.ss_xx.ss_xx && Array.isArray(this.data.ss_xx.ss_xx.huifunr))
        ? this.data.ss_xx.ss_xx.huifunr
        : [];
      ss_xx.ss_xx.huifunr = existingHuifunr;
      const existingHuifunrCount = (existingHuifunr && existingHuifunr.length) || 0;
      const hasRenderedComments = existingHuifunrCount > 0 || Boolean(this.data.pinnedComment);
      const shouldShowCommentsLoading = (isSilent || hasRenderedComments) ? false : true;

      const cachedPostState = (postService && typeof postService.getPostState === 'function') ? postService.getPostState(id) : null;
      if (cachedPostState) {
        if (cachedPostState.vote !== undefined) {
          ss_xx.vote = cachedPostState.vote;
        }
        if (cachedPostState.voteResult !== undefined) {
          ss_xx.voteResult = cachedPostState.voteResult;
        }
        if (cachedPostState.voteExpired !== undefined) {
          ss_xx.voteExpired = cachedPostState.voteExpired;
        }
      }
      var dianzan = this.data.dianzan;
      if (cachedPostState && cachedPostState.love !== undefined) {
        updates.dianzan = cachedPostState.love;
        if (cachedPostState.dianzannb !== undefined && ss_xx && ss_xx.ss_xx) {
          ss_xx.ss_xx.dianzannb = cachedPostState.dianzannb;
        }
      } else if (dianzan == -1) {
        var yn = post.love ? 0 : -1;
        if (yn != -1) {
          updates.dianzan = true;
        } else {
          updates.dianzan = false;
        }
      }

      if (app && !app.ssinfo) app.ssinfo = {};
      if (app && app.ssinfo) {
        app.ssinfo.lovenb = ss_xx.ss_xx.dianzannb;
        app.ssinfo.plnb = ss_xx.ss_xx.huifunb;
        app.ssinfo.looknb = ss_xx.ss_xx.look;
        app.ssinfo.reping = this.data.reping;
        app.ssinfo.nr = ss_xx.ss_xx.nr || "刚刚在天美社区看到个帖子，真是绝了！";
        app.ssinfo.tp = ss_xx.ss_xx.tp;
      }

      var PDMazhu = (post.bookmarked !== undefined ? post.bookmarked : post.isMazhu) === true;
      var isFavorite = post.isFavorite === true;

      updates.ss_xx = ss_xx;
      updates.isOwner = post.isOwner === true;
      updates.bookmarked = PDMazhu;
      updates.PDMazhu = PDMazhu;
      updates.isFavorite = isFavorite;
      updates.loadingHidden = true;
      updates.previewMode = false;
      updates.detailVerified = true;
      updates.commentsLoading = shouldShowCommentsLoading;
      updates.orderlzid = post.isOwner === true || post.isCurrentTaker === true;

      this.addlookhistory(ss_xx);

      // 执行阶段一 setData：主帖正文与关键属性立即生效
      this.setData(updates, () => {
        if (typeof this.updateAuthorCcWatermark === 'function') {
          this.updateAuthorCcWatermark(ss_xx);
        }
        const t_post_update_ms = Date.now() - t_post_start;
        if (typeof this.loadHostMenuAccess === 'function') {
          this.loadHostMenuAccess();
        }

        if (this._autoEdit) {
          this._autoEdit = false;
          if (typeof this.openchangeinformation === 'function') {
            this.openchangeinformation();
          }
        }

        if (this._isPageUnloaded || readVersion !== this._detailReadVersion) return;

        // --- 阶段二：独立异步处理评论数据，统一从 Comments V2 (post_comments) 独立加载 ---
        const scheduleAsync = typeof queueMicrotask === 'function' ? queueMicrotask : (fn) => Promise.resolve().then(fn);
        scheduleAsync(async () => {
          if (this._isPageUnloaded || readVersion !== this._detailReadVersion) return;
          const t_comment_proc_start = Date.now();

          try {
            const sortBy = this.data.sortMethod ? 'like' : 'time';
            const resolvedSchoolId = this.data.schoolId || (ss_xx.ss_xx && ss_xx.ss_xx.schoolId) || '';
            let res;
            if (prefetchedCommentsPromise && resolvedSchoolId === initialSchoolId && sortBy === initialSortBy) {
              const prefetched = await prefetchedCommentsPromise;
              if (!prefetched.ok) throw prefetched.err;
              res = prefetched.res;
            } else {
              res = await commentService.getComments({
                postId: id,
                schoolId: resolvedSchoolId,
                sortBy,
                pageSize: 20
              });
            }

            if (this._isPageUnloaded || readVersion !== this._detailReadVersion) return;

            const postContext = { schoolId: this.data.schoolId || (ss_xx.ss_xx && ss_xx.ss_xx.schoolId) };
            this._seenCommentIds = new Set();

            let pinnedComment = null;
            if (res.pinnedComment) {
              pinnedComment = commentService.adaptCommentToViewModel(res.pinnedComment, postContext);
              pinnedComment.isPinned = true;
              this._seenCommentIds.add(pinnedComment.commentId);
            }

            const rawList = Array.isArray(res.list) ? res.list : [];
            const filteredList = rawList.filter(c => {
              const cid = c.commentId || c._id;
              if (this._seenCommentIds.has(cid)) return false;
              this._seenCommentIds.add(cid);
              return true;
            });

            const adaptedComments = filteredList.map(c => commentService.adaptCommentToViewModel(c, postContext)).filter(Boolean);

            const lastItem = rawList[rawList.length - 1];
            this._commentCursor = {
              lastLikeCount: res.nextCursor ? res.nextCursor.lastLikeCount : (lastItem && lastItem.likeCount),
              lastCreatedAt: res.nextCursor ? res.nextCursor.lastCreatedAt : (lastItem && lastItem.createdAt),
              lastCommentId: res.nextCursor ? res.nextCursor.lastCommentId : (lastItem && (lastItem.commentId || lastItem._id)),
              hasMore: Boolean(res.hasMore)
            };

            const t_comment_proc_ms = Date.now() - t_comment_proc_start;
            const t_comment_render_start = Date.now();

            if (this.data.ss_xx && this.data.ss_xx.ss_xx) {
              this.data.ss_xx.ss_xx.huifunr = adaptedComments;
            }

            this.setData({
              pinnedComment,
              "ss_xx.ss_xx.huifunr": adaptedComments,
              commentsLoading: false,
              commentsLoadError: false,
              commentHasMore: Boolean(res.hasMore)
            }, () => {
              const t_comment_render_ms = Date.now() - t_comment_render_start;
              const perfMetrics = {
                t_detail_req_ms,
                t_post_update_ms,
                t_comment_proc_ms,
                t_comment_render_ms
              };
              this._perfMetrics = perfMetrics;
              console.log('[Plate2 Perf] 详情首屏性能指标 (V2):', perfMetrics);

              if (this._isPageUnloaded || readVersion !== this._detailReadVersion) return;
              if (this._pendingDraftReplyContext && this._pendingDraftReplyContext.rootCommentId) {
                const rootId = this._pendingDraftReplyContext.rootCommentId;
                const replyToId = this._pendingDraftReplyContext.replyToCommentId;
                let foundParentIdx = adaptedComments.findIndex(c => (c.commentId || c._id) === rootId);
                const isTargetPinned = Boolean(pinnedComment && (pinnedComment.commentId === rootId || pinnedComment._id === rootId));

                const draftUpdates = {};
                if (isTargetPinned) {
                  draftUpdates.index = 'pinned';
                } else if (foundParentIdx !== -1) {
                  draftUpdates.index = foundParentIdx;
                }
                if (!this.data.activeReplyId) {
                  draftUpdates.activeReplyId = replyToId ? `r_${replyToId}` : `c_${rootId}`;
                }
                if (Object.keys(draftUpdates).length > 0) {
                  this.setData(draftUpdates);
                }
              }

              if (!isSilent && !hasRenderedComments) {
                utils.jumpToComment(this, this.commentId);
              }
            });
          } catch (err) {
            if (this._isPageUnloaded || readVersion !== this._detailReadVersion) return;
            console.error('V2 评论加载失败:', err);
            // 严格禁止错误回退到旧版 huifunr！
            this.setData({
              "ss_xx.ss_xx.huifunr": [],
              commentsLoading: false,
              commentsLoadError: true,
              commentErrorMessage: '评论加载失败，请重试',
              commentHasMore: false
            });
          }
        });
      });
    }).catch((err) => {
      if (readVersion !== this._detailReadVersion) return;
      const isNotFound = err && (err.code === 'CONTENT_NOT_FOUND' || err.message === 'CONTENT_NOT_FOUND' || (err.result && err.result.errCode === 'CONTENT_NOT_FOUND'));
      if (this.data.hostEntry && isNotFound) {
        this.loadHostHiddenPreview().then(loaded => {
          if (loaded || readVersion !== this._detailReadVersion) return;
          this.setData({ ss_xx: 0, loadingHidden: true, previewMode: false, detailVerified: false, commentsLoading: false });
          wx.showToast({ title: '帖子不可查看', icon: 'none' });
        }).catch(() => {
          if (readVersion !== this._detailReadVersion) return;
          this.setData({ ss_xx: 0, loadingHidden: true, previewMode: false, detailVerified: false, commentsLoading: false });
          wx.showToast({ title: '帖子不可查看', icon: 'none' });
        });
        return;
      }
      console.error('加载帖子失败', err);
      if (isNotFound) {
        this.setData({ ss_xx: 0, loadingHidden: true, previewMode: false, detailVerified: false, commentsLoading: false });
        wx.showToast({ title: '帖子已不存在', icon: 'none' });
      } else if (hasCurrentPost) {
        // 保持已有帖子内容，避免网络短暂波动导致误显示“已消失”
        this.setData({ loadingHidden: true, previewMode: false, detailVerified: true, commentsLoading: false });
        wx.showToast({ title: '加载失败，请稍后重试', icon: 'none' });
      } else {
        this.setData({ ss_xx: 0, loadingHidden: true, previewMode: false, detailVerified: false, commentsLoading: false });
        wx.showToast({ title: '加载失败，请稍后重试', icon: 'none' });
      }
    });
  },

  addlookhistory(ss_xx) {
  var historyId = ss_xx._id;
  var timestamp = this.formatTime(new Date().getTime());
  var nr = ss_xx.ss_xx.nr;

  // 若已经登录，添加浏览记录
  if (app.userInfo.userinfo.login == true) {
    const historyEntry = {
      id: historyId, // 历史记录的ID
      timestamp: timestamp,
      nr: nr
    }; // 当前的时间戳

    userService.runUserAction('appendLookHistory', { entry: historyEntry }).then(updateRes => {
      console.log('浏览记录已更新', updateRes);
    }).catch(updateErr => {
      console.error('更新浏览记录失败', updateErr);
    });
  }
},

  onDetailVoteSuccess(e) {
    const detail = (e && e.detail) || {};
    if (detail.voteDetail && this.data.ss_xx) {
      this.setData({
        'ss_xx.vote': detail.voteDetail,
        'ss_xx.voteResult': detail.voteResult || []
      });
    }
  },

  formatTime: function (timestamp) {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const seconds = date.getSeconds().toString().padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}
}
