var app = getApp()
var utils = require('../../../utils/util.js')
// let rewardedVideoAd = null
// var caozuo=0
const defaultAvatarUrl = 'https://mmbiz.qpic.cn/mmbiz/icTdbqWNOwNRna42FI242Lcia07jQodd2FJGIYQfG0LAJGFxM4FbnQP6yfMxBgJ0F3YRqJCJ1aPAK2dQagdusBZg/0'
const schoolSelector = require('../../../services/school-selector-service')
const userService = require('../../../services/user-service')
const referralService = require('../../../services/referral-service')
const configService = require('../../../services/config-service')
const DEPARTMENT_OPTIONS = ['请选择学院', '造型艺术学院', '设计艺术学院', '中国画学院', '实验艺术学院', '人工智能学院', '影视与传媒学院', '环境建筑艺术学院', '国际艺术教育学院', '艺术与人文学院', '造型基础教育学院', '美术教育学院', '其他']
const GRADE_OPTIONS = ['请选择年级', '2026级', '2025级', '2024级', '2023级', '2022级', '2021级', '2020级', '2019级', '2018级', '2017级', '2016级', '2015级', '古董']
const DEPARTMENT_GRADE_MAP = DEPARTMENT_OPTIONS.map(() => GRADE_OPTIONS)
const QUIZ_QUESTION_BANK = [
  {
    id: 'q1',
    title: '天美有几个校区？',
    options: [
      { value: 'A', label: '1' },
      { value: 'B', label: '2' },
      { value: 'C', label: '3' },
      { value: 'D', label: '4' }
    ],
    answer: 'B'
  },
  {
    id: 'q2',
    title: '现任院长是谁？',
    options: [
      { value: 'A', label: '范迪安' },
      { value: 'B', label: '贾广健' },
      { value: 'C', label: '邓国源' },
      { value: 'D', label: '邱志杰' }
    ],
    answer: 'D'
  },
  {
    id: 'q3',
    title: '宿舍到学校上课的距离？',
    options: [
      { value: 'A', label: '较远 需公交车' },
      { value: 'B', label: '一般 共享单车' },
      { value: 'C', label: '很近 步行即可' },
      { value: 'D', label: '很远 乘坐地铁' }
    ],
    answer: 'C'
  },
  {
    id: 'q4',
    title: '对天美描述正确的是？',
    options: [
      { value: 'A', label: '职业类学校' },
      { value: 'B', label: '八大美院之一' },
      { value: 'C', label: '艺术类大专' },
      { value: 'D', label: '十大艺校之一' }
    ],
    answer: 'B'
  },
  {
    id: 'q5',
    title: '南院附近没有哪一个？',
    options: [
      { value: 'A', label: '天津之眼' },
      { value: 'B', label: '艺术街区' },
      { value: 'C', label: '798艺术区' },
      { value: 'D', label: '麦当劳' }
    ],
    answer: 'C'
  },
  {
    id: 'q6',
    title: '北院附近没有哪一个？',
    options: [
      { value: 'A', label: '购物商场' },
      { value: 'B', label: '肯德基' },
      { value: 'C', label: '天津美术馆' },
      { value: 'D', label: '地铁站' }
    ],
    answer: 'C'
  },
  {
    id: 'q7',
    title: '哪个不是天美的学院？',
    options: [
      { value: 'A', label: '人工智能' },
      { value: 'B', label: '实验艺术' },
      { value: 'C', label: '环境艺术' },
      { value: 'D', label: '数据传播' }
    ],
    answer: 'D'
  },
  {
    id: 'q8',
    title: '天美有哪个体育设施？',
    options: [
      { value: 'A', label: '健身房' },
      { value: 'B', label: '壁球场' },
      { value: 'C', label: '游泳馆' },
      { value: 'D', label: '网球场' }
    ],
    answer: 'D'
  },
  {
    id: 'q9',
    title: '天美的全称是？',
    options: [
      { value: 'A', label: '天津美术学院' },
      { value: 'B', label: '天津美术职校' },
      { value: 'C', label: '天津艺术大学' },
      { value: 'D', label: '天津美术学校' }
    ],
    answer: 'A'
  },
  {
    id: 'q10',
    title: '天美校区的描述正确的是？',
    options: [
      { value: 'A', label: '很大、很广阔' },
      { value: 'B', label: '很新、很科技、很艺术' },
      { value: 'C', label: '很小、很旧' },
      { value: 'D', label: '很先锋、很实验' }
    ],
    answer: 'C'
  },
  {
    id: 'q11',
    title: '天美的学费',
    options: [
      { value: 'A', label: '3000-5000' },
      { value: 'B', label: '8500' },
      { value: 'C', label: '10000以上' },
      { value: 'D', label: '免费' }
    ],
    answer: 'C'
  },
  {
    id: 'q12',
    title: '天纬路是哪个校区？',
    options: [
      { value: 'A', label: '南院' },
      { value: 'B', label: '北院' },
      { value: 'C', label: '西院' },
      { value: 'D', label: '东院' }
    ],
    answer: 'A'
  },
  {
    id: 'q13',
    title: '志成道是哪个校区？',
    options: [
      { value: 'A', label: '南院' },
      { value: 'B', label: '北院' },
      { value: 'C', label: '西院' },
      { value: 'D', label: '东院' }
    ],
    answer: 'B'
  }
]

