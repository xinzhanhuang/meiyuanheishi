const app = getApp()
const feature = require('../../config/school-selector-feature')
const schoolSelector = require('../../services/school-selector-service')

function returnUrl(options) {
  const route = options && options.returnUrl
  return route ? '/' + decodeURIComponent(route).replace(/^\/+/, '') : '/pages/index/index'
}

Page({
  data: {
    enabled: false,
    loading: true,
    schools: [],
    currentSchoolId: '',
    returnUrl: '/pages/index/index'
  },

  onLoad(options) {
    if (!feature.isEnabled()) {
      wx.showToast({ title: '院校切换暂未开放', icon: 'none' })
      setTimeout(() => wx.reLaunch({ url: '/pages/index/index' }), 300)
      return
    }

    this.setData({
      enabled: true,
      returnUrl: returnUrl(options),
      currentSchoolId: app.getCurrentSchoolId()
    })
    const refresh = typeof app.refreshSchoolConfig === 'function'
      ? app.refreshSchoolConfig()
      : Promise.resolve()
    refresh.then(() => {
      this.setData({
        schools: schoolSelector.getActiveSchools(app),
        currentSchoolId: app.getCurrentSchoolId(),
        loading: false
      })
    }).catch(error => {
      console.error('加载院校列表失败', error)
      this.setData({ loading: false, schools: schoolSelector.getActiveSchools(app) })
    })
  },

  selectSchool(event) {
    const schoolId = event.currentTarget.dataset.schoolId
    if (!schoolId || (schoolId === this.data.currentSchoolId && this.data.currentSchoolId)) {
      wx.showToast({ title: '当前已是该院校', icon: 'none' })
      return
    }

    wx.showLoading({ title: '切换中', mask: true })
    try {
      schoolSelector.selectBrowseSchool(app, schoolId)
      wx.hideLoading()
      wx.reLaunch({ url: this.data.returnUrl || '/pages/index/index' })
    } catch (error) {
      wx.hideLoading()
      console.error('切换院校失败', error)
      wx.showToast({ title: error.message || '切换失败', icon: 'none' })
    }
  },

  goBack() {
    wx.navigateBack({ delta: 1 })
  }
})
