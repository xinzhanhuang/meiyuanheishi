const postService = require('../../../services/post-service')
const userService = require('../../../services/user-service')
const identityService = require('../../../services/identity-service')
const identityMaskSheet = require('../../../utils/identity-mask-sheet')
const createIdentityMaskMethods = (identityMaskSheet && typeof identityMaskSheet.createIdentityMaskMethods === 'function')
  ? identityMaskSheet.createIdentityMaskMethods
  : () => ({})
const sectionService = require('../../../services/section-service')
const themeService = require('../../../utils/theme')
const postSubmit = require('../../utils/post-submit-flow')
const postImage = require('../../utils/post-image-flow')
const emojiData = require('../../../utils/emoji-data.js') || {}
const EMOJI_LIST = emojiData.EMOJI_LIST || []
const getUsedEmojiGroups = typeof emojiData.getUsedEmojiGroups === 'function'
  ? emojiData.getUsedEmojiGroups
  : () => [['😂', '🥺', '😭', '🤣', '😍'], ['👍', '🔥', '❤️', '🙏', '🥳']]
const recordUsedEmoji = typeof emojiData.recordUsedEmoji === 'function'
  ? emojiData.recordUsedEmoji
  : () => []
const deleteAtCursor = typeof emojiData.deleteAtCursor === 'function'
  ? emojiData.deleteAtCursor
  : (text) => {
      const next = (text || '').slice(0, -1);
      return { text: next, cursor: next.length };
    }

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
    showEmojiPanel: false,
    appleEmojiList: EMOJI_LIST,
    usedEmojiGroups: getUsedEmojiGroups(),
    usedEmojiCurrent: 0,
    topicGroupList: [],
    selectedSection: null,
    showTopicIntroModal: false,
    topicIntroCountdown: 0,
    topicIntroTimingText: '',
    topicIntroModalData: null,
    subCategories: [],
    activeSubCategoryName: '',
    postPlaceholder: '在此处输入正文',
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
    location: null, // 发帖选中的完整位置对象 { name, address, latitude, longitude }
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
    lotteryButton: false, // 评论抽奖按钮状态
    lottery: {
      prizeName: '',
      prizeCount: 1,
      durationHours: 24,
      contact: ''
    },
    keyboardHeight: 0,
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

  onTextareaFocus() {
    if (this.data.showEmojiPanel) {
      this.setData({ showEmojiPanel: false })
    }
  },

  /**
   * 实时获取文本输入
   */
  wbnr(e) {
    const s = (e && e.detail && e.detail.value) ? e.detail.value.length : 0
    const y = s + "/599"
    this.setData({
      wbnr: e.detail.value,
      sy: y
    })
  },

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
      var tmplIds = ['L9TfKlfq883sHctGGwwPo_XkCxpClCkV192Wc6_bEZ8']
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
      let subCategories = []
      let activeSubCategoryName = ''
      let postPlaceholder = ''
      if (hasExplicitTopic) {
        selectedSection = sectionService.findSectionByName(choosetitle111, schoolId, rawChoosetitle)
        if (selectedSection) {
          choosetitle111 = selectedSection.name
          availableTags = Array.isArray(selectedSection.subList)
            ? selectedSection.subList.slice()
            : (Array.isArray(selectedSection.tags) ? selectedSection.tags.slice() : [])
          subCategories = Array.isArray(selectedSection.subCategories) ? selectedSection.subCategories.slice() : []
          if (subCategories.length > 0) {
            activeSubCategoryName = subCategories[0].name
            postPlaceholder = subCategories[0].hint || ''
          } else if (selectedSection.hint) {
            postPlaceholder = selectedSection.hint
          }
        }
      }

      var posttitle = safeDecodeParam(options.posttitle) || '说说今天的新鲜事...'
      var tctitle = safeDecodeParam(options.tctitle) || '选择发布版块'
      let publish = this.data.publish
      var tmplIds = ['x618qUyiHurNjtnixS2OqLT_pIt1a5pq_R-Hkc9lKZ4']

      this.setData({
        tmplIds,
        choosetitle111,
        publish,
        posttitle,
        tctitle,
        choosetitle,
        topicGroupList,
        selectedSection,
        subCategories,
        activeSubCategoryName,
        postPlaceholder,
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

    if (typeof wx !== 'undefined' && typeof wx.onKeyboardHeightChange === 'function') {
      this._kbChangeHandler = (res) => {
        const nextH = (res && Number(res.height) > 0) ? Number(res.height) : 0
        // 仅在聚焦底部“投票有效期”输入框时动态撑开底部占位，避免正文 textarea 抬起键盘时触发整页 setData 重排导致 iOS 键盘瞬间回落
        if (nextH > 0 && !this._isVoteDurationFocused) {
          return
        }
        const targetH = this._isVoteDurationFocused ? nextH : 0
        if (targetH !== (this.data.keyboardHeight || 0)) {
          this.setData({ keyboardHeight: targetH })
        }
        if (targetH > 0 && this._isVoteDurationFocused && typeof wx.pageScrollTo === 'function') {
          wx.pageScrollTo({ selector: '#vote-duration-row', duration: 250 })
        }
      }
      wx.onKeyboardHeightChange(this._kbChangeHandler)
    }
  },

  onUnload: function () {
    if (this._kbChangeHandler && typeof wx !== 'undefined' && typeof wx.offKeyboardHeightChange === 'function') {
      wx.offKeyboardHeightChange(this._kbChangeHandler)
      this._kbChangeHandler = null
    }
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
    const nextVal = days === '' ? '' : String(days)
    this.data.voteDuration = nextVal
    if (this.data.vote) {
      this.data.vote.duration = duration
    }
    // 仅当输入值被截断/清理（如输入 >30 或 0）时立刻 setData 回写，避免安卓正常敲字时高频回写 value 导致原生光标跳动漂移
    if (nextVal !== raw) {
      this.setData({
        'vote.duration': duration,
        voteDuration: nextVal
      })
    } else {
      this.setData({
        'vote.duration': duration
      })
    }
  },

  onVoteDurationFocus(e) {
    this._isVoteDurationFocused = true
    const kbH = (e && e.detail && Number(e.detail.height) > 0) ? Number(e.detail.height) : (this.data.keyboardHeight || 280)
    this.setData({ keyboardHeight: kbH })
    if (typeof wx !== 'undefined' && typeof wx.pageScrollTo === 'function') {
      wx.pageScrollTo({ selector: '#vote-duration-row', duration: 250 })
    }
  },

  onVoteDurationBlur() {
    this._isVoteDurationFocused = false
    this.setData({
      'vote.duration': (this.data.vote && this.data.vote.duration) || 0,
      voteDuration: this.data.voteDuration || '',
      keyboardHeight: 0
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

  onToggleLottery() {
    const nextState = !this.data.lotteryButton
    this.setData({
      lotteryButton: nextState,
      lottery: nextState ? (this.data.lottery && this.data.lottery.prizeName ? this.data.lottery : { prizeName: '', prizeCount: 1, durationHours: 24, contact: '' }) : { prizeName: '', prizeCount: 1, durationHours: 24, contact: '' }
    })
  },

  onLotteryPrizeInput(e) {
    const val = (e && e.detail && e.detail.value) || ''
    this.setData({
      'lottery.prizeName': val
    })
  },

  onLotteryContactInput(e) {
    const val = (e && e.detail && e.detail.value) || ''
    this.setData({
      'lottery.contact': val
    })
  },

  onLotteryCountMinus() {
    const cur = Number(this.data.lottery && this.data.lottery.prizeCount) || 1
    if (cur > 1) {
      this.setData({ 'lottery.prizeCount': cur - 1 })
    }
  },

  onLotteryCountPlus() {
    const cur = Number(this.data.lottery && this.data.lottery.prizeCount) || 1
    if (cur < 10) {
      this.setData({ 'lottery.prizeCount': cur + 1 })
    }
  },

  onSelectLotteryDuration(e) {
    const hours = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.hours) || 24
    this.setData({
      'lottery.durationHours': hours
    })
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
      const subCategories = Array.isArray(t.subCategories) ? t.subCategories : []
      const activeSubCategory = subCategories.length > 0 ? subCategories[0] : null
      const rawHint = activeSubCategory ? (activeSubCategory.hint || '') : (t.hint || '')
      const postPlaceholder = (rawHint === '在此处输入正文' || rawHint === '在此处输入正文...') ? '' : rawHint

      this.setData({
        selectedSection: t,
        choosetitle111: t.name,
        availableTags: subList,
        selectedTags: [t.name],
        subCategories: subCategories,
        activeSubCategoryName: activeSubCategory ? activeSubCategory.name : '',
        postPlaceholder: postPlaceholder
      })
      app.selectedTopicItemRelease = null

      // 朵朵同款：选择版块返回后触发提示弹窗（板块规则/自查要求）
      this.checkTipModal(t)
    }
  },

  /**
   * 切换二级分类单选胶囊 (朵朵同款：闲置/讨论/求购)
   */
  onSwitchSubCategory(e) {
    const item = e.currentTarget.dataset.item
    if (!item) return
    const subCategories = this.data.subCategories || []
    const target = subCategories.find(c => c.name === item.name) || item
    const rawHint = target.hint || ''
    const placeholder = (rawHint === '在此处输入正文' || rawHint === '在此处输入正文...') ? '' : rawHint
    this.setData({
      activeSubCategoryName: target.name,
      postPlaceholder: placeholder
    })
    if (typeof wx.vibrateShort === 'function') {
      try {
        wx.vibrateShort({ type: 'light' })
      } catch (_) {}
    }
  },

  /**
   * 关闭朵朵同款板块介绍弹窗 (带 3s 倒计时完读保护)
   */
  closeTopicIntroModal() {
    if (this.data.topicIntroCountdown > 0) return
    if (this._topicIntroTimer) {
      clearInterval(this._topicIntroTimer)
      this._topicIntroTimer = null
    }
    this.setData({
      showTopicIntroModal: false,
      topicIntroCountdown: 0,
      topicIntroTimingText: ''
    })
  },

  /**
   * 取消自查要求弹窗（放弃发帖返回或前往搜索）
   */
  cancelTopicIntroModal() {
    if (this.data.topicIntroCountdown > 0) return
    if (this._topicIntroTimer) {
      clearInterval(this._topicIntroTimer)
      this._topicIntroTimer = null
    }
    const data = this.data.topicIntroModalData || {}
    this.setData({
      showTopicIntroModal: false,
      topicIntroCountdown: 0,
      topicIntroTimingText: ''
    })
    if (data.cancelAction === 'back') {
      wx.navigateBack({ delta: 1 })
    } else if (data.cancelAction === 'search') {
      wx.navigateTo({ url: '/pages/plate4/plate4' })
    }
  },

  /**
   * 检查并弹出版块介绍或发帖自查要求提示弹窗 (朵朵同款)
   */
  checkTipModal(topic) {
    return postImage.checkTipModal.call(this, { postService, userService, createIdentityMaskMethods, themeService }, topic)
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
   * 点击定位图标，选择位置 (朵朵 1:1，含 scope.userLocation 授权检测与引导)
   */
  onChooseLocationTap() {
    const that = this

    // 朵朵 1:1 交互：已定位时再次点击定位图标直接取消定位并变回默认灰色，未定位时唤起地图选点
    if (this.data.locationName) {
      this.removeLocation()
      wx.showToast({ title: '已取消定位', icon: 'none' })
      return
    }

    const promptOpenSetting = () => {
      wx.showModal({
        title: '需要位置权限',
        content: '开启位置权限后，可在发帖时选择您所在的校区、建筑或周边地点',
        confirmText: '去开启',
        confirmColor: '#384f8f',
        showCancel: true,
        success(modalRes) {
          if (modalRes.confirm && typeof wx.openSetting === 'function') {
            wx.openSetting({
              success(setRes) {
                if (setRes && setRes.authSetting && setRes.authSetting['scope.userLocation']) {
                  doChooseLocation()
                }
              }
            })
          }
        }
      })
    }

    const doChooseLocation = () => {
      wx.chooseLocation({
        success(res) {
          if (res && res.name) {
            const locObj = {
              name: res.name,
              address: res.address || res.name,
              latitude: Number(res.latitude) || 0,
              longitude: Number(res.longitude) || 0
            }
            that.setData({
              location: locObj,
              locationName: res.name,
              receiver_address: res.address || res.name,
              latitude: locObj.latitude,
              longitude: locObj.longitude
            })
            wx.showToast({ title: '已定位：' + res.name, icon: 'none' })
          }
        },
        fail(err) {
          const errMsg = (err && err.errMsg) ? err.errMsg : ''
          // 用户在微信地图界面主动关闭或点击取消
          if (errMsg.includes('cancel')) {
            return
          }
          // 用户未授权或拒绝了位置权限
          if (errMsg.includes('auth deny') || errMsg.includes('authorize:fail')) {
            promptOpenSetting()
            return
          }
          // 其他异常：给出明确轻量提示，避免前端静默无反馈
          wx.showToast({
            title: errMsg ? '定位异常: ' + errMsg : '无法打开地图选点',
            icon: 'none',
            duration: 2500
          })
        }
      })
    }

    if (typeof wx.getSetting === 'function') {
      wx.getSetting({
        success(res) {
          const auth = (res && res.authSetting) ? res.authSetting['scope.userLocation'] : undefined
          if (auth === false) {
            promptOpenSetting()
          } else {
            doChooseLocation()
          }
        },
        fail() {
          doChooseLocation()
        }
      })
    } else {
      doChooseLocation()
    }
  },

  /**
   * 清除已选位置
   */
  removeLocation() {
    this.setData({
      location: null,
      locationName: '',
      receiver_address: '',
      latitude: 0,
      longitude: 0
    })
  },

  /**
   * 表情面板显隐切换（对齐评论区表情面板组件）
   */
  toggleEmojiPanel() {
    this.setData({
      showEmojiPanel: !this.data.showEmojiPanel
    })
  },

  closeEmojiPanel() {
    if (this.data.showEmojiPanel) {
      this.setData({ showEmojiPanel: false })
    }
  },

  onFaceTap() {
    this.toggleEmojiPanel()
  },

  onSelectEmoji(e) {
    const emoji = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.emoji
    if (!emoji) return
    const curText = this.data.wbnr || ''
    const newText = curText + emoji
    this.setData({
      wbnr: newText,
      sy: newText.length + '/599'
    })
    if (typeof recordUsedEmoji === 'function') {
      recordUsedEmoji(emoji)
      this.setData({
        usedEmojiGroups: getUsedEmojiGroups()
      })
    }
  },

  /**
   * 表情面板退格删除键 (1:1 复用评论区退格逻辑)
   */
  onDeleteEmoji() {
    const currentText = this.data.wbnr || ''
    if (!currentText) return
    const { text: updatedText } = deleteAtCursor(currentText, currentText.length)
    this.setData({
      wbnr: updatedText,
      sy: updatedText.length + '/599'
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
