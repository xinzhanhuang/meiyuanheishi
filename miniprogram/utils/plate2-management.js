const app = getApp()
const { errorMessage } = require('./cloud-call')
const postService = require('../services/post-service')
const adminService = require('../services/admin-service')

module.exports = {

  loadHostMenuAccess() {
    const postId = this.data.id
    const schoolId = this.data.schoolId
    const menuVersion = (this._hostPinMenuVersion || 0) + 1
    this._hostPinMenuVersion = menuVersion
    this.setData({ hostMenuAction: '', hostModerationRole: '', hostCanPin: false,
      hostPinMenuMode: 'loading' })
    return adminService.getContextCached().then(ctx => {
      if (this._hostPinMenuVersion !== menuVersion) return
      const v2 = ctx.v2 || {}
      const grant = (v2.schools || []).find(item => item.schoolId === schoolId)
      const isHqAdmin = v2.isHqAdmin === true
      const isBigHost = !isHqAdmin && grant && grant.role === 'big_host'
      const isSmallHost = !isHqAdmin && !isBigHost && grant && grant.role === 'small_host'

      // 无任何治理角色，直接返回（普通用户保持举报菜单）
      if (!isHqAdmin && !isBigHost && !isSmallHost) return
      // 帖子已切换，丢弃结果
      if (this.data.id !== postId || this.data.schoolId !== schoolId) return

      const post = this.data.ss_xx || {}
      if (post._id !== postId) return

      const isHidden = ['hidden', 'deleted'].includes(post.status) ||
                       ['hidden', 'deleted'].includes(post.moderationStatus)

      let action = ''
      let role = ''
      if (isHqAdmin || isBigHost) {
        // big_host/hq_admin：正常帖显示隐藏，已隐藏显示恢复
        role = isHqAdmin ? 'hq_admin' : 'big_host'
        if (isHidden) {
          // 已隐藏帖：仅 hq_admin 或帖子是被 big_host 隐藏的才允许恢复
          const hostHiddenByRole = post.hostHiddenByRole || (post.ss_xx && post.ss_xx.hostHiddenByRole)
          if (isHqAdmin || hostHiddenByRole === 'big_host') {
            action = 'restoreHostPost'
          }
          // 否则 action 保持 ''（旧举报封帖，大主持人无恢复权）
        } else {
          action = 'hideHostPost'
        }
      } else if (isSmallHost && !isHidden) {
        // small_host 本校正常帖：建议处理（P0-5 完成前为占位）
        action = 'suggestionHostPost'
        role = 'small_host'
      }

      const hostCanPin = !isHidden && !(post.ss_xx && post.ss_xx.sstype === true) &&
        (isHqAdmin || isBigHost || isSmallHost)
      const isMaskPost = typeof adminService.isMaskPostRecord === 'function'
        ? adminService.isMaskPostRecord(post)
        : Boolean(post && (post.isMask || post.identityId || post.maskId || (post.ss_xx && (post.ss_xx.isMask || post.ss_xx.identityId || post.ss_xx.maskId || post.ss_xx.niming1))))
      const hasPerm = (perm) => typeof adminService.hasSchoolPermission === 'function'
        ? adminService.hasSchoolPermission(ctx, schoolId, perm)
        : (typeof adminService.hasPermission === 'function' ? adminService.hasPermission(ctx && ctx.permissions, perm) : true)
      const canRestrict = (isHqAdmin || isBigHost) && !isMaskPost && hasPerm('restrictUser')
      const canFreeze = (isHqAdmin || isBigHost) && hasPerm('emergencyFreeze')
      this.setData({
        hostMenuAction: action,
        hostModerationRole: role,
        hostCanPin,
        canRestrictAuthor: Boolean(canRestrict),
        canFreezeAuthor: Boolean(canFreeze),
        isAdmin: isHqAdmin || Boolean(this.data.isAdmin)
      })
      if (!hostCanPin) return
      return adminService.getHostPinStatus(postId, schoolId).then(status => {
        if (this._hostPinMenuVersion !== menuVersion ||
            this.data.id !== postId || this.data.schoolId !== schoolId) return
        const mode = status.occupiedUntil
          ? (status.currentPostId === postId && status.canCancel ? 'cancel' : 'occupied')
          : 'pin'
        this.setData({ hostPinMenuMode: mode })
      }).catch(() => {
        if (this._hostPinMenuVersion === menuVersion &&
            this.data.id === postId && this.data.schoolId === schoolId) {
          this.setData({ hostPinMenuMode: 'unknown' })
        }
      })
    }).catch(() => {
      // 角色加载失败，静默降级（普通用户保持举报菜单）
      if (this._hostPinMenuVersion === menuVersion &&
          this.data.id === postId && this.data.schoolId === schoolId) {
        this.setData({ hostMenuAction: '', hostModerationRole: '', hostCanPin: false,
          hostPinMenuMode: 'unknown' })
      }
    })
  },

  handleHostPinAction() {
    const postId = this.data.id
    const schoolId = this.data.schoolId
    const mode = this.data.hostPinMenuMode
    if (!this.data.hostCanPin || !postId || !schoolId) return
    this.setData({ show: false })

    const openCancelConfirm = () => {
      wx.showModal({
        title: '取消置顶',
        content: '取消后该帖不再置顶；已使用的本周次数不退还。',
        success: confirm => {
          if (!confirm.confirm) return
          if (typeof wx.showLoading === 'function') wx.showLoading({ title: '处理中...', mask: true })
          adminService.cancelHostPin(postId, schoolId).then(() => {
            if (typeof wx.hideLoading === 'function') wx.hideLoading()
            if (this.data.id !== postId || this.data.schoolId !== schoolId) return
            app.shuaxin = true
            this._hostPinMenuVersion = (this._hostPinMenuVersion || 0) + 1
            this.setData({ hostPinMenuMode: 'pin' })
            wx.showToast({ title: '已取消置顶', icon: 'success' })
          }).catch(error => {
            if (typeof wx.hideLoading === 'function') wx.hideLoading()
            wx.showToast({ title: errorMessage(error, '取消置顶失败'), icon: 'none' })
          })
        }
      })
    }

    const openDurationPicker = () => {
      const hours = [1, 3, 6, 12, 24]
      wx.showActionSheet({
        itemList: hours.map(hour => `${hour}小时`),
        success: choice => {
          const selected = hours[choice.tapIndex]
          if (!selected) return
          setTimeout(() => {
            wx.showModal({
              title: '确认置顶',
              content: `置顶本校首页 ${selected} 小时。成功后本周次数不退还。`,
              success: confirm => {
                if (!confirm.confirm) return
                if (typeof wx.showLoading === 'function') wx.showLoading({ title: '置顶中...', mask: true })
                adminService.pinHostPost(postId, schoolId, selected).then(result => {
                  if (typeof wx.hideLoading === 'function') wx.hideLoading()
                  if (this.data.id !== postId || this.data.schoolId !== schoolId) return
                  app.shuaxin = true
                  this._hostPinMenuVersion = (this._hostPinMenuVersion || 0) + 1
                  this.setData({ hostPinMenuMode: 'cancel' })
                  wx.showToast({ title: result.duplicate ? '该帖已置顶' : '置顶成功', icon: 'success' })
                }).catch(error => {
                  if (typeof wx.hideLoading === 'function') wx.hideLoading()
                  wx.showToast({ title: errorMessage(error, '置顶失败'), icon: 'none' })
                })
              }
            })
          }, 150)
        }
      })
    }

    if (mode === 'cancel') {
      openCancelConfirm()
      return
    }
    if (mode === 'pin') {
      openDurationPicker()
      return
    }

    if (typeof wx.showLoading === 'function') wx.showLoading({ title: '查询中...', mask: true })
    adminService.getHostPinStatus(postId, schoolId).then(status => {
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      if (this.data.id !== postId || this.data.schoolId !== schoolId) return
      if (status.occupiedUntil) {
        if (status.currentPostId === postId) {
          if (!status.canCancel) {
            wx.showToast({ title: '仅置顶人或总部可取消', icon: 'none' })
            return
          }
          openCancelConfirm()
          return
        }
        const until = new Date(status.occupiedUntil)
        wx.showToast({ title: `本校已置顶至${until.getHours()}时`, icon: 'none' })
        return
      }
      if (status.weeklyRemaining === 0) {
        wx.showToast({ title: '本周置顶次数已用完', icon: 'none' })
        return
      }
      openDurationPicker()
    }).catch(error => {
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      wx.showToast({ title: errorMessage(error, '无法获取置顶状态'), icon: 'none' })
    })
  },

  loadHostHiddenPreview(force) {
    if (!force && !this.data.hostEntry) return Promise.resolve(false)
    const postId = this.data.id
    const schoolId = this.data.schoolId
    return adminService.adminAction('getHostPost', { postId, schoolId }).then(result => {
      if (this.data.id !== postId || this.data.schoolId !== schoolId ||
          !result.post || result.post.moderationStatus !== 'hidden') return false
      this.setData({ ss_xx: 0, hostPostPreview: result.post,
        hostMenuAction: result.canRestore ? 'restoreHostPost' : '', loadingHidden: true, show: false })
      return true
    })
  },

  // 统一处理大主持/总部封禁成功的收尾反馈
  _onHostHideSuccess(postId, schoolId) {
    if (this.data.id !== postId || this.data.schoolId !== schoolId) return
    app.shuaxin = true
    this.setData({ show: false, hostMenuAction: '', hostModerationRole: '' })
    if (this.data.hostEntry) {
      // 管理入口：原地展示管理摘要
      this.loadHostHiddenPreview(true).catch(() => {
        this.setData({ hostPostPreview: null, ss_xx: 0, loadingHidden: true })
        wx.showToast({ title: '已隐藏，管理摘要加载失败', icon: 'none' })
      })
    } else {
      // 普通浏览入口：返回列表
      wx.showToast({ title: '已隐藏', icon: 'none' })
      wx.navigateBack()
    }
  },

  openPostModerationModal() {
    this.setData({
      istrue: false,
      show: false,
      showPostModerationModal: true
    })
  },

  handleHostMenuAction(directReason) {
    const action = this.data.hostMenuAction
    const postId = this.data.id
    const schoolId = this.data.schoolId

    // small_host 建议封禁
    if (action === 'suggestionHostPost') {
      if (directReason) {
        return adminService.suggestHostPost(postId, schoolId, directReason).then(res => {
          wx.showToast({ title: (res && res.duplicate) ? '建议已在处理中' : '建议已提交', icon: 'success' })
        }).catch(err => {
          wx.showToast({ title: (err && err.message) || '提交失败', icon: 'none' })
        })
      }
      this.setData({ show: false })
      wx.showModal({
        title: '建议封禁',
        content: '',
        editable: true,
        placeholderText: '请填写建议封禁原因（提交大主持人审核）',
        success: modal => {
          if (!modal.confirm) return
          const reason = String(modal.content || '').trim()
          if (!reason) return wx.showToast({ title: '建议原因必填', icon: 'none' })
          adminService.suggestHostPost(postId, schoolId, reason).then(res => {
            if (res && res.duplicate) {
              wx.showToast({ title: '建议已在处理中', icon: 'none' })
            } else {
              wx.showToast({ title: '建议已提交', icon: 'success' })
            }
          }).catch(err => {
            wx.showToast({ title: err && err.message || '提交失败', icon: 'none' })
          })
        }
      })
      return
    }

    if (!['hideHostPost', 'restoreHostPost'].includes(action) || !postId || !schoolId) return
    if (directReason && action === 'hideHostPost') {
      return adminService.adminAction(action, { postId, schoolId, reason: directReason }).then(() => {
        this._onHostHideSuccess(postId, schoolId)
      }).catch(err => {
        wx.showToast({ title: err.message || '处理失败', icon: 'none' })
        this.loadHostMenuAccess()
      })
    }

    wx.showModal({ title: action === 'hideHostPost' ? '封禁帖子' : '恢复帖子',
      content: action === 'hideHostPost' ? '确定封禁该帖吗？请填写封禁原因（作者可见）' : '请填写恢复原因（作者可见）', editable: true, placeholderText: action === 'hideHostPost' ? '封禁处理原因' : '恢复原因',
      success: modal => {
        if (!modal.confirm) return
        const reason = String(modal.content || '').trim()
        if (!reason) return wx.showToast({ title: '原因必填', icon: 'none' })
        adminService.adminAction(action, { postId, schoolId, reason }).then(() => {
          if (this.data.id !== postId || this.data.schoolId !== schoolId) return
          app.shuaxin = true
          this.setData({ show: false, hostMenuAction: '', hostModerationRole: '' })
          if (action === 'hideHostPost') {
            this._onHostHideSuccess(postId, schoolId)
          } else {
            this.setData({ hostPostPreview: null })
            this.jiazai(postId)
            wx.showToast({ title: '已恢复', icon: 'none' })
          }
        }).catch(err => {
          wx.showToast({ title: err.message || '处理失败', icon: 'none' })
          this.loadHostMenuAccess()
        })
      } })
  },

  checkuser(e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const niming = dataset.niming === true || dataset.niming === 'true' || dataset.niming === 1;
    if (niming) {
      wx.showToast({ title: '匿名同学未公开主页', icon: 'none' });
      return;
    }
    const isMask = dataset.ismask === true || dataset.ismask === 'true';
    const id = dataset.id;
    const maskId = dataset.maskid || (isMask ? id : '');

    // 马甲严格隔离：马甲身份直接进入马甲主页，保护隐私
    if (isMask) {
      const targetMaskId = maskId || 'mask';
      const targetName = dataset.name || '神秘同学';
      const targetPhoto = dataset.photo || '';
      wx.navigateTo({
        url: `/pages/user-home/user-home?maskId=${encodeURIComponent(targetMaskId)}&maskName=${encodeURIComponent(targetName)}&maskAvatar=${encodeURIComponent(targetPhoto)}`
      });
      return;
    }

    if (!id) {
      wx.showToast({ title: '未获取到发帖人主页', icon: 'none' });
      return;
    }

    wx.navigateTo({
      url: `/pages/user-home/user-home?userId=${encodeURIComponent(id)}`
    });
  },

  openRestrictAuthorModal() {
    this.setData({ istrue: false });
    const post = this.data.ss_xx || {};
    const detail = post.ss_xx || {};
    const targetUserId = post.userId || post.authorId || detail.lzid || post._openid;
    if (!targetUserId) {
      wx.showToast({ title: '无法获取发帖人信息', icon: 'none' });
      return;
    }
    this.setData({
      showRestrictionModal: true,
      restrictionTargetUserId: targetUserId,
      restrictionTargetUser: {
        userId: targetUserId,
        name: detail.username || '发帖同学',
        avatar: detail.userphoto || '/images/message/touxiang1.png',
        schoolName: post.schoolName || this.data.schoolName || ''
      }
    });
  },

  closeRestrictionModal() {
    this.setData({
      showRestrictionModal: false,
      restrictionTargetUserId: '',
      restrictionTargetUser: null
    });
  },

  onRestrictionSuccess(e) {
    console.log('[plate2] 处置成功回调:', e && e.detail);
  },

  closePostModerationModal() {
    this.setData({
      showPostModerationModal: false,
      moderationTargetType: 'post',
      moderationTargetComment: null
    });
  },

  onPostModerationSuccess(e) {
    this.closePostModerationModal();
    const detail = (e && e.detail) || {};
    if (detail.targetType === 'comment') {
      const commentManage = require('./plate2-comment-manage');
      const targetComment = this.data.moderationTargetComment || detail.comment || {};
      const dataset = targetComment.dataset || {};
      const removedCount = (detail.result && detail.result.deleteRes && detail.result.deleteRes.removedCount) || 1;
      if (typeof commentManage.removeCommentLocally === 'function') {
        commentManage.removeCommentLocally.call(this, dataset, removedCount);
      }
      this.setData({ moderationTargetComment: null, moderationTargetType: 'post' });
      return;
    }
    const postId = this.data.id;
    const schoolId = this.data.schoolId;
    this._onHostHideSuccess(postId, schoolId);
  },

  preventBubble() {
    // 阻止面板内部点击事件冒泡到外层遮罩
  },

  // 关闭所有操作弹窗
  closeAllPopups() {
    this.setData({
      show: false,
      showReportDialog: false,
      showRestrictionModal: false,
      showPostModerationModal: false,
      reportTargetType: 'post',
      reportingCommentId: '',
      reportingCommentDataset: null,
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false,
      commentDeleteRestrictVisible: false,
      commentDeleteRestrictDays: 0,
      commentDeleteRestrictUserId: ''
    });
  },

  // 一级弹窗：转发给好友
  handleMenuShareFriend() {
    this.closeAllPopups();
  },

  // 一级弹窗：转发到朋友圈
  handleMenuShareTimeline() {
    this.closeAllPopups();
    if (typeof wx !== 'undefined' && typeof wx.showShareMenu === 'function') {
      try {
        wx.showShareMenu({
          withShareTicket: true,
          menus: ['shareAppMessage', 'shareTimeline']
        });
      } catch (e) {}
    }
    if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
      wx.showToast({
        title: '请点击右上角“···”分享到朋友圈',
        icon: 'none',
        duration: 2500
      });
    }
  },

  // 打开第二级举报弹窗（参考朵朵基础简易举报）
  openReportPopup() {
    if (!this.checkFullLogin()) return;

    if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
      try { wx.hideKeyboard(); } catch (e) {}
    }

    const user = (typeof app !== 'undefined' && app.userInfo) || {};
    if (user.ban === true) {
      wx.showToast({
        title: '账号被封！',
        icon: 'none',
        duration: 2000
      });
      return;
    }

    const yn = this.data.ss_xx && this.data.ss_xx.reported === true;
    if (yn) {
      wx.showToast({
        title: '举报过了',
        icon: 'none'
      });
      return;
    }

    // 关闭第一级面板，平滑打开第二级弹窗，清理上一次残留的选择状态
    this.setData({
      show: false,
      showReportDialog: true,
      reportDialogMode: 'report',
      reportDialogTitle: '举报原因',
      reportDialogSubtitle: '请选择举报原因（可多选），共同维护校园真实友善氛围',
      reportSubmitBtnText: '提交',
      reportTargetType: 'post',
      reportingCommentId: '',
      reportingCommentDataset: null,
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false,
      commentDeleteRestrictVisible: false,
      commentDeleteRestrictDays: 0,
      commentDeleteRestrictUserId: ''
    });
  },

  // 打开大小主持/总部的治理原因多选弹窗（对齐举报弹窗）
  openHostModerationPopup(action) {
    if (!this.checkFullLogin()) return;

    if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
      try { wx.hideKeyboard(); } catch (e) {}
    }

    const isSuggest = action === 'suggestionHostPost';
    const title = isSuggest ? '建议封禁原因' : '封禁帖子原因';
    const subtitle = isSuggest
      ? '请选择建议封禁原因（可多选，提交大主持复核）'
      : '请选择封禁违规原因（可多选，封禁后全校不可见）';
    const btnText = isSuggest ? '提交建议' : '确认封禁';

    this.setData({
      show: false,
      showReportDialog: true,
      reportDialogMode: action,
      reportDialogTitle: title,
      reportDialogSubtitle: subtitle,
      reportSubmitBtnText: btnText,
      reportTargetType: 'post',
      reportingCommentId: '',
      reportingCommentDataset: null,
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false,
      commentDeleteRestrictVisible: false,
      commentDeleteRestrictDays: 0,
      commentDeleteRestrictUserId: ''
    });
  },

  // 关闭举报弹窗
  closeReportDialog() {
    this.setData({
      showReportDialog: false,
      reportDialogMode: 'report',
      reportDialogTitle: '举报原因',
      reportDialogSubtitle: '请选择举报原因（可多选），共同维护校园真实友善氛围',
      reportSubmitBtnText: '提交',
      reportTargetType: 'post',
      reportingCommentId: '',
      reportingCommentDataset: null,
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false,
      commentDeleteRestrictVisible: false,
      commentDeleteRestrictDays: 0,
      commentDeleteRestrictUserId: ''
    });
  },

  // 管理员删评弹窗：切换可选的同步禁言天数（0=仅删评，3/7/30=禁言禁发天数）
  selectCommentDeleteRestrictDays(e) {
    const days = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.days) || 0;
    this.setData({ commentDeleteRestrictDays: [0, 3, 7, 30].includes(days) ? days : 0 });
  },

  // 多选切换举报原因 (同时兼容 post-more-modal 组件 e.detail 与内联 e.currentTarget)
  toggleReportReason(e) {
    const rawIdx = (e && e.detail && e.detail.index !== undefined)
      ? e.detail.index
      : (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index);
    const index = Number(rawIdx);
    if (isNaN(index)) return;
    const map = Object.assign({}, this.data.checkedReportMap || {});
    if (map[index]) {
      delete map[index];
    } else {
      map[index] = true;
    }
    const indices = Object.keys(map).map(Number).sort((a, b) => a - b);
    this.setData({
      checkedReportMap: map,
      selectedReportIndices: indices,
      checkedReportIndex: indices.length > 0 ? indices[0] : -1
    });
  },

  // 兼容单选调用
  selectReportReason(e) {
    this.toggleReportReason(e);
  },

  // 提交举报 / 建议封禁 / 封禁
  async submitReport() {
    const indices = (this.data.selectedReportIndices && this.data.selectedReportIndices.length > 0)
      ? this.data.selectedReportIndices
      : (this.data.checkedReportIndex !== -1 ? [this.data.checkedReportIndex] : []);

    const mode = this.data.reportDialogMode || 'report';

    if (indices.length === 0) {
      const tip = mode === 'moderate_delete_comment'
        ? '请选择违规原因'
        : (mode === 'hideHostPost' ? '请选择封禁原因' : (mode === 'suggestionHostPost' ? '请选择建议封禁原因' : '请选择举报原因'));
      wx.showToast({ title: tip, icon: 'none' });
      return;
    }
    if (this.data.isSubmittingReport) return;

    if (!this.checkFullLogin()) return;

    const user = (typeof app !== 'undefined' && app.userInfo) || {};
    if (user.ban === true) {
      wx.showToast({ title: '账号被封！', icon: 'none' });
      return;
    }

    const ssid = (this.data.ss_xx && this.data.ss_xx._id) || this.data.id;
    if (!ssid) return;

    const reasons = indices.map(i => (this.data.reportReasons && this.data.reportReasons[i])).filter(Boolean);
    const reason = reasons.join('；') || '违规内容';

    // 分支一：小主持建议封禁模式
    if (mode === 'suggestionHostPost') {
      const schoolId = this.data.schoolId;
      this.setData({ isSubmittingReport: true });
      try {
        const res = await adminService.suggestHostPost(ssid, schoolId, reason);
        this.closeReportDialog();
        if (res && res.duplicate) {
          wx.showToast({ title: '建议已在处理中', icon: 'none' });
        } else {
          wx.showToast({ title: '建议已提交', icon: 'success' });
        }
      } catch (err) {
        this.setData({ isSubmittingReport: false });
        wx.showToast({ title: (err && err.message) || '提交失败', icon: 'none' });
      }
      return;
    }

    // 分支二：大主持/总部封禁模式
    if (mode === 'hideHostPost') {
      const schoolId = this.data.schoolId;
      this.setData({ isSubmittingReport: true });
      try {
        await adminService.adminAction('hideHostPost', { postId: ssid, schoolId, reason });
        this.closeReportDialog();
        this._onHostHideSuccess(ssid, schoolId);
      } catch (err) {
        this.setData({ isSubmittingReport: false });
        wx.showToast({ title: (err && err.message) || '处理失败', icon: 'none' });
        this.loadHostMenuAccess();
      }
      return;
    }

    // 分支三：管理员违规删除评论（可选同步禁言禁发）
    if (mode === 'moderate_delete_comment' && this.data.reportingCommentDataset) {
      const dataset = this.data.reportingCommentDataset;
      const restrictVisible = Boolean(this.data.commentDeleteRestrictVisible);
      const restrictDays = Number(this.data.commentDeleteRestrictDays || 0);
      const restrictUserId = this.data.commentDeleteRestrictUserId || '';
      const restrictIdentityId = this.data.commentDeleteRestrictIdentityId || '';
      this.setData({ isSubmittingReport: true });
      try {
        let deleted = true;
        if (typeof this.executeModerateDeleteComment === 'function') {
          const execRes = await this.executeModerateDeleteComment(dataset, reason);
          if (execRes === false) deleted = false;
        }
        if (!deleted) {
          this.setData({ isSubmittingReport: false });
          return;
        }
        if (restrictVisible && restrictDays > 0 && (restrictUserId || restrictIdentityId)) {
          try {
            await adminService.adminAction('restrictUser', Object.assign(
              restrictIdentityId ? { identityId: restrictIdentityId } : { userId: restrictUserId },
              {
                restrictionType: 'both',
                durationDays: restrictDays,
                schoolId: this.data.schoolId,
                reason,
                postId: ssid
              }
            ));
            wx.showToast({ title: `已删评并禁言禁发${restrictDays}天`, icon: 'none', duration: 2200 });
          } catch (restrictErr) {
            console.error('删评后附加禁言失败', restrictErr);
            wx.showToast({
              title: `评论已删，禁言未生效：${errorMessage(restrictErr, '权限不足或请求失败')}`,
              icon: 'none',
              duration: 2500
            });
          }
        }
        this.closeReportDialog();
      } catch (err) {
        this.setData({ isSubmittingReport: false });
        wx.showToast({ title: (err && (err.message || err.errMsg)) || '删除失败', icon: 'none' });
      }
      return;
    }

    // 分支一：评论举报
    if (this.data.reportTargetType === 'comment' && this.data.reportingCommentId) {
      const commentService = require('../services/comment-service');
      this.setData({ isSubmittingReport: true });
      try {
        const reportRes = await commentService.reportCommentV2({
          postId: ssid,
          commentId: this.data.reportingCommentId,
          schoolId: this.data.schoolId,
          reason
        });

        if (reportRes && reportRes.success === false) {
          wx.showToast({
            title: reportRes.message || reportRes.errMsg || '举报失败',
            icon: 'none'
          });
          this.setData({ isSubmittingReport: false });
          return;
        }

        this.setData({
          showReportDialog: false,
          reportTargetType: 'post',
          reportingCommentId: '',
          isSubmittingReport: false,
          checkedReportIndex: -1,
          selectedReportIndices: [],
          checkedReportMap: {}
        });

        wx.showToast({
          title: '举报成功',
          icon: 'none'
        });
      } catch (err) {
        console.error('评论举报提交异常', err);
        const code = err && (err.code || err.errCode);
        if (code === 'ALREADY_REPORTED') {
          this.setData({
            showReportDialog: false,
            reportTargetType: 'post',
            reportingCommentId: '',
            isSubmittingReport: false,
            checkedReportIndex: -1,
            selectedReportIndices: [],
            checkedReportMap: {}
          });
        } else {
          this.setData({ isSubmittingReport: false });
        }
        wx.showToast({
          title: errorMessage(err, '举报失败'),
          icon: 'none'
        });
      }
      return;
    }

    // 分支二：帖子举报
    let cc = (this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.nr) || '';
    if (!cc || cc.length === 0) {
      const tpLen = (this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.tp && this.data.ss_xx.tp.length) || 0;
      cc = '分享的' + tpLen + '张图片';
    }

    this.setData({ isSubmittingReport: true });

    try {
      const result = await postService.reportPost({
        schoolId: this.data.schoolId,
        id: ssid,
        reason: reason,
        time: Date.now(),
        ywnr: cc,
        jbrid: (user && (user.userId || user._id)) || ''
      });

      if (result && result.success === false) {
        wx.showToast({
          title: result.message || result.errMsg || '举报失败',
          icon: 'none'
        });
        this.setData({ isSubmittingReport: false });
        return;
      }

      // 更新本地举报状态
      const ss_xx = this.data.ss_xx;
      if (ss_xx) {
        ss_xx.reported = true;
        if (ss_xx.ss_xx && Array.isArray(ss_xx.ss_xx.jubao)) {
          ss_xx.ss_xx.jubao[1] = Number(ss_xx.ss_xx.jubao[1] || 0) + 1;
        }
      }

      this.setData({
        ss_xx: ss_xx,
        showReportDialog: false,
        reportTargetType: 'post',
        reportingCommentId: '',
        isSubmittingReport: false,
        checkedReportIndex: -1,
        selectedReportIndices: [],
        checkedReportMap: {}
      });

      wx.showToast({
        title: '举报成功',
        icon: 'none'
      });
    } catch (err) {
      console.error('举报提交异常', err);
      this.setData({ isSubmittingReport: false });
      wx.showToast({
        title: errorMessage(err, '举报失败'),
        icon: 'none'
      });
    }
  },

  // 兼容原有入口的举报方法
  jubao(e) {
    this.openReportPopup();
  },

  // 一级弹窗：切换收藏状态
  handleMenuToggleFavorite() {
    this.setData({ show: false });
    if (typeof this.shoucang === 'function') {
      this.shoucang();
    }
  },

  // 一级弹窗：修改内容
  handleMenuEdit() {
    this.setData({ show: false });
    if (typeof this.openchangeinformation === 'function') {
      this.openchangeinformation();
    }
  },

  // 一级弹窗：修改状态
  handleMenuStatus() {
    this.setData({ show: false });
    if (typeof this.deleteistrue === 'function') {
      this.deleteistrue({ currentTarget: { dataset: { id: this.data.ss_xx && this.data.ss_xx._id } } });
    }
  },

  // 一级弹窗：执行治理动作
  handleMenuHostAction() {
    this.setData({ show: false });
    const action = this.data.hostMenuAction;
    if (action === 'suggestionHostPost' || action === 'hideHostPost') {
      this.openHostModerationPopup(action);
    } else {
      this.handleHostMenuAction();
    }
  },

  async gameover() {
  try {
    const targetIsOver = this.data.ss_xx.ss_xx.isover !== true;
    const result = await postService.managePost('toggleActivity', {
      schoolId: this.data.schoolId,
      postId: this.data.id,
      isover: targetIsOver
    });
    this.setData({ show: false, 'ss_xx.ss_xx.isover': result.isover });
    app.shuaxin = true;
    wx.showToast({ title: result.isover ? '活动结束' : '活动恢复' });
  } catch (err) {
    console.error('修改活动状态失败', err);
    wx.showToast({ title: errorMessage(err, '状态修改失败'), icon: 'none' });
  }
},

  async oderover() {
  try {
    const targetTakeOrder = this.data.ss_xx.ss_xx.orderdetail.takeorder !== true;
    const result = await postService.managePost('toggleOrder', {
      schoolId: this.data.schoolId,
      postId: this.data.id,
      takeorder: targetTakeOrder
    });
    this.setData({
      show: false,
      'ss_xx.ss_xx.orderdetail.takeorder': result.takeorder,
      'ss_xx.ss_xx.orderdetail.takeorderid': result.takeorder ? this.data.ss_xx.ss_xx.orderdetail.takeorderid : '',
      'ss_xx.ss_xx.orderdetail.takeorderphone': result.takeorder ? this.data.ss_xx.ss_xx.orderdetail.takeorderphone : ''
    });
    app.shuaxin = true;
    wx.showToast({ title: result.takeorder ? '结束' : '恢复' });
  } catch (err) {
    console.error('修改派单状态失败', err);
    wx.showToast({ title: errorMessage(err, '状态修改失败'), icon: 'none' });
  }
},

  callphone: function (e) {
  let phone = e.currentTarget.dataset.phone;
  wx.makePhoneCall({
    phoneNumber: phone,
  });
},

  deletethisone() {
  var that = this;
  wx.showModal({
    title: '提示💡',
    content: '删除后无法恢复',
    showCancel: true,
    confirmText: '确认删除',
    confirmColor: '#FF4D49',
    cancelText: '取消',
    cancelColor: '#000000',
    success(res) {
      if (res.confirm) {
        console.log('用户点击确定');
        postService.managePost('deletePost', { postId: that.data.id, schoolId: that.data.schoolId }).then(() => {
          that.setData({ ss_xx: 0 });
          app.shuaxin = true;
          wx.showToast({ title: '已删除', icon: 'none' });
        }).catch((err) => {
          console.error('删除帖子失败', err);
          wx.showToast({ title: errorMessage(err, '删除失败，请重试'), icon: 'none' });
        });

      } else if (res.cancel) {
        console.log('用户点击取消');
        wx.showToast({
          title: '取消删除',
          icon: 'none'
        });
      }
    }
  });
}
}
