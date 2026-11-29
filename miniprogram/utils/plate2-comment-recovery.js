const utils = require('./util')
const identityService = require('../services/identity-service')
const commentService = require('../services/comment-service')

// 从 plate2 页面搬出的评论失败恢复逻辑；调用时 this 必须是页面实例。
function handleOptimisticCommentFailure(pendingId, isReply, targetPinned, parentIdx, text, imgs, reason, replyContext) {
  const app = getApp()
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

    // 中止清空输入框的延迟定时器，避免覆盖即将恢复的草稿
    if (this._clearWbnrTimer) {
      clearTimeout(this._clearWbnrTimer);
      this._clearWbnrTimer = null;
    }
    if (this._clearWbnrLockTimer) {
      clearTimeout(this._clearWbnrLockTimer);
      this._clearWbnrLockTimer = null;
    }
    this._isClearingWbnr = false;

    const restoredImgs = (imgs && Array.isArray(imgs)) ? [...imgs] : [...(this.data.imgs || [])];

    // 原地秒级恢复文字与图片草稿至输入框，自动展开并重新聚焦
    this.setData({
      wbnr: text || '',
      imgs: restoredImgs,
      tp: restoredImgs,
      currentCursor: (text || '').length,
      isInputExpanded: true,
      showKeyboardMask: true,
      focus: true
    });

    wx.showToast({
      title: `内容${reason}，已保留草稿`,
      icon: 'none',
      duration: 3000
    });
}

module.exports = { handleOptimisticCommentFailure }
