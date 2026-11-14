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

  openSpamSamplesFromHome() {
    this.setData({
      currentTab: 0,
      contentSubTab: 'samples',
      isHqDrilled: false
    })
    this.loadSpamSamplesAdmin()
  },

  openSchoolManageFromHome() {
    this.setData({
      currentTab: 3,
      teamSubTab: 'settings',
      isHqDrilled: false
    })
    this.loadAdminSchools()
    this.loadGlobalBanRequests()
  },

  openAuditLogsFromHome() {
    this.setData({
      currentTab: 3,
      teamSubTab: 'settings',
      isHqDrilled: false
    })
    this.loadHqAdminLogs()
    this.loadGlobalBanRequests()
  },

  openBanRequestsFromHome() {
    this.setData({
      currentTab: 3,
      teamSubTab: 'settings',
      isHqDrilled: false
    })
    this.loadGlobalBanRequests()
    this.loadAdminSchools()
    this.loadHqAdminLogs()
  },

  async loadAdminSchools() {
    if (!this.data.isHq || typeof adminService.listSchoolsAdmin !== 'function') return []
    try {
      const res = await adminService.listSchoolsAdmin().catch(() => ({ schools: [] }))
      const schools = (res && res.schools) || []
      this.setData({ adminSchools: schools })
      return schools
    } catch (_) {
      return []
    }
  },

  async loadHqAdminLogs() {
    if (!this.data.isHq || typeof adminService.listLogs !== 'function') return []
    try {
      const logs = await adminService.listLogs(30).catch(() => [])
      this.setData({ logs: logs || [] })
      return logs || []
    } catch (_) {
      return []
    }
  },

  _normalizeBanRequests(bans) {
    const list = Array.isArray(bans) ? bans.slice() : []
    const rank = item => (item && item.status === 'pending' ? 0 : 1)
    list.sort((a, b) => {
      const diff = rank(a) - rank(b)
      if (diff !== 0) return diff
      return (Number(b && b.createdAt) || 0) - (Number(a && a.createdAt) || 0)
    })
    const requests = list.map(item => Object.assign({}, item, {
      createdAtFormatted: item && item.createdAt ? formatTimeStr(item.createdAt) : ''
    }))
    const pendingCount = requests.filter(item => item && item.status === 'pending').length
    return { requests, pendingCount }
  },

  async loadGlobalBanRequests() {
    if (!this.data.isHq || typeof adminService.listGlobalBanRequests !== 'function') return []
    try {
      const bans = await adminService.listGlobalBanRequests().catch(() => [])
      const { requests, pendingCount } = this._normalizeBanRequests(bans)
      this.setData({
        banRequests: requests,
        hqTotalBanRequests: pendingCount
      })
      return requests
    } catch (_) {
      return []
    }
  },

  handleTodoCategoryTap(e) {
    if (!this.data.isHq) return
    const type = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.type) || ''
    const schools = this.data.hqSchools || []
    const categoryTargets = {
      applications: { field: 'pendingApplications', tab: 3 },
      suggestions: { field: 'pendingSuggestions', tab: 1 },
      appeals: { field: 'pendingAppeals', tab: 2 },
      campusAuth: { field: 'pendingCampusAuth', tab: 3 }
    }
    let spec = categoryTargets[type]
    let target = null
    let reportSubTab = 'whistle'
    if (type === 'suggestions') {
      // 举报入口覆盖吹哨与普通举报：选合计最多的一所，再落到有内容的那一类
      const weight = s => (s.pendingSuggestions || 0) + (s.pendingReports || 0)
      target = schools.slice().sort((a, b) => weight(b) - weight(a)).find(s => weight(s) > 0) || null
      reportSubTab = target && (target.pendingReports || 0) > (target.pendingSuggestions || 0) ? 'ordinary' : 'whistle'
    } else if (spec) {
      target = schools.slice().sort((a, b) => (b[spec.field] || 0) - (a[spec.field] || 0))
        .find(s => (s[spec.field] || 0) > 0) || null
    }

    if (target) {
      this._reportSubTabPinned = true
      if (spec && spec.tab === 3) {
        this.setData({ teamDrillTab: (type === 'applications' || type === 'campusAuth') ? 'review' : 'team' })
      }
      this.setData({ reportSubTab })
      this.openHqSchool({
        currentTarget: {
          dataset: {
            schoolid: target.schoolId,
            tab: spec.tab,
            teamtab: spec.tab === 3 ? ((type === 'applications' || type === 'campusAuth') ? 'review' : 'team') : ''
          }
        }
      })
    } else if (typeof wx.showToast === 'function') {
      wx.showToast({ title: '全网暂无此类待办', icon: 'none' })
    }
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
      if (reset) {
        this.loadGlobalBanRequests()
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

  // 从平台总览进入某校时，优先落到有待办的 tab（举报/吹哨 → 1，申诉 → 2，团队 → 3）
  _preferredTabForSchool(summary) {
    if (!summary) return 0
    if ((summary.pendingSuggestions || 0) > 0) return 1
    if ((summary.pendingAppeals || 0) > 0) return 2
    if ((summary.pendingApplications || 0) > 0 || (summary.pendingCampusAuth || 0) > 0) return 3
    return 0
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
      this.setData({
        primaryScope: 'platform',
        isHqDrilled: false,
        currentTab: 5
      })
      if (typeof this._rememberScope === 'function') this._rememberScope('platform', 5)
      this.loadPlatformOverview()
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
      const targetTab = this.data.currentTab === 5 ? this._preferredTabForSchool(schoolSummary) : this.data.currentTab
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

  async loadPlatformOverview() {
    this.setData({ loading: true })
    try {
      await Promise.all([
        this.loadHqHome(true),
        typeof adminService.getOperationsDashboard === 'function' ? adminService.getOperationsDashboard('').then(dash => this.setData({ operationsDashboard: dash })).catch(() => {}) : Promise.resolve(),
        this.loadSpamSamplesAdmin(),
        this.loadAdminSchools(),
        this.loadHqAdminLogs()
      ])
    } finally {
      this.setData({ loading: false })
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

  /**
   * 总部管理员退出下钻，返回院校宏观大盘
   */
  exitHqDrill() {
    this.setData({
      primaryScope: 'platform',
      isHqDrilled: false,
      currentTab: 5,
      reportBadgeCount: 0
    })
    this._rememberScope('platform', 5)
    this.loadPlatformOverview()
  },

  /**
   * 超管：批准封禁
   */
  handleApproveBan(e) {
    const id = e.currentTarget.dataset.id
    this.promptAction('批准全局封禁', '请输入封禁批准说明', async (reason) => {
      await adminService.approveGlobalBan(id, reason)
      wx.showToast({ title: '已封禁', icon: 'success' })
      this.loadCurrentTabData()
    })
  },

  /**
   * 超管：驳回封禁
   */
  handleRejectBan(e) {
    const { id, source } = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const isFreeze = source === 'emergencyFreeze'
    this.promptAction(
      isFreeze ? '驳回并解除冻结' : '驳回封禁申请',
      isFreeze ? '驳回后将同步解除该用户的紧急冻结状态，请输入驳回说明' : '请输入驳回说明',
      async (reason) => {
        await adminService.rejectGlobalBan(id, reason)
        wx.showToast({ title: isFreeze ? '已驳回并解冻' : '已驳回', icon: 'success' })
        this.loadCurrentTabData()
      }
    )
  },

  /* =========================================================
   * 超管专属：全平台院校管理交互
   * ========================================================= */

  toggleCreateSchoolModal() {
    this.setData({
      schoolModal: {
        show: true,
        mode: 'create',
        form: { id: '', schoolId: '', name: '', shortName: '', city: '', logo: '', description: '', contact: '', communityQrCode: '' }
      }
    })
  },

  openEditSchoolModal(e) {
    const schoolId = e.currentTarget.dataset.id
    const s = (this.data.adminSchools || []).find(item => item.id === schoolId)
    if (!s) return
    this.setData({
      schoolModal: {
        show: true,
        mode: 'edit',
        form: {
          id: s.id,
          schoolId: s.id,
          name: s.name || '',
          shortName: s.shortName || '',
          city: s.city || '',
          logo: s.logo || '',
          description: s.description || '',
          contact: s.contact || '',
          communityQrCode: s.communityQrCode || ''
        }
      }
    })
  },

  closeSchoolModal() {
    this.setData({ 'schoolModal.show': false })
  },

  inputSchoolField(e) {
    const field = e.currentTarget.dataset.field
    this.setData({ [`schoolModal.form.${field}`]: e.detail.value })
  },

  async submitSchoolForm() {
    const { mode, form } = this.data.schoolModal
    if (mode === 'create') {
      if (!form.id || !form.id.trim()) {
        return wx.showToast({ title: '请输入学校英文 ID', icon: 'none' })
      }
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(form.id.trim())) {
        return wx.showToast({ title: 'ID 仅限 1-64 位字母数字或横线下划线', icon: 'none' })
      }
    } else if (!form.schoolId) {
      return
    }
    if (!form.name || !form.name.trim()) {
      return wx.showToast({ title: mode === 'create' ? '请输入学校全称' : '学校全称不可为空', icon: 'none' })
    }

    const common = {
      name: form.name,
      shortName: form.shortName,
      city: form.city,
      logo: form.logo,
      description: form.description,
      contact: form.contact,
      communityQrCode: form.communityQrCode
    }
    try {
      await this.runAsyncAction(
        mode === 'create'
          ? { loadingTitle: '创建中...', successTitle: '学校创建成功(筹备中)' }
          : { loadingTitle: '保存中...', successTitle: '配置保存成功' },
        async () => {
          if (mode === 'create') {
            await adminService.createSchool({ id: form.id, ...common })
          } else {
            await adminService.updateSchoolConfig({ schoolId: form.schoolId, ...common })
          }
          this.closeSchoolModal()
          this.loadCurrentTabData()
        }
      )
    } catch (_) {}
  },

  handleToggleSchoolStatus(e) {
    const schoolId = e.currentTarget.dataset.id
    const targetStatus = e.currentTarget.dataset.status
    const s = (this.data.adminSchools || []).find(item => item.id === schoolId)
    if (!s || !targetStatus) return

    let promptTitle = '切换学校状态'
    let promptPlaceholder = '请输入变更理由（必填）'

    if (targetStatus === 'active') {
      promptTitle = '确认开放校区'
      const check = s.checklist || {}
      let warningText = ''
      if (!check.hasBigHost) warningText += '⚠️ 暂无大主持  '
      if (!check.hasQrCode) warningText += '⚠️ 缺少群二维码  '
      if (!check.hasDescription) warningText += '⚠️ 缺少简介  '
      promptPlaceholder = warningText ? `${warningText}确认开放请输入理由` : '开放检查已全绿，请输入开放理由'
    } else if (targetStatus === 'paused') {
      promptTitle = '确认暂停校区运营'
      promptPlaceholder = '暂停将限制发帖与派单，请输入暂停理由'
    } else if (targetStatus === 'preparing') {
      promptTitle = '确认设为筹备中'
      promptPlaceholder = '请输入设为筹备中的理由'
    }

    this.promptAction(promptTitle, promptPlaceholder, async (reason) => {
      await adminService.setSchoolStatus(schoolId, targetStatus, reason)
      wx.showToast({ title: '状态变更成功', icon: 'success' })
      this.loadCurrentTabData()
    })
  }
})
