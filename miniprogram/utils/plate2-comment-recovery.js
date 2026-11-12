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
}

module.exports = { handleOptimisticCommentFailure }
