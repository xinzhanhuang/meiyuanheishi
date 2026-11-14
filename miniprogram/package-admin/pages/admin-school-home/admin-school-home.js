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
    pinQuota: {}, currentPin: null, pinHistory: [], pinLoading: true,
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
      const [dash, pinRes] = await Promise.all([
        adminService.getOperationsDashboard(this.data.schoolId).catch(() => null),
        adminService.listHostPinHistory(this.data.schoolId).catch(() => null)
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
      this.setData({
        loading: false,
        schoolName: selected.schoolName || selected.name || this.data.schoolName,
        metrics: {
          users: Number(users.totalUsers || users.userCount || 0),
          posts: Number(content.totalPosts || content.postCount || 0),
          reports: Number(governance.pendingReports || governance.reportCount || 0),
          appeals: Number(governance.pendingAppeals || governance.appealCount || 0)
        },
        pinQuota,
        currentPin,
        pinHistory,
        pinLoading: false
      })
      this.applyTitle(this.data.schoolName)
    } catch (_) {
      this.setData({ loading: false, pinLoading: false })
    }
  },

  viewPinPost() {
    const id = this.data.currentPin && this.data.currentPin.postId
    if (!id) return
    wx.navigateTo({ url: `/pages/plate2/plate2?id=${encodeURIComponent(id)}&schoolId=${encodeURIComponent(this.data.schoolId)}` })
  },

  previewPinImage(e) {
    const ds = (e.currentTarget && e.currentTarget.dataset) || {}
    if (ds.urls && ds.urls.length && typeof wx.previewImage === 'function') {
      wx.previewImage({ current: ds.current || ds.urls[0], urls: ds.urls })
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
    wx.navigateTo({ url: scope.buildUrl('/package-admin/pages/admin-operation/admin-operation', this.data.schoolId) })
  }
})
