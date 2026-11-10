var app = getApp()
var utils = require('../../../utils/util.js')
// let rewardedVideoAd = null
// var caozuo=0
const defaultAvatarUrl = 'https://mmbiz.qpic.cn/mmbiz/icTdbqWNOwNRna42FI242Lcia07jQodd2FJGIYQfG0LAJGFxM4FbnQP6yfMxBgJ0F3YRqJCJ1aPAK2dQagdusBZg/0'
const schoolSelector = require('../../../services/school-selector-service')
const userService = require('../../../services/user-service')
const referralService = require('../../../services/referral-service')
const configService = require('../../../services/config-service')
const themeService = require('../../../utils/theme')

const DEPARTMENT_OPTIONS = ['请选择学院', '造型艺术学院', '设计艺术学院', '中国画学院', '实验艺术学院', '人工智能学院', '影视与传媒学院', '环境建筑艺术学院', '国际艺术教育学院', '艺术与人文学院', '造型基础教育学院', '美术教育学院', '其他']
const GRADE_OPTIONS = ['请选择年级', '2026级', '2025级', '2024级', '2023级', '2022级', '2021级', '2020级', '2019级', '2018级', '2017级', '2016级', '2015级', '古董']
const DEPARTMENT_GRADE_MAP = DEPARTMENT_OPTIONS.map(() => GRADE_OPTIONS)

const getSafeTheme = () => {
  try {
    if (themeService && typeof themeService.getCurrentTheme === 'function') {
      return themeService.getCurrentTheme()
    }
  } catch (_) {}
  return { id: 'meiyuan_blue', name: '梅院蓝', primary: '#384f8f', primaryLight: '#eef2fa' }
}


// 朵朵同款 MBTI 16型人格配置与色系（纯英文无中文）
const MBTI_OPTIONS = [
  'INTJ', 'INTP', 'ENTJ', 'ENTP',
  'INFJ', 'INFP', 'ENFJ', 'ENFP',
  'ISTJ', 'ISFJ', 'ESTJ', 'ESFJ',
  'ISTP', 'ISFP', 'ESTP', 'ESFP'
]
const MBTI_CODES = MBTI_OPTIONS
const getMbtiBadgeStyle = (mbti) => {
  const code = (mbti || '').toUpperCase()
  if (['INTJ', 'INTP', 'ENTJ', 'ENTP'].includes(code)) {
    return 'color: #88619a; background-color: rgba(136, 97, 154, 0.16);'
  }
  if (['INFJ', 'INFP', 'ENFJ', 'ENFP'].includes(code)) {
    return 'color: #33a474; background-color: rgba(51, 164, 116, 0.16);'
  }
  if (['ISTJ', 'ISFJ', 'ESTJ', 'ESFJ'].includes(code)) {
    return 'color: #4298b4; background-color: rgba(66, 152, 180, 0.16);'
  }
  if (['ISTP', 'ISFP', 'ESTP', 'ESFP'].includes(code)) {
    return 'color: #e4ae3a; background-color: rgba(228, 174, 58, 0.16);'
  }
  return ''
}
const formatHometown = (regionArray) => {
  if (!regionArray || !regionArray.length) return ''
  const [province, city, district] = regionArray
  if (!province) return ''
  if (province === city || !city) {
    return province + (district ? ' ' + district : '')
  }
  return province + ' ' + city
}
const getProfileCardSummary = (gender, mbti, hometown) => {
  const parts = []
  if (gender && gender !== '性别' && gender !== '保密' && gender !== '请选择性别') {
    parts.push(gender)
  }
  if (mbti) {
    parts.push(mbti)
  }
  if (hometown) {
    parts.push(hometown)
  }
  return parts.join(' · ')
}

const STORAGE_KEY_SHOW_PERSONAL_INFO = 'USER_PRIVACY_SHOW_PERSONAL_INFO'
const STORAGE_KEY_SHOW_ID = 'USER_PRIVACY_SHOW_ID'

function getStoredPrivacySetting(key, defaultValue = true) {
  try {
    if (typeof wx !== 'undefined' && wx.getStorageSync) {
      const val = wx.getStorageSync(key)
      if (typeof val === 'boolean') return val
      if (val === 'true') return true
      if (val === 'false') return false
    }
  } catch (_) {}
  return defaultValue
}

