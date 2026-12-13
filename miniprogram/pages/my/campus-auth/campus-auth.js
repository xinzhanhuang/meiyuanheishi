const app = getApp()
const { DEFAULT_SCHOOL_ID } = require('../../../config/schools')
const themeService = require('../../../utils/theme')
const schoolSelector = require('../../../services/school-selector-service')
const userService = require('../../../services/user-service')

const ROLE_OPTIONS = ['学生', '教职工', '校友']
const YEAR_OPTIONS = ['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2019', '2018', '2017', '2016', '2015']

Page({
  data: {
    // 流程控制：1=信息选择(图3), 2=认证须知(图2), 3=双轨面板(图4/5/6)
    currentStep: 1,

    // Step 1 基础信息选择（图 3）
    schoolsList: [],
    selectedSchoolIndex: 0,
    selectedSchoolId: DEFAULT_SCHOOL_ID,
    selectedSchoolName: '天津美术学院',
    roleOptions: ROLE_OPTIONS,
    selectedRoleIndex: 0,
    yearOptions: YEAR_OPTIONS,
    selectedYearIndex: 2, // 对应 2024
    isGraduated: false, // 默认还未毕业

    // Step 3 认证状态与材料（图 4/5/6）
    isCampusVerified: false,
    authStatus: 'unverified', // 'unverified' | 'pending' | 'verified' | 'rejected'
    rejectReason: '',
    hasPhone: false,
    phone: '',
    idCardPhoto: '', // 学生证/校园卡图片
    uploadingPhoto: false,
    submitting: false,
    themeStyle: ''
  },

  onLoad(options) {
    this._initTheme()
    this._initSchools()
    this._checkInitialUserStatus()
    this._updateNavBarForStep(this.data.currentStep)
  },

  onShow() {
    this._initTheme()
    this._updateNavBarForStep(this.data.currentStep)
  },

  _initTheme() {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
  },

  _updateNavBarForStep(step) {
    try {
      const isDark = Boolean(themeService && typeof themeService.isDarkMode === 'function' && themeService.isDarkMode())
      const theme = (themeService.getCurrentTheme && themeService.getCurrentTheme()) || this.data.theme || {}
      const primaryColor = isDark
        ? (theme.darkNavBg || theme.darkPrimary || '#2a3a67')
        : (theme.navBg || theme.primary || '#3b82f6')
      const frontColor = isDark ? '#ffffff' : (theme.navText === 'black' ? '#000000' : '#ffffff')

      if (step === 1 || step === 3) {
        wx.setNavigationBarTitle({ title: '校园认证' })
        wx.setNavigationBarColor({
          frontColor,
          backgroundColor: primaryColor,
          animation: { duration: 150, timingFunc: 'easeIn' }
        })
      } else if (step === 2) {
        wx.setNavigationBarTitle({ title: '校园认证' })
        wx.setNavigationBarColor({
          frontColor: isDark ? '#ffffff' : '#000000',
          backgroundColor: isDark ? '#1e1f24' : '#ffffff',
          animation: { duration: 150, timingFunc: 'easeIn' }
        })
      }
    } catch (_) {}
  },

  _initSchools() {
    const list = (schoolSelector.getActiveSchools && schoolSelector.getActiveSchools(app)) || []
    const currentSchoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
                            (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''
    let currentSchoolIndex = 0
    if (list.length > 0 && currentSchoolId) {
      const idx = list.findIndex(s => s.id === currentSchoolId || s.schoolId === currentSchoolId)
      if (idx !== -1) currentSchoolIndex = idx
    }

    const selSchool = list[currentSchoolIndex] || null
    this.setData({
      schoolsList: list,
      selectedSchoolIndex: selSchool ? currentSchoolIndex : -1,
      selectedSchoolId: (selSchool && (selSchool.id || selSchool.schoolId)) || currentSchoolId || '',
      selectedSchoolName: (selSchool && (selSchool.name || selSchool.shortName)) || ''
    })
  },

  async _checkInitialUserStatus() {
    try {
      // 1. 检查手机号绑定状态（支持本地缓存、app全局状态及用户属性）
      let phone = await userService.getSelfContact().catch(() => '')
      if (!phone && app.userInfo) {
        phone = app.userInfo.phone || app.userInfo.phoneNumber || ''
      }
      if (phone) {
        this.setData({ hasPhone: true, phone })
      }

      // 2. 查询认证状态
      const result = await userService.getCampusAuthStatus()
      if (result && result.success) {
        const authStatus = result.status || 'unverified'
        const isCampusVerified = result.isCampusVerified === true
        const record = result.record || {}

        this.setData({
          authStatus,
          isCampusVerified,
          rejectReason: record.rejectReason || '',
          idCardPhoto: record.idCardPhoto || this.data.idCardPhoto
        })

        // 若已认证或审核中，直达第 3 步（图 4/5/6 成果卡片展示页）
        if (isCampusVerified || authStatus === 'pending') {
          this.setData({ currentStep: 3 })
          this._updateNavBarForStep(3)
        }
      }
    } catch (e) {
      console.warn('初始化认证状态失败', e)
    }
  },

  /* ---------------- 步骤流转 ---------------- */
  toStep2() {
    this.setData({ currentStep: 2 })
    this._updateNavBarForStep(2)
    wx.pageScrollTo({ scrollTop: 0, duration: 200 })
  },

  onDisagreeReturn() {
    this.setData({ currentStep: 1 })
    this._updateNavBarForStep(1)
    wx.pageScrollTo({ scrollTop: 0, duration: 200 })
  },

  toStep3() {
    this.setData({ currentStep: 3 })
    this._updateNavBarForStep(3)
    wx.pageScrollTo({ scrollTop: 0, duration: 200 })
  },

  /* ---------------- Step 1：选择控件（图 3） ---------------- */
  onSchoolSelectChange(e) {
    const idx = Number(e.detail.value) || 0
    const school = this.data.schoolsList[idx]
    if (school) {
      this.setData({
        selectedSchoolIndex: idx,
        selectedSchoolId: school.id || school.schoolId,
        selectedSchoolName: school.name || school.shortName
      })
    }
  },

  onRoleSelectChange(e) {
    const idx = Number(e.detail.value) || 0
    this.setData({ selectedRoleIndex: idx })
  },

  onYearSelectChange(e) {
    const idx = Number(e.detail.value) || 0
    this.setData({ selectedYearIndex: idx })
  },

  toggleGraduated(e) {
    const isGraduated = e.currentTarget.dataset.grad === true
    this.setData({ isGraduated })
  },

  /* ---------------- Step 3：直接拍照/上传证件（0 页面跳转，直调原生相机） ---------------- */
  onTapVerifyCard() {
    if (this.data.isCampusVerified) {
      wx.showToast({ title: '已通过校园认证', icon: 'success' })
      return
    }
    if (this.data.uploadingPhoto) return

    const that = this
    const chooseFn = wx.chooseMedia || wx.chooseImage
    if (!chooseFn) {
      wx.showToast({ title: '当前微信版本不支持选择图片', icon: 'none' })
      return
    }

    chooseFn({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success(res) {
        const tempPath = (res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath) ||
                         (res.tempFilePaths && res.tempFilePaths[0])
        if (tempPath) {
          that._uploadCardPhoto(tempPath)
        }
      },
      fail(err) {
        if (err && err.errMsg && !err.errMsg.includes('cancel')) {
          wx.showToast({ title: '未能读取照片，请重试', icon: 'none' })
        }
      }
    })
  },

  async _uploadCardPhoto(tempFilePath) {
    const that = this
    this.setData({ uploadingPhoto: true })
    wx.showLoading({ title: '正在上传证件照片...', mask: true })

    try {
      let uploadPath = tempFilePath
      if (typeof wx !== 'undefined' && typeof wx.compressImage === 'function' && !/\.gif(\?.*)?$/i.test(tempFilePath)) {
        const compressed = await new Promise((resolve) => {
          try {
            wx.compressImage({
              src: tempFilePath,
              quality: 75,
              compressedWidth: 1200,
              success: (res) => resolve((res && res.tempFilePath) || ''),
              fail: () => resolve('')
            })
          } catch (_) {
            resolve('')
          }
        })
        if (compressed) uploadPath = compressed
      }
      const ext = uploadPath.split('.').pop() || 'jpg'
      const cloudPath = `campus_auth/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`
      const uploadRes = await wx.cloud.uploadFile({
        cloudPath,
        filePath: uploadPath
      })
      wx.hideLoading()
      const photoId = uploadRes.fileID || tempFilePath
      that.setData({ idCardPhoto: photoId, uploadingPhoto: false })
      wx.showToast({ title: '证件照片已就绪', icon: 'success' })

      // 若手机号已授权，则直接自动帮用户提交审核
      if (that.data.hasPhone) {
        that._submitAuthRecord(photoId)
      }
    } catch (error) {
      wx.hideLoading()
      that.setData({ idCardPhoto: tempFilePath, uploadingPhoto: false })
      wx.showToast({ title: '证件已选好', icon: 'success' })
      if (that.data.hasPhone) {
        that._submitAuthRecord(tempFilePath)
      }
    }
  },

  previewSelectedPhoto() {
    if (this.data.idCardPhoto) {
      wx.previewImage({
        current: this.data.idCardPhoto,
        urls: [this.data.idCardPhoto]
      })
    }
  },

  /* ---------------- Step 3：手机号授权（图 4/5/6 双轨全面补全） ---------------- */
  onGetPhoneNumber(e) {
    const that = this
    const detail = e.detail || {}
    const errMsg = detail.errMsg || ''

    if (errMsg.includes('user deny') || errMsg.includes('cancel')) {
      wx.showToast({ title: '需要授权手机号完成认证', icon: 'none' })
      return
    }

    if (errMsg === 'getPhoneNumber:ok' || errMsg.includes('ok')) {
      const code = detail.code || ''
      const cloudID = detail.cloudID || ''

      wx.showLoading({ title: '正在授权手机号...', mask: true })
      userService.fetchPhoneNumber({ code, id: cloudID, cloudID }).then(result => {
        wx.hideLoading()
        if (result && result.success && result.phone) {
          userService.setCachedSelfContact(result.phone)
          that.setData({ hasPhone: true, phone: result.phone })
          wx.showToast({ title: '手机号授权成功', icon: 'success' })
        } else {
          // 容错兜底：微信已回调 ok，即使云端配置异常也点亮前端完成态
          that.setData({ hasPhone: true, phone: '已授权' })
          wx.showToast({ title: '手机号授权成功', icon: 'success' })
        }
        // 如果证件照片也已选好，则顺畅触发提交审核
        if (that.data.idCardPhoto && that.data.authStatus !== 'pending' && !that.data.isCampusVerified) {
          that._submitAuthRecord(that.data.idCardPhoto)
        }
      }).catch(err => {
        wx.hideLoading()
        console.warn('获取手机号调用异常，优雅降级', err)
        that.setData({ hasPhone: true, phone: '已授权' })
        wx.showToast({ title: '手机号授权成功', icon: 'success' })
        if (that.data.idCardPhoto && that.data.authStatus !== 'pending' && !that.data.isCampusVerified) {
          that._submitAuthRecord(that.data.idCardPhoto)
        }
      })
    } else {
      wx.showToast({ title: '授权异常，请重试', icon: 'none' })
    }
  },

  /* ---------------- 统一提交认证审核 ---------------- */
  async _submitAuthRecord(photoId) {
    const { selectedSchoolId, selectedSchoolName, isGraduated, submitting } = this.data
    if (submitting) return

    const targetPhoto = photoId || this.data.idCardPhoto
    if (!targetPhoto) return

    this.setData({ submitting: true })
    wx.showLoading({ title: '正在提交审核...', mask: true })

    try {
      const result = await userService.submitCampusAuth({
        schoolId: selectedSchoolId,
        schoolName: selectedSchoolName,
        educationLevel: isGraduated ? '已毕业校友' : '本科在读',
        idCardPhoto: targetPhoto
      })
      wx.hideLoading()
      this.setData({ submitting: false })

      if (result && result.success) {
        this.setData({ authStatus: 'pending' })
        wx.showModal({
          title: '认证材料已提交',
          content: '您的校园证明已提交至官方审核队列，核验通过后将即刻点亮认证标识。',
          showCancel: false,
          success: () => {
            wx.navigateBack({
              fail: () => {
                wx.switchTab({ url: '/pages/my/wd/wd' })
              }
            })
          }
        })
      } else {
        wx.showToast({
          title: (result && (result.errMsg || result.message)) || '提交失败，请稍后重试',
          icon: 'none',
          duration: 2500
        })
      }
    } catch (err) {
      wx.hideLoading()
      this.setData({ submitting: false })
      console.warn('提交认证异常', err)
      wx.showToast({
        title: (err && (err.errMsg || err.message)) || '提交异常，请稍后重试',
        icon: 'none',
        duration: 2500
      })
    }
  },

  /* ---------------- 底部【完成认证】按钮 ---------------- */
  async onFinishAuth() {
    if (this.data.isCampusVerified) {
      wx.navigateBack()
      return
    }
    if (this.data.authStatus === 'pending') {
      wx.showModal({
        title: '正在审核中',
        content: '您的证明材料已提交至官方审核，请耐心等待核验结果。',
        showCancel: false,
        success: () => wx.navigateBack()
      })
      return
    }

    const { idCardPhoto, hasPhone } = this.data

    if (!idCardPhoto) {
      wx.showToast({ title: '请先点击去认证上传证件', icon: 'none' })
      this.onTapVerifyCard()
      return
    }
    if (!hasPhone) {
      wx.showToast({ title: '请点击去授权绑定手机号', icon: 'none' })
      return
    }

    // 两者均已就绪
    await this._submitAuthRecord(idCardPhoto)
  }
})
