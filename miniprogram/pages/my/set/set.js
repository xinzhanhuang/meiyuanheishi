var app = getApp()
var utils = require('../../../utils/util.js')
// let rewardedVideoAd = null
// var caozuo=0
const defaultAvatarUrl = 'https://mmbiz.qpic.cn/mmbiz/icTdbqWNOwNRna42FI242Lcia07jQodd2FJGIYQfG0LAJGFxM4FbnQP6yfMxBgJ0F3YRqJCJ1aPAK2dQagdusBZg/0'
const schoolSelector = require('../../../services/school-selector-service')
const userService = require('../../../services/user-service')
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
    selectionOptions: []
  },
  //更新微信头像与昵称

  onChooseAvatar(e) {
    const { avatarUrl } = e.detail
    this.setData({
      avatarUrl

    })


    var that = this;
    wx.cloud.uploadFile({
      cloudPath: "userphoto/" + (new Date()).valueOf() + '.png', // 文件名
      filePath: this.data.avatarUrl, // 文件路径
      success: res => {
        // get resource ID
        console.log(res.fileID)
        // 赋值图片
        that.setData({
          tx: res.fileID

        })

        that.upload(res.fileID);
      },

      fail: err => {
        // handle error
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
    const schools = this.data.schools || []
    // 注册资料可能先于学校目录返回，保留已读到的 schoolId 等目录加载完成后再解析。
    if (schoolId && !schools.length) return
    const selected = schools.find(item => item.id === schoolId)
    this.setData({
      schoolId: selected ? selected.id : '',
      schoolIndex: selected ? schools.indexOf(selected) : -1,
      selectedSchoolName: selected ? selected.name : '请选择院校'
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

  // 检查用户是否已完成注册，没有完成注册说明是新用户需要答题
  checkRegistrationStatus() {
    // 先按当前 OPENID 取得真实用户，避免旧缓存 _id 已被删除/切换环境后读错用户。
    userService.ensureUser().then(user => {
      if (!user || !user._id) throw new Error('USER_NOT_FOUND')
      app.applyCurrentUser(user)
      return Promise.all([Promise.resolve(user), userService.getSelfContact()])
    })
      .then(([userData, phone]) => {
        // 检查是否有 registrationCompleted 字段，没有该字段说明是新用户需要答题
        const hasCompletedRegistration = !!(userData.registrationCompleted === true)

        // 没有完成注册说明是新用户，需要答题
        const isFirstRegistration = !hasCompletedRegistration

        this.setData({
          phone: phone || '',
          tx: userData.userinfo ? userData.userinfo.userphoto : '',
          nickname: userData.userinfo ? userData.userinfo.username : '',
          gender: userData.userinfo ? userData.userinfo.gender : '性别',
          schoolId: isFirstRegistration ? '' : (userData.schoolId || ''),
          selectedSchoolName: isFirstRegistration ? '请选择院校' : '请选择院校',
          isFirstRegistration: isFirstRegistration
        })

        this.syncSelectedSchool(isFirstRegistration ? '' : (userData.schoolId || ''))

        // Initialize picker index if major exists
        if (userData.userinfo && Array.isArray(userData.userinfo.zhuanye)) {
          const savedMajor = userData.userinfo.zhuanye;
          const departmentIndex = DEPARTMENT_OPTIONS.indexOf(savedMajor[0]);
          const gradeIndex = GRADE_OPTIONS.indexOf(savedMajor[1]);

          if (departmentIndex !== -1 && gradeIndex !== -1) {
            this.setData({
              multiIndex: [departmentIndex, gradeIndex]
            })
          }
        }

        this.syncFirstRegistrationQuiz(isFirstRegistration, isFirstRegistration ? '' : (userData.schoolId || ''))
      }).catch(err => {
        console.error('获取用户信息失败', err)
        // 如果获取失败，默认当作新用户处理
        this.setData({
          isFirstRegistration: true,
          phone: '',
          tx: '',
          nickname: '',
          gender: '性别',
          schoolId: '',
          schoolIndex: -1,
          selectedSchoolName: '请选择院校'
        })
        this.syncFirstRegistrationQuiz(true, '')
      })
  },


  syncFirstRegistrationQuiz(isFirstRegistration = this.data.isFirstRegistration, schoolId = this.data.schoolId) {
    // 天津美院沿用现有题库；其他院校等各自题库接入后再启用。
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
    return [primary, secondary]
  },


  getNickname(e) {
    var nickname = e.detail.value
    this.setData({
      nickname
    })
    console.log("ssssss", nickname)
  },





  //提交修改
  tijiao(e) {

    let that = this;
    let gender = that.data.gender;
    let nickname = that.data.nickname;
    console.log("1111111", this.data.nickname)

    //校检昵称
    if (!nickname || nickname.trim() == "" || nickname == "微信用户" || nickname == "请点击选择昵称") {
      wx.showToast({
        title: '请填写有效昵称',
        icon: 'none',
        duration: 2000
      });
      return false;
    }

    //校检性别
    if (!gender || gender == "请选择性别" || gender == "性别") {

      wx.showToast({
        title: '请选择性别',
        icon: 'none',
        duration: 2000
      });
      return false;

    }


    var userInfo = app.userInfo.userinfo.userphoto;
    if (userInfo == "https://thirdwx.qlogo.cn/mmopen/vi_32/POgEwh4mIHO4nibH0KlMECNjjGxQUq24ZEaGT4poC6icRiccVGKSyXwibcPq4BWmiaIGuG1icwxaQX6grC9VemZoJ8rg/132") {
      wx.showToast({
        icon: 'none',
        title: '请选择头像',
      });
      return false;
    }
    if (!this.validateFirstRegistrationQuiz()) {
      return false
    }

    let schoolId = that.data.schoolId
    if (this.data.isFirstRegistration) {
      const schoolResult = schoolSelector.validateSchoolSelection(app, schoolId)
      if (!schoolResult.valid) {
        wx.showToast({ title: '请选择院校', icon: 'none', duration: 2000 })
        return false
      }
      schoolId = schoolResult.schoolId
    }

    //所有内容都不为空，才提交数据
    // 确保 ss_xxid 有明确的值，避免 undefined
    var ss_xxid = this.data.ss_xxid ? this.data.ss_xxid : "nothing"

    var zhuanye = this.getSelectedMajor()

    // 校检专业
    if (zhuanye[0] === '请选择学院' || zhuanye[1] === '请选择年级') {
      wx.showToast({
        title: '请选择学院和年级',
        icon: 'none',
        duration: 2000
      });
      return false;
    }

    wx.showLoading({
      title: '正在提交',
    })

    console.log("hahhahahhappss_xxid", ss_xxid)

    // 构建更新数据
    var updateData = {
      'userinfo.username': nickname,
      'userinfo.zhuanye': zhuanye,
      'userinfo.gender': gender
    }

    // 如果是首次注册，提交成功后设置 registrationCompleted 字段
    if (this.data.isFirstRegistration) {
      updateData.registrationCompleted = true
    }

    const profile = { username: nickname, zhuanye, gender }
    const requestData = {
      action: 'updateProfile',
      profile,
      registrationCompleted: this.data.isFirstRegistration
    }
    if (schoolId) requestData.schoolId = schoolId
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
      // 仅在用户缺失时补建并使用完全相同请求重试一次；学校安全校验仍由云函数负责。
      return userService.ensureUser().then(user => {
        if (!user || !user._id) throw err
        app.applyCurrentUser(user)
        return updateProfile()
      })
    }).then(() => {
      wx.hideLoading()
      userService.setCachedSelfContact(that.data.phone)
      app.userInfo.userinfo.username = nickname
      app.userInfo.userinfo.gender = gender
      if (schoolId) {
        app.homeSchoolId = schoolId
        app.mainSchoolId = schoolId
        app.userInfo.schoolId = schoolId
        app.userInfo.homeSchoolId = schoolId
      }
      app.zhuanye = zhuanye
      // 如果提交成功且是首次注册，更新本地状态
      if (this.data.isFirstRegistration) {
        this.setData({
          isFirstRegistration: false,
          quizQuestions: [],
          quizAnswers: {}
        })
        app.userInfo.registrationCompleted = true
      }

      wx.showToast({
        title: '更新成功',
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
      } else if (ss_xxid != "nothing") {
        if (!app.fxSchoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
        wx.navigateTo({ url: utils.getPostTargetUrl({ postId: ss_xxid, postType: 'ss', source: 'login', schoolId: app.fxSchoolId }) })
      } else {
        wx.switchTab({ url: '/pages/index/index' })
      }
    }).catch(err => {
      console.error('更新用户资料失败', err)
      wx.hideLoading()
      const code = err && err.result && err.result.errCode
      const message = {
        USER_NOT_FOUND: '用户状态异常，请重新登录',
        INVALID_SCHOOL: '请选择有效院校',
        INVALID_ARGUMENT: '资料不完整，请检查后重试'
      }[code] || '保存失败，请稍后重试'
      wx.showToast({ title: message, icon: 'none' })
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
