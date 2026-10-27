const app = getApp()
const postService = require('../services/post-service')

function recordShare(page) {
  if (!page || !page.data || !page.data.ss_xx || !page.data.ss_xx.ss_xx) return
  const postId = page.data.id || page.data.ss_xx._id
  const currentShare = Number(page.data.ss_xx.ss_xx.sharenb || 0)
  const nextShare = currentShare + 1
  page.setData({ 'ss_xx.ss_xx.sharenb': nextShare })
  if (postId) {
    postService.notifyPostState(postId, { sharenb: nextShare })
    if (typeof postService.incrementShare === 'function') {
      postService.incrementShare(postId, 'ss').catch(() => {})
    }
  }
}

function shareData(page) {
  const detail = page.data.ss_xx.ss_xx
  const order = detail.orderdetail || {}
  const schoolId = page.data.schoolId || ''
  let query = `id=${encodeURIComponent(page.data.id)}&postId=${encodeURIComponent(page.data.id)}&postType=ss&source=share&schoolId=${encodeURIComponent(schoolId)}&fenxiang=ture&liuyan=${page.data.liuyan}`
  if (!order.ordertitle && app && app.userInfo && /^usr_[0-9a-f]{32}$/.test(app.userInfo.userId || '')) {
    query += `&inviterUserId=${encodeURIComponent(app.userInfo.userId)}`
  }
  return {
    order,
    query,
    title: order.ordertitle ? `派单${order.jg}元｜${order.ordertitle}` : app.ssinfo.nr,
    imageUrl: app.ssinfo.tp[0]
  }
}

module.exports = {
  fuzhi(e) {
    wx.setClipboardData({ data: e.currentTarget.dataset.item })
  },

  onShareTimeline() {
    if (typeof this.isPostModeratedHidden === 'function' && this.isPostModeratedHidden()) {
      return { title: '该内容已不可被他人查看', query: '' }
    }
    recordShare(this)
    const share = shareData(this)
    return { title: share.title, imageUrl: share.imageUrl, query: share.query }
  },

  onShareAppMessage(e) {
    if (typeof this.isPostModeratedHidden === 'function' && this.isPostModeratedHidden()) {
      return {
        title: '该内容已不可被他人查看',
        path: '/pages/index/index'
      }
    }
    recordShare(this)
    const share = shareData(this)
    const customVoteTitle = e && e.from === 'button' && e.target && e.target.dataset && e.target.dataset.shareTitle
    return {
      title: customVoteTitle || share.title,
      imageUrl: share.imageUrl,
      path: `/pages/plate2/plate2?${share.query}`
    }
  }
}

