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
    banForm: { show: false, userId: '', schoolId: '', reason: '' }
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
      if (!roleInfo || roleInfo.role !== 'hq_admin') {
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
      const [home, dash, bans] = await Promise.all([
        adminService.getHqHome(0).catch(() => ({ schools: [] })),
        typeof adminService.getOperationsDashboard === 'function'
          ? adminService.getOperationsDashboard().catch(() => null)
          : Promise.resolve(null),
        adminService.listGlobalBanRequests().catch(() => [])
      ])
      const schools = (home && home.schools) || []
      const overview = (dash && dash.overview) || {}
      const todo = {
        bans: (bans || []).filter(item => item && item.status === 'pending').length,
        reports: schools.reduce((sum, s) => sum + (Number(s.pendingReports) || 0), 0),
        appeals: schools.reduce((sum, s) => sum + (Number(s.pendingAppeals) || 0), 0),
        applications: schools.reduce((sum, s) => sum + (Number(s.pendingApplications) || 0), 0),
        campusAuth: schools.reduce((sum, s) => sum + (Number(s.pendingCampusAuth) || 0), 0)
      }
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
        banRequests: (bans || []).filter(item => item && item.status === 'pending').slice(0, 5),
        pendingBanCount: (bans || []).filter(item => item && item.status === 'pending').length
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
      this.openBanForm()
      setTimeout(() => { wx.pageScrollTo({ selector: '.wb-ban-form', duration: 200 }) }, 50)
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

  openBanForm() {
    this.setData({ banForm: { show: true, userId: '', schoolId: '', reason: '' } })
  },
  closeBanForm() {
    this.setData({ banForm: { show: false, userId: '', schoolId: '', reason: '' } })
  },
  onBanInput(e) {
    const field = (e.currentTarget.dataset && e.currentTarget.dataset.field) || ''
    const form = Object.assign({}, this.data.banForm, { [field]: (e.detail && e.detail.value) || '' })
    this.setData({ banForm: form })
  },
  async submitBanForm() {
    const form = this.data.banForm
    const userId = String(form.userId || '').trim()
    const reason = String(form.reason || '').trim()
    const schoolId = String(form.schoolId || '').trim()
    if (!userId || !reason || !schoolId) return wx.showToast({ title: '用户 ID、学校、理由必填', icon: 'none' })
    try {
      await adminService.createGlobalBanRequest(userId, reason, schoolId)
      wx.showToast({ title: '已提交审核', icon: 'success' })
      this.closeBanForm()
      this.loadAll()
    } catch (_) {
      wx.showToast({ title: '提交失败', icon: 'none' })
    }
  },

  async approveBan(e) {
    const id = e.currentTarget.dataset.id
    if (!id || this.data.loading) return
    wx.showModal({
      title: '批准全平台封禁',
      editable: true,
      placeholderText: '填写审批理由',
      success: async res => {
        if (!res.confirm) return
        try {
          await adminService.approveGlobalBan(id, res.content || '总部审核通过')
          wx.showToast({ title: '已批准', icon: 'success' })
          this.loadAll()
        } catch (err) {
          wx.showToast({ title: '操作失败', icon: 'none' })
        }
      }
    })
  },

  async rejectBan(e) {
    const id = e.currentTarget.dataset.id
    if (!id || this.data.loading) return
    wx.showModal({
      title: '驳回封禁申请',
      editable: true,
      placeholderText: '填写驳回理由',
      success: async res => {
        if (!res.confirm) return
        try {
          await adminService.rejectGlobalBan(id, res.content || '总部审核驳回')
          wx.showToast({ title: '已驳回', icon: 'success' })
          this.loadAll()
        } catch (err) {
          wx.showToast({ title: '操作失败', icon: 'none' })
        }
      }
    })
  },

  viewUser(e) {
    const userId = e.currentTarget.dataset.userid
    if (userId) wx.navigateTo({ url: `/pages/user-home/user-home?userId=${encodeURIComponent(userId)}` })
  },

  retry() { this.loadAll() }
})
