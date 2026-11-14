const adminService = require('../../../services/admin-service')
const session = require('../../common/admin-session')
const scope = require('../../common/admin-scope')

Page({
  data: {
    ready: false,
    loading: true,
    schoolId: '',
    schoolName: '',
    metrics: { users: 0, posts: 0, reports: 0, appeals: 0 },
    governancePending: 0, operationPending: 0,
    pinQuota: {}, currentPin: null, pinHistory: [], pinLoading: true,
    currentAnnouncement: null, announcementsLoading: true,
    smallHostMonthlyProgress: null, bigHostMonthlyProgress: null, showAssessmentRules: false,
    announcementHistory: [], announcementHistoryShow: false, announcementHistoryLoading: false, announcementHistoryHasMore: false, announcementHistorySkip: 0, announcementHistoryTotal: 0,
    pinHistoryShow: false, pinHistoryVisible: 10,
    announcementModal: { show: false, mode: 'create', form: { title: '', content: '' } },
    roleInfo: null
  },
  onLoad(options) {
    this._options = options || {}
    this.bootstrap()
  },
  async onPullDownRefresh() {
    await this.loadSummary()
    if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh()
  },
  async bootstrap() {
    const roleInfo = await session.load().catch(() => null)
    if (!roleInfo) {
      wx.redirectTo({ url: '/package-admin/pages/admin-workbench/admin-workbench' })
      return
    }
    const resolved = scope.resolve(this._options, roleInfo)
    if (!resolved || !resolved.schoolId) {
      wx.redirectTo({ url: '/package-admin/pages/admin-workbench/admin-workbench' })
      return
    }
    scope.rememberSchool(resolved)
    this.setData({ ready: true, roleInfo, schoolId: resolved.schoolId, schoolName: resolved.name })
    this.applyTitle(resolved.name)
    await this.loadSummary()
  },
  async loadSummary() {
    this.setData({ loading: true })
    try {
      const isHq = Boolean(this.data.roleInfo && (this.data.roleInfo.isHq || this.data.roleInfo.role === 'hq_admin'))
      const bigPromise = (this.data.roleInfo && this.data.roleInfo.isBigHost)
        ? adminService.getBigHostMonthlyProgress(this.data.schoolId).catch(() => null)
        : Promise.resolve(null)
      const smallHost = Boolean(this.data.roleInfo && this.data.roleInfo.isSmallHost && !this.data.roleInfo.isBigHost)
      const smallPromise = smallHost
        ? adminService.getSmallHostMonthlyProgress(this.data.schoolId).catch(() => null)
        : Promise.resolve(null)
      const suggestionsPromise = smallHost
        ? adminService.listMyHostSuggestions(this.data.schoolId).catch(() => ({ suggestions: [] }))
        : Promise.resolve({ suggestions: [] })
      const annPromise = isHq
        ? adminService.listSchoolAnnouncementsAdmin(this.data.schoolId, 0, 20).catch(() => null)
        : Promise.resolve(null)
      const [dash, pinRes, annRes, bigProgress, smallProgress, suggestionsRes] = await Promise.all([
        adminService.getOperationsDashboard(this.data.schoolId).catch(() => null),
        adminService.listHostPinHistory(this.data.schoolId).catch(() => null),
        annPromise,
        bigPromise,
        smallPromise,
        suggestionsPromise
      ])
      const selected = (dash && (dash.selectedSchool || dash)) || {}
      const pinData = (pinRes && pinRes.data) || pinRes || {}
      const pinHistory = (pinData.history || []).map(item => Object.assign({}, item, {
        createdAtText: item.createdAt ? new Date(Number(item.createdAt)).toLocaleString() : '',
        expiresAtText: item.expiresAt ? new Date(Number(item.expiresAt)).toLocaleString() : ''
      }))
      let currentPin = pinData.currentPin || null
      if (currentPin) {
        currentPin = Object.assign({}, currentPin, {
          expiresAtText: currentPin.expiresAt ? new Date(Number(currentPin.expiresAt)).toLocaleString() : ''
        })
      }
      const pinQuota = {
        role: pinData.actorRole || (this.data.roleInfo && this.data.roleInfo.role) || '',
        limit: pinData.weeklyLimit,
        used: pinData.weeklyUsed || 0,
        remaining: pinData.weeklyRemaining
      }
      const users = selected.userStats || {}
      const content = selected.contentStats || {}
      const governance = selected.governanceStats || {}
      const operation = selected.operationStats || {}
      const governancePending = Number(governance.pendingReports || 0) +
        Number(governance.pendingAppeals || 0) +
        Number(governance.pendingSuggestions || 0)
      const operationPending = isHq ? (Number(operation.pendingApplications || 0) +
        Number(operation.pendingCampusAuth || 0) +
        Number(operation.assessmentErrors || 0)) : 0
      this.setData({
        loading: false,
        schoolName: selected.schoolName || selected.name || this.data.schoolName,
        metrics: {
          users: Number(users.totalUsers || users.userCount || 0),
          posts: Number(content.totalPosts || content.postCount || 0),
          reports: Number(governance.pendingReports || 0),
          appeals: Number(governance.pendingAppeals || 0)
        },
        governancePending,
        operationPending,
        pinQuota,
        currentPin,
        pinHistory,
        pinLoading: false,
        bigHostMonthlyProgress: bigProgress || null,
        smallHostMonthlyProgress: smallProgress || null,
        myGrowth: (dash && dash.myGrowth) || {},
        myContributions: (dash && dash.myContributions) || {},
        mySuggestions: ((suggestionsRes && suggestionsRes.suggestions) || []).map(item => Object.assign({}, item, {
          createdAtFormatted: item.createdAt ? new Date(Number(item.createdAt)).toLocaleString() : ''
        })),
        currentAnnouncement: (() => {
          const list = (annRes && annRes.announcements) || []
          return list.find(item => item && item.status === 'active') || null
        })(),
        announcementsLoading: false
      })
      this.applyTitle(this.data.schoolName)
    } catch (_) {
      this.setData({ loading: false, pinLoading: false, announcementsLoading: false })
    }
  },

  noop() {},

  viewPinPost(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const id = ds.postid || (this.data.currentPin && this.data.currentPin.postId)
    if (!id) return
    wx.navigateTo({ url: `/pages/plate2/plate2?id=${encodeURIComponent(id)}&schoolId=${encodeURIComponent(this.data.schoolId)}` })
  },

  previewPinImage(e) {
    const ds = (e.currentTarget && e.currentTarget.dataset) || {}
    if (ds.urls && ds.urls.length && typeof wx.previewImage === 'function') {
      wx.previewImage({ current: ds.current || ds.urls[0], urls: ds.urls })
    }
  },

  async openAnnouncementHistory() {
    this.setData({ announcementHistoryShow: true, announcementHistory: [], announcementHistorySkip: 0, announcementHistoryHasMore: true, announcementHistoryTotal: 0 })
    await this.loadAnnouncementHistory(true)
  },

  closeAnnouncementHistory() {
    this.setData({ announcementHistoryShow: false })
  },

  async loadAnnouncementHistory(reset) {
    if (this.data.announcementHistoryLoading) return
    const skip = reset ? 0 : this.data.announcementHistorySkip
    this.setData({ announcementHistoryLoading: true })
    try {
      const res = await adminService.listSchoolAnnouncementsAdmin(this.data.schoolId, skip, 20)
      const list = (res.announcements || []).map(item => Object.assign({}, item, {
        createdAtText: item.createdAt ? new Date(Number(item.createdAt)).toLocaleString() : ''
      }))
      this.setData({
        announcementHistory: reset ? list : this.data.announcementHistory.concat(list),
        announcementHistorySkip: skip + list.length,
        announcementHistoryHasMore: Boolean(res.hasMore),
        announcementHistoryTotal: res.total || (skip + list.length),
        announcementHistoryLoading: false
      })
    } catch (_) {
      this.setData({ announcementHistoryLoading: false, announcementHistoryHasMore: false })
    }
  },

  loadMoreAnnouncementHistory() {
    if (this.data.announcementHistoryHasMore) this.loadAnnouncementHistory(false)
  },

  openPinHistory() {
    this.setData({ pinHistoryShow: true, pinHistoryVisible: 10 })
  },

  closePinHistory() {
    this.setData({ pinHistoryShow: false })
  },

  loadMorePinHistory() {
    if (this.data.pinHistoryVisible >= this.data.pinHistory.length) return
    this.setData({ pinHistoryVisible: this.data.pinHistoryVisible + 10 })
  },

  openAssessmentRules() { this.setData({ showAssessmentRules: true }) },
  viewSuggestionPost(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    if (!ds.id) return
    wx.navigateTo({ url: `/pages/plate2/plate2?id=${encodeURIComponent(ds.id)}&schoolId=${encodeURIComponent(ds.schoolid || this.data.schoolId)}` })
  },
  previewSuggestionImage(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    if (ds.urls && ds.urls.length && typeof wx.previewImage === 'function') {
      wx.previewImage({ current: ds.current || ds.urls[0], urls: ds.urls })
    }
  },
  closeAssessmentRules() { this.setData({ showAssessmentRules: false }) },
  openCreateAnnouncement() {
    this.setData({ announcementModal: { show: true, mode: 'create', form: { title: '', content: '' } } })
  },

  openEditAnnouncement(e) {
    const id = e.currentTarget.dataset.id
    const list = Array.isArray(this.data.announcementHistory) ? this.data.announcementHistory : []
    const item = list.find(a => a && (a._id || a.id) === id) ||
      (this.data.currentAnnouncement && (this.data.currentAnnouncement._id || this.data.currentAnnouncement.id) === id ? this.data.currentAnnouncement : null)
    if (!item) return
    this.setData({ announcementModal: { show: true, mode: 'edit', form: { title: item.title || '', content: item.content || '', announcementId: id } } })
  },

  closeAnnouncement() {
    this.setData({ announcementModal: { show: false, mode: 'create', form: { title: '', content: '' } } })
  },

  onAnnouncementInput(e) {
    const detail = e.detail || {}
    const form = Object.assign({}, this.data.announcementModal.form)
    form[detail.field] = detail.value
    this.setData({ announcementModal: Object.assign({}, this.data.announcementModal, { form }) })
  },

  async submitAnnouncement() {
    const modal = this.data.announcementModal
    if (!modal.form.title || !modal.form.content) {
      wx.showToast({ title: '标题和正文必填', icon: 'none' })
      return
    }
    try {
      if (modal.mode === 'edit') {
        await adminService.updateSchoolAnnouncement({ announcementId: modal.form.announcementId, title: modal.form.title, content: modal.form.content })
      } else {
        await adminService.createSchoolAnnouncement({ schoolId: this.data.schoolId, title: modal.form.title, content: modal.form.content })
      }
      wx.showToast({ title: '已保存', icon: 'success' })
      this.closeAnnouncement()
      this.loadSummary()
      if (this.data.announcementHistoryShow) this.loadAnnouncementHistory(true)
    } catch (_) {
      wx.showToast({ title: '保存失败', icon: 'none' })
    }
  },

  async toggleAnnouncement(e) {
    const { id, status } = e.currentTarget.dataset
    if (!id) return
    try {
      await adminService.setSchoolAnnouncementStatus(id, status, status === 'offline' ? '院校下线' : '重新上线')
      wx.showToast({ title: '已更新', icon: 'success' })
      this.loadSummary()
      if (this.data.announcementHistoryShow) this.loadAnnouncementHistory(true)
    } catch (_) {
      wx.showToast({ title: '操作失败', icon: 'none' })
    }
  },

  cancelPin() {
    const pin = this.data.currentPin
    if (!pin || !pin.postId) return
    wx.showModal({
      title: '结束置顶',
      content: '确定结束当前生效的置顶吗？',
      success: async res => {
        if (!res.confirm) return
        try {
          await adminService.cancelHostPin(pin.postId, this.data.schoolId)
          wx.showToast({ title: '已结束置顶', icon: 'success' })
          this.loadSummary()
        } catch (_) {
          wx.showToast({ title: '操作失败', icon: 'none' })
        }
      }
    })
  },

  applyTitle(name) {
    if (!name) return
    if (typeof wx.setNavigationBarTitle === 'function') {
      wx.setNavigationBarTitle({ title: String(name) })
    }
  },

  back() { wx.navigateBack() },
  openGovernance() {
    wx.navigateTo({ url: scope.buildUrl('/package-admin/pages/admin-governance/admin-governance', this.data.schoolId) })
  },
  openOperation() {
    wx.navigateTo({ url: scope.buildUrl('/package-admin/pages/admin-operation/admin-operation', this.data.schoolId, { name: this.data.schoolName }) })
  }
})
