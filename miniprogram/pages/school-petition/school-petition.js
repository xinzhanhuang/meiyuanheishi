const app = getApp()
const themeService = require('../../utils/theme')

Page({
  data: {
    schoolId: '',
    schoolName: '目标高校',
    city: '',
    currentCount: 38,
    targetCount: 100,
    percent: 38,
    hasSupported: false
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

    // 检查本地是否已支持过该学校
    const supportedMap = wx.getStorageSync('supported_school_petitions') || {}
    const hasSupported = Boolean(supportedMap[schoolId])

    // 生成或读取该学校当前众筹人数
    const petitionCounts = wx.getStorageSync('school_petition_counts') || {}
    let currentCount = petitionCounts[schoolId]
    if (typeof currentCount !== 'number') {
      // 默认基础集结人数（基于校名哈希计算确定性随机数，在 25-45 之间）
      let hash = 0
      for (let i = 0; i < schoolName.length; i++) {
        hash = (hash << 5) - hash + schoolName.charCodeAt(i)
      }
      currentCount = 25 + Math.abs(hash) % 25
      petitionCounts[schoolId] = currentCount
      wx.setStorageSync('school_petition_counts', petitionCounts)
    }

    const targetCount = 100
    const percent = Math.min(Math.round((currentCount / targetCount) * 100), 100)

    this.setData({
      schoolId,
      schoolName,
      city,
      currentCount,
      targetCount,
      percent,
      hasSupported
    })
  },

  /**
   * 我是本校校友，助力开校
   */
  supportPetition() {
    if (this.data.hasSupported) {
      wx.showToast({ title: '您已为本校助力，感谢支持！', icon: 'none' })
      return
    }

    const schoolId = this.data.schoolId
    const newCount = this.data.currentCount + 1
    const percent = Math.min(Math.round((newCount / this.data.targetCount) * 100), 100)

    // 持久化到本地
    const supportedMap = wx.getStorageSync('supported_school_petitions') || {}
    supportedMap[schoolId] = true
    wx.setStorageSync('supported_school_petitions', supportedMap)

    const petitionCounts = wx.getStorageSync('school_petition_counts') || {}
    petitionCounts[schoolId] = newCount
    wx.setStorageSync('school_petition_counts', petitionCounts)

    this.setData({
      currentCount: newCount,
      percent,
      hasSupported: true
    })

    wx.showToast({
      title: '助力成功！感谢支持',
      icon: 'success'
    })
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
