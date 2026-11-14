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
      const dash = await adminService.getOperationsDashboard(this.data.schoolId).catch(() => null)
      const selected = (dash && (dash.selectedSchool || dash)) || {}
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
        }
      })
      this.applyTitle(this.data.schoolName)
    } catch (_) {
      this.setData({ loading: false })
    }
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
