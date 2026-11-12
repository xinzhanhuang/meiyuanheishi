const postService = require('../../../services/post-service')
const userService = require('../../../services/user-service')
const identityService = require('../../../services/identity-service')
const identityMaskSheet = require('../../../utils/identity-mask-sheet')
const createIdentityMaskMethods = (identityMaskSheet && typeof identityMaskSheet.createIdentityMaskMethods === 'function')
  ? identityMaskSheet.createIdentityMaskMethods
  : () => ({})
const sectionService = require('../../../services/section-service')
const themeService = require('../../../utils/theme')
const postSubmit = require('../../../utils/post-submit-flow')
const postImage = require('../../../utils/post-image-flow')

const app = getApp()

function safeDecodeParam(val) {
  if (typeof val !== 'string' || !val) return ''
  let res = val
  try {
    for (let i = 0; i < 2; i++) {
      if (typeof res === 'string' && res.includes('%')) {
        const decoded = decodeURIComponent(res)
        if (decoded === res) break
        res = decoded
      } else {
        break
      }
    }
    return res
  } catch (_) {
    return res
  }
}

Page({
  data: {
    activeIdentity: null,
    primaryIdentity: null,
    maskList: [],
    isOrderMode: false,
    showIdentitySheet: false,
    showCreateMaskModal: false,
    newMaskNickname: '',
    newMaskAvatar: '',
    selectedEmoji: '😄',
    emojiPickerList: identityService.EMOJI_LIST || [],
    createMaskLoading: false,
    topicGroupList: [],
    selectedSection: null,
    selectedTags: [],
    availableTags: [],
    imgs: [], // 图片路径数组
    wbnr: "", // 文本内容
    index: [0, 0], // 索引
    openlocation: false, // 是否开启位置选择
    posttitle: "", // 帖子标题
    sy: "0/599", // 剩余字数
    Cheight: 800, // 画布高度
    Cwidth: 800, // 画布宽度
    openlocationtitle: "", // 位置标题
    locationName: "", // 发帖选中的位置名称
    receiver_address: "", // 地址

    // 投票相关配置
    publish: {
      voteNumberPerPerson: 1, // 每人投票数
      voteOption: [] // 投票选项
    },
    vote: {
      options: [
        { image: { path: '', url: '' }, text: '' },
        { image: { path: '', url: '' }, text: '' }
      ],
      duration: 0,
      type: 1
    },
    voteDuration: '',
    maxVoteLength: 10,
    publishState: 'idle',
    votebutton: false, // 投票按钮状态
  },

  /**
   * 图片压缩
   * @param {String} media - 图片路径
   * @param {Number} number - 压缩质量
   * @param {Number} max - 最大尺寸
   */
  async yasuo(media, number, max) {
    return postImage.yasuo.call(this, { postService, userService, createIdentityMaskMethods }, media, number, max)
  },

  /**
   * 提交表单
   */
  async tijiao(e) {
    return postSubmit.tijiao.call(this, { postService, userService, createIdentityMaskMethods }, e)
  },



  /**
   * 提交处理逻辑
   */
  tijiao2(biaodan) {
    return postSubmit.tijiao2.call(this, { postService, userService, createIdentityMaskMethods }, biaodan)
  },

  /**
   * 实时获取文本输入
   */
  wbnr(e) {
    var s = e.detail.value.length
    var y = s + "/" + 599
    // console.log(y) 
    this.setData({
      wbnr: e.detail.value,
      sy: y
    })
  },
  /**
   * 选择图片
   */
  /**
    * 选择图片
   */
  chooseImg(e) {
    return postImage.chooseImg.call(this, { postService, userService, createIdentityMaskMethods }, e)
  },


  /**
   * 删除图片
   */
  deleteImg: function (e) {
    var imgs = this.data.imgs;
    var index = e.currentTarget.dataset.index;
    imgs.splice(index, 1);
    this.setData({
      imgs: imgs
    });
  },




  /**
   * 预览图片
   */
  previewImg: function (e) {
    //获取当前图片的下标
    var index = e.currentTarget.dataset.index;
    //所有图片
    var imgs = this.data.imgs;
    wx.previewImage({
      //当前显示图片
      current: imgs[index],
      //所有图片
      urls: imgs
    })
  },
  /**
   * 生命周期函数--监听页面加载
   */
  onLoad: function (options) {
    const publishSchoolId = app.getCurrentSchoolId()
    if (!publishSchoolId) {
      wx.showToast({ title: '请先选择学校', icon: 'none' })
      wx.navigateTo({ url: '/pages/school-selector/school-selector' })
      return
    }
    this.publishSchoolId = publishSchoolId
    const school = app.getSchools()[publishSchoolId]
    this.setData({ publishSchoolName: school ? school.name : publishSchoolId })

    if (options.neworder) {
      wx.setNavigationBarTitle({ title: '发布派单' })
      var neworder = options.neworder
      var posttitle = safeDecodeParam(options.posttitle)
      var tctitle = safeDecodeParam(options.tctitle)
      var lianxi = ''
      var openlocationtitle = "请选择派单类型"
      // var dinyuetitle="接单提醒1次"// 订阅通知提示语
      var tmplIds = ['ZVDufG3eOY6D9c9JOJe_81ADKqBGf0-TVuALiqUTd58']
      this.setData({

        tmplIds,
        neworder,
        posttitle,
        tctitle,
        lianxi,
        openlocationtitle,
        isOrderMode: true
      })
      const { primary } = identityService.buildIdentities(app.userInfo)
      this.setData({ activeIdentity: primary, primaryIdentity: primary })
      userService.getSelfContact().then(phone => {
        if (!this.data.lianxi) this.setData({ lianxi: phone })
      }).catch(err => console.error('获取本人联系方式失败', err))

    } else {
      // 普通帖子模式：基于当前院校与 sectionService 初始化朵朵板块分组
      const schoolId = (app.currentSchool && (app.currentSchool.schoolId || app.currentSchool.name)) ||
        (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
      let rawChoosetitle = []
      if (options.choosetitle) {
        try {
          const decodedChoose = safeDecodeParam(options.choosetitle)
          rawChoosetitle = JSON.parse(decodedChoose)
        } catch (e) {
          rawChoosetitle = Array.isArray(app.choosetitle1) ? app.choosetitle1 : []
        }
      } else if (Array.isArray(app.choosetitle1)) {
        rawChoosetitle = app.choosetitle1
      }

      const topicGroupList = sectionService.getGroupedSections(schoolId, rawChoosetitle)
      const choosetitle = sectionService.getFlatSections(schoolId, rawChoosetitle)

      let choosetitle111 = safeDecodeParam(options.choosetitle111) || '请选择话题'
      const hasExplicitTopic = Boolean(choosetitle111 && choosetitle111 !== '请选择话题')
      let selectedSection = null
      let availableTags = []
      if (hasExplicitTopic) {
        selectedSection = sectionService.findSectionByName(choosetitle111, schoolId, rawChoosetitle)
        if (selectedSection) {
          choosetitle111 = selectedSection.name
          availableTags = Array.isArray(selectedSection.subList)
            ? selectedSection.subList.slice()
            : (Array.isArray(selectedSection.tags) ? selectedSection.tags.slice() : [])
        }
      }

      var posttitle = safeDecodeParam(options.posttitle) || '说说今天的新鲜事...'
      var tctitle = safeDecodeParam(options.tctitle) || '选择发布版块'
      let publish = this.data.publish
      var tmplIds = ['hs60e8rl8z2e_dMIRqBgT5izdt7qw_e9O3Y8xWFh9pY']

      this.setData({
        tmplIds,
        choosetitle111,
        publish,
        posttitle,
        tctitle,
        choosetitle,
        topicGroupList,
        selectedSection,
        availableTags,
        selectedTags: selectedSection ? [selectedSection.name] : [],
        isOrderMode: false
      })
      this.loadIdentityState()
    }

    if (!options.isEdit) {
      const draft = postService.getDraft('post')
      const draftModeMatches = !draft || !draft.mode || draft.mode === (options.neworder ? 'order' : 'post')
      if (draft && draft.pageData && draftModeMatches) {
        const restoredData = Object.assign({}, draft.pageData)
        if (typeof restoredData.choosetitle111 === 'string' && restoredData.choosetitle111.includes('%')) {
          restoredData.choosetitle111 = safeDecodeParam(restoredData.choosetitle111)
        }
        const explicitTopic = safeDecodeParam(options.choosetitle111)
        if (!options.neworder && explicitTopic && explicitTopic !== '请选择话题') {
          delete restoredData.choosetitle111
          delete restoredData.selectedSection
          delete restoredData.availableTags
          delete restoredData.selectedTags
          delete restoredData.posttitle
        }
        this.setData(restoredData)
        if (draft.requestId) {
          this._publishRequestId = draft.requestId
        }
      }
    }

    // 订阅通知
    var _this = this
    wx.showModal({
      title: '🤖️',
      content: '建立一个友善、信任的校内互助平台，共同遵守社区规范',

      confirmText: 'ok',
      confirmColor: '#FF4D49',
      showCancel: false,
      success(res) {
        if (res.confirm) {
          //console.log('用户点击确定')
          _this.allowup()
          return true
        } else if (res.cancel) {
          //console.log('用户点击取消')
          return false
        }
      }
    })

  },


  // 订阅通知
  /**
   * 订阅通知授权
   */
  allowup(e) {
    return postSubmit.allowup.call(this, { postService, userService, createIdentityMaskMethods }, e)
  },





  //   投票//////////////////


  bindInput(e) {
    if (e && e.currentTarget && e.currentTarget.dataset && (e.currentTarget.dataset.optionIndex !== undefined || e.currentTarget.dataset.index !== undefined)) {
      return this.bindVoteInput(e)
    }
    var voteOption = e.detail && e.detail.value
    this.setData({
      voteOption
    })
  },

  bindVoteInput(e) {
    const rawIdx = e && e.currentTarget && e.currentTarget.dataset &&
      (e.currentTarget.dataset.optionIndex !== undefined ? e.currentTarget.dataset.optionIndex : e.currentTarget.dataset.index)
    const idx = Number(rawIdx)
    if (!Number.isInteger(idx) || idx < 0) return
    const val = (e.detail && e.detail.value) || ''
    this.setData({
      [`vote.options[${idx}].text`]: val,
      [`vote.options[${idx}].title`]: val
    })
  },

  addVoteOption() {
    if (this.data.vote && Array.isArray(this.data.vote.options)) {
      const maxLen = Number(this.data.maxVoteLength || 10)
      const options = this.data.vote.options.slice()
      if (options.length >= maxLen) {
        wx.showToast({
          title: `投票选项最多${maxLen}个`,
          icon: 'none'
        })
        return
      }
      options.push({ image: { path: '', url: '' }, text: '' })
      this.setData({ 'vote.options': options })
    }
  },

  deleteVoteOption(e) {
    const optionIndex = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.optionIndex
    if (optionIndex !== undefined && this.data.vote && Array.isArray(this.data.vote.options)) {
      const idx = Number(optionIndex)
      if (Number.isInteger(idx) && idx >= 2 && idx < this.data.vote.options.length) {
        const options = this.data.vote.options.slice()
        options.splice(idx, 1)
        this.setData({ 'vote.options': options })
      }
      return
    }
    let item = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.src
    let publish = this.data.publish
    let voteOption = this.data.publish.voteOption
    let index = voteOption.indexOf(item)
    if (voteOption[index] == item) {
      voteOption.splice(index, 1)
      publish.voteOption = voteOption
      this.setData({
        publish
      })
    }
  },

  addOptionImage(e) {
    return postImage.addOptionImage.call(this, { postService, userService, createIdentityMaskMethods }, e)
  },

  deleteOptionImage(e) {
    const optionIndex = Number(e.currentTarget.dataset.optionIndex)
    if (!Number.isInteger(optionIndex) || optionIndex < 0) return
    const key = `vote.options[${optionIndex}].image`
    this.setData({
      [key]: { path: '', url: '' }
    })
  },

  previewVoteImage(e) {
    const optionIndex = Number(e.currentTarget.dataset.optionIndex)
    if (!Number.isInteger(optionIndex) || !this.data.vote || !Array.isArray(this.data.vote.options)) return
    const opt = this.data.vote.options[optionIndex]
    const current = opt && opt.image && (opt.image.path || opt.image.url)
    if (!current) return
    wx.previewImage({
      current,
      urls: [current]
    })
  },

  voteTimeTip() {
    wx.showModal({
      title: '投票有效期',
      content: '投票有效期是指您的帖子发布后可投票的有效期，最短1天，最长为30天',
      showCancel: false,
      confirmText: '我知道了',
      confirmColor: '#384f8f'
    })
  },

  bindSwitchMulti(e) {
    const type = e && e.detail && e.detail.value ? 2 : 1
    this.setData({ 'vote.type': type })
  },

  bindVoteDuration(e) {
    const raw = e && e.detail ? String(e.detail.value || '').trim() : ''
    const num = parseInt(raw, 10)
    let days = ''
    if (Number.isInteger(num) && num > 0) {
      days = num > 30 ? 30 : num
    }
    const duration = days ? days * 24 * 60 * 60 : 0
    this.setData({
      'vote.duration': duration,
      voteDuration: days === '' ? '' : String(days)
    })
  },

  votebutton() {
    var votebutton = this.data.votebutton
    if (!votebutton) {
      const currentOpts = this.data.vote && Array.isArray(this.data.vote.options) && this.data.vote.options.length >= 2
        ? this.data.vote.options
        : [
            { image: { path: '', url: '' }, text: '' },
            { image: { path: '', url: '' }, text: '' }
          ]
      this.setData({
        votebutton: true,
        'vote.options': currentOpts
      });
    } else if (votebutton) {
      this.setData({
        votebutton: false,
        vote: {
          options: [
            { image: { path: '', url: '' }, text: '' },
            { image: { path: '', url: '' }, text: '' }
          ],
          duration: 0,
          type: 1
        },
        voteDuration: '',
        publish: {
          voteNumberPerPerson: 1,
          voteOption: []
        },
      });
    }
  },



  /**
   * 选择话题
   */
  choosetitle() {

    this.setData({

      istrue: true
    })

  },

  /**
   * 选择派单类型
   */
  openlocation(e) {

    let ordertype = e.currentTarget.dataset.ordertype
    if (ordertype == "1") {

      this.setData({

        openlocation: true,
        openlocationtitle: "帮拿带取",
        istrue: false

      })

    } else if (ordertype == "2") {

      this.setData({

        openlocation: false,
        openlocationtitle: "二手求购",
        istrue: false

      })

    } else if (ordertype == "3") {

      this.setData({

        openlocation: false,
        openlocationtitle: "其他任务",
        istrue: false

      })

    }

  },





  /**
   * 生命周期函数--监听页面显示
   */
  onShow: function () {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    this.checkTopicFromSelectPage()
    this.loadIdentityState()
  },

  checkTopicFromSelectPage() {
    if (app.selectedTopicItemRelease) {
      const t = app.selectedTopicItemRelease
      const subList = Array.isArray(t.subList) ? t.subList : []
      this.setData({
        selectedSection: t,
        choosetitle111: t.name,
        availableTags: subList,
        selectedTags: [t.name]
      })
      app.selectedTopicItemRelease = null

      // 朵朵同款：选择版块返回后触发提示弹窗（板块规则/自查要求）
      this.checkTipModal(t)
    }
  },

  /**
   * 检查并弹出版块介绍或发帖自查要求提示弹窗 (朵朵同款)
   */
  checkTipModal(topic) {
    return postImage.checkTipModal.call(this, { postService, userService, createIdentityMaskMethods }, topic)
  },

  /**
   * 跳转到朵朵风格选择版块独立全屏页
   */
  navigateToSelectTopic() {
    const cur = this.data.choosetitle111 || ''
    wx.navigateTo({
      url: './select-topic/select-topic?currentTopic=' + encodeURIComponent(cur)
    })
  },

  /**
   * 点击定位图标，选择位置 (朵朵 1:1)
   */
  onChooseLocationTap() {
    const that = this
    wx.chooseLocation({
      success(res) {
        if (res && res.name) {
          that.setData({
            locationName: res.name,
            receiver_address: res.name,
            latitude: res.latitude,
            longitude: res.longitude
          })
          wx.showToast({ title: '已定位：' + res.name, icon: 'none' })
        }
      },
      fail(err) {
        console.log('用户取消或未授权定位', err)
      }
    })
  },

  /**
   * 清除已选位置
   */
  removeLocation() {
    this.setData({
      locationName: '',
      receiver_address: ''
    })
  },

  /**
   * 点击表情图标
   */
  onFaceTap() {
    const emojis = ['😄', '😂', '🤣', '👍', '❤️', '🎉', '🔥', '👀', '💯', '✨']
    const randomEmoji = emojis[Math.floor(Math.random() * emojis.length)]
    const newText = (this.data.wbnr || '') + randomEmoji
    this.setData({
      wbnr: newText,
      sy: newText.length + '/599'
    })
    wx.showToast({ title: '已插入 ' + randomEmoji, icon: 'none', duration: 800 })
  },

  /**
   * 点击录音图标
   */
  onRecordTap() {
    wx.showToast({
      title: '语音录入功能即将上线',
      icon: 'none'
    })
  },

  /**
   * 关闭弹窗
   */
  closeDialog: function () {
    this.setData({
      istrue: false
    })
  },

  checkFullLogin() {
    if (!app.userInfo || !app.userInfo.userinfo || !app.userInfo.userinfo.login) {
      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: '请先登录', icon: 'none' })
      }
      return false
    }
    return true
  },

  async resolveActiveUser() {
    let user = (app && app.userInfo) || (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' && wx.getStorageSync('cached_user_profile')) || {}
    const isUnready = !user.userId || !user.userinfo || user.userinfo.login === '未知' || user.userinfo.username === '未登陆'
    if (isUnready && app && typeof app.ensureCurrentUser === 'function') {
      try {
        const fetched = await app.ensureCurrentUser({ create: true })
        if (fetched) user = fetched
      } catch (_) {}
    }
    return user
  },

  async checkPostProfileRequirements() {
    const user = await this.resolveActiveUser()
    const info = (user && user.userinfo) || {}
    if (!info.login || info.login === '未知') {
      if (typeof wx !== 'undefined' && typeof wx.showModal === 'function') {
        wx.showModal({
          title: '提示',
          content: '请先登录并完善个人资料，完成后即可发帖',
          confirmText: '去完善',
          confirmColor: '#384f8f',
          showCancel: true,
          cancelText: '取消',
          cancelColor: '#8d8d8d',
          success(res) {
            if (res.confirm && typeof wx.navigateTo === 'function') {
              wx.navigateTo({ url: '/pages/my/set/set' })
            }
          }
        })
      } else if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: '请先登录', icon: 'none' })
      }
      return false
    }

    const profileStatus = (userService && typeof userService.checkRequiredProfile === 'function')
      ? userService.checkRequiredProfile(user)
      : { isComplete: true }

    if (!profileStatus.isComplete) {
      // 自动保存草稿！避免用户去完善资料后因页面重载丢失已编辑内容
      try {
        if (postService && typeof postService.saveDraft === 'function') {
          postService.saveDraft('post', {
            mode: this.data.isOrderMode ? 'order' : 'post',
            pageData: Object.assign({}, this.data)
          })
        }
      } catch (err) {
        console.warn('发帖拦截自动存草稿异常:', err)
      }

      if (typeof wx !== 'undefined' && typeof wx.showModal === 'function') {
        wx.showModal({
          title: '提示',
          content: `发帖前请先完善必填信息【${profileStatus.missingText || '头像、昵称、电话、学校'}】，完成后即可发布`,
          showCancel: true,
          confirmText: '去完善',
          confirmColor: '#384f8f',
          cancelText: '取消',
          cancelColor: '#8d8d8d',
          success(res) {
            if (res.confirm && typeof wx.navigateTo === 'function') {
              wx.navigateTo({
                url: '/pages/my/set/set'
              })
            }
          }
        })
      } else if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: `请完善：${profileStatus.missingText}`, icon: 'none' })
      }
      return false
    }

    return true
  },

  ...createIdentityMaskMethods({
    getApp: () => app,
    pageName: 'post',
    isOrderMode: (ctx) => Boolean(ctx && ctx.data && (ctx.data.isOrderMode || ctx.data.neworder))
  }),

  onOrderIdentityTap() {
    wx.showToast({ title: '派单涉及线下履约，必须使用主号身份', icon: 'none' })
  },

  preventTouchMove() {}

})
