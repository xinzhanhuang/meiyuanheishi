const app = getApp()
const schoolHomeService = require('../../services/school-home-service')
const adminService = require('../../services/admin-service')
const contributionService = require('../../services/school-contribution-service')

Page({
  data: {
    loading: true, error: '', school: null, announcements: [], communityQrCode: '',
    canSwitchSchool: false,
    hosts: [], hostsKnown: false, hasBigHost: false, showApplyModal: false, applyContact: 'blackmarket_admin',
    showAnnouncementModal: false, activeAnnouncement: null,
    myApplication: null, showApplyForm: false,
    applyForm: { contact: '', reason: '', commitment: '' },
    submittingApply: false,
    contributionLoading: false, contributionError: '', contribution: null,
    showContributionList: false
  },

  onLoad() { this._skipNextShow = true; this.loadSchool() },
  onShow() {
    try { require('../../utils/theme').applyThemeToPage(this) } catch (_) {}
    if (this._skipNextShow) { this._skipNextShow = false; return }
    if (this.data.school && this.data.school.id !== app.getCurrentSchoolId()) this.loadSchool()
    else if (this.data.school && this._contributionDay !== contributionService.beijingDay()) this.loadContribution(this.data.school.id)
  },

  loadSchool() {
    const loadId = (this._loadId || 0) + 1
    this._loadId = loadId
    const schoolService = require('../../services/school-service')
    const catalogNow = (typeof app.getSchools === 'function' ? app.getSchools() : app.schools) || {}
    const canSwitchNow = Object.values(catalogNow).filter(s => s && s.id && ['active', 'preparing', 'paused'].includes(s.status)).length > 1
    const instantSchool = typeof schoolHomeService.currentSchool === 'function'
      ? schoolHomeService.currentSchool(app)
      : null
    const cachedHome = instantSchool && app && app._schoolHomeCache && app._schoolHomeCache[instantSchool.id]
    if (instantSchool) {
      const rawQr = String(
        (cachedHome && cachedHome.communityQrCode) ||
        instantSchool.communityQrCode || instantSchool.imageUrl || instantSchool.image || instantSchool.qrCode || ''
      ).trim()
      const localQr = typeof schoolService.getCachedCommunityQrCode === 'function'
        ? (schoolService.getCachedCommunityQrCode(instantSchool.id, rawQr) || rawQr)
        : rawQr
      const instantHosts = (cachedHome && Array.isArray(cachedHome.hosts)) ? cachedHome.hosts : []
      this.setData({
        loading: false,
        error: '',
        school: instantSchool,
        canSwitchSchool: canSwitchNow,
        announcements: (cachedHome && Array.isArray(cachedHome.announcements)) ? cachedHome.announcements : [],
        communityQrCode: localQr,
        hosts: instantHosts,
        hostsKnown: cachedHome ? cachedHome.hostsKnown !== false : false,
        hasBigHost: instantHosts.some(item => item.role === 'big_host')
      })
      if (instantSchool.name && typeof wx !== 'undefined' && typeof wx.setNavigationBarTitle === 'function') {
        try { wx.setNavigationBarTitle({ title: instantSchool.name }).catch(() => {}) } catch (_) {}
      }
    } else {
      this.setData({ loading: true, error: '', school: null, announcements: [], communityQrCode: '', hosts: [], hostsKnown: false, hasBigHost: false })
    }
    return schoolHomeService.load(app).then(result => {
      if (loadId !== this._loadId) return
      if (result.school && result.school.id !== app.getCurrentSchoolId()) return this.loadSchool()
      if (!result.school) {
        this.setData({ loading: false, error: '当前学校不存在或未开放' })
        return
      }
      const rawCommunityQr = result.communityQrCode || (result.school && (result.school.imageUrl || result.school.image || result.school.communityQrCode)) || ''
      const resolvedQr = (typeof schoolService.getCachedCommunityQrCode === 'function'
        ? schoolService.getCachedCommunityQrCode(result.school.id, rawCommunityQr)
        : '') || rawCommunityQr
      if (app && typeof app === 'object') {
        if (!app._schoolHomeCache) app._schoolHomeCache = {}
        app._schoolHomeCache[result.school.id] = {
          announcements: result.announcements,
          communityQrCode: rawCommunityQr,
          hosts: result.hosts || [],
          hostsKnown: result.hostsKnown !== false,
          cachedAt: Date.now()
        }
      }
      const freshCatalog = (typeof app.getSchools === 'function' ? app.getSchools() : app.schools) || {}
      const canSwitchAfter = Object.values(freshCatalog).filter(s => s && s.id && ['active', 'preparing', 'paused'].includes(s.status)).length > 1
      this.setData({
        loading: false,
        school: result.school,
        canSwitchSchool: canSwitchAfter,
        announcements: result.announcements,
        communityQrCode: resolvedQr,
        hosts: result.hosts || [],
        hostsKnown: result.hostsKnown !== false,
        hasBigHost: (result.hosts || []).some(item => item.role === 'big_host')
      })
      if (rawCommunityQr && resolvedQr === rawCommunityQr && typeof schoolService.preloadCommunityQrCode === 'function') {
        schoolService.preloadCommunityQrCode(result.school.id, rawCommunityQr).then(localPath => {
          if (localPath && localPath !== this.data.communityQrCode && loadId === this._loadId) {
            this.setData({ communityQrCode: localPath })
          }
        }).catch(() => {})
      }
      // 容错：若本地目录暂无二维码，异步向云端检索实时学校记录兜底
      if (!rawCommunityQr && result.school && result.school.id) {
        try {
          if (typeof schoolService.preloadCommunityQrCode === 'function') {
            schoolService.preloadCommunityQrCode(result.school.id).then(localPath => {
              if (localPath && loadId === this._loadId) {
                this.setData({ communityQrCode: localPath })
              }
            }).catch(() => {})
          }
        } catch (_) {}
      }
      if (result.school && result.school.name && typeof wx !== 'undefined' && typeof wx.setNavigationBarTitle === 'function') {
        try { wx.setNavigationBarTitle({ title: result.school.name }).catch(() => {}) } catch (_) {}
      }
      this.loadContribution(result.school.id)
    }).catch(error => {
      if (loadId !== this._loadId) return
      console.warn('加载学校主页失败', error)
      if (!this.data.school) {
        this.setData({ loading: false, error: '学校信息加载失败，请重试' })
        wx.showToast({ title: '学校信息加载失败', icon: 'none' })
      }
    })
  },

  loadContribution(schoolId) {
    const day = contributionService.beijingDay()
    this._contributionDay = day
    this.setData({ contributionLoading: true, contributionError: '', contribution: null, showContributionList: false })
    return contributionService.getRanking(schoolId).then(result => {
      if (!this.data.school || this.data.school.id !== schoolId) return
      this.setData({ contributionLoading: false, contribution: result })
    }).catch(() => {
      if (!this.data.school || this.data.school.id !== schoolId) return
      this.setData({ contributionLoading: false, contributionError: '贡献榜暂时无法加载' })
    })
  },
  showContributionList() { this.setData({ showContributionList: true }) },
  closeContributionList() { this.setData({ showContributionList: false }) },

  showApplyModal() {
    const currentSchoolId = (this.data.school && this.data.school.id) || (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : app.currentSchoolId) || ''
    const homeSchoolId = (typeof app.getHomeSchoolId === 'function' ? app.getHomeSchoolId() : (app.homeSchoolId || (app.userInfo && app.userInfo.homeSchoolId))) || ''
    if (!homeSchoolId) {
      if (typeof wx.showModal === 'function') {
        wx.showModal({
          title: '绑定主学校提示',
          content: '主持人仅限本校学生申请，需先绑定常驻主学校。是否前往主页设置？',
          confirmText: '去绑定',
          cancelText: '取消',
          success: res => {
            if (res && res.confirm && typeof wx.switchTab === 'function') {
              wx.switchTab({ url: '/pages/my/wd/wd' })
            }
          }
        })
      } else if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '请先绑定常驻主学校', icon: 'none' })
      }
      return
    }
    if (currentSchoolId && homeSchoolId !== currentSchoolId) {
      if (typeof wx.showModal === 'function') {
        wx.showModal({
          title: '跨校申请提示',
          content: '仅限申请您绑定的常驻主学校。是否切换回主学校查看并申请？',
          confirmText: '切换主校',
          cancelText: '留在本页',
          success: res => {
            if (res && res.confirm) {
              if (typeof app.setCurrentSchoolId === 'function') {
                app.setCurrentSchoolId(homeSchoolId)
              }
              this.loadSchool()
            }
          }
        })
      } else if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '仅允许申请常驻主学校', icon: 'none' })
      }
      return
    }

    // 尝试自动预填联系方式
    const user = app.userInfo || {}
    const defaultContact = this.data.applyForm.contact || user.phone || (user.userinfo && user.userinfo.phone) || ''
    if (defaultContact && !this.data.applyForm.contact) {
      this.setData({ 'applyForm.contact': defaultContact })
    }

    this.setData({ showApplyModal: true, showApplyForm: true })
    if (typeof wx.showLoading === 'function') wx.showLoading({ title: '查询申请中…' })
    if (adminService && typeof adminService.getMyHostApplication === 'function') {
      adminService.getMyHostApplication(currentSchoolId).then(res => {
        if (typeof wx.hideLoading === 'function') wx.hideLoading()
        const appRecord = res && (res.application || (res.data && res.data.application))
        this.setData({
          myApplication: appRecord || null,
          showApplyForm: !appRecord
        })
      }).catch(err => {
        if (typeof wx.hideLoading === 'function') wx.hideLoading()
        this.setData({
          myApplication: null,
          showApplyForm: true
        })
      })
    }
  },
  copyApplyContact() {
    const contact = this.data.applyContact || 'blackmarket_admin'
    if (typeof wx.setClipboardData === 'function') {
      wx.setClipboardData({
        data: contact,
        success: () => (typeof wx.showToast === 'function') && wx.showToast({ title: '微信已复制，请添加并备注申请学校', icon: 'none' })
      })
    }
  },
  closeApplyModal() {
    this.setData({
      showApplyModal: false,
      showApplyForm: false
    })
  },
  switchApplyToForm() {
    this.setData({ showApplyForm: true })
  },
  inputApplyContact(e) {
    this.setData({ 'applyForm.contact': (e.detail.value || '').trim() })
  },
  inputApplyReason(e) {
    this.setData({ 'applyForm.reason': (e.detail.value || '').trim() })
  },
  inputApplyCommitment(e) {
    this.setData({ 'applyForm.commitment': (e.detail.value || '').trim() })
  },
  submitHostApplication() {
    const schoolId = this.data.school && this.data.school.id
    const { contact, reason } = this.data.applyForm
    const commitment = (this.data.applyForm.commitment || reason || '').trim()
    if (!contact) {
      return wx.showToast({ title: '请填写联系方式', icon: 'none' })
    }
    if (!reason) {
      return wx.showToast({ title: '请填写申请理由与说明', icon: 'none' })
    }

    this.setData({ submittingApply: true })
    return adminService.submitHostApplication(schoolId, { contact, reason, commitment: commitment || reason, appliedRole: 'small_host' }).then(res => {
      this.setData({ submittingApply: false })
      wx.showToast({ title: '申请已提交', icon: 'success' })
      const newApp = {
        schoolId,
        appliedRole: 'small_host',
        contact,
        reason,
        commitment: commitment || reason,
        status: 'pending',
        createdAt: Date.now()
      }
      this.setData({
        myApplication: newApp,
        showApplyForm: false
      })
    }).catch(err => {
      this.setData({ submittingApply: false })
      const msg = (err && (err.message || err.errMsg)) || '提交失败，请重试'
      wx.showModal({ title: '申请提示', content: msg, showCancel: false })
    })
  },
  browsePosts() { wx.switchTab({ url: '/pages/index/index' }) },
  chooseSchool() {
    const catalog = (typeof app.getSchools === 'function' ? app.getSchools() : app.schools) || {}
    const selectableCount = Object.values(catalog).filter(s => s && s.id && ['active', 'preparing', 'paused'].includes(s.status)).length
    if (selectableCount <= 1) return
    wx.navigateTo({ url: '/pages/school-selector/school-selector?returnUrl=pages/school-home/school-home' })
  },
  previewAnnouncementImage() {
    const url = this.data.activeAnnouncement && this.data.activeAnnouncement.imageUrl
    if (url) wx.previewImage({ urls: [url] })
  },
  copySchoolContact() {
    const contact = this.data.school && this.data.school.status === 'preparing'
      ? this.data.school.contact : ''
    if (!contact) return
    wx.setClipboardData({ data: contact,
      success: () => wx.showToast({ title: '联系方式已复制', icon: 'none' }),
      fail: () => wx.showToast({ title: '复制失败，请重试', icon: 'none' }) })
  },
  viewAnnouncementDetail(e) {
    const index = Number(e.currentTarget.dataset.index)
    const item = this.data.announcements && this.data.announcements[index]
    if (!item) return
    const isObj = item && typeof item === 'object'
    const detail = {
      title: isObj ? (item.title || '学校公告') : item,
      content: isObj ? (item.content || item.title || '') : item,
      dateStr: isObj ? (item.dateStr || '') : '',
      publisher: isObj ? (item.publisherRoleTitle || '') : '',
      imageUrl: isObj ? (item.imageUrl || item.img || '') : ''
    }
    this.setData({
      activeAnnouncement: detail,
      showAnnouncementModal: true
    })
  },
  closeAnnouncementModal() {
    this.setData({
      showAnnouncementModal: false,
      activeAnnouncement: null
    })
  },
  goBack() {
    wx.navigateBack({ delta: 1, fail: () => this.browsePosts() })
  },
  preventTouchMove() {}
})
