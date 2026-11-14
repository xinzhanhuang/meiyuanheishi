// miniprogram/package-admin/pages/admin-governance/governance-hq.js
// 总部总览、院校下钻、院校配置管理、全平台封禁终审与审计日志
const { formatTimeStr, errorText } = require('./governance-shared')

module.exports = ({ adminService }) => ({
  // ---- 院校搜索抽屉：替代横滑全部院校 ----
  openSchoolPicker() {
    this.refreshSchoolPickerList(this.data.schoolPickerKeyword || '')
    this.setData({ schoolPickerOpen: true })
    // 直接下钻进入某校时 hqSchools 可能尚未加载，打开选择器时补一次
    if (!(this.data.hqSchools || []).length) {
      this.loadHqHome(true)
    }
  },

  clearSchoolPicker() {
    this.setData({ schoolPickerKeyword: '' })
    this.refreshSchoolPickerList('')
  },

  closeSchoolPicker() {
    this.setData({ schoolPickerOpen: false })
  },

  inputSchoolPicker(e) {
    const keyword = (e && e.detail && e.detail.value) || ''
    this.refreshSchoolPickerList(keyword)
  },

  refreshSchoolPickerList(keyword) {
    const kw = String(keyword || '').trim().toLowerCase()
    const onlyTodo = this.data.schoolPickerOnlyTodo === true
    const list = (this.data.hqSchools || [])
      .map(item => ({
        schoolId: item.schoolId,
        name: item.name || item.schoolId,
        unhandledCount: item.unhandledCount || 0
      }))
      .filter(item => !onlyTodo || item.unhandledCount > 0)
      .filter(item => !kw || item.name.toLowerCase().indexOf(kw) !== -1 || String(item.schoolId).toLowerCase().indexOf(kw) !== -1)
      .sort((a, b) => (b.unhandledCount - a.unhandledCount) || String(a.name).localeCompare(String(b.name)))
    this.setData({ schoolPickerKeyword: keyword || '', schoolPickerList: list })
  },

  toggleSchoolPickerOnlyTodo() {
    this.setData({ schoolPickerOnlyTodo: !this.data.schoolPickerOnlyTodo })
    this.refreshSchoolPickerList(this.data.schoolPickerKeyword || '')
  },

  pickSchoolFromPicker(e) {
    const schoolId = (e && e.detail && e.detail.schoolId) ||
      (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.schoolid)
    this.setData({ schoolPickerOpen: false })
    if (!schoolId) {
      this.selectPrimaryScope({ currentTarget: { dataset: { scope: 'platform' } } })
      return
    }
    this.selectPrimaryScope({ currentTarget: { dataset: { scope: schoolId } } })
  },

  async loadMoreSchoolsInPicker() {
    if (!this.data.hqHomeHasMore) return
    await this.loadMoreHqSchools()
    this.refreshSchoolPickerList(this.data.schoolPickerKeyword || '')
  },

  async loadHqHome(reset) {
    if (!this.data.isHq) return
    const skip = reset ? 0 : this.data.hqHomeNextSkip
    try {
      const result = await adminService.getHqHome(skip)
      const rawSchools = reset ? result.schools || [] : this.data.hqSchools.concat(result.schools || [])
      const schools = rawSchools.map(s => {
        if (s.currentPinSummary && s.currentPinSummary.active && s.currentPinSummary.expiresAt) {
          s.currentPinSummary.expiresAtFormatted = formatTimeStr(s.currentPinSummary.expiresAt)
        }
        // 严格未处理待办口径：仅统计真正需要管理员人工处理的未决待办（吹哨建议 + 申诉复议 + 招募申请）
        // 严禁将内容整治(已下架历史帖子 hiddenPostsCount)计入学校红点数字！
        const pAppeals = s.pendingAppeals || 0
        const pApplications = s.pendingApplications || 0
        const pSuggestions = s.pendingSuggestions || 0
        const pReports = s.pendingReports || 0
        const pCampusAuth = s.pendingCampusAuth || 0
        s.unhandledCount = pSuggestions + pReports + pAppeals + pApplications + pCampusAuth
        return s
      })
      const sumBy = key => schools.reduce((sum, s) => sum + (s[key] || 0), 0)
      const hqTotalHiddenPosts = sumBy('hiddenPostsCount')
      const hqTotalSuggestions = sumBy('pendingSuggestions')
      const hqTotalAppeals = sumBy('pendingAppeals')
      const hqTotalApplications = sumBy('pendingApplications')
      const hqTotalCampusAuth = sumBy('pendingCampusAuth')
      const hqTotalReports = sumBy('pendingReports')
      const hqTotalTodos = hqTotalSuggestions + hqTotalReports + hqTotalAppeals + hqTotalApplications + hqTotalCampusAuth
      const hqTodoSchools = schools
        .filter(item => (item.unhandledCount || 0) > 0)
        .sort((a, b) => (b.unhandledCount || 0) - (a.unhandledCount || 0))
        .slice(0, 6)
      this.setData({
        hqSchools: schools,
        hqTodoSchools,
        hqTotalHiddenPosts,
        hqTotalSuggestions,
        hqTotalAppeals,
        hqTotalApplications,
        hqTotalCampusAuth,
        hqTotalReports,
        hqTotalTodos,
        hqHomeHasMore: !!result.hasMore,
        hqHomeNextSkip: result.nextSkip || 0,
        hqHomeError: ''
      })
      this._hqHomeAt = Date.now()
      if (typeof this.refreshAdminTabBadges === 'function') this.refreshAdminTabBadges()
      if (this.data.schoolPickerOpen) {
        this.refreshSchoolPickerList(this.data.schoolPickerKeyword || '')
      }
    } catch (error) {
      this.setData({ hqHomeError: errorText(error) })
    }
  },

  loadMoreHqSchools() {
    if (!this.data.hqHomeHasMore || this.data.loading) return Promise.resolve()
    this.setData({ loading: true })
    return this.loadHqHome(false).finally(() => this.setData({ loading: false }))
  },

  // 记住上次访问的院校与 tab，重新进入管理中心时恢复
  _rememberScope(scope, tab) {
    try {
      if (typeof wx === 'undefined' || typeof wx.setStorageSync !== 'function') return
      wx.setStorageSync('admin_governance_scope', scope || 'platform')
      wx.setStorageSync('admin_governance_tab', Number(tab) || 0)
    } catch (_) {}
  },

  selectPrimaryScope(e) {
    if (!this.data.isHq) return
    const scope = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.scope) || (typeof e === 'string' ? e : 'platform')
    if (scope === 'platform') {
      wx.redirectTo({ url: '/package-admin/pages/admin-workbench/admin-workbench' })
    } else {
      const schoolId = scope
      let idx = this.data.schools.findIndex(s => (s.id || s.schoolId || s._id) === schoolId)
      if (idx < 0) {
        const fromHome = this.data.hqSchools.find(item => item.schoolId === schoolId)
        if (fromHome) {
          idx = this.data.schools.length
          const schools = this.data.schools.concat([{ id: schoolId, name: fromHome.name }])
          this.setData({ schools, schoolNames: schools.map(item => item.name || item.id) })
        }
      }
      const school = this.data.schools[idx] || {}
      const schoolSummary = this.data.hqSchools.find(item => item.schoolId === schoolId) || null
      const targetTab = this.data.currentTab
      this.setData({
        primaryScope: schoolId,
        currentSchoolId: schoolId,
        currentSchoolName: school.name || school.schoolName || schoolId,
        selectedSchoolIndex: idx >= 0 ? idx : 0,
        isHqDrilled: true,
        currentTab: targetTab,
        teamDrillTab: targetTab === 3 && schoolSummary &&
          (((schoolSummary.pendingApplications || 0) + (schoolSummary.pendingCampusAuth || 0)) > 0)
          ? 'review' : 'team',
        schoolSummary,
        reportBadgeCount: (schoolSummary && schoolSummary.pendingReports) || 0
      })
      if (typeof this._rememberScope === 'function') this._rememberScope(schoolId, targetTab)
      // 预取普通举报，保证顶部「举报」数字与列表一致
      this.loadReportedPosts(schoolId).catch(() => {})
      this.loadCurrentTabData()
    }
  },

  openHqSchool(e) {
    if (!this.data.isHq) return
    const schoolId = e.currentTarget.dataset.schoolid
    const tab = Number(e.currentTarget.dataset.tab || 3)
    const fromHome = (this.data.hqSchools || []).find(item => item.schoolId === schoolId) || null
    let idx = this.data.schools.findIndex(item => (item.id || item.schoolId || item._id) === schoolId)
    if (idx < 0) {
      if (!fromHome) return wx.showToast({ title: '学校数据暂不可用', icon: 'none' })
      idx = this.data.schools.length
      const schools = this.data.schools.concat([{ id: schoolId, name: fromHome.name }])
      this.setData({ schools, schoolNames: schools.map(item => item.name || item.id) })
    }
    const school = this.data.schools[idx]
    this.setData({
      primaryScope: schoolId,
      selectedSchoolIndex: idx,
      currentSchoolId: schoolId,
      currentSchoolName: school.name || school.schoolName || schoolId,
      currentTab: tab,
      isHqDrilled: true,
      schoolSummary: fromHome,
      reportBadgeCount: (fromHome && fromHome.pendingReports) || 0
    })
    this.syncNavigationTitle(school.name || school.schoolName || schoolId)
    const teamTab = e.currentTarget.dataset.teamtab
    const reportTab = e.currentTarget.dataset.reporttab
    const contentTab = e.currentTarget.dataset.contenttab
    if (reportTab === 'ordinary' || reportTab === 'whistle') {
      this._reportSubTabPinned = true
      this.setData({ reportSubTab: reportTab })
    }
    this._rememberScope(schoolId, tab)
    if (tab === 3) this.setData({ teamDrillTab: ['team', 'review', 'announcements'].includes(teamTab) ? teamTab : 'team' })
    if (tab === 0 && ['posts', 'samples', 'pins'].includes(contentTab)) this.setData({ contentSubTab: contentTab })
    this.loadReportedPosts(schoolId).catch(() => {})
    this.loadCurrentTabData()
  },

})