function resolveUserPrivacySetting(user, key, storageKey, defaultValue = true) {
  if (user) {
    const info = user.userinfo || {}
    if (typeof user[key] === 'boolean') return user[key]
    if (typeof info[key] === 'boolean') return info[key]
    if (user[key] === 'false' || info[key] === 'false') return false
    if (user[key] === 'true' || info[key] === 'true') return true
  }
  return getStoredPrivacySetting(storageKey, defaultValue)
}
Page({

  data: {
    currentTheme: getSafeTheme(),
    themeStyle: (themeService && typeof themeService.getThemeCssVariables === 'function') ? themeService.getThemeCssVariables() : '--color-primary: #384f8f;',
    tx: '',
    gender: '性别',
    mbti: '',
    mbtiBadgeStyle: '',
    mbtiOptions: MBTI_OPTIONS,
    selectedMbtiIndex: -1,
    hometown: '',
    regionValue: [],
    profileCardSummary: '',
    phone: '',
    nickname: '',
    isFirstRegistration: false,
    schools: [],
    schoolId: '',
    schoolIndex: -1,
    selectedSchoolName: '请选择院校',
    isSchoolLocked: false,
    multiArray: [['请选择学院'], ['请选择年级']],
    multiIndex: [0, 0],
    selectionPanel: '',
    selectionTitle: '',
    selectionOptions: [],
    userId: '',
    showPersonalInfo: true,
    showIdOnProfile: true,
    showEditDetailModal: false,
    showNicknameModal: false,
    tempNickname: ''
  },

  // 自定义从相册/拍照选择头像 (完全脱离微信约束)
  chooseCustomAvatar() {
    const that = this
    const doUpload = (tempFilePath) => {
      if (!tempFilePath) return
      wx.showLoading({ title: '上传头像中...', mask: true })
      const cloudPath = "userphoto/" + Date.now() + '.png'
      wx.cloud.uploadFile({
        cloudPath: cloudPath,
        filePath: tempFilePath,
        success: res => {
          wx.hideLoading()
          const fileID = res.fileID
          that.setData({ tx: fileID, avatarUrl: fileID })
          that.upload(fileID)
        },
        fail: () => {
          wx.hideLoading()
          wx.showToast({ title: '头像上传失败，请重试', icon: 'none' })
        }
      })
    }

    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        camera: 'back',
        success: res => {
          const tempFilePath = (res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath) || ''
          doUpload(tempFilePath)
        }
      })
    } else {
      wx.chooseImage({
        count: 1,
        sizeType: ['compressed'],
        sourceType: ['album', 'camera'],
        success: res => {
          const tempFilePath = (res.tempFilePaths && res.tempFilePaths[0]) || ''
          doUpload(tempFilePath)
        }
      })
    }
  },

  // 行内直接修改昵称输入响应
  onNicknameDirectInput(e) {
    const val = (e.detail.value || '').slice(0, 12)
    this.setData({
      nickname: val,
      tempNickname: val
    })
    if (app.userInfo && app.userInfo.userinfo) {
      app.userInfo.userinfo.username = val
    }
    if (this._nicknameTimer) clearTimeout(this._nicknameTimer)
    this._nicknameTimer = setTimeout(() => {
      const trimmed = (this.data.nickname || '').trim()
      if (trimmed && trimmed !== '微信用户' && trimmed !== '请设置昵称') {
        this.autoSaveProfile({ username: trimmed })
      }
    }, 600)
  },

  onNicknameBlur(e) {
    const val = ((e && e.detail && e.detail.value) || this.data.nickname || '').slice(0, 12).trim()
    if (this._nicknameTimer) clearTimeout(this._nicknameTimer)
    if (val && val !== '微信用户' && val !== '请设置昵称') {
      this.setData({ nickname: val, tempNickname: val })
      this.autoSaveProfile({ username: val })
      wx.showToast({ title: '已保存', icon: 'none', duration: 800 })
    }
  },

  // 每一项改完直接就保存 (自动同步云端，无需保存修改按钮)
  autoSaveProfile(patch) {
    if (!patch || typeof patch !== 'object') return Promise.resolve()
    const that = this

    // 同步更新本地存储防回弹凭据
    if (patch.schoolId) {
      try {
        if (typeof wx !== 'undefined' && wx.setStorageSync) {
          wx.setStorageSync('userHomeSchoolId', patch.schoolId)
          wx.setStorageSync('currentSchoolId', patch.schoolId)
        }
      } catch (_) {}
    }

    // 同步更新 app.userInfo
    if (!app.userInfo) app.userInfo = { userinfo: {} }
    if (!app.userInfo.userinfo) app.userInfo.userinfo = {}
    Object.keys(patch).forEach(k => {
      app.userInfo[k] = patch[k]
      app.userInfo.userinfo[k] = patch[k]
    })

    return userService.updateProfile(patch).then(result => {
      if (!result || !result.success) {
        throw new Error((result && (result.errMsg || result.errCode)) || '自动保存失败')
      }
      return result
    }).catch(err => {
      console.warn('自动保存资料提示:', err && err.message)
    })
  },

  onConfirmEditDetail() {
    const patch = {
      gender: this.data.gender || '保密',
      mbti: this.data.mbti || '',
      hometown: this.data.hometown || ''
    }
    this.autoSaveProfile(patch)
    this.closeEditDetailModal()
    wx.showToast({ title: '已保存', icon: 'success', duration: 1000 })
  },

  // 自定义昵称修改弹窗管理 (兼容保留)
  openNicknameModal() {
    this.setData({
      showNicknameModal: true,
      tempNickname: this.data.nickname || ''
    })
  },

  closeNicknameModal() {
    this.setData({ showNicknameModal: false })
  },

  onNicknameInput(e) {
    this.setData({
      tempNickname: (e.detail.value || '').slice(0, 12)
    })
  },

  saveCustomNickname() {
    const trimmed = (this.data.tempNickname || '').trim()
    if (!trimmed) {
      wx.showToast({ title: '昵称不能为空', icon: 'none' })
      return
    }
    this.setData({
      nickname: trimmed,
      showNicknameModal: false
    })
    if (app.userInfo && app.userInfo.userinfo) {
      app.userInfo.userinfo.username = trimmed
    }
    userService.updateProfile({ username: trimmed }).then(() => {
      wx.showToast({ title: '昵称已修改', icon: 'success' })
    }).catch(err => {
      console.error('修改昵称失败', err)
    })
  },



  onAvatarLoadError() {
    this.setData({ tx: '' })
  },

  ////////////////头像上传云端
  upload(filepath) {
    // console.log(filepath)
    userService.updateProfile({ userphoto: filepath }).then(res => {
      if (!res || !res.success) throw new Error('头像保存失败')
      wx.showToast({
        title: '添加成功',
        icon: 'success',
        duration: 2000
      })
    })
    app.userInfo.userinfo.userphoto = filepath
    console.log("hahhahahh", filepath)
  },


  //授权手机号
  getPhoneNumber(e) {
    var s = this;
    //此处获取手机号授权，通过云调用取回手机号
    //getPhoneNumber:fail user deny
    //getPhoneNumber:ok
    //
    if (e.detail.errMsg == "getPhoneNumber:fail user deny") {
      wx.showToast({
        title: '您取消了授权',
        icon: "none",
      })
    } else if (e.detail.errMsg == "getPhoneNumber:ok") {
      //这是授权了：
      wx.showLoading({
        title: '处理中...',
        mask: true
      })
      console.log(e.detail.cloudID)
      userService.fetchPhoneNumber({ id: e.detail.cloudID }).then((res) => {
        //console.log("取回：",res)
        if (res && res.success) {
          var phone = res.phone
          // console.log(">>>",phone,"<<<")

          userService.setCachedSelfContact(phone)
          this.setData({ phone: phone })

          wx.hideLoading({})
          wx.showToast({
            title: '绑定成功！',
            icon: "none",
            duration: 1000
          })
        } else {
          wx.hideLoading({})
          wx.showToast({
            title: '获取号码错误',
            icon: "none",
          })
        }
      })
    } else {
      wx.hideLoading({})
      wx.showToast({
        title: '授权手机错误',
        icon: "none",
      })
    }
  },

  onLoad(options) {
    // 立即自动填充已选学校（优先读取本地/内存上下文，页面秒开即填充）
    const storedSchoolId = typeof wx !== 'undefined' && wx.getStorageSync && (wx.getStorageSync('userHomeSchoolId') || wx.getStorageSync('currentSchoolId'))
    const initialSchoolId = storedSchoolId || (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || app.homeSchoolId || (app.getCurrentSchoolId && app.getCurrentSchoolId()) || app.currentSchoolId || 'tjarts'
    const initialSchoolName = (initialSchoolId === 'tjarts' ? '天津美术学院' : '') || (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.schoolName) || (app.currentSchool && app.currentSchool.name) || ''
    this.syncSelectedSchool(initialSchoolId, initialSchoolName)

    // 立即依据现有用户信息与本地偏好秒开填充隐私开关，杜绝闪烁或固定默认开启
    const initialShowPersonalInfo = resolveUserPrivacySetting(app.userInfo, 'showPersonalInfo', STORAGE_KEY_SHOW_PERSONAL_INFO, true)
    const initialShowIdOnProfile = resolveUserPrivacySetting(app.userInfo, 'showIdOnProfile', STORAGE_KEY_SHOW_ID, true)
    this.setData({
      showPersonalInfo: initialShowPersonalInfo,
      showIdOnProfile: initialShowIdOnProfile
    })
    try {
      if (themeService && typeof themeService.applyThemeToPage === 'function') {
        themeService.applyThemeToPage(this)
      }
    } catch (_) {}

    var nm = app.userInfo.userinfo.username
    var gender = options.gender
    var phone = options.phone
    var name = options.name
    // 确保 ss_xxid 有明确的值，避免 undefined
    var ss_xxid = options.ss_xxid ? options.ss_xxid : "nothing"

    console.log('lllll', gender)

    if (gender == 0) {
      wx.showToast({
        title: '填写性别',
        icon: 'none',
        duration: 1000
      })
    } else if (name == 0) {
      wx.showToast({
        title: '昵称',
        icon: 'none',
        duration: 1000
      })
    }


    this.setData({
      nm: nm,
      gender: gender,
      ss_xxid: ss_xxid
    })

    // 检查用户是否已完成注册，没有完成注册说明是新用户需要答题
    this.checkRegistrationStatus()
    this.loadSchools()

    configService.getClientConfig()
      .then((config) => {
        app.system1 = config
        this.setData({
          about: config.system.about
        })

      }).catch(err => console.error('获取注册页配置失败', err))

  },

  onShow() {
    const curTheme = getSafeTheme()
    const isDark = (themeService && typeof themeService.isDarkMode === 'function') ? themeService.isDarkMode() : false
    const themeStyle = (themeService && typeof themeService.getThemeCssVariables === 'function')
      ? themeService.getThemeCssVariables(curTheme)
      : '--color-primary: #384f8f;'
    const curShowPersonalInfo = resolveUserPrivacySetting(app.userInfo, 'showPersonalInfo', STORAGE_KEY_SHOW_PERSONAL_INFO, this.data.showPersonalInfo)
    const curShowIdOnProfile = resolveUserPrivacySetting(app.userInfo, 'showIdOnProfile', STORAGE_KEY_SHOW_ID, this.data.showIdOnProfile)
    this.setData({
      currentTheme: curTheme,
      theme: curTheme,
      isDark: isDark,
      themeStyle: themeStyle,
      showPersonalInfo: curShowPersonalInfo,
      showIdOnProfile: curShowIdOnProfile
    })
    try {
      if (themeService && typeof themeService.applyThemeToPage === 'function') {
        themeService.applyThemeToPage(this)
      } else if (themeService && typeof themeService.applyNavigationBarColor === 'function') {
        themeService.applyNavigationBarColor(curTheme)
      }
    } catch (e) {}

    // 优先检查是否有来自 school-selector 的最新选校结果
    let selectedUpdate = null
    try {
      const update = wx.getStorageSync('SELECTED_SCHOOL_UPDATE')
      if (update && update.schoolId && (Date.now() - (update.time || 0) < 120000)) {
        selectedUpdate = update
        wx.removeStorageSync('SELECTED_SCHOOL_UPDATE')
        this.setData({
          schoolId: update.schoolId,
          selectedSchoolName: update.schoolName
        })
        try {
          wx.setStorageSync('userHomeSchoolId', update.schoolId)
          wx.setStorageSync('currentSchoolId', update.schoolId)
        } catch (_) {}
        this.autoSaveProfile({
          schoolId: update.schoolId,
          schoolName: update.schoolName,
          homeSchoolId: update.schoolId
        })
      }
    } catch (_) {}

    // 同步刷新最新选定的院校（传入确定的 schoolId 和 schoolName）
    const targetSchoolId = (selectedUpdate && selectedUpdate.schoolId) || this.data.schoolId || app.homeSchoolId || app.currentSchoolId
    const targetSchoolName = (selectedUpdate && selectedUpdate.schoolName) || this.data.selectedSchoolName
    this.syncSelectedSchool(targetSchoolId, targetSchoolName)

    if (app.userInfo && app.userInfo._id) {
      this.checkRegistrationStatus()
    }
  },

  loadSchools() {
    const refresh = typeof app.refreshSchoolConfig === 'function'
      ? app.refreshSchoolConfig()
      : Promise.resolve()
    refresh.then(() => {
      const schools = schoolSelector.getActiveSchools(app) || []
      const patch = { schools }
      if (!this.data.schoolSearchKeyword) {
        patch.filteredSchools = schools
      }
      this.setData(patch)
      this.syncSelectedSchool(this.data.schoolId, this.data.selectedSchoolName)
    }).catch(error => {
      console.error('加载注册院校列表失败', error)
      const schools = schoolSelector.getActiveSchools(app) || []
      const patch = { schools }
      if (!this.data.schoolSearchKeyword) {
        patch.filteredSchools = schools
      }
      this.setData(patch)
    })
  },

  syncSelectedSchool(schoolId, fallbackName) {
    const targetId = schoolId || this.data.schoolId || app.homeSchoolId || app.currentSchoolId || (app.userInfo && (app.userInfo.schoolId || app.userInfo.homeSchoolId)) || 'tjarts'
    let schools = this.data.schools || []
    if (!schools.length && schoolSelector && typeof schoolSelector.getActiveSchools === 'function') {
      schools = schoolSelector.getActiveSchools(app) || []
    }
    const selected = schools.find(item => item.id === targetId)

    let schoolName = ''
    if (targetId === 'tjarts') {
      // 权威全称规范，杜绝“天美术”畸形字样
      schoolName = '天津美术学院'
    } else if (selected && selected.name) {
      schoolName = selected.name
    } else if (fallbackName && fallbackName !== '请选择院校') {
      schoolName = fallbackName
    } else if (app.currentSchool && (app.currentSchool.id === targetId || app.currentSchool.schoolId === targetId) && app.currentSchool.name) {
      schoolName = app.currentSchool.name
    } else if (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.schoolName && (app.userInfo.userinfo.schoolId === targetId || app.userInfo.schoolId === targetId)) {
      schoolName = app.userInfo.userinfo.schoolName
    } else if (this.data.selectedSchoolName && this.data.selectedSchoolName !== '请选择院校' && this.data.schoolId === targetId) {
      schoolName = this.data.selectedSchoolName
    } else {
      const catalog = (typeof app.getSchools === 'function' && app.getSchools()) || {}
      if (catalog[targetId] && catalog[targetId].name) {
        schoolName = catalog[targetId].name
      } else {
        schoolName = targetId === 'tjarts' ? '天津美术学院' : targetId
      }
    }
    if (targetId === 'tjarts' || schoolName === '天美' || schoolName === '天美术' || (schoolName && schoolName.includes('天美'))) {
      schoolName = '天津美术学院'
    }

    this.setData({
      schoolId: targetId,
      schoolIndex: selected ? schools.indexOf(selected) : -1,
      selectedSchoolName: schoolName
    })
  },

  onSchoolChange(event) {
    const school = (this.data.schools || [])[Number(event.detail.value)]
    if (!school) return
    this.setData({
      schoolId: school.id,
      schoolIndex: Number(event.detail.value),
      selectedSchoolName: school.name
    })
  },

  // 点击学校选择：已提交保存后不允许再次修改，提示已绑定
  openSchoolOptions() {
    if (this.data.isSchoolLocked) {
      wx.showToast({
        title: '已绑定',
        icon: 'none'
      })
      return
    }
    wx.navigateTo({
      url: '/pages/school-selector/school-selector?from=set'
    })
  },



  closeSelectionPanel() {
    this.setData({ selectionPanel: '', selectionTitle: '', selectionOptions: [] })
  },

  noop() {},

  selectOption(event) {
    const index = Number(event.currentTarget.dataset.index)
    const panel = this.data.selectionPanel
    if (!Number.isInteger(index) || index < 0 || index >= this.data.selectionOptions.length) return
    if (panel === 'school') this.onSchoolChange({ detail: { value: index } })
    if (panel === 'department') this.onDepartmentChange({ detail: { value: index } })
    if (panel === 'grade') this.onGradeChange({ detail: { value: index } })
    this.closeSelectionPanel()
  },

  // 加载并同步用户个人资料
  checkRegistrationStatus() {
    userService.ensureUser().then(user => {
      if (!user || !user._id) throw new Error('USER_NOT_FOUND')

      // 防回弹安全屏障：优先认准用户主动选定的学校
      const storedSchoolId = typeof wx !== 'undefined' && wx.getStorageSync && (wx.getStorageSync('userHomeSchoolId') || wx.getStorageSync('currentSchoolId'))
      const preferredSchoolId = this.data.schoolId || storedSchoolId || app.homeSchoolId
      if (preferredSchoolId && user.isCampusVerified !== true && user.schoolId !== preferredSchoolId) {
        user.schoolId = preferredSchoolId
        user.homeSchoolId = preferredSchoolId
        if (user.userinfo) {
          user.userinfo.schoolId = preferredSchoolId
          user.userinfo.homeSchoolId = preferredSchoolId
          if (preferredSchoolId === 'tjarts') {
            user.userinfo.schoolName = '天津美术学院'
          }
        }
        // 自动将本地确定的最新选择同步写入云端数据库，彻底纠正云端残留的旧学校 (如 hqu)
        this.autoSaveProfile({
          schoolId: preferredSchoolId,
          schoolName: preferredSchoolId === 'tjarts' ? '天津美术学院' : '',
          homeSchoolId: preferredSchoolId
        }).catch(() => {})
      }

      app.applyCurrentUser(user)
      return Promise.all([Promise.resolve(user), userService.getSelfContact()])
    })
      .then(([userData, phone]) => {
        const hasCompletedRegistration = !!(userData.registrationCompleted === true || userData.schoolId || userData.homeSchoolId)
        const isFirstRegistration = !hasCompletedRegistration
        const storedSchoolId = typeof wx !== 'undefined' && wx.getStorageSync && (wx.getStorageSync('userHomeSchoolId') || wx.getStorageSync('currentSchoolId'))
        const preferredSchoolId = this.data.schoolId || storedSchoolId || app.homeSchoolId
        const resolvedSchoolId = (userData.isCampusVerified !== true && preferredSchoolId)
          ? preferredSchoolId
          : (userData.schoolId || userData.homeSchoolId || app.homeSchoolId || app.currentSchoolId || 'tjarts')
        const resolvedSchoolName = resolvedSchoolId === 'tjarts'
          ? '天津美术学院'
          : (this.data.selectedSchoolName && this.data.selectedSchoolName !== '请选择院校' ? this.data.selectedSchoolName : '')

        const userInfo = userData.userinfo || {}
        const rawMajor = (userInfo && userInfo.zhuanye) || userData.zhuanye || []
        let department = ''
        let grade = ''
        if (Array.isArray(rawMajor) && rawMajor.length > 0) {
          department = rawMajor[0] || ''
          grade = rawMajor[1] || ''
        } else if (typeof rawMajor === 'string' && rawMajor) {
          const parts = rawMajor.split(/\s+/)
          department = parts[0] || ''
          grade = parts[1] || ''
        }

        const deptIndex = DEPARTMENT_OPTIONS.indexOf(department)
        const grdIndex = GRADE_OPTIONS.indexOf(grade)
        const multiIndex = [
          deptIndex > 0 ? deptIndex : 0,
          grdIndex > 0 ? grdIndex : 0
        ]

        const isCampusVerified = userData.isCampusVerified === true
        const isSchoolLocked = Boolean(userData.registrationCompleted === true || (!isFirstRegistration && (userData.homeSchoolId || userData.schoolId)))
        const campusAuthStatus = userData.campusAuthStatus || (isCampusVerified ? 'verified' : 'unverified')
        const campusAuthStatusText = {
          verified: '已认证',
          approved: '已认证',
          pending: '审核中',
          rejected: '未通过',
          unverified: '未认证'
        }[campusAuthStatus] || (isFirstRegistration ? '未认证' : '已认证')

        const userGender = userInfo.gender || userData.gender || '保密'
        const userMbti = (userInfo && userInfo.mbti) || userData.mbti || ''
        const userHometown = (userInfo && userInfo.hometown) || userData.hometown || ''
        let mbtiIdx = -1
        if (userMbti) {
          const upper = userMbti.toUpperCase()
          mbtiIdx = MBTI_CODES.indexOf(upper)
        }
        const summary = getProfileCardSummary(userGender, userMbti, userHometown)

        const showPersonalInfo = resolveUserPrivacySetting(userData, 'showPersonalInfo', STORAGE_KEY_SHOW_PERSONAL_INFO, true)
        const showIdOnProfile = resolveUserPrivacySetting(userData, 'showIdOnProfile', STORAGE_KEY_SHOW_ID, true)
        try {
          if (typeof wx !== 'undefined' && wx.setStorageSync) {
            wx.setStorageSync(STORAGE_KEY_SHOW_PERSONAL_INFO, showPersonalInfo)
            wx.setStorageSync(STORAGE_KEY_SHOW_ID, showIdOnProfile)
          }
        } catch (_) {}

        this.setData({
          phone: phone || '',
          userId: userData.userId || '',
          showPersonalInfo: showPersonalInfo,
          showIdOnProfile: showIdOnProfile,
          tx: userInfo.userphoto || userData.userphoto || '',
          nickname: userInfo.username || userData.username || '',
          gender: userGender,
          mbti: userMbti,
          mbtiBadgeStyle: getMbtiBadgeStyle(userMbti),
          selectedMbtiIndex: mbtiIdx,
          hometown: userHometown,
          regionValue: userHometown ? userHometown.split(' ') : [],
          profileCardSummary: summary,
          schoolId: resolvedSchoolId,
          multiIndex: multiIndex,
          isFirstRegistration: isFirstRegistration,
          isSchoolLocked: isSchoolLocked,
          isCampusVerified: isCampusVerified,
          campusAuthStatus: campusAuthStatus,
          campusAuthStatusText: campusAuthStatusText
        })

        this.syncSelectedSchool(resolvedSchoolId, resolvedSchoolName)
      }).catch(err => {
        console.error('获取用户信息失败', err)
        const defaultSchoolId = app.homeSchoolId || app.currentSchoolId || 'tjarts'
        const existingGender = this.data.gender || (app.userInfo && (app.userInfo.gender || (app.userInfo.userinfo && app.userInfo.userinfo.gender))) || '保密'
        this.setData({
          isFirstRegistration: false,
          schoolId: defaultSchoolId,
          gender: existingGender
        })
        this.syncSelectedSchool(defaultSchoolId)
      })
  },

  validateFirstRegistrationQuiz() {
    return true
  },

  getSelectedMajor() {
    const { multiArray, multiIndex } = this.data
    if (!Array.isArray(multiArray) || !Array.isArray(multiIndex)) return []
    const primary = (multiArray[0] || [])[multiIndex[0]] || ''
    const secondary = (multiArray[1] || [])[multiIndex[1]] || ''
    const result = []
    if (primary && primary !== '请选择学院') result.push(primary)
    if (secondary && secondary !== '请选择年级') result.push(secondary)
    return result
  },

  onTogglePersonalInfo(e) {
    const val = Boolean(e && e.detail && e.detail.value)
    this.setData({ showPersonalInfo: val })
    try {
      if (typeof wx !== 'undefined' && wx.setStorageSync) {
        wx.setStorageSync(STORAGE_KEY_SHOW_PERSONAL_INFO, val)
      }
    } catch (_) {}
    if (app.userInfo) {
      app.userInfo.showPersonalInfo = val
      if (!app.userInfo.userinfo) app.userInfo.userinfo = {}
      app.userInfo.userinfo.showPersonalInfo = val
    }
    if (typeof this.autoSaveProfile === 'function') {
      this.autoSaveProfile({ showPersonalInfo: val }).catch(() => {})
    } else {
      userService.updateProfile({ showPersonalInfo: val }).catch(() => {})
    }
  },

  onToggleShowId(e) {
    const val = Boolean(e && e.detail && e.detail.value)
    this.setData({ showIdOnProfile: val })
    try {
      if (typeof wx !== 'undefined' && wx.setStorageSync) {
        wx.setStorageSync(STORAGE_KEY_SHOW_ID, val)
      }
    } catch (_) {}
    if (app.userInfo) {
      app.userInfo.showIdOnProfile = val
      if (!app.userInfo.userinfo) app.userInfo.userinfo = {}
      app.userInfo.userinfo.showIdOnProfile = val
    }
    if (typeof this.autoSaveProfile === 'function') {
      this.autoSaveProfile({ showIdOnProfile: val }).catch(() => {})
    } else {
      userService.updateProfile({ showIdOnProfile: val }).catch(() => {})
    }
  },

  openEditDetailModal() {
    const curGender = this.data.gender || (app.userInfo && (app.userInfo.gender || (app.userInfo.userinfo && app.userInfo.userinfo.gender))) || '保密'
    const curMbti = this.data.mbti || (app.userInfo && (app.userInfo.mbti || (app.userInfo.userinfo && app.userInfo.userinfo.mbti))) || ''
    const curHometown = this.data.hometown || (app.userInfo && (app.userInfo.hometown || (app.userInfo.userinfo && app.userInfo.userinfo.hometown))) || ''

    let mbtiIdx = -1
    if (curMbti) {
      const upper = curMbti.trim().toUpperCase()
      mbtiIdx = MBTI_CODES.indexOf(upper)
    }

    let regVal = []
    if (curHometown) {
      regVal = curHometown.split(' ').filter(Boolean)
      if (regVal.length === 2) {
        if (['北京市', '上海市', '天津市', '重庆市'].includes(regVal[0])) {
          regVal = [regVal[0], regVal[0], regVal[1]]
        }
      }
    }

    this.setData({
      gender: curGender,
      mbti: curMbti,
      mbtiBadgeStyle: getMbtiBadgeStyle(curMbti),
      selectedMbtiIndex: mbtiIdx,
      hometown: curHometown,
      regionValue: regVal,
      profileCardSummary: getProfileCardSummary(curGender, curMbti, curHometown),
      showEditDetailModal: true
    })
  },

  closeEditDetailModal() {
    this.setData({ showEditDetailModal: false })
  },

  openThemeModal() {
    this.setData({
      showThemeModal: true,
      currentTheme: getSafeTheme()
    })
  },

  closeThemeModal() {
    this.setData({ showThemeModal: false })
  },

  selectTheme(e) {
    const id = e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.id : null
    if (!id) return
    const newTheme = (themeService && typeof themeService.setTheme === 'function')
      ? themeService.setTheme(id)
      : { id, name: id, primary: '#384f8f' }
    const newStyle = (themeService && typeof themeService.getThemeCssVariables === 'function')
      ? themeService.getThemeCssVariables(newTheme)
      : '--color-primary: #384f8f;'
    this.setData({
      currentTheme: newTheme,
      themeStyle: newStyle,
      showThemeModal: false
    })
    try {
      if (themeService && typeof themeService.applyNavigationBarColor === 'function') {
        themeService.applyNavigationBarColor(newTheme)
      }
    } catch (err) {}
    wx.showToast({
      title: `已切换为${newTheme.name || '新主题'}`,
      icon: 'success',
      duration: 1500
    })
  },

  onCampusAuthTap() {
    wx.navigateTo({
      url: '/pages/my/campus-auth/campus-auth'
    })
  },

  // 提交保存修改 (多多逻辑：各栏目资料顺畅更新，非阻塞式保存)
  tijiao(e) {
    const that = this
    let gender = that.data.gender
    if (!gender || gender === '性别' || gender === '请选择性别') {
      gender = '保密'
    }

    let nickname = (that.data.nickname || '').trim()
    if (!nickname || nickname === '微信用户' || nickname === '请点击选择昵称') {
      nickname = (app.userInfo && app.userInfo.userinfo && app.userInfo.userinfo.username) || ''
    }
    if (!nickname || nickname === '微信用户' || nickname === '请点击选择昵称') {
      wx.showToast({
        title: '请填写有效昵称',
        icon: 'none',
        duration: 2000
      })
      return false
    }

    // 确定学校：优先使用当前选中的学校或用户所属学校
    let schoolId = that.data.schoolId || (app.userInfo && (app.userInfo.schoolId || app.userInfo.homeSchoolId)) || app.homeSchoolId || app.currentSchoolId || 'tjarts'
    let schoolName = (that.data.selectedSchoolName && that.data.selectedSchoolName !== '请选择院校')
      ? that.data.selectedSchoolName
      : (schoolId === 'tjarts' ? '天津美术学院' : '')
    if (schoolId === 'tjarts' || schoolName === '天美' || schoolName === '天美术') {
      schoolName = '天津美术学院'
    }

    // 专业/学院/年级处理 (作为选填信息：选了则保存，未选不阻止保存)
    const zhuanye = this.getSelectedMajor()

    wx.showLoading({
      title: '正在保存',
      mask: true
    })

    const profile = {
      username: nickname,
      gender: gender,
      mbti: that.data.mbti || '',
      hometown: that.data.hometown || '',
      schoolId: schoolId,
      schoolName: schoolName,
      homeSchoolId: schoolId,
      showPersonalInfo: that.data.showPersonalInfo !== false,
      showIdOnProfile: that.data.showIdOnProfile !== false
    }
    if (that.data.tx) {
      profile.userphoto = that.data.tx
    }
    if (zhuanye.length > 0) {
      profile.zhuanye = zhuanye
    }

    const requestData = {
      action: 'updateProfile',
      profile,
      schoolId: schoolId,
      registrationCompleted: true
    }
    const pendingRef = typeof referralService !== 'undefined' && referralService.pending && referralService.pending()
    if (pendingRef && pendingRef.inviterUserId && pendingRef.sourcePostId) {
      requestData.inviterUserId = pendingRef.inviterUserId
      requestData.sourcePostId = pendingRef.sourcePostId
    }

    const updateProfile = () => userService.runUserAction('updateProfile', requestData).then(result => {
      if (!result || !result.success) {
        const error = new Error((result && (result.errMsg || result.errCode)) || '资料保存失败')
        error.result = result
        throw error
      }
      return result
    })

    updateProfile().catch(err => {
      const code = err && err.result && err.result.errCode
      if (code !== 'USER_NOT_FOUND') throw err
      return userService.ensureUser().then(user => {
        if (!user || !user._id) throw err
        app.applyCurrentUser(user)
        return updateProfile()
      })
    }).then(() => {
      wx.hideLoading()
      userService.setCachedSelfContact(that.data.phone)
      if (!app.userInfo) app.userInfo = { userinfo: {} }
      if (!app.userInfo.userinfo) app.userInfo.userinfo = {}
      app.userInfo.userinfo.username = nickname
      app.userInfo.userinfo.gender = gender
      app.userInfo.userinfo.mbti = that.data.mbti || ''
      app.userInfo.userinfo.hometown = that.data.hometown || ''
      app.userInfo.mbti = that.data.mbti || ''
      app.userInfo.hometown = that.data.hometown || ''
      if (that.data.tx) app.userInfo.userinfo.userphoto = that.data.tx
      if (schoolId) {
        app.homeSchoolId = schoolId
        app.mainSchoolId = schoolId
        app.currentSchoolId = schoolId
        app.userInfo.schoolId = schoolId
        app.userInfo.homeSchoolId = schoolId
        app.userInfo.userinfo.schoolId = schoolId
        app.userInfo.userinfo.homeSchoolId = schoolId
        if (schoolName) {
          app.userInfo.userinfo.schoolName = schoolName
        }
        if (app.updateCurrentSchool && typeof app.updateCurrentSchool === 'function') {
          app.updateCurrentSchool(schoolId)
        }
        try {
          if (typeof wx !== 'undefined' && wx.setStorageSync) {
            wx.setStorageSync('userHomeSchoolId', schoolId)
            wx.setStorageSync('currentSchoolId', schoolId)
          }
        } catch (_) {}
      }
      if (zhuanye.length > 0) {
        app.zhuanye = zhuanye
        app.userInfo.userinfo.zhuanye = zhuanye
      }
      app.userInfo.showPersonalInfo = that.data.showPersonalInfo !== false
      if (!app.userInfo.userinfo) app.userInfo.userinfo = {}
      app.userInfo.userinfo.showPersonalInfo = that.data.showPersonalInfo !== false
      app.userInfo.showIdOnProfile = that.data.showIdOnProfile !== false
      app.userInfo.userinfo.showIdOnProfile = that.data.showIdOnProfile !== false
      try {
        if (typeof wx !== 'undefined' && wx.setStorageSync) {
          wx.setStorageSync(STORAGE_KEY_SHOW_PERSONAL_INFO, that.data.showPersonalInfo !== false)
          wx.setStorageSync(STORAGE_KEY_SHOW_ID, that.data.showIdOnProfile !== false)
        }
      } catch (_) {}
      that.setData({
        isFirstRegistration: false,
        isSchoolLocked: true,
        schoolId: schoolId
      })
      app.userInfo.registrationCompleted = true
      if (!app.userInfo.userinfo) app.userInfo.userinfo = {}
      app.userInfo.userinfo.login = true
      if (app && typeof app.applyCurrentUser === 'function') {
        app.applyCurrentUser(app.userInfo)
      } else {
        try {
          if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
            wx.setStorageSync('cached_user_profile', app.userInfo)
          }
        } catch (_) {}
      }
      if (typeof referralService !== 'undefined' && referralService.clear) {
        try { referralService.clear() } catch (_) {}
      }

      wx.showToast({
        title: '保存成功',
        icon: 'success',
        duration: 1500
      })

      setTimeout(() => {
        const pages = (typeof getCurrentPages === 'function' && getCurrentPages()) || []
        if (pages.length > 1) {
          if (typeof wx !== 'undefined' && typeof wx.navigateBack === 'function') {
            wx.navigateBack({ delta: 1 })
          }
          return
        }
        var target = app.consumePendingPostTarget && app.consumePendingPostTarget()
        if (target) {
          if (!target.schoolId && target.postType !== 'zhoubian') { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
          wx.navigateTo({ url: utils.getPostTargetUrl(target) })
        } else if (app.fenxiang == "ture" || app.fenxiang == "true") {
          app.fenxiang = "false"
          if (!app.fxSchoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
          wx.navigateTo({ url: utils.getPostTargetUrl({ postId: app.fxssid, postType: 'ss', source: 'login', schoolId: app.fxSchoolId }) })
        } else if (app.zhoubianfenxiang == "true" || app.zhoubianfenxiang == "ture") {
          app.zhoubianfenxiang = "false"
          wx.navigateTo({ url: utils.getPostTargetUrl({ postId: app.fxssid, postType: 'zhoubian', source: 'login' }) })
        } else if (typeof wx !== 'undefined' && typeof wx.switchTab === 'function') {
          wx.switchTab({ url: '/pages/index/index' })
        }
      }, 1000)
    }).catch(err => {
      wx.hideLoading()
      console.error('保存修改失败', err)
      const code = err && err.result && err.result.errCode
      const message = {
        USER_NOT_FOUND: '用户状态异常，请重新登录',
        INVALID_SCHOOL: '请选择有效院校',
        INVALID_ARGUMENT: '资料不完整，请检查后重试'
      }[code] || (err && err.message) || '保存失败，请稍后重试'
      wx.showToast({
        title: message,
        icon: 'none',
        duration: 2000
      })
    })
  },



  //选择性别 (统一接入全局深浅色 ActionSheet)
  genderchoose1() {
    const genderGroups = [
      { text: '女生♀', value: '女生♀' },
      { text: '男生♂', value: '男生♂' },
      { text: '女生⚢', value: '女生⚢' },
      { text: '男生⚣', value: '男生⚣' }
    ];
    this.setData({
      groups: genderGroups
    });
    if (typeof wx !== 'undefined' && typeof wx.showActionSheet === 'function') {
      wx.showActionSheet({
        itemList: genderGroups.map(g => g.text),
        success: (res) => {
          const selected = genderGroups[res.tapIndex];
          if (selected) {
            this.btnClick({ detail: selected });
          }
        },
        fail: () => {
          this.setData({ showDialog: false });
        }
      });
    }
  },

  // ActionSheet Item Click
  btnClick(e) {
    const { value } = e.detail;
    if (value) {
      const summary = getProfileCardSummary(value, this.data.mbti, this.data.hometown)
      this.setData({
        gender: value,
        profileCardSummary: summary,
        showDialog: false
      });
      this.autoSaveProfile({ gender: value })
      wx.showToast({ title: '已保存', icon: 'none', duration: 800 })
    } else {
      this.closeDialog();
    }
  },

  // MBTI 选择变更 (参考朵朵 16 型人格，纯英文无中文)
  onMbtiChange(e) {
    const idx = Number(e.detail.value)
    if (idx >= 0 && idx < MBTI_CODES.length) {
      const code = MBTI_CODES[idx]
      const summary = getProfileCardSummary(this.data.gender, code, this.data.hometown)
      this.setData({
        mbti: code,
        selectedMbtiIndex: idx,
        mbtiBadgeStyle: getMbtiBadgeStyle(code),
        profileCardSummary: summary
      })
      this.autoSaveProfile({ mbti: code })
      wx.showToast({ title: '已保存', icon: 'none', duration: 800 })
    }
  },

  // 家乡地区选择变更 (参考朵朵，支持微信原生省市联动)
  onRegionChange(e) {
    const val = e.detail.value || []
    const hometown = formatHometown(val)
    const summary = getProfileCardSummary(this.data.gender, this.data.mbti, hometown)
    this.setData({
      regionValue: val,
      hometown: hometown,
      profileCardSummary: summary
    })
    this.autoSaveProfile({ hometown: hometown })
    wx.showToast({ title: '已保存', icon: 'none', duration: 800 })
  },






})
