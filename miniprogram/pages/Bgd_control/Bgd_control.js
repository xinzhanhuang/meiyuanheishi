const app = getApp()
const adminService = require('../../services/admin-service')
const { getCloudEnvId } = require('../../config/cloud-env')

function schoolCatalog() {
  const catalog = app.getSchools ? app.getSchools() : {}
  return Array.isArray(catalog) ? catalog : Object.keys(catalog || {}).map(id => Object.assign({ id }, catalog[id] || {}))
}
function schoolIdOf(school) { return school && (school.id || school.schoolId || school._id) }

Page({
  data: { search: '', userList: [], filteredUserList: [], skip: 0, limit: 20,
    isLoading: false, contextLoading: false, contextReady: false, contextError: '', canListUsers: false,
    roleLabel: '', currentSchoolName: '', schools: [], schoolNames: [], currentSchoolId: '',
    canSwitchSchool: false, permissions: {}, showStats: false,
    totalUsers: 0, todayLoginUsers: 0, pendingPosts: 0, pendingReports: 0, cards: [] },

  onLoad() { this._skipNextShow = true; this.loadContext() },
  onShow() { if (this._skipNextShow) { this._skipNextShow = false; return } this.loadContext(this.data.currentSchoolId) },

  loadContext(preferredSchoolId) {
    this.setData({ contextLoading: true, contextReady: false, contextError: '', cards: [] })
    return adminService.getAdminContext(preferredSchoolId).then(ctx => {
      const v2 = ctx.v2 || {}
      const hq = ctx.role === 'super_admin' || v2.isHqAdmin === true
      const catalog = schoolCatalog()
      const hasLegacyRole = ['super_admin', 'school_admin', 'school_moderator'].includes(ctx.role)
      const oldIds = hasLegacyRole && Array.isArray(ctx.schoolIds) ? ctx.schoolIds.filter(id => id !== '*') : []
      const hostIds = (v2.schools || []).map(item => item.schoolId)
      const allowedIds = hq ? catalog.map(schoolIdOf).filter(Boolean) : Array.from(new Set([...oldIds, ...hostIds]))
      if (!hq && !allowedIds.length) throw new Error('无管理权限')
      const schools = allowedIds.map(id => catalog.find(s => schoolIdOf(s) === id) || { id, name: id })
      const browsed = app.getCurrentSchoolId ? app.getCurrentSchoolId() : ''
      const selectedId = allowedIds.includes(preferredSchoolId) ? preferredSchoolId
        : allowedIds.includes(browsed) ? browsed : allowedIds[0]
      const selectedGrant = (v2.schools || []).find(item => item.schoolId === selectedId)
      const legacySchoolAllowed = ctx.role === 'super_admin' || oldIds.includes(selectedId)
      const permissions = legacySchoolAllowed ? ctx.permissions || [] : []
      const cards = [
        { key: 'content', title: '内容审核', desc: '审核待审帖子', permission: 'reviewPost', url: '/pages/audit-list/audit-list' },
        { key: 'work', title: '采集 / 发布审核', desc: '抓取文章与内容发布', permission: 'reviewPost', url: '/pages/work_manager/work_manager' },
        { key: 'users', title: '用户管理', desc: '查看用户并处理限制', permission: 'listUsers' },
        { key: 'logs', title: '操作日志', desc: '查看管理操作记录', permission: 'listLogs' },
        { key: 'governance', title: '平台治理', desc: '管理员授权、封禁申请与申诉', permission: 'manageAdminRoles', url: '/pages/admin-governance/admin-governance', superOnly: true }
      ].filter(card => (!card.superOnly || ctx.role === 'super_admin') &&
        adminService.hasPermission(permissions, card.permission))
      if (hq) cards.push({ key: 'hosts', title: '主持人管理', desc: '按学校任命与撤职主持人', url: '/pages/admin-governance/admin-governance?tab=3' })
      if (hq || selectedGrant) cards.push({ key: 'host-content', title: '本校已隐藏帖子',
        desc: hq || selectedGrant.role === 'big_host' ? '查看本校已隐藏帖子及可恢复内容' : '查看本校已隐藏帖子',
        url: '/pages/audit-list/audit-list?host=1' })
      const name = (schools.find(s => schoolIdOf(s) === selectedId) || {}).name || selectedId || ''
      const roleLabel = hq ? '总部管理员' : selectedGrant
        ? selectedGrant.role === 'big_host' ? '大主持人' : '小主持人'
        : ctx.role === 'school_admin' ? '学校管理员' : '学校审核员'
      this.setData({ contextLoading: false, contextReady: true, permissions,
        roleLabel, currentSchoolId: selectedId || '', currentSchoolName: name,
        schools, schoolNames: schools.map(s => s.name || schoolIdOf(s)),
        canSwitchSchool: schools.length > 1, cards, showStats: legacySchoolAllowed,
        canListUsers: adminService.hasPermission(permissions, 'listUsers'),
        userList: [], filteredUserList: [], skip: 0 })
      if (!legacySchoolAllowed || !selectedId) return
      return Promise.all([this.loadDashboard(), this.loadData()])
    }).catch(err => {
      let envId = '未识别'
      try { envId = getCloudEnvId() } catch (_) {}
      let isDevelopment = false
      try { isDevelopment = wx.getAccountInfoSync().miniProgram.envVersion === 'develop' } catch (_) {}
      if (isDevelopment) console.warn('管理中心权限请求失败', {
        action: 'getContext', code: err.code || 'UNKNOWN', message: err.message || '',
        requestId: err.requestId || '', envId
      })
      this.setData({ contextLoading: false, contextReady: false,
        contextError: `${err.message || '管理权限加载失败，请重试'}${isDevelopment ? `（错误码：${err.code || 'UNKNOWN'}；环境：${envId}）` : ''}${err.requestId ? `（请求编号：${err.requestId}）` : ''}`,
        cards: [] })
    })
  },

  retryContext() { return this.loadContext(this.data.currentSchoolId) },

  loadDashboard() {
    return adminService.getDashboard(this.data.currentSchoolId).then(data => {
      const stats = data.stats || {}
      this.setData({ totalUsers: stats.users || 0, todayLoginUsers: stats.todayLoginUsers || data.todayLoginUsers || 0,
        pendingPosts: stats.pendingPosts || 0, pendingReports: stats.reports || 0 })
    })
  },
  selectSchool(e) {
    if (!this.data.canSwitchSchool) return
    const school = this.data.schools[Number(e.detail.value)]
    if (school) this.loadContext(schoolIdOf(school))
  },
  cardTap(e) {
    const card = this.data.cards.find(item => item.key === e.currentTarget.dataset.key)
    if (!card || !card.url) return
    const needsSchool = ['content', 'hosts', 'host-content'].includes(card.key)
    const suffix = needsSchool && this.data.currentSchoolId
      ? `${card.url.includes('?') ? '&' : '?'}schoolId=${encodeURIComponent(this.data.currentSchoolId)}` : ''
    wx.navigateTo({ url: card.url + suffix })
  },
  loadData() {
    if (!this.data.canListUsers) return Promise.resolve()
    this.setData({ isLoading: true })
    return adminService.getRecentUsers(this.data.skip, this.data.limit, this.data.currentSchoolId)
      .then(users => this.setData({ userList: this.data.userList.concat(users), isLoading: false }))
      .catch(() => this.setData({ isLoading: false }))
  },
  onReachBottom() {
    if (!this.data.isLoading && this.data.contextReady && this.data.canListUsers) {
      this.setData({ skip: this.data.skip + this.data.limit })
      this.loadData()
    }
  },
  getValue(e) { this.setData({ search: e.detail.value }) },
  search(e) {
    const value = String(e.detail.value || '').trim()
    if (value) adminService.searchUsers(value, this.data.currentSchoolId)
      .then(users => this.setData({ filteredUserList: users }))
  },
  clearinput() { this.setData({ filteredUserList: [], search: '' }) },
  checkuser(e) {
    if (adminService.hasPermission(this.data.permissions, 'listUsers'))
      wx.navigateTo({ url: `../checkuser/checkuser?id=${e.currentTarget.dataset.id}` })
  }
})
