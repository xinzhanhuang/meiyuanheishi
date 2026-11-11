const app = getApp()
const { errorMessage } = require('./cloud-call')
const commentService = require('../services/comment-service')
const adminService = require('../services/admin-service')
const identityService = require('../services/identity-service')

module.exports = {
  showCommentMenu(e) {
    let { item, index0, index, type, index1, parentitem } = e.currentTarget.dataset
    if (index0 === undefined && index !== undefined) index0 = index
    if (index0 === undefined && type === 'pinned') index0 = 'pinned'
    if (index0 === undefined && type === 'located') index0 = 'located'

    // 占位评论禁止呼出操作菜单
    if (item && (item.isPlaceholder || item.status === 'deleted_by_user')) {
      return
    }

    const userId = app.userInfo && app.userInfo.userId
    const masks = (app.userInfo && Array.isArray(app.userInfo.masks)) ? app.userInfo.masks : []
    const post = this.data.ss_xx || {}
    const postDetail = post.ss_xx || {}
    const postAuthorId = post.authorId || postDetail.lzid || post.userId || ''
    let isPostOwner = Boolean(userId && userId === postAuthorId)
    if (!isPostOwner) {
      const postMaskId = post.identityId || postDetail.identityId || post.maskId || postDetail.maskId || (post.isMask ? postAuthorId : '')
      if (postMaskId && masks.some(m => m && (m.identityId === postMaskId || m.maskId === postMaskId))) {
        isPostOwner = true
      }
    }

    const targetAuthorUserId = item && (item.authorUserId || (!item.isMask ? item.plrid : ''))
    const targetIdentityId = item && (item.identityId || (item.isMask ? item.plrid : ''))

    const isCommentOwner = Boolean(item && (
      (userId && ((targetAuthorUserId && targetAuthorUserId === userId) || (targetIdentityId && targetIdentityId === userId) || (item.plrid && item.plrid === userId))) ||
      (masks.length > 0 && masks.some(m => {
        if (!m) return false
        const mIdentityId = m.identityId || m.maskId
        if (!mIdentityId) return false
        return (targetIdentityId && targetIdentityId === mIdentityId) ||
               (item.plrid && item.plrid === mIdentityId)
      }))
    ))
    let modRole = this.data.hostModerationRole || ''
    if (!modRole && adminService && typeof adminService.getContextSync === 'function') {
      try {
        const syncCtx = adminService.getContextSync(this.data.schoolId) || adminService.getContextSync()
        const v2 = (syncCtx && syncCtx.v2) || {}
        if (v2.isHqAdmin === true) {
          modRole = 'hq_admin'
        } else {
          const grant = (v2.schools || []).find(s => s && s.schoolId === this.data.schoolId)
          if (grant && grant.role === 'big_host') modRole = 'big_host'
          else if (grant && grant.role === 'small_host') modRole = 'small_host'
        }
      } catch (_) {}
    }
    const canModerate = modRole === 'hq_admin' || modRole === 'big_host'

    const isHiddenPost = typeof this.isPostModeratedHidden === 'function' ? this.isPostModeratedHidden() : false
    const groups = isHiddenPost
      ? [{ text: '复制', value: 'copy' }]
      : [{ text: '回复', value: 'reply' }, { text: '复制', value: 'copy' }]

    // 楼主专属置顶/取消置顶 (仅限一级评论，包括楼主自己的评论)
    if (!isHiddenPost && isPostOwner && (type === 'main' || type === 'pinned' || type === 'located' || !parentitem)) {
      const isPinned = Boolean(item.isPinned || type === 'pinned' || (this.data.pinnedComment && (this.data.pinnedComment.commentId === (item.commentId || item._id))))
      groups.push({
        text: isPinned ? '取消置顶' : '置顶评论',
        value: isPinned ? 'unpin' : 'pin'
      })
    }

    if (!isHiddenPost && (isCommentOwner || isPostOwner || canModerate)) {
      const isModerateDelete = canModerate && !isCommentOwner && !isPostOwner
      const deleteText = isModerateDelete ? '违规删除' : '删除'
      groups.push({
        text: deleteText,
        type: 'warn',
        danger: isModerateDelete,
        color: isModerateDelete ? '#ff4d4f' : '',
        value: 'delete'
      })
    }
    // 只有大主持或总部管理员（canModerate: hq_admin 或 big_host），且非作者本人、非马甲评论时，支持禁言
    const isMaskComment = Boolean(item && (item.isMask || item.maskId || item.identityId))
    if (!isHiddenPost && canModerate && !isCommentOwner && !isMaskComment) {
      groups.push({ text: '禁言该用户', type: 'warn', danger: true, color: '#ff4d4f', value: 'restrict_user' })
    }
    if (!isHiddenPost && !isCommentOwner) {
      groups.push({
        text: '举报',
        type: 'warn',
        danger: true,
        color: '#ff4d4f',
        value: 'report'
      })
    }
    this.setData({
      showDialog: true,
      groups,
      selectedComment: { item, index0, type, index1, parentitem }
    })
    if (typeof wx !== 'undefined' && typeof wx.showActionSheet === 'function') {
      wx.showActionSheet({
        itemList: groups.map(g => g.text),
        success: (res) => {
          const selected = groups[res.tapIndex];
          if (selected) {
            // 给 ActionSheet 的退出收起留出 150ms 缓冲，避免原生 dismiss 动画将后续的 wx.showModal/弹窗连带顶掉
            setTimeout(() => {
              this.btnClick({ detail: selected });
            }, 150);
          }
        },
        fail: () => {
          this.closeCommentMenu();
        }
      });
    }
  },

  closeCommentMenu() {
    this.setData({ showDialog: false })
  },

  btnClick(e) {
    const { value } = e.detail
    this.closeCommentMenu()
    if (value === 'reply') this.handleMenuReply()
    else if (value === 'copy') this.handleMenuCopy()
    else if (value === 'delete') this.handleMenuDelete()
    else if (value === 'report') this.handleMenuReport()
    else if (value === 'restrict_user') this.handleMenuRestrictUser()
    else if (value === 'pin') this.handleMenuPin(true)
    else if (value === 'unpin') this.handleMenuPin(false)
    else if (value === 'toggle_status') {
      this.data.ss_xx.ss_xx.orderdetail.openlocationtitle ? this.oderover() : this.gameover()
    } else if (value === 'delete_post') this.deletethisone()
  },

  async handleMenuPin(isPin) {
    const selected = this.data.selectedComment
    if (!selected || !selected.item) return
    const item = selected.item
    const commentId = item.commentId || item._id
    const postId = this.data.id
    const schoolId = this.data.schoolId || (this.data.ss_xx && this.data.ss_xx.schoolId)

    wx.showLoading({ title: isPin ? '正在置顶...' : '正在取消...', mask: true })
    try {
      if (isPin) {
        await commentService.pinComment({ postId, commentId, schoolId })
        wx.showToast({ title: '已置顶', icon: 'success' })
      } else {
        await commentService.unpinComment({ postId, commentId, schoolId })
        wx.showToast({ title: '已取消置顶', icon: 'none' })
      }
      // 重新对齐刷新第一页评论
      this.refreshComments()
    } catch (err) {
      wx.hideLoading()
      const msg = (err && (err.message || err.errMsg)) || (isPin ? '置顶失败' : '取消置顶失败')
      wx.showToast({ title: msg, icon: 'none' })
    }
  },

  handleMenuReply() {
    if (typeof this.isPostModeratedHidden === 'function' && this.isPostModeratedHidden()) {
      wx.showToast({ title: '该内容已被处理隐藏，暂不支持回复', icon: 'none' })
      return
    }
    const { item, index0, type, index1, parentitem } = this.data.selectedComment
    const dataset = (type === 'main' || type === 'pinned' || type === 'located')
      ? { xx: item, index: index0 }
      : { xx: parentitem, xx1: item, index: index0, index1 }
    this.huifu({ currentTarget: { dataset } })
  },

  handleMenuCopy() {
    wx.setClipboardData({
      data: this.data.selectedComment.item.wbnr,
      success() { wx.showToast({ title: '已复制', icon: 'none' }) }
    })
  },

  handleMenuDelete() {
    const selected = this.data.selectedComment
    if (!selected || !selected.item) return
    const { item, index0, type, index1, parentitem } = selected
    const isMainOrPinned = (type === 'main' || type === 'pinned' || type === 'located')
    const effectiveIndex = (type === 'pinned') ? 'pinned' : ((type === 'located') ? 'located' : index0)
    const isPinned = type === 'pinned' || Boolean(this.data.pinnedComment && (this.data.pinnedComment.commentId === (item && (item.commentId || item._id))))
    const isMaskComment = Boolean(item && (item.isMask || item.maskId || item.identityId))
    const isAnonymousComment = Boolean(item && (item.niming || item.isAnonymous))
    const dataset = isMainOrPinned
      ? {
          id0: item.plrid,
          identityId: item.identityId,
          authorUserId: item.authorUserId,
          isMask: isMaskComment,
          isAnonymous: isAnonymousComment,
          index: effectiveIndex,
          time: item.time,
          huifunb: item.huifunb,
          commentId: item.commentId || item._id,
          level: 1,
          isPinned: Boolean(isPinned),
          type
        }
      : {
          id0: parentitem ? parentitem.plrid : item.plrid,
          index: effectiveIndex,
          time: parentitem ? parentitem.time : item.time,
          index1,
          id1: item.plrid,
          identityId: item.identityId,
          authorUserId: item.authorUserId,
          isMask: isMaskComment,
          isAnonymous: isAnonymousComment,
          time1: item.time,
          commentId: item.commentId || item._id,
          rootCommentId: parentitem ? (parentitem.commentId || parentitem._id) : undefined,
          level: 2,
          isPinned: Boolean(type === 'sub' && parentitem && (parentitem.isPinned || (this.data.pinnedComment && this.data.pinnedComment.commentId === (parentitem.commentId || parentitem._id)))),
          type
        }
    this.changanshanchu({ currentTarget: { dataset } })
  },

  handleMenuReport() {
    const selected = this.data.selectedComment
    if (!selected || !selected.item) return
    const item = selected.item
    const commentId = item.commentId || item._id
    if (!commentId) return

    if (typeof this.checkFullLogin === 'function' && !this.checkFullLogin()) return

    if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
      try { wx.hideKeyboard() } catch (e) {}
    }

    this.setData({
      show: false,
      showReportDialog: true,
      reportTargetType: 'comment',
      reportingCommentId: commentId,
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false
    })
  },

  handleMenuRestrictUser() {
    const selected = this.data.selectedComment
    if (!selected || !selected.item) return
    const item = selected.item
    const targetUserId = item.plrid || item.userId || item._openid
    if (!targetUserId) {
      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: '无法获取评论人信息', icon: 'none' })
      }
      return
    }

    this.setData({
      showRestrictionModal: true,
      restrictionTargetUserId: targetUserId,
      restrictionTargetUser: {
        userId: targetUserId,
        name: item.name || '评论同学',
        avatar: item.userphoto || '/images/message/touxiang1.png',
        schoolName: this.data.schoolName || ''
      }
    })
  },

  async zhankai(e) {
    const index = e.currentTarget.dataset.index
    if (index === undefined) return
    const isPinned = index === 'pinned'
    const huifunr = (this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.huifunr) || []
    const item = isPinned ? this.data.pinnedComment : huifunr[index]
    if (!item) return

    // V1 模式：直接展开本地预存数组
    if (this.commentStorageVersion !== 2) {
      if (isPinned) {
        this.setData({ 'pinnedComment.zhankai': true })
      } else {
        this.setData({ [`ss_xx.ss_xx.huifunr[${index}].zhankai`]: true })
      }
      return
    }

    // V2 模式：检查是否需要从服务端拉取更多二级回复
    const currentReplies = Array.isArray(item.huifu) ? item.huifu : []
    const totalReplies = Number(item.replyCount || item.huifunb || 0)

    if (currentReplies.length < totalReplies && item.hasMoreReplies !== false) {
      if (item._repliesLoading) return
      if (isPinned) {
        this.setData({ 'pinnedComment._repliesLoading': true })
      } else {
        this.setData({ [`ss_xx.ss_xx.huifunr[${index}]._repliesLoading`]: true })
      }

      try {
        const lastReply = currentReplies[currentReplies.length - 1]
        const lastCreatedAt = item.replyNextCursor ? item.replyNextCursor.lastCreatedAt : (lastReply && lastReply.createdAt)
        const lastCommentId = item.replyNextCursor ? item.replyNextCursor.lastCommentId : (lastReply && (lastReply.commentId || lastReply._id))

        const res = await commentService.getReplies({
          postId: this.data.id,
          rootCommentId: item.commentId || item._id,
          schoolId: this.data.schoolId,
          lastCreatedAt,
          lastCommentId,
          pageSize: 20
        })

        const newReplies = Array.isArray(res.list) ? res.list : []
        const postContext = { schoolId: this.data.schoolId }
        const adaptedNewReplies = newReplies.map(r => commentService.adaptReplyToViewModel(r, item, postContext)).filter(Boolean)

        const existingReplyIds = new Set(currentReplies.map(r => r.commentId || r._id))
        const filteredNewReplies = adaptedNewReplies.filter(r => !existingReplyIds.has(r.commentId || r._id))
        const mergedReplies = [...currentReplies, ...filteredNewReplies]
        item.huifu = mergedReplies
        item.zhankai = true
        item.hasMoreReplies = Boolean(res.hasMore)
        item.replyNextCursor = res.nextCursor || null
        item._repliesLoading = false

        if (isPinned) {
          this.setData({
            'pinnedComment.huifu': mergedReplies,
            'pinnedComment.zhankai': true,
            'pinnedComment.hasMoreReplies': Boolean(res.hasMore),
            'pinnedComment.replyNextCursor': res.nextCursor || null,
            'pinnedComment._repliesLoading': false
          })
        } else {
          this.setData({
            [`ss_xx.ss_xx.huifunr[${index}].huifu`]: mergedReplies,
            [`ss_xx.ss_xx.huifunr[${index}].zhankai`]: true,
            [`ss_xx.ss_xx.huifunr[${index}].hasMoreReplies`]: Boolean(res.hasMore),
            [`ss_xx.ss_xx.huifunr[${index}].replyNextCursor`]: res.nextCursor || null,
            [`ss_xx.ss_xx.huifunr[${index}]._repliesLoading`]: false
          })
        }
      } catch (err) {
        console.error('获取二级回复失败:', err)
        wx.showToast({ title: '加载回复失败，请重试', icon: 'none' })
        item._repliesLoading = false
        if (isPinned) {
          this.setData({ 'pinnedComment._repliesLoading': false })
        } else {
          this.setData({ [`ss_xx.ss_xx.huifunr[${index}]._repliesLoading`]: false })
        }
      }
    } else {
      item.zhankai = true
      if (isPinned) {
        this.setData({ 'pinnedComment.zhankai': true })
      } else {
        this.setData({ [`ss_xx.ss_xx.huifunr[${index}].zhankai`]: true })
      }
    }
  },

  shouqi(e) {
    const index = e.currentTarget.dataset.index
    if (index === 'pinned') {
      if (this.data.pinnedComment) {
        this.data.pinnedComment.zhankai = false
      }
      this.setData({ 'pinnedComment.zhankai': false })
      return
    }
    if (this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.huifunr && this.data.ss_xx.ss_xx.huifunr[index]) {
      this.data.ss_xx.ss_xx.huifunr[index].zhankai = false
    }
    this.setData({ [`ss_xx.ss_xx.huifunr[${index}].zhankai`]: false })
  },

  async changeSortMethod(e) {
    const value = e && e.currentTarget && e.currentTarget.dataset && Number(e.currentTarget.dataset.value)
    const targetIsLike = value === 1
    // 若点击当前正在显示的排序维度，且非强制刷新，则不重复请求
    if (!this._forceRefreshSort && Boolean(this.data.sortMethod) === targetIsLike && !this.data.commentsLoadError) {
      return
    }
    this._forceRefreshSort = false

    const sortBy = targetIsLike ? 'like' : 'time'
    const reqSeq = this._commentSortSeq = (this._commentSortSeq || 0) + 1

    // 取消可能正在进行的定位流程与高亮
    this._locateToken = (this._locateToken || 0) + 1
    if (this._highlightTimer) {
      clearTimeout(this._highlightTimer)
      this._highlightTimer = null
    }

    this.setData({
      sortMethod: targetIsLike,
      commentsLoading: true,
      commentsLoadError: false,
      activeReplyId: '',
      locatedComment: null
    })

    // 重置游标与已见 ID 集合
    this._commentCursor = null
    this._seenCommentIds = new Set()

    try {
      const res = await commentService.getComments({
        postId: this.data.id,
        schoolId: this.data.schoolId || (this.data.ss_xx && this.data.ss_xx.schoolId),
        sortBy,
        pageSize: 20
      })

      // 防请求竞态覆盖
      if (this._isPageUnloaded || reqSeq !== this._commentSortSeq) return

      const postContext = { schoolId: this.data.schoolId || (this.data.ss_xx && this.data.ss_xx.schoolId) }

      // 1. 处理置顶评论
      let pinnedComment = null
      if (res.pinnedComment) {
        pinnedComment = commentService.adaptCommentToViewModel(res.pinnedComment, postContext)
        pinnedComment.isPinned = true
        this._seenCommentIds.add(pinnedComment.commentId)
      }

      // 2. 处理普通评论列表（通过 _seenCommentIds 严格去重）
      const rawList = Array.isArray(res.list) ? res.list : []
      const filteredList = rawList.filter(c => {
        const cid = c.commentId || c._id
        if (this._seenCommentIds.has(cid)) return false
        this._seenCommentIds.add(cid)
        return true
      })
      const adaptedComments = filteredList.map(c => commentService.adaptCommentToViewModel(c, postContext)).filter(Boolean)

      // 3. 更新游标
      const lastItem = rawList[rawList.length - 1]
      this._commentCursor = {
        lastLikeCount: res.nextCursor ? res.nextCursor.lastLikeCount : (lastItem && lastItem.likeCount),
        lastCreatedAt: res.nextCursor ? res.nextCursor.lastCreatedAt : (lastItem && lastItem.createdAt),
        lastCommentId: res.nextCursor ? res.nextCursor.lastCommentId : (lastItem && (lastItem.commentId || lastItem._id)),
        hasMore: Boolean(res.hasMore)
      }

      if (this.data.ss_xx && this.data.ss_xx.ss_xx) {
        this.data.ss_xx.ss_xx.huifunr = adaptedComments
      }

      this.setData({
        pinnedComment,
        "ss_xx.ss_xx.huifunr": adaptedComments,
        commentsLoading: false,
        commentsLoadError: false,
        commentHasMore: Boolean(res.hasMore)
      })
    } catch (err) {
      if (this._isPageUnloaded || reqSeq !== this._commentSortSeq) return
      console.error('切换排序获取评论失败:', err)
      this.setData({
        commentsLoading: false,
        commentsLoadError: true,
        commentErrorMessage: '加载评论失败，请重试'
      })
    }
  },

  refreshComments() {
    this._forceRefreshSort = true
    return this.changeSortMethod({
      currentTarget: {
        dataset: {
          value: this.data.sortMethod ? 1 : 2
        }
      }
    })
  },

  async loadMoreComments() {
    if (this.commentStorageVersion !== 2) return
    if (this._loadingMoreComments) return
    if (!this._commentCursor || !this._commentCursor.hasMore) return

    this._loadingMoreComments = true
    this.setData({ loadingMoreComments: true })

    const sortBy = this.data.sortMethod ? 'like' : 'time'
    const reqSeq = this._commentSortSeq

    try {
      const res = await commentService.getComments({
        postId: this.data.id,
        schoolId: this.data.schoolId || (this.data.ss_xx && this.data.ss_xx.schoolId),
        sortBy,
        lastLikeCount: this._commentCursor.lastLikeCount,
        lastCreatedAt: this._commentCursor.lastCreatedAt,
        lastCommentId: this._commentCursor.lastCommentId,
        pageSize: 20
      })

      if (this._isPageUnloaded || reqSeq !== this._commentSortSeq) return

      const newRegular = Array.isArray(res.list) ? res.list : []
      const postContext = { schoolId: this.data.schoolId || (this.data.ss_xx && this.data.ss_xx.schoolId) }

      if (!this._seenCommentIds) {
        this._seenCommentIds = new Set()
        if (this.data.pinnedComment) this._seenCommentIds.add(this.data.pinnedComment.commentId)
        const curList = (this.data.ss_xx && this.data.ss_xx.ss_xx && Array.isArray(this.data.ss_xx.ss_xx.huifunr))
          ? this.data.ss_xx.ss_xx.huifunr
          : []
        for (const c of curList) this._seenCommentIds.add(c.commentId || c._id)
      }

      const filteredNew = newRegular.filter(c => {
        const cid = c.commentId || c._id
        if (this._seenCommentIds.has(cid)) return false
        this._seenCommentIds.add(cid)
        return true
      })

      const adaptedNew = filteredNew.map(c => commentService.adaptCommentToViewModel(c, postContext)).filter(Boolean)
      const currentHuifunr = (this.data.ss_xx && this.data.ss_xx.ss_xx && Array.isArray(this.data.ss_xx.ss_xx.huifunr))
        ? this.data.ss_xx.ss_xx.huifunr
        : []
      const merged = [...currentHuifunr, ...adaptedNew]

      const lastItem = newRegular[newRegular.length - 1]
      this._commentCursor = {
        lastLikeCount: res.nextCursor ? res.nextCursor.lastLikeCount : (lastItem && lastItem.likeCount),
        lastCreatedAt: res.nextCursor ? res.nextCursor.lastCreatedAt : (lastItem && lastItem.createdAt),
        lastCommentId: res.nextCursor ? res.nextCursor.lastCommentId : (lastItem && (lastItem.commentId || lastItem._id)),
        hasMore: Boolean(res.hasMore)
      }

      if (this.data.ss_xx && this.data.ss_xx.ss_xx) {
        this.data.ss_xx.ss_xx.huifunr = merged
      }

      this.setData({
        "ss_xx.ss_xx.huifunr": merged,
        commentHasMore: Boolean(res.hasMore),
        loadingMoreComments: false
      })
    } catch (err) {
      console.error('加载更多评论失败:', err)
      this.setData({ loadingMoreComments: false })
    } finally {
      this._loadingMoreComments = false
    }
  },

  retryLoadComments() {
    if (this.commentStorageVersion === 2) {
      this.setData({ commentsLoading: true, commentsLoadError: false })
      if (typeof this.jiazai === 'function') {
        this.jiazai(this.data.id)
      } else {
        this.refreshComments()
      }
    }
  },

  async fbpl(pinglunnr, pd) {
    if (this._commentSubmitting) return false
    this._commentSubmitting = true
    this.setData({ commentSubmitState: 'loading' })
    try {
      const activeIdentity = this.data.activeIdentity || (typeof identityService !== 'undefined' && identityService.getActiveIdentity && identityService.getActiveIdentity())
      const activeIdentityId = (activeIdentity && !activeIdentity.isPrimary && activeIdentity.identityId)
        ? activeIdentity.identityId
        : (pinglunnr && pinglunnr.identityId || '')

      if (this.commentStorageVersion === 2) {
        const content = typeof pinglunnr === 'string' ? pinglunnr : (pinglunnr && pinglunnr.wbnr || '')
        const images = (pinglunnr && Array.isArray(pinglunnr.tp)) ? pinglunnr.tp : []
        
        // 幂等 token 闭环：在同一次发送的网络重试中保持稳定，发表成功或重新输入后轮转
        let clientToken = this._currentCommentDraftToken
        if (!clientToken) {
          clientToken = 'cmt_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9)
          this._currentCommentDraftToken = clientToken
        }

        const params = {
          postId: this.data.id,
          schoolId: this.data.schoolId,
          content,
          images,
          identityId: activeIdentityId,
          clientToken
        }

        const inDefaultCommentState = this.data.input === '留下你的评论吧' && !this.data.xx && (!pd || !pd[1])
        const replyContext = inDefaultCommentState ? {} : (this.data.huifub || this.data.xx || {})
        const isReplying = Boolean(replyContext.rootCommentId || (pd && pd[1] !== ""))
        if (isReplying) {
          params.rootCommentId = replyContext.rootCommentId || (pd && pd[1]) || ''
          params.replyToCommentId = replyContext.replyToCommentId || params.rootCommentId
          params.replyToTarget = replyContext.replyToTarget || null
        }

        const result = await commentService.publishCommentV2(params)
        this._currentCommentDraftToken = null
        this.setData({ commentSubmitState: 'success' })
        return result
      }

      const result = await commentService.publishComment(pinglunnr, pd, this.data.schoolId, activeIdentityId)
      this.setData({ commentSubmitState: 'success' })
      return result
    } catch (error) {
      try {
        if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') wx.hideLoading()
      } catch (_) {}
      console.error('发表评论捕获异常:', error, '当前提交学校schoolId:', this.data.schoolId, '云端返回详情:', error && error.result)
      this.setData({ commentSubmitState: 'failed' })
      wx.showToast({ title: errorMessage(error, '评论失败，请重试'), icon: 'none' })
      return false
    } finally {
      this._commentSubmitting = false
    }
  },

  wbnr(e) {
    // 防事件竞态回流：若正在发送中或处于刚发送的清空保护期内，坚决拦截 Native 输入法延迟派发的旧文本
    if (this._fasongSubmitting || this._isClearingWbnr) {
      return ''
    }
    const val = (e && e.detail && e.detail.value) || ''
    // 若 Native 回调文本与刚刚已发送的文本完全一致且仍在 1 秒内，拦截并清空
    if (this._lastSentText && val === this._lastSentText && (Date.now() - (this._lastSentTime || 0)) < 1500) {
      return ''
    }
    this._currentCommentDraftToken = null
    const cursor = (e && e.detail && typeof e.detail.cursor === 'number') ? e.detail.cursor : val.length
    this.data.currentCursor = cursor
    this.data.currentSelectionEnd = cursor
    this.setData({ wbnr: val, currentCursor: cursor })
  },

  onCommentSelectionChange(e) {
    if (e && e.detail && typeof e.detail.selectionStart === 'number') {
      const start = e.detail.selectionStart
      const end = typeof e.detail.selectionEnd === 'number' ? e.detail.selectionEnd : start
      this.data.currentCursor = start
      this.data.currentSelectionEnd = end
    }
  }
}
