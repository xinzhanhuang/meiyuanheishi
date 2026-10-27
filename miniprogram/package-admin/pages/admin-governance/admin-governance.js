// miniprogram/package-admin/pages/admin-governance/admin-governance.js
const adminService = require('../../../services/admin-service')

function assessmentMonth() {
  const now = new Date(Date.now() + 8 * 3600000)
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
}

function errorText(error) {
  const code = error && error.result && error.result.code
  return {
    PERMISSION_DENIED: '权限已失效或不足',
    SCHOOL_SCOPE_DENIED: '无该校管理权限',
    INVALID_SCHOOL: '学校不可用',
    USER_NOT_FOUND: '用户不存在',
    ROLE_CHANGE_REQUIRED: '请先撤职，再任命另一角色',
    GRANT_CONFLICT: '授权记录冲突，需核查',
    REPORT_THRESHOLD_REVIEW_REQUIRED: '累计举报过多，需超管复核'
  }[code] || (error && error.message) || '操作失败'
}

Page({
  data: {
    ready: false,
    loading: false,
    busy: false,
    currentTab: 0,
    currentUserId: '',

    // 角色身份与管辖校区
    role: 'user',
    roleTitle: '校园主持人',
    isHq: false,
    isBigHost: false,
    isSmallHost: false,
    smallHostSchoolIds: [],
    bigHostSchoolIds: [],

    schools: [],
    schoolNames: [],
    selectedSchoolIndex: 0,
    currentSchoolId: '',
    currentSchoolName: '',

    // Tab 数据集
    posts: [],
    postHasMore: false,
    postSkip: 0,

    reports: [],
    aiSuggestions: [],
    appeals: [],
    hostGrants: [],
    spamSamples: [],
    hostApplications: [],

    // 表单与弹窗
    showAppointForm: false,
    hostUserId: '',
    hostRole: 'small_host',
    hostRoleIndex: 0,

    // 超管专属
    banRequests: [],
    logs: [],
    adminSchools: [],
    showCreateSchoolModal: false,
    showEditSchoolModal: false,
    createSchoolForm: { id: '', name: '', shortName: '', city: '', logo: '', description: '', contact: '', communityQrCode: '' },
    editSchoolForm: { schoolId: '', name: '', shortName: '', city: '', logo: '', description: '', contact: '', communityQrCode: '' },

    // 公告管理 (大主持 / 超管)
    adminAnnouncements: [],
    adminAnnouncementsTotal: 0,
    adminAnnouncementsSkip: 0,
    adminAnnouncementsHasMore: false,
    showCreateAnnouncementModal: false,
    showEditAnnouncementModal: false,
    createAnnouncementForm: { title: '', content: '' },
    editAnnouncementForm: { id: '', title: '', content: '' },

    // Tab 4: 运营数据与增长归因
    operationsDashboard: null,
    hqSchools: [],
    hqHomeHasMore: false,
    hqHomeNextSkip: 0,
    hqHomeError: '',

    // Tab 3: 主持人 KPI 与人工考核
    hostKpiPeriod: '30d',
    hostKpiPeriodIndex: 0,
    hostKpiPeriods: ['近30天', '近7天'],
    hostKpiPeriodValues: ['30d', '7d'],
    hostKpis: [],
    myHostKpi: null,
    smallHostMonthlyProgress: null,
    bigHostMonthlyProgress: null,
    personalMonthlyError: '',
    smallHostMonthlyError: '',
    smallHostMonthlyResults: [],
    smallHostMonthlyHasMore: false,
    bigHostMonthlyResults: [],
    bigHostMonthlyHasMore: false,
    smallHostMonthlyMonth: assessmentMonth(),
    showAssessModal: false,
    assessRatings: ['优秀', '合格', '待改进'],
    assessRatingValues: ['excellent', 'good', 'needs_improvement'],
    assessForm: {
      targetUserId: '',
      targetUsername: '',
      period: '近30天',
      rating: 'excellent',
      ratingIndex: 0,
      comments: ''
    },
    showAssessHistoryModal: false,
    assessHistoryTargetUser: '',
    assessHistoryList: []
  },

  onLoad(options) {
    this._options = options || {}
    this._skipNextShow = true
    this.checkAccess(true)
  },

  onShow() {
    if (this._skipNextShow) {
      this._skipNextShow = false
      return
    }
    this.checkAccess(false)
  },

  onPullDownRefresh() {
    const refreshAppeals = this.data.currentTab !== 2 && (this.data.isBigHost || this.data.isHq)
      ? this.loadPendingAppeals(this.data.currentSchoolId).catch(() => {}) : Promise.resolve()
    Promise.all([this.loadCurrentTabData(), this.loadPersonalMonthlyProgress(), refreshAppeals]).finally(() => {
      if (typeof wx.stopPullDownRefresh === 'function') {
        wx.stopPullDownRefresh()
      }
    })
  },

  /**
   * 检查权限与构建学校作用域
   */
  async checkAccess(initial) {
    const app = typeof getApp === 'function' ? getApp() : {}
    try {
      this.setData({ loading: true })
      const ctx = await adminService.getAdminContext()

      let roleInfo = null
      if (adminService.parseRoleInfo) {
        roleInfo = adminService.parseRoleInfo(ctx)
      } else {
        const isHq = Boolean(ctx.v2 && ctx.v2.isHqAdmin)
        const isBigHost = ctx.role === 'big_host' || Boolean(ctx.v2 && ctx.v2.schools && ctx.v2.schools.some(s => s.role === 'big_host'))
        const isSmallHost = ctx.role === 'small_host' || Boolean(ctx.v2 && ctx.v2.schools && ctx.v2.schools.some(s => s.role === 'small_host'))
        const hasRole = isHq || isBigHost || isSmallHost
        let roleTitle = '校园主持人'
        if (isHq) roleTitle = '平台管理员'
        else if (isBigHost) roleTitle = '校园大主持'
        else if (isSmallHost) roleTitle = '校园小主持'

        const schoolIds = Array.isArray(ctx.schoolIds) ? ctx.schoolIds : (Array.isArray(ctx.v2 && ctx.v2.schools) ? ctx.v2.schools.map(s => s.schoolId) : [])
        roleInfo = { hasRole, role: ctx.role || 'user', roleTitle, isHq, isBigHost, isSmallHost, schoolIds }
      }

      if (!roleInfo || !roleInfo.hasRole) {
        throw new Error('无管理治理权限')
      }

      const currentUserId = (app && app.userInfo && app.userInfo.userId) || ''
      const catalog = app && typeof app.getSchools === 'function' ? app.getSchools() : []
      const allSchools = (Array.isArray(catalog) ? catalog : Object.keys(catalog).map(id => Object.assign({ id }, catalog[id])))
        .filter(s => s && (s.id || s.schoolId || s._id))

      let allowedSchools = []
      if (roleInfo.isHq) {
        allowedSchools = allSchools.length > 0 ? allSchools : [{ id: 'A', name: '全平台' }]
      } else {
        const allowedIds = new Set(roleInfo.schoolIds || [])
        allowedSchools = allSchools.filter(s => allowedIds.has(s.id || s.schoolId || s._id))
        if (allowedSchools.length === 0 && roleInfo.schoolIds && roleInfo.schoolIds.length > 0) {
          allowedSchools = roleInfo.schoolIds.map(id => ({ id, name: id }))
        }
      }

      if (allowedSchools.length === 0) {
        throw new Error('未分配任何管辖校区')
      }

      const preferred = (this._options && this._options.schoolId) ||
        (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : (app && app.currentSchool && app.currentSchool.id))
      let selectedIdx = allowedSchools.findIndex(s => (s.id || s.schoolId || s._id) === preferred)
      if (selectedIdx === -1) selectedIdx = 0

      const selectedSchool = allowedSchools[selectedIdx]
      const curId = selectedSchool.id || selectedSchool.schoolId || selectedSchool._id
      const curName = selectedSchool.name || selectedSchool.schoolName || curId

      const defaultTab = this._options && this._options.tab != null
        ? Number(this._options.tab) : (initial ? (roleInfo.isHq ? 5 : 0) : this.data.currentTab)

      this.setData({
        ready: true,
        currentUserId,
        role: roleInfo.role,
        roleTitle: roleInfo.roleTitle,
        isHq: roleInfo.isHq,
        isBigHost: roleInfo.isBigHost,
        isSmallHost: roleInfo.isSmallHost,
        smallHostSchoolIds: (ctx.v2 && ctx.v2.schools || [])
          .filter(item => item.role === 'small_host').map(item => item.schoolId),
        bigHostSchoolIds: (ctx.v2 && ctx.v2.schools || [])
          .filter(item => item.role === 'big_host').map(item => item.schoolId),
        schools: allowedSchools,
        schoolNames: allowedSchools.map(s => s.name || s.schoolName || s.id || s._id),
        selectedSchoolIndex: selectedIdx,
        currentSchoolId: curId,
        currentSchoolName: curName,
        currentTab: defaultTab,
        appeals: []
      })

      this._appealLoadVersion = (this._appealLoadVersion || 0) + 1
      if (defaultTab !== 2 && (roleInfo.isBigHost || roleInfo.isHq)) {
        this.loadPendingAppeals(curId).catch(() => {})
      }
      if (defaultTab !== 3) this.loadPersonalMonthlyProgress()
      await this.loadCurrentTabData()
    } catch (err) {
      this._appealLoadVersion = (this._appealLoadVersion || 0) + 1
      this.setData({ ready: false, hostGrants: [], appeals: [] })
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: (err && err.message) || '无管理治理权限', icon: 'none' })
      }
      setTimeout(() => {
        if (typeof wx.navigateBack === 'function') {
          wx.navigateBack({ delta: 1 })
        }
      }, 500)
    } finally {
      this.setData({ loading: false })
    }
  },

  /**
   * 切换 Tab
   */
  switchTab(e) {
    const tab = Number(e.currentTarget.dataset.tab)
    if (tab === this.data.currentTab) return
    this.setData({ currentTab: tab })
    this.loadCurrentTabData()
    if (this.data.currentTab !== 3) this.loadPersonalMonthlyProgress()
  },

  browseNormalPosts() {
    wx.switchTab({ url: '/pages/index/index' })
  },

  /**
   * 切换校区
   */
  onSchoolChange(e) {
    const idx = Number(e.detail.value)
    const school = this.data.schools[idx]
    if (!school) return
    const curId = school.id || school.schoolId || school._id
    const curName = school.name || school.schoolName || curId
    this.setData({
      selectedSchoolIndex: idx,
      currentSchoolId: curId,
      currentSchoolName: curName,
      postSkip: 0,
      appeals: []
    })
    this._appealLoadVersion = (this._appealLoadVersion || 0) + 1
    if (this.data.currentTab !== 2 && (this.data.isBigHost || this.data.isHq)) {
      this.loadPendingAppeals(curId).catch(() => {})
    }
    this.loadCurrentTabData()
  },

  async loadPendingAppeals(schoolId) {
    if (!schoolId || (!this.data.isBigHost && !this.data.isHq) ||
        typeof adminService.listAppeals !== 'function') return
    const version = (this._appealLoadVersion || 0) + 1
    this._appealLoadVersion = version
    const appeals = await adminService.listAppeals(schoolId, { status: 'pending' })
    if (version === this._appealLoadVersion && schoolId === this.data.currentSchoolId) {
      this.setData({ appeals: (appeals || []).filter(item => item && item.status === 'pending') })
    }
  },

  /**
   * 加载当前 Tab 对应数据
   */
  async loadCurrentTabData() {
    const schoolId = this.data.currentSchoolId
    if (!schoolId) return

    this.setData({ loading: true })
    try {
      if (this.data.currentTab === 5) {
        if (this.data.isHq) await this.loadHqHome(true)
      } else if (this.data.currentTab === 0) {
        // Tab 0: 内容治理
        if (typeof adminService.listHostPosts === 'function') {
          const res = await adminService.listHostPosts(schoolId, { skip: 0, limit: 20 })
          this.setData({
            posts: res.posts || [],
            postHasMore: res.hasMore,
            postSkip: res.nextSkip || 0
          })
        }
      } else if (this.data.currentTab === 1) {
        // Tab 1: 待办审核 (举报 + AI安全雷达)
        const [reportsRes, suggestionsRes] = await Promise.all([
          typeof adminService.listReports === 'function' ? adminService.listReports(schoolId).catch(() => []) : Promise.resolve([]),
          typeof adminService.listHostSuggestions === 'function' ? adminService.listHostSuggestions(schoolId, { status: 'pending' }).catch(() => ({ suggestions: [] })) : Promise.resolve({ suggestions: [] })
        ])
        const suggestions = (suggestionsRes && suggestionsRes.suggestions) || (Array.isArray(suggestionsRes) ? suggestionsRes : [])
        this.setData({
          reports: reportsRes || [],
          aiSuggestions: suggestions || []
        })
      } else if (this.data.currentTab === 2) {
        // Tab 2: 申诉待办 (大主持/超管)
        if ((this.data.isBigHost || this.data.isHq) && typeof adminService.listAppeals === 'function') {
          await this.loadPendingAppeals(schoolId)
        }
      } else if (this.data.currentTab === 3) {
        // Tab 3: 团队与审计
        await this.loadPersonalMonthlyProgress()
        let grants = []
        if (this.data.isHq && typeof adminService.listHostGrantsPage === 'function') {
          const res = await adminService.listHostGrantsPage(schoolId, 0)
          grants = res.grants || []
        } else if (this.data.isHq && typeof adminService.listHostGrants === 'function') {
          grants = await adminService.listHostGrants(schoolId)
        }
        this.setData({ hostGrants: grants || [] })

        if (typeof adminService.listSpamSamples === 'function') {
          const samples = await adminService.listSpamSamples(schoolId).catch(() => [])
          this.setData({ spamSamples: samples || [] })
        }

        await this.loadHostKpis()

        if (this.data.isBigHost || this.data.isHq) {
          await this.loadSchoolAnnouncementsAdmin(true)
          if (this.data.isHq) await this.loadHostApplicationsAdmin()
        }

        if (this.data.isHq) {
          const [bans, logs, schoolsAdminRes] = await Promise.all([
            typeof adminService.listGlobalBanRequests === 'function' ? adminService.listGlobalBanRequests().catch(() => []) : Promise.resolve([]),
            typeof adminService.listLogs === 'function' ? adminService.listLogs(30).catch(() => []) : Promise.resolve([]),
            typeof adminService.listSchoolsAdmin === 'function' ? adminService.listSchoolsAdmin().catch(() => ({ schools: [] })) : Promise.resolve({ schools: [] })
          ])
          this.setData({
            banRequests: bans || [],
            logs: logs || [],
            adminSchools: (schoolsAdminRes && schoolsAdminRes.schools) || []
          })
        }
      } else if (this.data.currentTab === 4) {
        // Tab 4: 运营数据与增长归因大盘
        if (typeof adminService.getOperationsDashboard === 'function') {
          const dash = await adminService.getOperationsDashboard(schoolId)
          this.setData({ operationsDashboard: dash })
        }
      }
    } catch (err) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: errorText(err), icon: 'none' })
      }
    } finally {
      this.setData({ loading: false })
    }
  },

  async loadHqHome(reset) {
    if (!this.data.isHq) return
    const skip = reset ? 0 : this.data.hqHomeNextSkip
    try {
      const result = await adminService.getHqHome(skip)
      this.setData({
        hqSchools: reset ? result.schools || [] : this.data.hqSchools.concat(result.schools || []),
        hqHomeHasMore: !!result.hasMore,
        hqHomeNextSkip: result.nextSkip || 0,
        hqHomeError: ''
      })
    } catch (error) {
      this.setData({ hqHomeError: errorText(error) })
    }
  },

  loadMoreHqSchools() {
    if (!this.data.hqHomeHasMore || this.data.loading) return
    this.setData({ loading: true })
    this.loadHqHome(false).finally(() => this.setData({ loading: false }))
  },

  openHqSchool(e) {
    if (!this.data.isHq) return
    const schoolId = e.currentTarget.dataset.schoolid
    const tab = Number(e.currentTarget.dataset.tab || 3)
    let idx = this.data.schools.findIndex(item => (item.id || item.schoolId || item._id) === schoolId)
    if (idx < 0) {
      const fromHome = this.data.hqSchools.find(item => item.schoolId === schoolId)
      if (!fromHome) return wx.showToast({ title: '学校数据暂不可用', icon: 'none' })
      idx = this.data.schools.length
      const schools = this.data.schools.concat([{ id: schoolId, name: fromHome.name }])
      this.setData({ schools, schoolNames: schools.map(item => item.name || item.id) })
    }
    const school = this.data.schools[idx]
    this.setData({ selectedSchoolIndex: idx, currentSchoolId: schoolId,
      currentSchoolName: school.name || school.schoolName || schoolId, currentTab: tab })
    this.loadCurrentTabData()
  },

  async loadPersonalMonthlyProgress() {
    const schoolId = this.data.currentSchoolId
    if (!schoolId || (!this.data.smallHostSchoolIds.includes(schoolId) &&
        !this.data.bigHostSchoolIds.includes(schoolId))) {
      this.setData({ smallHostMonthlyProgress: null, bigHostMonthlyProgress: null, personalMonthlyError: '' })
      return
    }
    const [small, big] = await Promise.all([
      this.data.smallHostSchoolIds.includes(schoolId)
        ? adminService.getSmallHostMonthlyProgress(schoolId)
          .then(value => ({ value })).catch(error => ({ error })) : Promise.resolve(null),
      this.data.bigHostSchoolIds.includes(schoolId)
        ? adminService.getBigHostMonthlyProgress(schoolId)
          .then(value => ({ value })).catch(error => ({ error })) : Promise.resolve(null)
    ])
    if (schoolId === this.data.currentSchoolId) this.setData({
      smallHostMonthlyProgress: small && small.value || null,
      bigHostMonthlyProgress: big && big.value || null,
      personalMonthlyError: small && small.error ? errorText(small.error)
        : big && big.error ? errorText(big.error) : ''
    })
  },

  /**
   * 加载更多内容治理帖子
   */
  async loadMorePosts() {
    if (!this.data.postHasMore || this.data.loading) return
    const schoolId = this.data.currentSchoolId
    this.setData({ loading: true })
    try {
      const res = await adminService.listHostPosts(schoolId, { skip: this.data.postSkip, limit: 20 })
      this.setData({
        posts: this.data.posts.concat(res.posts || []),
        postHasMore: res.hasMore,
        postSkip: res.nextSkip || 0
      })
    } catch (err) {
      wx.showToast({ title: errorText(err), icon: 'none' })
    } finally {
      this.setData({ loading: false })
    }
  },

  /**
   * 查看原帖
   */
  viewPostDetail(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({
      url: `/pages/plate2/plate2?id=${encodeURIComponent(id)}&schoolId=${encodeURIComponent(this.data.currentSchoolId)}`
    })
  },

  /**
   * 预览大图
   */
  previewPostImage(e) {
    const { urls, current } = e.currentTarget.dataset
    if (urls && urls.length) {
      wx.previewImage({ current, urls })
    }
  },

  /**
   * 恢复帖子 (大主持 / 超管)
   */
  handleRestorePost(e) {
    const postId = e.currentTarget.dataset.id
    const schoolId = this.data.currentSchoolId
    this.promptAction('确认恢复该帖子？', '请输入恢复说明', async (reason) => {
      await adminService.restoreHostPost(postId, schoolId, reason)
      wx.showToast({ title: '帖子已恢复', icon: 'success' })
      this.loadCurrentTabData()
    })
  },

  /**
   * 违规下架帖子 (大主持 / 超管)
   */
  handleHidePost(e) {
    const postId = e.currentTarget.dataset.id
    const schoolId = this.data.currentSchoolId
    this.promptAction('确认违规下架？', '请输入违规下架原因（展示给用户）', async (reason) => {
      await adminService.hideHostPost(postId, schoolId, reason)
      wx.showToast({ title: '已违规下架', icon: 'success' })
      this.loadCurrentTabData()
    })
  },

  /**
   * 小主持：建议下架
   */
  handleSuggestPost(e) {
    const postId = e.currentTarget.dataset.id
    const schoolId = this.data.currentSchoolId
    this.promptAction('提交下架建议', '请输入建议下架原因', async (reason) => {
      await adminService.suggestHostPost(postId, schoolId, reason)
      wx.showToast({ title: '建议已提交大主持', icon: 'success' })
      this.loadCurrentTabData()
    })
  },

  /**
   * 举报处理：核实下架
   */
  handleResolveReportRemove(e) {
    const postId = e.currentTarget.dataset.id
    const schoolId = this.data.currentSchoolId
    this.promptAction('核实违规并下架', '请输入处理下架理由', async (reason) => {
      await adminService.resolveReport(postId, 'removed', reason, schoolId)
      wx.showToast({ title: '举报已处理并下架', icon: 'success' })
      this.loadCurrentTabData()
    })
  },

  /**
   * 举报处理：驳回/忽略
   */
  handleResolveReportDismiss(e) {
    const postId = e.currentTarget.dataset.id
    const schoolId = this.data.currentSchoolId
    wx.showModal({
      title: '驳回举报',
      content: '确认核实该内容无违规并驳回举报？',
      success: async (res) => {
        if (!res.confirm) return
        try {
          await adminService.resolveReport(postId, 'ignored', '核实内容未违规', schoolId)
          wx.showToast({ title: '已驳回举报', icon: 'success' })
          this.loadCurrentTabData()
        } catch (err) {
          wx.showToast({ title: errorText(err), icon: 'none' })
        }
      }
    })
  },

  /**
   * 采纳 AI 风险建议并下架帖子
   */
  handleAdoptAiSuggestion(e) {
    const suggestionId = e.currentTarget.dataset.id
    if (!suggestionId) return
    this.promptAction('采纳 AI 建议并下架', '请输入下架原因（展示给用户）', async (reason) => {
      await adminService.resolveHostSuggestion(suggestionId, 'adopt', reason)
      wx.showToast({ title: '已采纳并下架', icon: 'success' })
      this.loadCurrentTabData()
    })
  },

  /**
   * 忽略 AI 风险建议并放行
   */
  handleIgnoreAiSuggestion(e) {
    const suggestionId = e.currentTarget.dataset.id
    if (!suggestionId) return
    wx.showModal({
      title: '忽略 AI 风险建议',
      content: '确认核实该内容安全并忽略该 AI 建议？',
      success: async (res) => {
        if (!res.confirm) return
        try {
          await adminService.resolveHostSuggestion(suggestionId, 'ignore', '人工核实无违规')
          wx.showToast({ title: '已忽略放行', icon: 'success' })
          this.loadCurrentTabData()
        } catch (err) {
          wx.showToast({ title: errorText(err), icon: 'none' })
        }
      }
    })
  },

  /**
   * 审批申诉
   */
  handleDecideAppeal(e) {
    const appealId = e.currentTarget.dataset.id
    const decision = e.currentTarget.dataset.decision
    const isApprove = decision === 'approved'
    this.promptAction(
      isApprove ? '批准申诉 (恢复内容)' : '驳回申诉',
      isApprove ? '请输入批准说明' : '请输入驳回理由',
      async (reason) => {
        await adminService.processAppeal(appealId, decision, reason)
        wx.showToast({ title: isApprove ? '申诉已批准' : '申诉已驳回', icon: 'success' })
        this.loadCurrentTabData()
      }
    )
  },

  /**
   * 折叠/展开任命主持人表单
   */
  toggleAppointHostModal() {
    if (!this.data.isHq) return
    this.setData({
      showAppointForm: !this.data.showAppointForm,
      hostUserId: '',
      hostRole: 'small_host',
      hostRoleIndex: 0
    })
  },

  inputHostUserId(e) {
    this.setData({ hostUserId: e.detail.value.trim() })
  },

  onHostRoleChange(e) {
    const idx = Number(e.detail.value)
    const role = this.data.isHq ? (idx === 1 ? 'big_host' : 'small_host') : 'small_host'
    this.setData({ hostRoleIndex: idx, hostRole: role })
  },

  /**
   * 任命主持人 (同时支持页面直接提交与 appointHost 别名)
   */
  appointHost() {
    return this.submitAppointHost()
  },

  submitAppointHost() {
    if (!this.data.isHq) return Promise.resolve()
    const userId = this.data.hostUserId
    const schoolId = this.data.currentSchoolId
    const role = this.data.hostRole
    if (!userId) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '请输入用户永久 ID', icon: 'none' })
      }
      return Promise.resolve()
    }

    return this.promptAction('确认任命主持人', '请输入任命理由（必填）', async (reason) => {
      const result = await adminService.appointHost(userId, schoolId, role, reason)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: result.notificationPending ? '任命成功，通知待重试' : '任命成功', icon: 'none' })
      }
      this.setData({ showAppointForm: false, hostUserId: '' })
      return this.loadCurrentTabData()
    })
  },

  /**
   * 撤销主持人 (同时兼容 handleRevokeHost 与 revokeHost 别名)
   */
  revokeHost(e) {
    return this.handleRevokeHost(e)
  },

  handleRevokeHost(e) {
    if (!this.data.isHq) return Promise.resolve()
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const userid = ds.userid
    const schoolid = ds.schoolid || this.data.currentSchoolId
    if (!userid || !schoolid) return Promise.resolve()
    return this.promptAction('确认撤职主持人', '请输入撤职理由（必填）', async (reason) => {
      const result = await adminService.revokeHost(userid, schoolid, reason)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: result.notificationPending ? '撤职成功，通知待重试' : '撤职成功', icon: 'none' })
      }
      return this.loadCurrentTabData()
    })
  },

  /**
   * 加载本校待审核小主持申请
   */
  async loadHostApplicationsAdmin() {
    const schoolId = this.data.currentSchoolId
    if (!schoolId) return
    try {
      const res = await adminService.listHostApplicationsAdmin({ schoolId, status: 'pending' })
      const list = (res && (res.applications || (res.data && res.data.applications))) || []
      const formatted = list.map(item => {
        const d = item.createdAt ? new Date(item.createdAt) : null
        const timeStr = d ? `${d.getMonth() + 1}-${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '近期'
        return Object.assign({}, item, { timeStr })
      })
      this.setData({ hostApplications: formatted })
    } catch (err) {
      console.warn('加载主持人申请待办失败', err)
      this.setData({ hostApplications: [] })
    }
  },

  refreshHostApplications() {
    return this.loadHostApplicationsAdmin()
  },

  handleApproveApplication(e) {
    if (!this.data.isHq) return Promise.resolve()
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const appId = ds.id
    if (!appId) return Promise.resolve()
    return this.promptAction('通过主持人申请', '请输入审批意见（可选）', async (reason) => {
      await adminService.resolveHostApplication(appId, 'approved', reason || '符合要求，同意录用')
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '已通过并任命', icon: 'success' })
      }
      return this.loadCurrentTabData()
    })
  },

  handleRejectApplication(e) {
    if (!this.data.isHq) return Promise.resolve()
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const appId = ds.id
    if (!appId) return Promise.resolve()
    return this.promptAction('驳回主持人申请', '请输入驳回理由（必填）', async (reason) => {
      if (!reason || !reason.trim()) {
        if (typeof wx.showToast === 'function') wx.showToast({ title: '驳回理由必填', icon: 'none' })
        return
      }
      await adminService.resolveHostApplication(appId, 'rejected', reason.trim())
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '已驳回申请', icon: 'none' })
      }
      return this.loadCurrentTabData()
    })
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
    const id = e.currentTarget.dataset.id
    this.promptAction('驳回封禁申请', '请输入驳回说明', async (reason) => {
      await adminService.rejectGlobalBan(id, reason)
      wx.showToast({ title: '已驳回', icon: 'success' })
      this.loadCurrentTabData()
    })
  },

  /**
   * 将已下架帖子沉淀为垃圾样本
   */
  handleMakeSpamSample(e) {
    const { id, content } = (e && e.currentTarget && e.currentTarget.dataset) || {}
    if (!content) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '帖子无文字内容，无法沉淀样本', icon: 'none' })
      }
      return
    }
    const schoolId = this.data.currentSchoolId
    this.promptAction('沉淀为垃圾样本', '请输入样本违规特征说明（如：兼职刷单模板）', async (reason) => {
      await adminService.createSpamSample(content, 'spam', reason, schoolId, id)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '已沉淀为样本', icon: 'success' })
      }
      this.loadCurrentTabData()
    })
  },

  /**
   * 手动添加垃圾样本
   */
  handleManualCreateSample() {
    const schoolId = this.data.currentSchoolId
    this.promptAction('录入垃圾样本内容', '请输入典型垃圾内容文本', async (content) => {
      await adminService.createSpamSample(content, 'spam', '管理员手动录入样本', schoolId)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '样本已录入', icon: 'success' })
      }
      this.loadCurrentTabData()
    })
  },

  /**
   * 启用/停用垃圾样本
   */
  handleToggleSampleStatus(e) {
    const { id, status } = (e && e.currentTarget && e.currentTarget.dataset) || {}
    if (!id) return
    const targetStatus = status === 'active' ? 'disabled' : 'active'
    const actText = targetStatus === 'active' ? '启用' : '停用'
    this.promptAction(`确认${actText}该样本？`, `请输入${actText}理由`, async (reason) => {
      await adminService.toggleSpamSampleStatus(id, targetStatus, reason)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: `已${actText}样本`, icon: 'success' })
      }
      this.loadCurrentTabData()
    })
  },

  /* =========================================================
   * 超管专属：全平台院校管理交互
   * ========================================================= */

  toggleCreateSchoolModal() {
    this.setData({
      showCreateSchoolModal: !this.data.showCreateSchoolModal,
      createSchoolForm: { id: '', name: '', shortName: '', city: '', logo: '', description: '', contact: '', communityQrCode: '' }
    })
  },

  inputCreateSchoolField(e) {
    const field = e.currentTarget.dataset.field
    const val = e.detail.value
    this.setData({
      [`createSchoolForm.${field}`]: val
    })
  },

  async submitCreateSchool() {
    const form = this.data.createSchoolForm
    if (!form.id || !form.id.trim()) {
      return wx.showToast({ title: '请输入学校英文 ID', icon: 'none' })
    }
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(form.id.trim())) {
      return wx.showToast({ title: 'ID 仅限 1-64 位字母数字或横线下划线', icon: 'none' })
    }
    if (!form.name || !form.name.trim()) {
      return wx.showToast({ title: '请输入学校全称', icon: 'none' })
    }

    wx.showLoading({ title: '创建中...', mask: true })
    try {
      await adminService.createSchool(form)
      wx.hideLoading()
      wx.showToast({ title: '学校创建成功(筹备中)', icon: 'success' })
      this.setData({ showCreateSchoolModal: false })
      this.loadCurrentTabData()
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: errorText(err), icon: 'none' })
    }
  },

  openEditSchoolModal(e) {
    const schoolId = e.currentTarget.dataset.id
    const s = (this.data.adminSchools || []).find(item => item.id === schoolId)
    if (!s) return
    this.setData({
      showEditSchoolModal: true,
      editSchoolForm: {
        schoolId: s.id,
        name: s.name || '',
        shortName: s.shortName || '',
        city: s.city || '',
        logo: s.logo || '',
        description: s.description || '',
        contact: s.contact || '',
        communityQrCode: s.communityQrCode || ''
      }
    })
  },

  closeEditSchoolModal() {
    this.setData({ showEditSchoolModal: false })
  },

  inputEditSchoolField(e) {
    const field = e.currentTarget.dataset.field
    const val = e.detail.value
    this.setData({
      [`editSchoolForm.${field}`]: val
    })
  },

  async submitEditSchoolConfig() {
    const form = this.data.editSchoolForm
    if (!form.schoolId) return
    if (!form.name || !form.name.trim()) {
      return wx.showToast({ title: '学校全称不可为空', icon: 'none' })
    }

    wx.showLoading({ title: '保存中...', mask: true })
    try {
      await adminService.updateSchoolConfig(form)
      wx.hideLoading()
      wx.showToast({ title: '配置保存成功', icon: 'success' })
      this.setData({ showEditSchoolModal: false })
      this.loadCurrentTabData()
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: errorText(err), icon: 'none' })
    }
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
      if (warningText) {
        promptPlaceholder = `${warningText}确认开放请输入理由`
      } else {
        promptPlaceholder = '开放检查已全绿，请输入开放理由'
      }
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
  },

  /**
   * 通用理由输入弹窗与动作保护
   */
  promptAction(title, placeholder, actionFn) {
    if (this.data.busy) return Promise.resolve()
    return new Promise(resolve => {
      wx.showModal({
        title,
        editable: true,
        placeholderText: placeholder,
        success: async (res) => {
          if (!res.confirm) return resolve()
          const content = String(res.content || '').trim()
          if (!content) {
            if (typeof wx.showToast === 'function') {
              wx.showToast({ title: '请输入说明/理由', icon: 'none' })
            }
            return resolve()
          }
          this.setData({ busy: true })
          try {
            await actionFn(content)
          } catch (err) {
            if (typeof wx.showToast === 'function') {
              wx.showToast({ title: errorText(err), icon: 'none' })
            }
          } finally {
            this.setData({ busy: false })
            resolve()
          }
        }
      })
    })
  },

  async loadSchoolAnnouncementsAdmin(reset = true) {
    const schoolId = this.data.currentSchoolId
    if (!schoolId || (!this.data.isHq && !this.data.isBigHost)) return
    const skip = reset ? 0 : this.data.adminAnnouncementsSkip
    try {
      const res = await adminService.listSchoolAnnouncementsAdmin(schoolId, skip, 20)
      const list = (res.announcements || []).map(item => ({
        ...item,
        createdAtStr: item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''
      }))
      this.setData({
        adminAnnouncements: reset ? list : this.data.adminAnnouncements.concat(list),
        adminAnnouncementsTotal: res.total || 0,
        adminAnnouncementsSkip: skip + list.length,
        adminAnnouncementsHasMore: Boolean(res.hasMore)
      })
    } catch (err) {
      console.warn('拉取管理公告失败', err)
    }
  },

  openCreateAnnouncementModal() {
    this.setData({
      showCreateAnnouncementModal: true,
      createAnnouncementForm: { title: '', content: '' }
    })
  },
  closeCreateAnnouncementModal() {
    this.setData({ showCreateAnnouncementModal: false })
  },
  inputCreateAnnouncementTitle(e) {
    this.setData({ 'createAnnouncementForm.title': e.detail.value })
  },
  inputCreateAnnouncementContent(e) {
    this.setData({ 'createAnnouncementForm.content': e.detail.value })
  },
  async submitCreateAnnouncement() {
    const { title, content } = this.data.createAnnouncementForm
    if (!String(title || '').trim()) {
      return wx.showToast({ title: '请输入公告标题', icon: 'none' })
    }
    if (!String(content || '').trim()) {
      return wx.showToast({ title: '请输入公告正文', icon: 'none' })
    }
    const schoolId = this.data.currentSchoolId
    this.setData({ busy: true })
    if (typeof wx.showLoading === 'function') wx.showLoading({ title: '正在发布…' })
    try {
      await adminService.createSchoolAnnouncement({ schoolId, title: title.trim(), content: content.trim() })
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      if (typeof wx.showToast === 'function') wx.showToast({ title: '发布成功', icon: 'success' })
      this.closeCreateAnnouncementModal()
      this.loadSchoolAnnouncementsAdmin(true)
    } catch (err) {
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      if (typeof wx.showToast === 'function') wx.showToast({ title: errorText(err), icon: 'none' })
    } finally {
      this.setData({ busy: false })
    }
  },

  openEditAnnouncementModal(e) {
    const id = e.currentTarget.dataset.id
    const item = (this.data.adminAnnouncements || []).find(a => (a._id === id || a.id === id))
    if (!item) return
    this.setData({
      showEditAnnouncementModal: true,
      editAnnouncementForm: { id, title: item.title || '', content: item.content || '' }
    })
  },
  closeEditAnnouncementModal() {
    this.setData({ showEditAnnouncementModal: false })
  },
  inputEditAnnouncementTitle(e) {
    this.setData({ 'editAnnouncementForm.title': e.detail.value })
  },
  inputEditAnnouncementContent(e) {
    this.setData({ 'editAnnouncementForm.content': e.detail.value })
  },
  async submitEditAnnouncement() {
    const { id, title, content } = this.data.editAnnouncementForm
    if (!String(title || '').trim()) {
      return wx.showToast({ title: '请输入公告标题', icon: 'none' })
    }
    if (!String(content || '').trim()) {
      return wx.showToast({ title: '请输入公告正文', icon: 'none' })
    }
    this.setData({ busy: true })
    if (typeof wx.showLoading === 'function') wx.showLoading({ title: '正在更新…' })
    try {
      await adminService.updateSchoolAnnouncement({ announcementId: id, title: title.trim(), content: content.trim() })
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      if (typeof wx.showToast === 'function') wx.showToast({ title: '更新成功', icon: 'success' })
      this.closeEditAnnouncementModal()
      this.loadSchoolAnnouncementsAdmin(true)
    } catch (err) {
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      if (typeof wx.showToast === 'function') wx.showToast({ title: errorText(err), icon: 'none' })
    } finally {
      this.setData({ busy: false })
    }
  },

  handleToggleAnnouncementStatus(e) {
    const id = e.currentTarget.dataset.id
    const targetStatus = e.currentTarget.dataset.status
    const item = (this.data.adminAnnouncements || []).find(a => (a._id === id || a.id === id))
    if (!item || !targetStatus) return

    const isOffline = targetStatus === 'offline'
    const promptTitle = isOffline ? '下线校园公告' : '重新上线公告'
    const promptPlaceholder = isOffline ? '请输入下线理由（必填）' : '请输入重新上线理由（必填）'

    this.promptAction(promptTitle, promptPlaceholder, async (reason) => {
      await adminService.setSchoolAnnouncementStatus(id, targetStatus, reason)
      if (typeof wx.showToast === 'function') wx.showToast({ title: isOffline ? '已成功下线' : '已重新上线', icon: 'success' })
      this.loadSchoolAnnouncementsAdmin(true)
    })
  },

  /**
   * 加载主持人 KPI 与个人表现
   */
  async loadHostKpis() {
    const schoolId = this.data.currentSchoolId
    if (!schoolId) return
    const period = this.data.hostKpiPeriod || '30d'
    try {
      if (this.data.isHq) {
        const kpis = await adminService.listSchoolHostKpis(schoolId, period).catch(() => [])
        this.setData({ hostKpis: kpis || [] })
      } else this.setData({ hostKpis: [] })
      if (this.data.isSmallHost || this.data.isBigHost) {
        const myKpi = await adminService.getMyHostKpi(schoolId, period).catch(() => null)
        this.setData({ myHostKpi: myKpi })
      }
      // The personal 5-post/5-comment card is loaded once when entering or switching school.
      if (this.data.isHq || this.data.isBigHost) await this.loadSmallHostMonthlyResults(true)
      if (this.data.isHq) await this.loadBigHostMonthlyResults(true)
    } catch (err) {
      console.warn('加载主持KPI失败:', err)
    }
  },

  async loadSmallHostMonthlyResults(reset) {
    if ((!this.data.isHq && !this.data.isBigHost) || !this.data.currentSchoolId) return
    const schoolId = this.data.currentSchoolId
    const month = this.data.smallHostMonthlyMonth
    const skip = reset ? 0 : this.data.smallHostMonthlyResults.length
    try {
      const result = await adminService.listSmallHostMonthlyResults(schoolId, month, skip)
      if (this.data.currentSchoolId !== schoolId ||
          this.data.smallHostMonthlyMonth !== month) return
      this.setData({ smallHostMonthlyResults: reset ? result.list || [] : this.data.smallHostMonthlyResults.concat(result.list || []),
        smallHostMonthlyHasMore: !!result.hasMore, smallHostMonthlyError: '' })
    } catch (error) {
      if (reset) this.setData({ smallHostMonthlyResults: [], smallHostMonthlyHasMore: false })
      this.setData({ smallHostMonthlyError: errorText(error) })
    }
  },

  onSmallHostMonthlyMonthChange(e) {
    const month = String(e.detail.value || '').slice(0, 7)
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return
    this.setData({ smallHostMonthlyMonth: month })
    this.loadSmallHostMonthlyResults(true)
    if (this.data.isHq) this.loadBigHostMonthlyResults(true)
  },

  loadMoreSmallHostMonthlyResults() {
    if (this.data.smallHostMonthlyHasMore) this.loadSmallHostMonthlyResults(false)
  },

  async loadBigHostMonthlyResults(reset) {
    if (!this.data.isHq || !this.data.currentSchoolId) return
    const schoolId = this.data.currentSchoolId
    const month = this.data.smallHostMonthlyMonth
    const skip = reset ? 0 : this.data.bigHostMonthlyResults.length
    try {
      const result = await adminService.listBigHostMonthlyResults(schoolId, month, skip)
      if (this.data.currentSchoolId !== schoolId || this.data.smallHostMonthlyMonth !== month) return
      this.setData({ bigHostMonthlyResults: reset ? result.list || [] : this.data.bigHostMonthlyResults.concat(result.list || []),
        bigHostMonthlyHasMore: !!result.hasMore })
    } catch (_) {
      if (reset) this.setData({ bigHostMonthlyResults: [], bigHostMonthlyHasMore: false })
    }
  },

  loadMoreBigHostMonthlyResults() {
    if (this.data.bigHostMonthlyHasMore) this.loadBigHostMonthlyResults(false)
  },

  onKpiPeriodChange(e) {
    const idx = Number(e.detail.value)
    const val = this.data.hostKpiPeriodValues[idx] || '30d'
    this.setData({
      hostKpiPeriodIndex: idx,
      hostKpiPeriod: val
    })
    this.loadHostKpis()
  },

  openAssessModal(e) {
    const targetUserId = e.currentTarget.dataset.userid
    const targetUsername = e.currentTarget.dataset.username || '主持人'
    const periodLabel = this.data.hostKpiPeriods[this.data.hostKpiPeriodIndex] || '近30天'
    this.setData({
      showAssessModal: true,
      assessForm: {
        targetUserId,
        targetUsername,
        period: periodLabel,
        rating: 'excellent',
        ratingIndex: 0,
        comments: ''
      }
    })
  },

  closeAssessModal() {
    this.setData({ showAssessModal: false })
  },

  onAssessRatingChange(e) {
    const idx = Number(e.detail.value)
    const val = this.data.assessRatingValues[idx] || 'excellent'
    this.setData({
      'assessForm.ratingIndex': idx,
      'assessForm.rating': val
    })
  },

  inputAssessComments(e) {
    this.setData({ 'assessForm.comments': e.detail.value })
  },

  async submitAssessForm() {
    const { targetUserId, period, rating, comments } = this.data.assessForm
    if (!String(comments || '').trim()) {
      return wx.showToast({ title: '请填写评价意见', icon: 'none' })
    }
    const schoolId = this.data.currentSchoolId
    this.setData({ busy: true })
    if (typeof wx.showLoading === 'function') wx.showLoading({ title: '正在提交考核…' })
    try {
      await adminService.recordHostAssessment({
        targetUserId,
        schoolId,
        period,
        rating,
        comments: comments.trim()
      })
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      if (typeof wx.showToast === 'function') wx.showToast({ title: '考核记录成功', icon: 'success' })
      this.closeAssessModal()
      this.loadHostKpis()
    } catch (err) {
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      if (typeof wx.showToast === 'function') wx.showToast({ title: errorText(err), icon: 'none' })
    } finally {
      this.setData({ busy: false })
    }
  },

  async openAssessHistoryModal(e) {
    const targetUserId = e.currentTarget.dataset.userid || this.data.currentUserId
    const targetUsername = e.currentTarget.dataset.username || '主持人'
    const schoolId = this.data.currentSchoolId
    if (typeof wx.showLoading === 'function') wx.showLoading({ title: '加载评价历史…' })
    try {
      const res = await adminService.listHostAssessments({ targetUserId, schoolId })
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      this.setData({
        showAssessHistoryModal: true,
        assessHistoryTargetUser: targetUsername,
        assessHistoryList: (res && res.assessments) || []
      })
    } catch (err) {
      if (typeof wx.hideLoading === 'function') wx.hideLoading()
      if (typeof wx.showToast === 'function') wx.showToast({ title: errorText(err), icon: 'none' })
    }
  },

  closeAssessHistoryModal() {
    this.setData({ showAssessHistoryModal: false })
  }
})
