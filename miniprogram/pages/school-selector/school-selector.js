const app = getApp()
const { DEFAULT_SCHOOL_ID } = require('../../config/schools')
const feature = require('../../config/school-selector-feature')
const schoolSelector = require('../../services/school-selector-service')

function returnUrl(options) {
  const route = options && options.returnUrl
  return route ? '/' + decodeURIComponent(route).replace(/^\/+/, '') : '/pages/index/index'
}

function resolveSchoolName(schools, schoolId) {
  if (!schoolId) return ''
  if (schoolId === DEFAULT_SCHOOL_ID) return '天津美术学院'
  const item = (schools || []).find(s => s.id === schoolId)
  return item ? (item.name || item.shortName || schoolId) : schoolId
}

Page({
  data: {
    enabled: false,
    loading: true,
    schools: [],
    filteredSchools: [],
    searchKeyword: '',
    currentSchoolId: '',
    currentSchoolName: '',
    homeSchoolId: '',
    homeSchoolName: '',
    returnUrl: '/pages/index/index',
    showSchoolConfirmModal: false,
    pendingSchoolId: '',
    pendingSchoolName: '',
    pendingSchoolTarget: null,
    confirmCountdown: 0
  },

  onShow() {
    try {
      require('../../utils/theme').applyThemeToPage(this)
    } catch (_) {}
  },

  onLoad(options) {
    if (!feature.isEnabled()) {
      wx.showToast({ title: '院校切换暂未开放', icon: 'none' })
      setTimeout(() => wx.reLaunch({ url: '/pages/index/index' }), 300)
      return
    }

    const currentSchoolId = app.getCurrentSchoolId()
    const homeSchoolId = (app.getMainSchoolId && app.getMainSchoolId()) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) ||
      (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' ? wx.getStorageSync('userHomeSchoolId') : '') || ''
    const pages = (typeof getCurrentPages === 'function' && getCurrentPages()) || []
    const isPrevSet = pages.length >= 2 && pages[pages.length - 2].route && pages[pages.length - 2].route.includes('set')
    const fromSet = Boolean((options && (options.from === 'set' || options.mode === 'select')) || isPrevSet)

    this.setData({
      enabled: true,
      returnUrl: returnUrl(options),
      currentSchoolId,
      homeSchoolId,
      fromSet
    })

    const refresh = typeof app.refreshSchoolConfig === 'function'
      ? app.refreshSchoolConfig()
      : Promise.resolve()

    refresh.then(() => {
      const schools = schoolSelector.getActiveSchools(app)
      const curId = app.getCurrentSchoolId()
      const homeId = (app.getMainSchoolId && app.getMainSchoolId()) ||
        (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || this.data.homeSchoolId

      this.setData({
        schools,
        filteredSchools: schools,
        currentSchoolId: curId,
        currentSchoolName: resolveSchoolName(schools, curId),
        homeSchoolId: homeId,
        homeSchoolName: resolveSchoolName(schools, homeId),
        loading: false
      })

      // 若主学校暂未拉取，尝试异步刷新一次
      if (!homeId && typeof app.getMainSchool === 'function') {
        app.getMainSchool().then(fetchedHomeId => {
          if (fetchedHomeId) {
            this.setData({
              homeSchoolId: fetchedHomeId,
              homeSchoolName: resolveSchoolName(schools, fetchedHomeId)
            })
          }
        }).catch(() => {})
      }
    }).catch(error => {
      console.error('加载院校列表失败', error)
      const schools = schoolSelector.getActiveSchools(app)
      this.setData({
        loading: false,
        schools,
        filteredSchools: schools,
        currentSchoolName: resolveSchoolName(schools, this.data.currentSchoolId),
        homeSchoolName: resolveSchoolName(schools, this.data.homeSchoolId)
      })
    })
  },

  onSearchInput(e) {
    const keyword = (e.detail.value || '').trim().toLowerCase()
    const all = this.data.schools || []
    if (!keyword) {
      this.setData({ searchKeyword: '', filteredSchools: all })
      return
    }
    const filtered = all.filter(s => {
      const name = (s.name || '').toLowerCase()
      const city = (s.city || '').toLowerCase()
      const shortName = (s.shortName || '').toLowerCase()
      return name.includes(keyword) || city.includes(keyword) || shortName.includes(keyword)
    })
    this.setData({ searchKeyword: keyword, filteredSchools: filtered })
  },

  onClearSearch() {
    this.setData({ searchKeyword: '', filteredSchools: this.data.schools || [] })
  },

  /**
   * 整行轻触处理：直接切换浏览；未绑定主校时弹轻确认
   */
  onSchoolTap(e) {
    const schoolId = e.currentTarget.dataset.schoolId
    if (!schoolId) return

    const targetSchool = (this.data.schools || []).find(s => s.id === schoolId)
    if (!targetSchool) return

    // 0. 未开通/筹备中的高校 -> 直接跳转至【众筹开校】助力页面
    if (targetSchool.status === 'preparing') {
      wx.navigateTo({
        url: `/pages/school-petition/school-petition?schoolId=${encodeURIComponent(schoolId)}`
      })
      return
    }

    // 1. 如果是从设置/个人信息页面进入选择学校（弹出朵朵同款倒计时确认弹窗，确认后返回个人信息页）
    if (this.data.fromSet) {
      this.openSchoolConfirmModal(schoolId, targetSchool)
      return
    }

    if (schoolId === this.data.currentSchoolId && this.data.currentSchoolId) {
      wx.showToast({ title: '当前已在浏览该院校', icon: 'none' })
      return
    }

    // 尚未绑定主校且该校非暂停状态 -> 提供轻量选择
    if (!this.data.homeSchoolId && targetSchool.status !== 'paused') {
      wx.showActionSheet({
        itemList: [`设为主校并进入【${targetSchool.name}】`, `仅切换浏览视角`],
        success: (res) => {
          if (res.tapIndex === 0) {
            this.executeSetMainSchool(schoolId, true)
          } else if (res.tapIndex === 1) {
            this.executeSelectSchool(schoolId)
          }
        }
      })
      return
    }

    // 已绑定主校或普通切换 -> 秒切
    this.executeSelectSchool(schoolId)
  },

  /**
   * 打开朵朵同款院校确认弹窗（带 3 秒阅读倒计时）
   */
  openSchoolConfirmModal(schoolId, targetSchool) {
    const target = targetSchool || (this.data.schools || []).find(s => s.id === schoolId)
    let schoolName = (target && target.name) || resolveSchoolName(this.data.schools, schoolId) || '天津美术学院'
    if (schoolId === DEFAULT_SCHOOL_ID || schoolName === '天美' || schoolName === '天美术' || (schoolName && schoolName.includes('天美'))) {
      schoolName = '天津美术学院'
    }

    this.clearConfirmCountdownTimer()
    this.setData({
      showSchoolConfirmModal: true,
      pendingSchoolId: schoolId,
      pendingSchoolName: schoolName,
      pendingSchoolTarget: target || { id: schoolId, name: schoolName },
      confirmCountdown: 3
    })

    if (typeof setInterval === 'function') {
      this._confirmCountdownTimer = setInterval(() => {
        const next = (this.data.confirmCountdown || 0) - 1
        if (next <= 0) {
          this.clearConfirmCountdownTimer()
          this.setData({ confirmCountdown: 0 })
        } else {
          this.setData({ confirmCountdown: next })
        }
      }, 1000)
    }
  },

  clearConfirmCountdownTimer() {
    if (this._confirmCountdownTimer) {
      clearInterval(this._confirmCountdownTimer)
      this._confirmCountdownTimer = null
    }
  },

  onCancelSchoolConfirmModal() {
    this.clearConfirmCountdownTimer()
    this.setData({
      showSchoolConfirmModal: false,
      pendingSchoolId: '',
      pendingSchoolName: '',
      pendingSchoolTarget: null,
      confirmCountdown: 0
    })
  },

  onConfirmSchoolModal() {
    if (this.data.confirmCountdown > 0) {
      return
    }
    const schoolId = this.data.pendingSchoolId
    const targetSchool = this.data.pendingSchoolTarget
    this.clearConfirmCountdownTimer()
    this.setData({
      showSchoolConfirmModal: false,
      confirmCountdown: 0
    })
    if (schoolId) {
      this.handleSelectForSetProfile(schoolId, targetSchool)
    }
  },

  noop() {},

  onUnload() {
    this.clearConfirmCountdownTimer()
  },

  /**
   * 个人资料页（fromSet）选校后直接保存并返回
   */
  handleSelectForSetProfile(schoolId, targetSchool) {
    const target = targetSchool || (this.data.schools || []).find(s => s.id === schoolId)
    let schoolName = (target && target.name) || resolveSchoolName(this.data.schools, schoolId) || '天津美术学院'
    if (schoolId === DEFAULT_SCHOOL_ID || schoolName === '天美' || schoolName === '天美术' || (schoolName && schoolName.includes('天美'))) {
      schoolName = '天津美术学院'
    }

    // 1. 本地 Storage 写入最新选校凭据（双重保障 100% 接收）
    try {
      wx.setStorageSync('SELECTED_SCHOOL_UPDATE', {
        schoolId: schoolId,
        schoolName: schoolName,
        time: Date.now()
      })
      wx.setStorageSync('userHomeSchoolId', schoolId)
      wx.setStorageSync('currentSchoolId', schoolId)
    } catch (_) {}

    // 2. 更新全局 App 状态
    if (app.updateCurrentSchool && typeof app.updateCurrentSchool === 'function') {
      app.updateCurrentSchool(schoolId)
    }
    if (app.setCurrentSchoolId && typeof app.setCurrentSchoolId === 'function') {
      app.setCurrentSchoolId(schoolId)
    }
    app.homeSchoolId = schoolId
    app.currentSchoolId = schoolId
    if (!app.userInfo) app.userInfo = { userinfo: {} }
    if (!app.userInfo.userinfo) app.userInfo.userinfo = {}
    app.userInfo.schoolId = schoolId
    app.userInfo.homeSchoolId = schoolId
    app.userInfo.userinfo.schoolId = schoolId
    app.userInfo.userinfo.schoolName = schoolName
    app.userInfo.userinfo.homeSchoolId = schoolId

    // 3. 直接更新上一页（pages/my/set/set）并触发自动保存
    const pages = (typeof getCurrentPages === 'function' && getCurrentPages()) || []
    const prevPage = pages.length >= 2 ? pages[pages.length - 2] : null
    if (prevPage) {
      if (typeof prevPage.setData === 'function') {
        prevPage.setData({
          schoolId: schoolId,
          selectedSchoolName: schoolName
        })
      }
      if (typeof prevPage.autoSaveProfile === 'function') {
        prevPage.autoSaveProfile({
          schoolId: schoolId,
          schoolName: schoolName,
          homeSchoolId: schoolId
        }).catch(err => {
          console.warn('保存选定院校提示:', err)
        })
      }
    } else {
      try {
        const userService = require('../../services/user-service')
        if (userService && typeof userService.updateProfile === 'function') {
          userService.updateProfile({
            schoolId: schoolId,
            schoolName: schoolName,
            homeSchoolId: schoolId
          }).catch(() => {})
        }
      } catch (_) {}
    }

    wx.showToast({
      title: '已选择 ' + schoolName,
      icon: 'success',
      duration: 800
    })

    setTimeout(() => {
      if (pages.length > 1) {
        wx.navigateBack({ delta: 1 })
      } else {
        wx.redirectTo({ url: '/pages/my/set/set' })
      }
    }, 350)
  },

  executeSelectSchool(schoolId) {
    if (this.data.fromSet) {
      const target = (this.data.schools || []).find(s => s.id === schoolId)
      this.handleSelectForSetProfile(schoolId, target)
      return
    }

    if (!schoolId || (schoolId === this.data.currentSchoolId && this.data.currentSchoolId)) {
      wx.showToast({ title: '当前已在浏览该院校', icon: 'none' })
      return
    }

    wx.showLoading({ title: '切换中', mask: true })
    try {
      app._hasSelectedBrowseSchoolInSession = true
      schoolSelector.selectBrowseSchool(app, schoolId)
      wx.hideLoading()
      wx.reLaunch({ url: this.data.returnUrl || '/pages/index/index' })
    } catch (error) {
      wx.hideLoading()
      console.error('切换院校失败', error)
      wx.showToast({ title: error.message || '切换失败', icon: 'none' })
    }
  },

  /**
   * 切换当前浏览院校（兼容原有绑定事件）
   */
  selectSchool(event) {
    const schoolId = event.currentTarget.dataset.schoolId
    this.executeSelectSchool(schoolId)
  },

  /**
   * 设为常驻主学校
   * 区分首次绑定与已绑定后的变更：
   * 1. 若当前已是主学校：友好提示无需重复设置；
   * 2. 若用户已绑定主学校：弹窗提示变更需联系管理员审核，严格遵循云端 SCHOOL_CHANGE_REQUIRES_REVIEW 规则；
   * 3. 若用户尚未绑定主学校：确认后调用 selectMainSchool 首次持久化绑定。
   */
  setMainSchool(event) {
    const schoolId = event.currentTarget.dataset.schoolId
    if (this.data.fromSet) {
      const target = (this.data.schools || []).find(s => s.id === schoolId)
      this.openSchoolConfirmModal(schoolId, target)
      return
    }
    this.executeSetMainSchool(schoolId, false)
  },

  executeSetMainSchool(schoolId, switchBrowseAfter) {
    if (!schoolId) return

    const targetSchool = (this.data.schools || []).find(s => s.id === schoolId)
    if (!targetSchool) {
      wx.showToast({ title: '学校不可用', icon: 'none' })
      return
    }

    // 1. 若目标学校处于暂停运营状态，禁止设为主学校
    if (targetSchool.status === 'paused') {
      wx.showToast({ title: '该校区已暂停运营，暂不支持绑定为常驻主学校', icon: 'none' })
      return
    }

    // 2. 已是当前主学校
    if (this.data.homeSchoolId && this.data.homeSchoolId === schoolId) {
      wx.showToast({ title: '当前已是你的常驻主学校', icon: 'none' })
      return
    }

    // 3. 已有主学校，尝试变更为其他学校 -> 审核拦截
    if (this.data.homeSchoolId && this.data.homeSchoolId !== schoolId) {
      const currentHomeTitle = this.data.homeSchoolName || '当前常驻学校'
      wx.showModal({
        title: '常驻主学校变更提示',
        content: `您当前已绑定常驻学校【${currentHomeTitle}】。\n\n根据校园社区安全规范，常驻学校直接关联您的内容归属、派单安全与身份认证，变更需提交人工审核。如需修改请联系平台管理员或客服。`,
        showCancel: false,
        confirmText: '我知道了'
      })
      return
    }

    // 4. 首次绑定常驻主学校（筹备学校特别明确提示）
    let promptContent = `确认将【${targetSchool.name}】绑定为你的常驻主学校吗？\n\n绑定后，你的发帖、派单和马甲身份将归属于该校。首次绑定后变更需提交人工审核。`
    if (targetSchool.status === 'preparing') {
      promptContent = `【筹备中提示】该学校仍在筹备中，校园社区尚未正式开放。\n\n作为种子用户绑定后，您的身份将归属于该校，待正式开放后即可畅享全部功能。首次绑定后变更需提交人工审核。\n\n确认绑定【${targetSchool.name}】吗？`
    }

    wx.showModal({
      title: '绑定常驻主学校',
      content: promptContent,
      confirmText: '确认绑定',
      cancelText: '取消',
      success: (modalRes) => {
        if (!modalRes.confirm) return

        wx.showLoading({ title: '绑定中...', mask: true })
        Promise.resolve().then(() => {
          return schoolSelector.selectMainSchool(app, schoolId)
        }).then(() => {
          wx.hideLoading()
          try {
            if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
              wx.setStorageSync('userHomeSchoolId', schoolId)
            }
          } catch (_) {}
          const schools = this.data.schools
          this.setData({
            homeSchoolId: schoolId,
            homeSchoolName: resolveSchoolName(schools, schoolId)
          })
          wx.showToast({ title: '常驻主校绑定成功', icon: 'success' })
          if (switchBrowseAfter) {
            setTimeout(() => {
              this.executeSelectSchool(schoolId)
            }, 500)
          }
        }).catch(err => {
          wx.hideLoading()
          const code = (err && (err.code || (err.result && err.result.errCode))) || ''
          if (code === 'SCHOOL_CHANGE_REQUIRES_REVIEW') {
            wx.showModal({
              title: '需要人工审核',
              content: '您此前已绑定过常驻学校，修改需提交人工审核，请联系平台管理员。',
              showCancel: false,
              confirmText: '我知道了'
            })
          } else {
            console.error('绑定常驻主学校失败', err)
            wx.showToast({ title: (err && err.message) || '绑定失败，请稍后重试', icon: 'none' })
          }
        })
      }
    })
  },

  goBack() {
    wx.navigateBack({ delta: 1 })
  }
})
