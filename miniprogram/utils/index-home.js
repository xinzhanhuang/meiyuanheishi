const app = getApp()
const { DEFAULT_SCHOOL_ID } = require('../config/schools')
const homeService = require('../services/home-service')

function addCategoryLabels(categories) {
  return (Array.isArray(categories) ? categories : Object.values(categories || {})).map(item => {
    const text = item.title11 || ''
    const firstLength = text.charCodeAt(0) >= 0xD800 && text.charCodeAt(0) <= 0xDBFF ? 2 : 1
    return Object.assign({}, item, { _icon: text.substring(0, firstLength), _label: text.substring(firstLength) })
  })
}

module.exports = {
  hotsearckeys() {
    const since = Date.now() - 90 * 24 * 60 * 60 * 1000
    return homeService.getHotSearches(since).then(hotsearckeys => {
      if (hotsearckeys.length) this.setData({ hotsearckeys })
    }).catch(err => console.error('获取搜索量前十的搜索词失败:', err))
  },

  currentOnlineNum() {
    return homeService.getOnlineCount(Date.now() - 18e6).then(total => {
      setTimeout(() => wx.showToast({ title: `${total} 位同学近5小时登录`, icon: 'none' }), 3000)
    }).catch(err => console.warn('获取登录人数失败', err))
  },

  getBannerList() {
    const since = Date.now() - 3600 * 7000 * 24
    this.setData({ yizhou: since })
    homeService.getPinnedPosts(since).then(posts => this.love(posts)).then(posts => {
      this.setData({ ss_xx1: posts })
      app.zuiress_xx1 = posts
    }).catch(err => console.error('获取首页置顶帖失败', err))
    const requestSchoolId = (app.currentSchool && app.currentSchool.id) || (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '') || DEFAULT_SCHOOL_ID
    const currentSchoolName = (app.currentSchool && app.currentSchool.name) || ''
    // 热搜词 / 在线人数 / 轮播配置原本是 3 次客户端直连数据库，合并为 1 次云函数调用
    return homeService.getHomeExtras({
      schoolName: currentSchoolName,
      hotSince: Date.now() - 90 * 24 * 60 * 60 * 1000,
      onlineSince: Date.now() - 18e6
    }).then(extras => {
      if (!extras || extras.success !== true) return
      const activeSchoolIdNow = (app.currentSchool && app.currentSchool.id) || (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '') || DEFAULT_SCHOOL_ID
      if (activeSchoolIdNow !== requestSchoolId) {
        console.warn(`[index-home] 丢弃过期学校(${requestSchoolId})的配置回调，当前激活学校已变更为 ${activeSchoolIdNow}`)
        return
      }
      if (Array.isArray(extras.hotSearches) && extras.hotSearches.length) {
        this.setData({ hotsearckeys: extras.hotSearches })
      }
      const onlineCount = Number(extras.onlineCount) || 0
      if (onlineCount > 0) {
        setTimeout(() => wx.showToast({ title: `${onlineCount} 位同学近5小时登录`, icon: 'none' }), 3000)
      }
      const config = extras.banner
      if (!config) return
      app.heishiweixin = config.lunbotu && config.lunbotu[4] && config.lunbotu[4].cover
      app.zilei = config.zilei
      app.zileiSchoolId = activeSchoolIdNow
      this.setData({ bannerList1: config.lunbotu, choosetitle: addCategoryLabels(config.choosetile) })
    }).catch(err => console.error('获取首页轮播失败', err))
  }
}
