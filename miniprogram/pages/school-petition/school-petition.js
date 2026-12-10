const app = getApp()
const themeService = require('../../utils/theme')
const subscribeService = require('../../services/subscribe-service')
const userService = require('../../services/user-service')

function computeBaseCount(schoolName) {
  let hash = 0
  const name = String(schoolName || '高校校区')
  for (let i = 0; i < name.length; i++) {
    hash = (hash << 5) - hash + name.charCodeAt(i)
  }
  return 25 + Math.abs(hash) % 25
}

Page({
  data: {
    schoolId: '',
    schoolName: '目标高校',
    city: '',
    baseCount: 38,
    currentCount: 38,
    targetCount: 100,
    percent: 38,
    hasSupported: false,
    hasSubscribed: false,
    submitting: false
  },

  onLoad(options) {
    if (themeService && typeof themeService.applyThemeToPage === 'function') {
      themeService.applyThemeToPage(this)
    }
    const schoolId = (options && options.schoolId) || ''
    const schools = (app.getSchools && app.getSchools()) || []
    const schoolList = Array.isArray(schools) ? schools : Object.values(schools)
    const target = schoolList.find(s => (s.id || s.schoolId) === schoolId) || {}

    const schoolName = target.name || schoolId || '高校校区'
    const city = target.city || ''
    const baseCount = computeBaseCount(schoolName)

    // 先读本地缓存做首屏展示，再拉云端真实数据覆盖
    const supportedMap = wx.getStorageSync('supported_school_petitions') || {}
    const subscribedMap = wx.getStorageSync('subscribed_school_petitions') || {}
    const hasSupported = Boolean(supportedMap[schoolId])
    const hasSubscribed = Boolean(subscribedMap[schoolId])

    const petitionCounts = wx.getStorageSync('school_petition_counts') || {}
    const cachedCount = typeof petitionCounts[schoolId] === 'number'
      ? Math.max(baseCount, petitionCounts[schoolId])
      : baseCount

    const targetCount = 100
    const percent = Math.min(Math.round((cachedCount / targetCount) * 100), 100)

    this.setData({
      schoolId,
      schoolName,
      city,
      baseCount,
      currentCount: cachedCount,
      targetCount,
      percent,
      hasSupported,
      hasSubscribed
    })

    this.loadCloudPetitionStatus(schoolId, baseCount)
  },

  async loadCloudPetitionStatus(schoolId, baseCount) {
    if (!schoolId || !userService || typeof userService.runUserAction !== 'function') return
    try {
      const res = await userService.runUserAction('getSchoolPetitionStatus', { schoolId })
      if (!res || !res.success) return
      const realCount = Number(res.realCount) || 0
      const currentCount = baseCount + realCount
      const percent = Math.min(Math.round((currentCount / this.data.targetCount) * 100), 100)
      const hasSupported = Boolean(res.hasSupported || this.data.hasSupported)
      const hasSubscribed = Boolean(res.subscribed || this.data.hasSubscribed)

      this.syncLocalPetitionCache(schoolId, currentCount, hasSupported, hasSubscribed)
      this.setData({
        currentCount,
        percent,
        hasSupported,
        hasSubscribed
      })
    } catch (err) {
      console.warn('[school-petition] loadCloudPetitionStatus failed:', err)
    }
  },

  syncLocalPetitionCache(schoolId, currentCount, hasSupported, hasSubscribed) {
    if (!schoolId) return
    try {
      const supportedMap = wx.getStorageSync('supported_school_petitions') || {}
      if (hasSupported) supportedMap[schoolId] = true
      wx.setStorageSync('supported_school_petitions', supportedMap)

      const subscribedMap = wx.getStorageSync('subscribed_school_petitions') || {}
      if (hasSubscribed) subscribedMap[schoolId] = true
      wx.setStorageSync('subscribed_school_petitions', subscribedMap)

      const petitionCounts = wx.getStorageSync('school_petition_counts') || {}
      petitionCounts[schoolId] = currentCount
      wx.setStorageSync('school_petition_counts', petitionCounts)
    } catch (_) {}
  },

  /**
   * 我是本校校友，助力开校（同步触发微信订阅消息授权，开校后自动通知）
   */
  async supportPetition() {
    if (this.data.submitting) return
    if (this.data.hasSupported && this.data.hasSubscribed) {
      wx.showToast({ title: '您已助力并预约开校通知，感谢支持！', icon: 'none' })
      return
    }

    const schoolId = this.data.schoolId
    const schoolName = this.data.schoolName
    const tmplId = subscribeService && subscribeService.SUBSCRIBE_SCHOOL_OPEN
    const alreadySupportedBefore = this.data.hasSupported

    // 微信规则：必须在点击事件中同步发起 wx.requestSubscribeMessage，不能放在 await 之后
    let subscribed = this.data.hasSubscribed
    if (tmplId && subscribeService && typeof subscribeService.promiseRequestSubscribe === 'function') {
      const subRes = await subscribeService.promiseRequestSubscribe([tmplId], null, { disable: true })
      if (subRes && subRes[tmplId] === 'accept') {
        subscribed = true
      }
    }

    this.setData({ submitting: true })
    let newCount = alreadySupportedBefore ? this.data.currentCount : this.data.currentCount + 1
    let finalSubscribed = subscribed

    try {
      if (userService && typeof userService.runUserAction === 'function') {
        const res = await userService.runUserAction('supportSchoolPetition', {
          schoolId,
          schoolName,
          subscribed
        })
        if (res && res.success) {
          const realCount = Number(res.realCount)
          if (!Number.isNaN(realCount) && realCount >= 0) {
            newCount = this.data.baseCount + realCount
          }
          finalSubscribed = Boolean(res.subscribed || subscribed)
        }
      }
    } catch (err) {
      console.warn('[school-petition] supportSchoolPetition failed:', err)
    }

    const percent = Math.min(Math.round((newCount / this.data.targetCount) * 100), 100)
    this.syncLocalPetitionCache(schoolId, newCount, true, finalSubscribed)

    this.setData({
      currentCount: newCount,
      percent,
      hasSupported: true,
      hasSubscribed: finalSubscribed,
      submitting: false
    })

    if (alreadySupportedBefore) {
      wx.showToast({
        title: finalSubscribed ? '已开启开校通知提醒' : '未开启通知，可随时重试',
        icon: finalSubscribed ? 'success' : 'none'
      })
    } else {
      wx.showToast({
        title: finalSubscribed ? '助力成功，开校将通知您' : '助力成功！感谢支持',
        icon: 'success'
      })
    }
  },

  /**
   * 返回选择学校
   */
  goBack() {
    wx.navigateBack({
      delta: 1,
      fail: () => wx.reLaunch({ url: '/pages/school-selector/school-selector' })
    })
  },

  /**
   * 微信分享卡片 (朵朵 1:1 裂变机制)
   */
  onShareAppMessage() {
    const schoolName = this.data.schoolName
    return {
      title: `【${schoolName}】校友圈众筹开校，就差你来啦！`,
      path: `/pages/school-petition/school-petition?schoolId=${encodeURIComponent(this.data.schoolId)}`
    }
  }
})
