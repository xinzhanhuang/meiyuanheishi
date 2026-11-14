// miniprogram/package-admin/pages/admin-governance/admin-governance.js
const adminService = require('../../../services/admin-service')
const postService = require('../../../services/post-service')
const themeService = require('../../../utils/theme')
const { formatTimeStr, assessmentMonth, errorText, sharedActions } = require('./governance-shared')
const createHqHandlers = require('./governance-hq')
const createModerationHandlers = require('./governance-moderation')
const createTeamHandlers = require('./governance-team')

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
    isHqDrilled: false,
    isBigHost: false,
    isSmallHost: false,
    schoolStandalone: false,
    smallHostSchoolIds: [],
    bigHostSchoolIds: [],

    // 一级导航主体作用域：'platform' (平台总览) | schoolId (具体学校)
    primaryScope: 'platform',

    // 院校切换搜索抽屉
    schoolPickerOpen: false,
    schoolPickerKeyword: '',
    schoolPickerOnlyTodo: false,
    schoolPickerList: [],

    // 平台总览：只渲染待办最多的前几所院校，避免院校多时首屏爆炸
    hqTodoSchools: [],

    // HQ 多校下钻状态与全平台汇总
    hqTotalHiddenPosts: 0,
    hqTotalSuggestions: 0,
    hqTotalAppeals: 0,
    hqTotalCampusAuth: 0,
    hqTotalBanRequests: 0,

    // 置顶管理与吹哨记录
    currentPin: null,
    pinHistory: [],
    pinQuota: {},
    pinReady: false,
    mySuggestions: [],

    contentSubTab: 'posts', // 'posts' | 'samples' (HQ 超管在 Tab 0 的子分类)
    contentSearchKeyword: '',
    reportSearchKeyword: '',
    reports: [],
    reportBadgeCount: 0,
    reportSubTab: 'whistle',
    appealSearchKeyword: '',
    teamSubTab: 'schools', // 'schools' | 'settings' (HQ 超管在 Tab 3 未下钻时的子分类)
    sampleSearchKeyword: '',
    suggestionSearchKeyword: '',
    teamSearchKeyword: '',

    schools: [],
    schoolNames: [],
    selectedSchoolIndex: 0,
    currentSchoolId: '',
    currentSchoolName: '',

    // Tab 数据集
    posts: [],
    postHasMore: false,
    postSkip: 0,

    aiSuggestions: [],
    appeals: [],
    hostGrants: [],
    spamSamples: [],
    hostApplications: [],
    applicationFilter: 'pending',
    teamDrillTab: 'team',
    adminContentTabs: [],
    adminReportTabs: [],
    adminTeamPlatformTabs: [],
    adminTeamDrillTabs: [],
    campusAuthTodos: [],
    campusAuthTotal: 0,

    // 表单与弹窗
    showAppointForm: false,
    hostUserId: '',
    hostRole: 'small_host',
    hostRoleIndex: 0,

    // 超管专属
    banRequests: [],
    logs: [],
    adminSchools: [],
    schoolModal: {
      show: false,
      mode: 'create',
      form: { id: '', schoolId: '', name: '', shortName: '', city: '', logo: '', description: '', contact: '', communityQrCode: '' }
    },

    // 垃圾样本录入半屏弹窗
    showSampleModal: false,
    sampleCategories: [
      { key: 'ad', label: '广告引流', icon: '📢' },
      { key: 'vulgar', label: '涉黄低俗', icon: '🔞' },
      { key: 'abuse', label: '人身攻击', icon: '🤬' },
      { key: 'prohibited', label: '违禁交易', icon: '🚫' },
      { key: 'scam', label: '欺诈风险', icon: '⚠️' },
      { key: 'spam', label: '刷屏引战', icon: '💬' },
      { key: 'other', label: '其他违规', icon: '⚖️' }
    ],
    sampleForm: {
      fromPost: false,
      postId: '',
      content: '',
      category: 'spam',
      reason: '',
      scope: '*'
    },

    // 公告管理 (大主持 / 超管)
    adminAnnouncements: [],
    adminAnnouncementsTotal: 0,
    adminAnnouncementsSkip: 0,
    adminAnnouncementsHasMore: false,
    announcementModal: { show: false, mode: 'create', form: { id: '', title: '', content: '' } },

    // Tab 4: 运营数据与增长归因
    operationsDashboard: null,
    hqSchools: [],
    hqHomeHasMore: false,
    hqHomeNextSkip: 0,
    hqHomeError: '',

    // Tab 3: 主持人月度考核结果
    smallHostMonthlyProgress: null,
    bigHostMonthlyProgress: null,
    personalMonthlyError: '',
    showAssessmentRulesModal: false,
    smallHostMonthlyError: '',
    smallHostMonthlyResults: [],
    smallHostMonthlyHasMore: false,
    bigHostMonthlyResults: [],
    bigHostMonthlyHasMore: false,
    smallHostMonthlyMonth: assessmentMonth()
  },

  onLoad(options) {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    const incoming = options || {}
    if ((incoming.tab === '5' || incoming.tab === '3') && !incoming.schoolId) {
      wx.redirectTo({ url: '/package-admin/pages/admin-workbench/admin-workbench' })
      return
    }
    if (incoming.schoolId && String(incoming.tab) === '3') {
      wx.redirectTo({ url: `/package-admin/pages/admin-operation/admin-operation?schoolId=${encodeURIComponent(incoming.schoolId)}&tab=team` })
      return
    }
    this._options = incoming
    this._skipNextShow = true
    this.checkAccess(true)
  },

  onShow() {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    if (this._skipNextShow) {
      this._skipNextShow = false
      return
    }
    this.checkAccess(false)
  },

  onPullDownRefresh() {
    this._clearAllTabCache()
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

      const isPureSmallHost = roleInfo.isSmallHost && !roleInfo.isBigHost && !roleInfo.isHq
      const isDrilledFromOptions = Boolean(roleInfo.isHq && this._options && this._options.schoolId)

      // 记忆上次访问的院校与 tab（仅 HQ 且非外部指定下钻时生效）
      let storedScope = ''
      let storedTab = null
      if (roleInfo.isHq && initial && !isDrilledFromOptions) {
        try {
          storedScope = wx.getStorageSync('admin_governance_scope') || ''
          const rawTab = wx.getStorageSync('admin_governance_tab')
          storedTab = rawTab !== '' && rawTab !== undefined && rawTab !== null && Number.isFinite(Number(rawTab)) ? Number(rawTab) : null
        } catch (_) {}
      }
      const hasScopeMemory = Boolean(roleInfo.isHq && initial && !isDrilledFromOptions && storedScope && storedScope !== 'platform')
      const primaryScope = roleInfo.isHq
        ? (isDrilledFromOptions ? this._options.schoolId : (hasScopeMemory ? storedScope : 'platform'))
        : curId

      let defaultTab
      if (this._options && this._options.tab != null) {
        defaultTab = Number(this._options.tab)
      } else if (!initial) {
        defaultTab = this.data.currentTab
      } else if (!roleInfo.isHq) {
        defaultTab = isPureSmallHost ? 10 : 0
      } else if (isDrilledFromOptions) {
        defaultTab = 0
      } else if (hasScopeMemory) {
        defaultTab = [0, 1, 2, 3, 4].includes(storedTab) ? storedTab : 0
      } else {
        defaultTab = 0
      }

      const restoredSchool = hasScopeMemory
        ? allowedSchools.find(item => (item.id || item.schoolId || item._id) === storedScope)
        : null
      const isScopeDrilled = roleInfo.isHq && primaryScope !== 'platform'
      const scopeSchoolId = isScopeDrilled ? primaryScope : curId
      const scopeSchoolName = isScopeDrilled
        ? ((restoredSchool && (restoredSchool.name || restoredSchool.schoolName)) || this.data.currentSchoolName || primaryScope)
        : curName

      this.setData({
        ready: true,
        currentUserId,
        role: roleInfo.role,
        roleTitle: roleInfo.roleTitle,
        isHq: roleInfo.isHq,
        schoolStandalone: Boolean(roleInfo.isHq && this._options && this._options.schoolId),
        isBigHost: roleInfo.isBigHost,
        isSmallHost: roleInfo.isSmallHost,
        isHqDrilled: isScopeDrilled,
        primaryScope,
        smallHostSchoolIds: (ctx.v2 && ctx.v2.schools || [])
          .filter(item => item.role === 'small_host').map(item => item.schoolId),
        bigHostSchoolIds: (ctx.v2 && ctx.v2.schools || [])
          .filter(item => item.role === 'big_host').map(item => item.schoolId),
        schools: allowedSchools,
        schoolNames: allowedSchools.map(s => s.name || s.schoolName || s.id || s._id),
        selectedSchoolIndex: restoredSchool ? allowedSchools.indexOf(restoredSchool) : selectedIdx,
        currentSchoolId: scopeSchoolId,
        currentSchoolName: scopeSchoolName,
        currentTab: defaultTab,
        appeals: []
      })

      if (roleInfo.isHq && isDrilledFromOptions && String(this._options.tab) === '4') {
        wx.redirectTo({ url: `/package-admin/pages/admin-school-home/admin-school-home?schoolId=${encodeURIComponent(scopeSchoolId)}` })
        return
      }
      this.syncNavigationTitle(scopeSchoolName)
      // 下钻/恢复现场、或本校大主持进入时立即预取普通举报
      if ((roleInfo.isHq && isScopeDrilled) || roleInfo.isBigHost) {
        this.loadReportedPosts(scopeSchoolId || curId).catch(() => {})
      }

      this.buildAdminTabs()
      this._appealLoadVersion = (this._appealLoadVersion || 0) + 1
      if (defaultTab !== 2 && roleInfo.isHq) {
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
    if (tab !== 1) this._reportSubTabPinned = false
    if (tab === this.data.currentTab) return
    const update = { currentTab: tab }
    if (tab === 5 && this.data.isHq) {
      update.isHqDrilled = false
    }
    this.setData(update)
    if (typeof this._rememberScope === 'function') this._rememberScope(this.data.primaryScope, tab)
    if (this.data.isHq && !this.data.isHqDrilled && (tab === 0 || tab === 1 || tab === 2 || tab === 3 || tab === 5 || tab === 10)) {
      this.loadHqHome(true)
    }
    this.loadCurrentTabData()
    if (this.data.currentTab !== 3 && (this.data.isSmallHost || this.data.isBigHost)) {
      this.loadPersonalMonthlyProgress()
    }
  },

  switchContentSubTab(e) {
    const tab = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab) || 'posts'
    const allowed = (this.data.adminContentTabs || []).map(item => item.key)
    if (allowed.length && !allowed.includes(tab)) return
    if (tab === 'pins' && !this.data.currentSchoolId) {
      wx.showToast({ title: '请先选择院校', icon: 'none' })
      return
    }
    this.setData({ contentSubTab: tab, contentSearchKeyword: '', pinReady: tab !== 'pins' })
    if (tab === 'samples') {
      this.loadSpamSamplesAdmin()
    } else if (tab === 'pins') {
      this.loadPinHistory(this.data.currentSchoolId)
    }
  },

  switchReportSubTab(e) {
    const tab = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab) === 'ordinary' ? 'ordinary' : 'whistle'
    this._reportSubTabPinned = true
    this.setData({ reportSubTab: tab, suggestionSearchKeyword: '', reportSearchKeyword: '' })
    if (tab === 'ordinary' && (this.data.isHq || this.data.isBigHost)) {
      this.loadReportedPosts(this.data.isHqDrilled ? this.data.currentSchoolId : '')
    }
  },

  switchTeamSubTab(e) {
    const tab = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab) || 'schools'
    this.setData({ teamSubTab: tab, teamSearchKeyword: '' })
    if (tab === 'settings') {
      this.loadAdminSchools()
    } else {
      this.loadHqHome(true)
    }
  },

  browseNormalPosts() {
    wx.switchTab({ url: '/pages/index/index' })
  },

  goToAiOperations() {
    wx.navigateTo({
      url: '/package-admin/pages/ai-operations/ai-operations'
    })
  },

  _getTabCache(key) {
    if (!this._tabCacheMap) this._tabCacheMap = new Map()
    const entry = this._tabCacheMap.get(key)
    if (entry && (Date.now() - entry.time < 90000)) {
      return entry.data
    }
    return null
  },

  _setTabCache(key, data) {
    if (!this._tabCacheMap) this._tabCacheMap = new Map()
    this._tabCacheMap.set(key, {
      time: Date.now(),
      data
    })
  },

  _clearAllTabCache() {
    if (this._tabCacheMap) this._tabCacheMap.clear()
  },

  /**
   * 切换校区
   */
  syncNavigationTitle(name) {
    const title = String(name || this.data.currentSchoolName || this.data.currentSchoolId || '').trim()
    if (!title) return
    if (typeof wx.setNavigationBarTitle === 'function') wx.setNavigationBarTitle({ title })
  },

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
    this.syncNavigationTitle(curName)
    this._appealLoadVersion = (this._appealLoadVersion || 0) + 1
    if (this.data.currentTab !== 2 && (this.data.isBigHost || this.data.isHq)) {
      this.loadPendingAppeals(curId).catch(() => {})
    }
    this.loadCurrentTabData()
  },

  onUnload() {
    if (this._adminBadgeTimer) clearTimeout(this._adminBadgeTimer)
    if (this._contentSearchTimer) clearTimeout(this._contentSearchTimer)
    if (this._appealSearchTimer) clearTimeout(this._appealSearchTimer)
    this._adminBadgeTimer = null
    this._contentSearchTimer = null
    this._appealSearchTimer = null
  },

  stopBubble() {},

  viewPostDetail(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    const schoolId = e.currentTarget.dataset.schoolid || this.data.currentSchoolId
    wx.navigateTo({
      url: `/pages/plate2/plate2?id=${encodeURIComponent(id)}&schoolId=${encodeURIComponent(schoolId)}`
    })
  },

  /**
   * 查看被封禁/受限用户的公开个人主页
   */
  viewUserProfile(e) {
    const userId = e.currentTarget.dataset.userid
    if (!userId) {
      wx.showToast({ title: '未获取到用户标识', icon: 'none' })
      return
    }
    wx.navigateTo({
      url: `/pages/user-home/user-home?userId=${encodeURIComponent(userId)}`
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
   * 加载当前 Tab 对应数据
   */
  async loadCurrentTabData(forceRefresh = false) {
    const schoolId = this.data.currentSchoolId
    const isPlatformView = this.data.isHq && !this.data.isHqDrilled
    const cacheKey = isPlatformView ? `platform_tab_${this.data.currentTab}` : `${schoolId}_tab_${this.data.currentTab}`
    if (!forceRefresh) {
      const cached = this._getTabCache(cacheKey)
      if (cached) {
        this.setData(cached)
        return
      }
    }

    // 总部未下钻状态下，Tab 0/1/2/3/5/10 统一加载全国各大院校宏观汇总大盘
    if (this.data.isHq && !this.data.isHqDrilled && (this.data.currentTab === 0 || this.data.currentTab === 1 || this.data.currentTab === 2 || this.data.currentTab === 3 || this.data.currentTab === 5 || this.data.currentTab === 10)) {
      this.setData({ loading: true })
      try {
        const hqHomeStale = forceRefresh || (Date.now() - (this._hqHomeAt || 0) > 20000)
        if (this.data.currentTab === 0) {
          await Promise.all([
            hqHomeStale ? this.loadHqHome(true) : Promise.resolve(),
            this.loadSpamSamplesAdmin()
          ])
        } else if (this.data.currentTab === 3) {
          await Promise.all([
            hqHomeStale ? this.loadHqHome(true) : Promise.resolve(),
            this.loadGlobalBanRequests(),
            this.loadHqAdminLogs(),
            this.loadAdminSchools()
          ])
        } else if (hqHomeStale) {
          await this.loadHqHome(true)
        }
      } finally {
        this.setData({ loading: false })
      }
      return
    }

    if (!schoolId) return

    this.setData({ loading: true })
    try {
      if (this.data.currentTab === 5) {
        if (this.data.isHq) await this.loadHqHome(true)
      } else if (this.data.currentTab === 0) {
        if (this.data.contentSubTab === 'pins') {
          await this.loadPinHistory(schoolId)
        } else if (typeof adminService.listHostPosts === 'function') {
          const postOptions = { skip: 0, limit: 20 }
          const searchKeyword = String(this.data.contentSearchKeyword || '').trim()
          if (searchKeyword) postOptions.keyword = searchKeyword
          const [res] = await Promise.all([
            adminService.listHostPosts(schoolId, postOptions),
            this.data.isHq ? this.loadSpamSamplesAdmin() : Promise.resolve()
          ])
          this.setData({
            posts: res.posts || [],
            postHasMore: res.hasMore,
            postSkip: res.nextSkip || 0
          })
          if (typeof this.refreshAdminTabBadges === 'function') this.refreshAdminTabBadges()
        }
      } else if (this.data.currentTab === 1) {
        const [suggestionsRes] = await Promise.all([
          typeof adminService.listHostSuggestions === 'function'
            ? adminService.listHostSuggestions(schoolId, { status: 'pending' }).catch(() => ({ suggestions: [] }))
            : Promise.resolve({ suggestions: [] }),
          (this.data.isHq || this.data.isBigHost) && typeof this.loadReportedPosts === 'function'
            ? this.loadReportedPosts(schoolId).catch(() => [])
            : Promise.resolve([])
        ])
        const rawSuggestions = (suggestionsRes && suggestionsRes.suggestions) || (Array.isArray(suggestionsRes) ? suggestionsRes : [])
        const suggestions = rawSuggestions.map(item => {
          const displayTime = formatTimeStr(item.time || item.createdAt)
          return Object.assign({}, item, {
            time: displayTime,
            createdAt: displayTime
          })
        })

        // 前端静默补全小主持建议缺失的原帖正文与配图
        const missingSuggestions = suggestions.filter(s => (!s.postSummary || !s.postSummary.nr) && s.postId)
        if (missingSuggestions.length) {
          await Promise.all(missingSuggestions.map(async item => {
            try {
              const pRes = await postService.getPost(item.postId, item.schoolId || schoolId)
              const p = (pRes && (pRes.data || pRes.post || pRes)) || {}
              const detail = p.ss_xx || p
              const textContent = detail.nr || p.nr || p.title || detail.title || p.content || (detail.orderdetail && (detail.orderdetail.desc || detail.orderdetail.title)) || ''
              item.postSummary = item.postSummary || {}
              item.postSummary.nr = textContent
              if (!item.postSummary.tp || !item.postSummary.tp.length) {
                item.postSummary.tp = Array.isArray(detail.tp) ? detail.tp.slice(0, 3) : []
              }
              item.postText = textContent
            } catch (_) {}
          }))
        }

        const nextReports = Array.isArray(this.data.reports) ? this.data.reports : []
        // 用户没有手动切换时，自动落到实际有内容的一类，避免红点亮着却是空列表
        const autoSubTab = (!this._reportSubTabPinned && this.data.reportSubTab === 'whistle' &&
          (!suggestions || suggestions.length === 0) && nextReports.length > 0) ? 'ordinary' : this.data.reportSubTab
        this.setData({
          aiSuggestions: suggestions || [],
          reports: nextReports,
          reportSubTab: autoSubTab
        })
        if (typeof this.refreshAdminTabBadges === 'function') this.refreshAdminTabBadges()
      } else if (this.data.currentTab === 2) {
        if (this.data.isHq && typeof adminService.listAppeals === 'function') {
          await this.loadPendingAppeals(schoolId)
        }
      } else if (this.data.currentTab === 10) {
        await this.loadPinHistory(schoolId)
      } else if (this.data.currentTab === 11) {
        await this.loadMySuggestions(schoolId)
      } else if (this.data.currentTab === 3) {
        if (this.data.isHq && !this.data.isHqDrilled) {
          await this.loadHqHome(true)
          const [bans, logs, schoolsAdminRes] = await Promise.all([
            typeof adminService.listGlobalBanRequests === 'function' ? adminService.listGlobalBanRequests().catch(() => []) : Promise.resolve([]),
            typeof adminService.listLogs === 'function' ? adminService.listLogs(30).catch(() => []) : Promise.resolve([]),
            typeof adminService.listSchoolsAdmin === 'function' ? adminService.listSchoolsAdmin().catch(() => ({ schools: [] })) : Promise.resolve({ schools: [] })
          ])
          const normalizedBans = this._normalizeBanRequests(bans)
          this.setData({
            banRequests: normalizedBans.requests,
            hqTotalBanRequests: normalizedBans.pendingCount,
            logs: logs || [],
            adminSchools: (schoolsAdminRes && schoolsAdminRes.schools) || []
          })
        } else {
          // 单校视角：按「团队与考核 / 申请与认证 / 校园公告」子段懒加载
          await this.loadTeamDrillTab()
        }
      } else if (this.data.currentTab === 4) {
        if (typeof adminService.getOperationsDashboard === 'function') {
          const dash = await adminService.getOperationsDashboard(schoolId)
          if (dash && dash.selectedSchool) {
            Object.assign(dash, {
              userStats: dash.selectedSchool.userStats || {},
              contentStats: dash.selectedSchool.contentStats || {},
              governanceStats: dash.selectedSchool.governanceStats || {},
              growthStats: dash.selectedSchool.growthStats || {},
              growthSources: dash.selectedSchool.growthSources || [],
              hostRankings: dash.selectedSchool.hostRankings || [],
              myGrowth: dash.selectedSchool.myGrowth || null,
              schoolOpsReady: true
            })
          }
          this.setData({ operationsDashboard: dash })
        }
      }
    } catch (err) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: errorText(err), icon: 'none' })
      }
    } finally {
      this.setData({ loading: false })
      const snapshot = {}
      if (this.data.currentTab === 0) {
        snapshot.posts = this.data.posts
        snapshot.spamSamples = this.data.spamSamples
        snapshot.reports = this.data.reports
      } else if (this.data.currentTab === 1) {
        snapshot.aiSuggestions = this.data.aiSuggestions
      } else if (this.data.currentTab === 2) {
        snapshot.appeals = this.data.appeals
      } else if (this.data.currentTab === 3) {
        snapshot.hostGrants = this.data.hostGrants
        snapshot.schoolAnnouncements = this.data.schoolAnnouncements
        snapshot.hostApplications = this.data.hostApplications
        snapshot.campusAuthTodos = this.data.campusAuthTodos
        snapshot.banRequests = this.data.banRequests
        snapshot.logs = this.data.logs
        snapshot.adminSchools = this.data.adminSchools
      } else if (this.data.currentTab === 4) {
        snapshot.operationsDashboard = this.data.operationsDashboard
      } else if (this.data.currentTab === 5) {
        snapshot.hqSchools = this.data.hqSchools
        snapshot.operationsDashboard = this.data.operationsDashboard
      } else if (this.data.currentTab === 10) {
        snapshot.currentPin = this.data.currentPin
        snapshot.pinHistory = this.data.pinHistory
      } else if (this.data.currentTab === 11) {
        snapshot.mySuggestions = this.data.mySuggestions
      }
      this._setTabCache(cacheKey, snapshot)
    }
  },

  ...sharedActions,
  ...createHqHandlers({ adminService }),
  ...createModerationHandlers({ adminService }),
  ...createTeamHandlers({ adminService })
})
