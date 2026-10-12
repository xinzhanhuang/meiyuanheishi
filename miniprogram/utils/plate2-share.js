const app = getApp()

function shareData(page) {
  const detail = page.data.ss_xx.ss_xx
  const order = detail.orderdetail || {}
  const schoolId = page.data.schoolId || ''
  let query = `id=${encodeURIComponent(page.data.id)}&postId=${encodeURIComponent(page.data.id)}&postType=ss&source=share&schoolId=${encodeURIComponent(schoolId)}&fenxiang=ture&liuyan=${page.data.liuyan}`
  if (app && app.userInfo && app.userInfo.userId) {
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
    const share = shareData(this)
    return { title: share.title, imageUrl: share.imageUrl, query: share.query }
  },

  onShareAppMessage() {
    const share = shareData(this)
    return {
      title: share.title,
      imageUrl: share.imageUrl,
      path: `/pages/plate2/plate2?${share.query}`
    }
  }
}
