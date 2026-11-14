const adminService = require('../../../services/admin-service')
const session = require('../../common/admin-session')
const scope = require('../../common/admin-scope')

Page({
  data: {
    ready: false,
    loading: true,
    error: '',
    roleInfo: null,
    metrics: { totalUsers: 0, todayActiveUsers: 0, totalPosts: 0, totalSchools: 0 },
    todo: { bans: 0, reports: 0, appeals: 0, applications: 0, campusAuth: 0 },
    schools: [],
    hasMore: false,
    nextSkip: 0,
    banRequests: [],
    pendingBanCount: 0,
    showBanSheet: false
  },

  onLoad() {
    this.bootstrap()
  },

  async onPullDownRefresh() {
    await this.loadAll()
    if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh()
  },

  async bootstrap() {
    try {
      const roleInfo = await session.load()
      if (!roleInfo) {
        wx.redirectTo({ url: '/package-admin/pages/admin-governance/admin-governance' })
        return
      }
      if (roleInfo.role !== 'hq_admin') {
        const hostedSchoolId = (roleInfo.schoolIds || [])[0]
        if ((roleInfo.isBigHost || roleInfo.isSmallHost) && hostedSchoolId) {
          scope.rememberSchool({ schoolId: hostedSchoolId, name: '' })
          wx.redirectTo({ url: `/package-admin/pages/admin-school-home/admin-school-home?schoolId=${encodeURIComponent(hostedSchoolId)}` })
          return
        }
        wx.redirectTo({ url: '/package-admin/pages/admin-governance/admin-governance' })
        return
      }
      this.setData({ ready: true, roleInfo })
      await this.loadAll()
    } catch (err) {
      this.setData({ loading: false, error: '工作台加载失败，请重试' })
    }
  },

  async loadAll() {
    this.setData({ loading: true, error: '' })
    try {
      const [home, dash, bans, todoSummary] = await Promise.all([
        adminService.getHqHome(0).catch(() => ({ schools: [] })),
        typeof adminService.getOperationsDashboard === 'function'
          ? adminService.getOperationsDashboard().catch(() => null)
          : Promise.resolve(null),
        adminService.listGlobalBanRequests().catch(() => []),
        typeof adminService.getAdminTodoSummary === 'function'
          ? adminService.getAdminTodoSummary().catch(() => null)
          : Promise.resolve(null)
      ])
      const schools = (home && home.schools) || []
      const overview = (dash && dash.overview) || {}
      const fallbackTodo = {
        bans: (bans || []).filter(item => item && item.status === 'pending').length,
        reports: schools.reduce((sum, s) => sum + (Number(s.pendingReports) || 0), 0),
        appeals: schools.reduce((sum, s) => sum + (Number(s.pendingAppeals) || 0), 0),
        applications: schools.reduce((sum, s) => sum + (Number(s.pendingApplications) || 0), 0),
        campusAuth: schools.reduce((sum, s) => sum + (Number(s.pendingCampusAuth) || 0), 0)
      }
      const todo = todoSummary ? {
        bans: Number(todoSummary.bans) || 0,
        reports: Number(todoSummary.reports) || 0,
        appeals: Number(todoSummary.appeals) || 0,
        applications: Number(todoSummary.applications) || 0,
        campusAuth: Number(todoSummary.campusAuth) || 0
      } : fallbackTodo
      const pendingBans = (bans || []).filter(item => item && item.status === 'pending')
      this.setData({
        loading: false,
        metrics: {
          totalUsers: Number(overview.totalUsers) || 0,
          todayActiveUsers: Number(overview.todayActiveUsers) || 0,
          totalPosts: Number(overview.totalPosts) || 0,
          totalSchools: Number(overview.totalSchools) || schools.length
        },
        todo,
        schools,
        hasMore: Boolean(home && home.hasMore),
        nextSkip: Number(home && home.nextSkip) || schools.length,
        banRequests: pendingBans,
        pendingBanCount: pendingBans.length
      })
    } catch (err) {
      this.setData({ loading: false, error: '数据加载失败，请下拉重试' })
    }
  },

  async loadMoreSchools() {
    if (this.data.loading || !this.data.hasMore) return
    try {
      const res = await adminService.getHqHome(this.data.nextSkip)
      const more = (res && res.schools) || []
      this.setData({
        schools: this.data.schools.concat(more),
        hasMore: Boolean(res && res.hasMore),
        nextSkip: Number(res && res.nextSkip) || (this.data.nextSkip + more.length)
      })
    } catch (_) {}
  },

  openSchool(e) {
    const ds = e.currentTarget.dataset || {}
    if (!ds.schoolid) return
    scope.rememberSchool({ schoolId: ds.schoolid, name: ds.name })
    wx.navigateTo({ url: `/package-admin/pages/admin-school-home/admin-school-home?schoolId=${encodeURIComponent(ds.schoolid)}` })
  },

  openTodo(e) {
    const type = (e.currentTarget.dataset && e.currentTarget.dataset.type) || ''
    if (!type) return
    if (type === 'bans') {
      this.setData({ showBanSheet: true })
      return
    }
    const pick = (field) => this.data.schools
      .filter(item => Number(item[field]) > 0)
      .sort((a, b) => Number(b[field]) - Number(a[field]))[0]
    let school = null
    let url = ''
    if (type === 'reports') {
      school = pick('pendingReports')
      if (school) url = `/package-admin/pages/admin-governance/admin-governance?schoolId=${encodeURIComponent(school.schoolId)}&tab=1`
    } else if (type === 'appeals') {
      school = pick('pendingAppeals')
      if (school) url = `/package-admin/pages/admin-governance/admin-governance?schoolId=${encodeURIComponent(school.schoolId)}&tab=2`
    } else if (type === 'applications') {
      school = pick('pendingApplications')
      if (school) url = `/package-admin/pages/admin-operation/admin-operation?schoolId=${encodeURIComponent(school.schoolId)}&tab=review`
    } else if (type === 'campusAuth') {
      school = pick('pendingCampusAuth')
      if (school) url = `/package-admin/pages/admin-operation/admin-operation?schoolId=${encodeURIComponent(school.schoolId)}&tab=review`
    }
    if (school) scope.rememberSchool({ schoolId: school.schoolId, name: school.name })
    if (url) wx.navigateTo({ url })
  },

  openAiOperations() {
    wx.navigateTo({ url: '/package-admin/pages/ai-operations/ai-operations' })
  },

  openAudit() {
    wx.navigateTo({ url: '/package-admin/pages/admin-audit/admin-audit' })
  },

  openSchools() {
    wx.navigateTo({ url: '/package-admin/pages/admin-schools/admin-schools' })
  },

  closeBanSheet() { this.setData({ showBanSheet: false }) },
  viewBanUser(e) {
    const userId = (e.detail && e.detail.userId) || ''
    if (userId) wx.navigateTo({ url: `/pages/user-home/user-home?userId=${encodeURIComponent(userId)}` })
  },
  previewBanImage(e) {
    const detail = (e.detail || {})
    if (detail.urls && detail.urls.length && typeof wx.previewImage === 'function') {
      wx.previewImage({ current: detail.current || detail.urls[0], urls: detail.urls })
    }
  },

  async approveBan(e) {
    const id = (e.detail && e.detail.id) || (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id)
    if (!id || this._banBusy) return
    this._banBusy = true
    wx.showLoading({ title: '处理中', mask: true })
    try {
      await adminService.approveGlobalBan(id, '总部审核通过')
      wx.hideLoading()
      wx.showToast({ title: '已批准封禁', icon: 'success' })
      await this.loadAll()
      if (this.data.pendingBanCount === 0) this.setData({ showBanSheet: false })
    } catch (_) {
      wx.hideLoading()
      wx.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      this._banBusy = false
    }
  },

  async rejectBan(e) {
    const id = (e.detail && e.detail.id) || (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id)
    if (!id || this._banBusy) return
    this._banBusy = true
    wx.showLoading({ title: '处理中', mask: true })
    try {
      await adminService.rejectGlobalBan(id, '总部审核驳回')
      wx.hideLoading()
      wx.showToast({ title: '已驳回', icon: 'none' })
      await this.loadAll()
      if (this.data.pendingBanCount === 0) this.setData({ showBanSheet: false })
    } catch (_) {
      wx.hideLoading()
      wx.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      this._banBusy = false
    }
  },

  viewUser(e) {
    const userId = e.currentTarget.dataset.userid
    if (userId) wx.navigateTo({ url: `/pages/user-home/user-home?userId=${encodeURIComponent(userId)}` })
  },

  retry() { this.loadAll() }
})