var data = {}
Page({

  data: {
    avatarUrl: defaultAvatarUrl,
    tx: "",
    nm: "",
    gender: "性别",
    phone: "",
    nickname: "",
    ss_xxid: "",
    about: {},
    istrue: false,
    showDialog: false,
    groups: [],
    isFirstRegistration: false,
    schools: [],
    schoolId: '',
    schoolIndex: -1,
    selectedSchoolName: '请选择院校',
    quizQuestions: [],
    quizAnswers: {},
    multiArray: [DEPARTMENT_OPTIONS.slice(), GRADE_OPTIONS.slice()],
    multiIndex: [0, 0],
    gradeOptionsByDepartment: DEPARTMENT_GRADE_MAP,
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

  // 自定义昵称修改弹窗管理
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
    wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'updateProfile',
        profile: { username: trimmed }
      }
    }).then(() => {
      wx.showToast({ title: '昵称已修改', icon: 'success' })
    }).catch(err => {
      console.error('修改昵称失败', err)
    })
  },

  // 兼容原有 chooseAvatar
  onChooseAvatar(e) {
    const { avatarUrl } = e.detail
    this.setData({
      avatarUrl
    })

    var that = this;
    wx.cloud.uploadFile({
      cloudPath: "userphoto/" + (new Date()).valueOf() + '.png',
      filePath: this.data.avatarUrl,
      success: res => {
        that.setData({
          tx: res.fileID
        })
        that.upload(res.fileID);
      }
    })
  },

  onAvatarLoadError() {
    this.setData({ tx: '' })
  },

  ////////////////头像上传云端
  upload(filepath) {
    // console.log(filepath)
    wx.cloud.callFunction({ name: 'login', data: {
      action: 'updateProfile', profile: { userphoto: filepath }
    }}).then(res => {
      if (!res.result || !res.result.success) throw new Error('头像保存失败')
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
      wx.cloud.callFunction({
        name: 'getphone',
        data: {
          id: e.detail.cloudID
        }
      }).then((res) => {
        //console.log("取回：",res)
        if (res.result && res.result.success) {
          var phone = res.result.phone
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
    if (app.userInfo && app.userInfo._id) {
      this.checkRegistrationStatus()
    }
  },

  loadSchools() {
    const refresh = typeof app.refreshSchoolConfig === 'function'
      ? app.refreshSchoolConfig()
      : Promise.resolve()
    refresh.then(() => {
      this.setData({ schools: schoolSelector.getActiveSchools(app) })
      this.syncSelectedSchool(this.data.schoolId)
    }).catch(error => {
      console.error('加载注册院校列表失败', error)
      this.setData({ schools: schoolSelector.getActiveSchools(app) })
    })
  },

  syncSelectedSchool(schoolId) {
    const targetId = schoolId || this.data.schoolId || (app.userInfo && (app.userInfo.schoolId || app.userInfo.homeSchoolId)) || app.homeSchoolId || app.currentSchoolId || 'tjarts'
    const schools = this.data.schools || []
    const selected = schools.find(item => item.id === targetId)
    let schoolName = ''
    if (selected && selected.name) {
      schoolName = selected.name
    } else if (targetId === 'tjarts') {
      schoolName = '天津美术学院'
    } else if (this.data.selectedSchoolName && this.data.selectedSchoolName !== '请选择院校') {
      schoolName = this.data.selectedSchoolName
    } else {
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
    }, () => this.syncFirstRegistrationQuiz())
  },

  openSchoolOptions() {
    if (!this.data.isFirstRegistration && this.data.schoolId) {
      wx.showModal({
        title: '常驻院校已绑定',
        content: `您当前常驻院校为【${this.data.selectedSchoolName || '天津美术学院'}】。\n\n根据校园社区安全规范，常驻院校一旦绑定不可自行更改。如需变更请联系平台管理员或客服。`,
        showCancel: false,
        confirmText: '我知道了'
      })
      return
    }
    const schools = this.data.schools || []
    if (!schools.length) {
      wx.showToast({ title: '学校列表加载中，请稍后重试', icon: 'none' })
      this.loadSchools()
      return
    }
    this.setData({ selectionPanel: 'school', selectionTitle: '请选择院校', selectionOptions: schools.map(item => item.name) })
  },

  openDepartmentOptions() {
    this.setData({ selectionPanel: 'department', selectionTitle: '请选择学院', selectionOptions: this.data.multiArray[0] })
  },

  openGradeOptions() {
    this.setData({ selectionPanel: 'grade', selectionTitle: '请选择年级', selectionOptions: this.data.multiArray[1] })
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
      app.applyCurrentUser(user)
      return Promise.all([Promise.resolve(user), userService.getSelfContact()])
    })
      .then(([userData, phone]) => {
        const hasCompletedRegistration = !!(userData.registrationCompleted === true || userData.schoolId || userData.homeSchoolId)
        const isFirstRegistration = !hasCompletedRegistration
        const resolvedSchoolId = userData.schoolId || userData.homeSchoolId || app.homeSchoolId || app.currentSchoolId || 'tjarts'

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

        this.setData({
          phone: phone || '',
          userId: userData.userId || '',
          showPersonalInfo: userData.showPersonalInfo !== false,
          showIdOnProfile: userData.showIdOnProfile !== false,
          tx: userInfo.userphoto || userData.userphoto || '',
          nickname: userInfo.username || userData.username || '',
          gender: userInfo.gender || userData.gender || '保密',
          schoolId: resolvedSchoolId,
          multiIndex: multiIndex,
          isFirstRegistration: isFirstRegistration
        })

        this.syncSelectedSchool(resolvedSchoolId)
        this.syncFirstRegistrationQuiz(isFirstRegistration, resolvedSchoolId)
      }).catch(err => {
        console.error('获取用户信息失败', err)
        const defaultSchoolId = app.homeSchoolId || app.currentSchoolId || 'tjarts'
        this.setData({
          isFirstRegistration: false,
          schoolId: defaultSchoolId,
          gender: '保密'
        })
        this.syncSelectedSchool(defaultSchoolId)
        this.syncFirstRegistrationQuiz(false, defaultSchoolId)
      })
  },

  syncFirstRegistrationQuiz(isFirstRegistration = this.data.isFirstRegistration, schoolId = this.data.schoolId) {
    if (!isFirstRegistration || schoolId !== 'tjarts') {
      this.setData({ quizQuestions: [], quizAnswers: {} })
      return
    }
    this.setupFirstRegistrationQuiz()
  },

  setupFirstRegistrationQuiz() {
    const quizQuestions = this.getRandomQuizQuestions(3)
    this.setData({
      quizQuestions,
      quizAnswers: {}
    })
  },

  getRandomQuizQuestions(count) {
    const size = count || 3
    const pool = QUIZ_QUESTION_BANK.slice()
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      const temp = pool[i]
      pool[i] = pool[j]
      pool[j] = temp
    }
    return pool.slice(0, size)
  },

  onSelectQuizOption(e) {
    const { questionId } = e.currentTarget.dataset
    const value = e.detail.value
    if (!questionId) {
      return
    }
    this.setData({
      [`quizAnswers.${questionId}`]: value
    })
  },

  validateFirstRegistrationQuiz() {
    if (!this.data.isFirstRegistration || this.data.schoolId !== 'tjarts') {
      return true
    }
    const quizQuestions = this.data.quizQuestions || []
    const quizAnswers = this.data.quizAnswers || {}
    if (quizQuestions.length !== 3) {
      wx.showToast({ icon: 'none', title: '验证题目加载中，请稍后', duration: 1500 })
      return false
    }
    const allAnswered = quizQuestions.every(item => quizAnswers[item.id])
    if (!allAnswered) {
      wx.showToast({
        icon: 'none',
        title: '请先完成全部题目',
        duration: 2000
      })
      return false
    }
    const hasWrong = quizQuestions.some(item => quizAnswers[item.id] !== item.answer)
    if (hasWrong) {
      wx.showToast({
        icon: 'none',
        title: '回答错误，已返回上一页',
        duration: 1500
      })
      setTimeout(() => {
        wx.navigateBack({
          delta: 1
        })
      }, 800)
      return false
    }
    return true
  },

  getSelectedMajor() {
    const { multiArray, multiIndex } = this.data
    const primary = (multiArray[0] || [])[multiIndex[0]] || ''
    const secondary = (multiArray[1] || [])[multiIndex[1]] || ''
    const result = []
    if (primary && primary !== '请选择学院') result.push(primary)
    if (secondary && secondary !== '请选择年级') result.push(secondary)
    return result
  },


  getNickname(e) {
    var nickname = e.detail.value
    this.setData({
      nickname
    })
    console.log("ssssss", nickname)
  },

  onTogglePersonalInfo(e) {
    const val = e.detail.value
    this.setData({ showPersonalInfo: val })
    if (app.userInfo) {
      app.userInfo.showPersonalInfo = val
      if (app.userInfo.userinfo) app.userInfo.userinfo.showPersonalInfo = val
    }
    wx.cloud.callFunction({
      name: 'login',
      data: { action: 'updateProfile', profile: { showPersonalInfo: val } }
    }).catch(() => {})
  },

  onToggleShowId(e) {
    const val = e.detail.value
    this.setData({ showIdOnProfile: val })
    if (app.userInfo) {
      app.userInfo.showIdOnProfile = val
      if (app.userInfo.userinfo) app.userInfo.userinfo.showIdOnProfile = val
    }
    wx.cloud.callFunction({
      name: 'login',
      data: { action: 'updateProfile', profile: { showIdOnProfile: val } }
    }).catch(() => {})
  },

  openEditDetailModal() {
    this.setData({ showEditDetailModal: true })
  },

  closeEditDetailModal() {
    this.setData({ showEditDetailModal: false })
  },

  onCampusAuthTap() {
    if (this.data.isFirstRegistration) {
      if (this.data.schoolId === 'tjarts' && this.data.quizQuestions.length > 0) {
        wx.showToast({ title: '请在页面下方完成3道验证题', icon: 'none' })
      } else {
        this.openDepartmentOptions()
      }
    } else {
      wx.showToast({ title: '您已完成校园认证', icon: 'success' })
    }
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

    // 专业/学院/年级处理 (作为选填信息：选了则保存，未选不阻止保存)
    const zhuanye = this.getSelectedMajor()

    wx.showLoading({
      title: '正在保存',
      mask: true
    })

    const profile = {
      username: nickname,
      gender: gender,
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

    const updateProfile = () => wx.cloud.callFunction({ name: 'login', data: requestData }).then(res => {
      const result = res.result || {}
      if (!result.success) {
        const error = new Error(result.errMsg || result.errCode || '资料保存失败')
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
      if (that.data.tx) app.userInfo.userinfo.userphoto = that.data.tx
      if (schoolId) {
        app.homeSchoolId = schoolId
        app.mainSchoolId = schoolId
        app.userInfo.schoolId = schoolId
        app.userInfo.homeSchoolId = schoolId
      }
      if (zhuanye.length > 0) {
        app.zhuanye = zhuanye
        app.userInfo.userinfo.zhuanye = zhuanye
      }
      app.userInfo.showPersonalInfo = that.data.showPersonalInfo !== false
      app.userInfo.showIdOnProfile = that.data.showIdOnProfile !== false
      that.setData({
        isFirstRegistration: false,
        schoolId: schoolId
      })
      app.userInfo.registrationCompleted = true

      wx.showToast({
        title: '保存成功',
        icon: 'success',
        duration: 1500
      })

      var target = app.consumePendingPostTarget()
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
      }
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



  //选择性别 (Open ActionSheet)
  genderchoose1() {
    this.setData({
      showDialog: true,
      groups: [
        { text: '女生 ', value: '女生♀' },
        { text: '男生 ', value: '男生♂' },
        { text: '女生⚢', value: '女生⚢' },
        { text: '男生⚣', value: '男生⚣' }
      ]
    });
  },

  // ActionSheet Item Click
  btnClick(e) {
    const { value } = e.detail;
    if (value) {
      this.setData({
        gender: value,
        showDialog: false
      });
    } else {
      this.closeDialog();
    }
  },

  //关闭弹窗
  closeDialog: function () {
    this.setData({
      showDialog: false,
      istrue: false
    })
  },





  PickerChange(e) {
    this.setData({
      multiIndex: e.detail.value
    })
  },

  onDepartmentChange(e) {
    this.setData({
      'multiIndex[0]': Number(e.detail.value)
    })
  },

  onGradeChange(e) {
    this.setData({
      'multiIndex[1]': Number(e.detail.value)
    })
  },

  PickerColumnChange(e) {
    const { column, value } = e.detail
    if (column !== 0) {
      return
    }
    const secondColumnOptions = this.data.gradeOptionsByDepartment[value] || GRADE_OPTIONS
    this.setData({
      'multiArray[1]': secondColumnOptions,
      'multiIndex[0]': value,
      'multiIndex[1]': 0
    })
  },




})
