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

  getBannerList(options = {}) {
    const force = Boolean(options && options.force)
    const since = Date.now() - 3600 * 7000 * 24
    this.setData({ yizhou: since })
    const requestSchoolId = (app.currentSchool && app.currentSchool.id) || (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
    const currentSchoolName = (app.currentSchool && app.currentSchool.name) || ''
    const BANNER_STORAGE_TTL_MS = 30 * 60 * 1000
    const cacheKey = requestSchoolId ? `home_banner_bundle_v1_${requestSchoolId}` : ''

    const applyPinned = (posts) => {
      if (!Array.isArray(posts)) return
      this.setData({ ss_xx1: posts })
      app.zuiress_xx1 = posts
    }
    const applyExtras = (extras, activeSchoolIdNow) => {
      if (!extras || extras.success !== true) return
      if (Array.isArray(extras.hotSearches) && extras.hotSearches.length) {
        this.setData({ hotsearckeys: extras.hotSearches })
      }
      const config = extras.banner
      if (!config) return
      app.heishiweixin = config.lunbotu && config.lunbotu[4] && config.lunbotu[4].cover
      app.zilei = config.zilei
      app.zileiSchoolId = activeSchoolIdNow
      this.setData({ bannerList1: config.lunbotu, choosetitle: addCategoryLabels(config.choosetile) })
    }

    if (!force && cacheKey && typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      try {
        const cached = wx.getStorageSync(cacheKey)
        if (cached && cached.savedAt && Date.now() - cached.savedAt < BANNER_STORAGE_TTL_MS &&
            Array.isArray(cached.pinned) && cached.pinned.length > 0) {
          applyPinned(cached.pinned)
          if (cached.extras) applyExtras(cached.extras, requestSchoolId)
          return Promise.resolve(cached.extras || null)
        }
      } catch (_) {}
    }

    if (!force && this._bannerInFlight && this._bannerInFlightSchoolId === requestSchoolId) {
      return this._bannerInFlight
    }

    let latestPinned = null
    let latestExtras = null
    const saveBundle = () => {
      if (!cacheKey || typeof wx === 'undefined' || typeof wx.setStorageSync !== 'function') return
      if (!Array.isArray(latestPinned) || latestPinned.length === 0) return
      try {
        wx.setStorageSync(cacheKey, {
          savedAt: Date.now(),
          pinned: latestPinned,
          extras: latestExtras
        })
      } catch (_) {}
    }

    homeService.getPinnedPosts(since).then(posts => this.love(posts)).then(posts => {
      latestPinned = posts
      applyPinned(posts)
      saveBundle()
    }).catch(err => console.error('获取首页置顶帖失败', err))

    // 热搜词 / 轮播配置合并为 1 次云函数调用（已下线在线人数统计）
    const req = homeService.getHomeExtras({
      schoolName: currentSchoolName,
      hotSince: Date.now() - 90 * 24 * 60 * 60 * 1000
    }).then(extras => {
      if (!extras || extras.success !== true) return
      const activeSchoolIdNow = (app.currentSchool && app.currentSchool.id) || (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
      if (activeSchoolIdNow !== requestSchoolId) {
        console.warn(`[index-home] 丢弃过期学校(${requestSchoolId})的配置回调，当前激活学校已变更为 ${activeSchoolIdNow}`)
        return
      }
      latestExtras = extras
      applyExtras(extras, activeSchoolIdNow)
      saveBundle()
    }).catch(err => console.error('获取首页轮播失败', err))
      .finally(() => {
        if (this._bannerInFlight === req) this._bannerInFlight = null
      })

    this._bannerInFlight = req
    this._bannerInFlightSchoolId = requestSchoolId
    return req
  }
}
