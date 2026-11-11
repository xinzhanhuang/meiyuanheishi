// miniprogram/package-admin/pages/admin-governance/admin-governance.js
const adminService = require('../../../services/admin-service')
const postService = require('../../../services/post-service')
const themeService = require('../../../utils/theme')
const AI_COMMUNITY_REQUEST_KEY = 'aiCommunityCycleRequestId'

function formatTimeStr(val) {
  if (!val) return '近期'
  let d = null
  if (val instanceof Date) {
    d = val
  } else if (typeof val === 'number' || /^\d{10,13}$/.test(String(val).trim())) {
    d = new Date(Number(val))
  } else {
    const parsed = new Date(val)
    if (!isNaN(parsed.getTime())) {
      d = parsed
    }
  }
  if (d && !isNaN(d.getTime())) {
    const pad = n => (n < 10 ? '0' + n : n)
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  }
  const str = String(val).trim().replace('T', ' ')
  return str.length > 16 ? str.slice(0, 16) : str
}

function savedAiCommunityRequestId() {
  try { return wx.getStorageSync(AI_COMMUNITY_REQUEST_KEY) || '' } catch (_) { return '' }
}

function saveAiCommunityRequestId(value) {
  try {
    if (value) wx.setStorageSync(AI_COMMUNITY_REQUEST_KEY, value)
    else wx.removeStorageSync(AI_COMMUNITY_REQUEST_KEY)
  } catch (_) {}
}

function assessmentMonth() {
  const now = new Date(Date.now() + 8 * 3600000)
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
}

function errorText(error) {
  const code = error && error.result && error.result.code
  const mapped = {
    PERMISSION_DENIED: '权限已失效或不足',
    SCHOOL_SCOPE_DENIED: '无该校管理权限',
    INVALID_SCHOOL: '学校不可用',
    USER_NOT_FOUND: '用户不存在',
    ROLE_CHANGE_REQUIRED: '请先撤职，再任命另一角色',
    GRANT_CONFLICT: '授权记录冲突，需核查',
    REPORT_THRESHOLD_REVIEW_REQUIRED: '累计举报过多，需超管复核'
  }[code]
  if (mapped) return mapped
  const raw = String((error && (error.errMsg || error.message)) || '')
  if (raw.includes('-404012') || raw.includes('timeout') || raw.includes('polling exceed')) {
    return '云端响应稍有延迟，请稍后下拉刷新或点击重试'
  }
  return (error && error.message) || '操作失败'
}

function aiPostErrorDetail(error) {
  const raw = String(error && (error.errMsg || error.message) || '')
  return raw.replace(/https?:\/\/\S+/gi, '[网址已隐藏]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [已隐藏]')
    .replace(/sk-[A-Za-z0-9_-]+/gi, '[密钥已隐藏]')
    .replace(/(?:openid|userId|token|apiKey)\s*[:=]\s*[^\s,;]+/gi, '[身份或凭据已隐藏]')
    .replace(/\bo[A-Za-z0-9_-]{24,}\b/g, '[身份标识已隐藏]')
    .replace(/usr_[A-Za-z0-9_-]+/gi, '[用户标识已隐藏]')
    .replace(/[A-Za-z0-9_-]{32,}/g, '[长标识已隐藏]')
    .slice(0, 240)
}

function aiTaskTime(timestamp) {
  if (!Number.isFinite(Number(timestamp))) return '时间未知'
  const date = new Date(Number(timestamp) + 8 * 3600000)
  return `${date.getUTCMonth() + 1}月${date.getUTCDate()}日 ${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}`
}

const AI_COMMENT_REASONS = {
  DISABLED: 'AI 总开关未开启', POST_UNAVAILABLE: '帖子已下架或不可评论',
  SELF_COMMENT_DENIED: '原帖作者不能评论自己的帖子', ALREADY_COMMENTED: '该角色已评论过这篇帖子',
  IN_PROGRESS: '相同请求正在处理', MODEL_SKIPPED: '角色决定本次不评论',
  LOW_QUALITY: '评论内容未通过质量检查', CONTENT_CHECK_FAILED: '评论内容安全检查未通过',
  POST_CHANGED: '原帖状态或内容已变化', MODEL_KEY_MISSING: '服务端尚未配置模型 Key',
  MODEL_FAILED: '模型生成失败', DUPLICATE_REQUEST: '请求已处理',
  BATCH_NOT_FOUND: '批次已失效', INVALID_STEP: '批次步骤无效',
  REPLY_TARGET_UNAVAILABLE: '评论或原帖已不可回复', TARGET_CHANGED: '评论或原帖内容已变化',
  ALREADY_REPLIED: '原帖作者已回复', RUN_STATE_CHANGED: '回复任务状态已变化'
}

const AI_CYCLE_REASONS = {
  ...AI_COMMENT_REASONS, NOT_AWAKE: '本次未唤醒', NO_AI_POSTS: '暂无适合参与的 AI 帖子',
  NO_NEW_COMMENT: '本次没有新评论', INVALID_SELECTION: '浏览时选择的帖子已不可用',
  STAGE_INTERRUPTED: '阶段运行中断', STAGE_FAILED: '阶段调用失败',
  CANDIDATE_READ_FAILED: '候选帖子读取失败', BROWSE_MODEL_FAILED: '浏览选帖失败',
  COMMENT_STATE_FAILED: '评论运行记录写入失败', COMMENT_STAGE_FAILED: '评论发布阶段失败',
  REPLY_STATE_FAILED: '回复运行记录写入失败', REPLY_STAGE_FAILED: '作者回复阶段失败',
  MODEL_TIMEOUT: '模型请求超时', MODEL_HTTP_ERROR: '模型接口请求失败',
  MODEL_INVALID_RESPONSE: '模型返回格式异常', MODEL_RESPONSE_TOO_LARGE: '模型返回内容过大',
  MODEL_OUTPUT_TRUNCATED: '模型输出被截断',
  POST_RUN_INCOMPLETE: '发帖任务中断', RECOVERED: '已从运行记录恢复',
  PUBLISHED: '已发布', UNKNOWN: '未知原因'
}

function aiCycleStageText(stage, kind, roleNames, roleIds) {
  if (!stage) return '等待执行'
  const roleIndex = roleIds.indexOf(stage.roleId)
  const role = roleIndex > 0 ? roleNames[roleIndex] : '随机角色'
  const reason = (AI_CYCLE_REASONS[stage.reason] || stage.reason || '未知原因') +
    (stage.errorCode ? `（错误码 ${stage.errorCode}）` : '')
  if (kind === 'post') return `角色：${role}；${stage.status === 'published' ? `已发布：${stage.excerpt || '点击查看帖子'}` : `${stage.status === 'skipped' ? '跳过' : '失败'}：${reason}`}`
  if (kind === 'browse') return `浏览角色：${role}；浏览 ${stage.browseCount || 0} 篇；${stage.status === 'published' ? `已评论：${stage.commentText || '点击查看帖子'}` : `${stage.status === 'skipped' ? '未参与' : '失败'}：${reason}`}`
  return `原帖作者：${role}；${stage.status === 'published' ? `已回复：${stage.replyText || '点击查看帖子'}` : `${stage.status === 'skipped' ? '未回复' : '失败'}：${reason}`}`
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
    isHqDrilled: false,
    isBigHost: false,
    isSmallHost: false,
    smallHostSchoolIds: [],
    bigHostSchoolIds: [],

    // 一级导航主体作用域：'platform' (平台总览) | schoolId (具体学校)
    primaryScope: 'platform',

    // HQ 多校下钻状态与全平台汇总
    hqTotalHiddenPosts: 0,
    hqTotalSuggestions: 0,
    hqTotalAppeals: 0,
    hqTotalCampusAuth: 0,
    hqTotalBanRequests: 0,

    // 置顶管理与吹哨记录
    currentPin: null,
    pinHistory: [],
    pinQuota: null,
    mySuggestions: [],

    contentSubTab: 'posts', // 'posts' | 'samples' (HQ 超管在 Tab 0 的子分类)
    teamSubTab: 'schools', // 'schools' | 'settings' (HQ 超管在 Tab 3 未下钻时的子分类)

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
    showCreateSchoolModal: false,
    showEditSchoolModal: false,
    createSchoolForm: { id: '', name: '', shortName: '', city: '', logo: '', description: '', contact: '', communityQrCode: '' },
    editSchoolForm: { schoolId: '', name: '', shortName: '', city: '', logo: '', description: '', contact: '', communityQrCode: '' },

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
    aiPostLoading: false,
    aiPostBusy: false,
    aiPostEnabled: false,
    aiPostDailyLimit: 5,
    aiPostDailyTarget: 5,
    aiActiveStartHour: 9,
    aiActiveEndHour: 23,
    aiTopicBias: '',
    aiMaterials: [],
    aiTimeline: [],
    aiOperationsStatus: '',
    aiFailedTasks: [],
    aiPostRoleIndex: 0,
    aiPostRoleNames: ['随机角色'],
    aiPostRoleIds: [''],
    aiPostResult: '',
    aiCommentTargets: [],
    aiCommentTargetLabels: [],
    aiCommentTargetIndex: 0,
    aiCommentLoading: false,
    aiCommentBusy: false,
    aiCommentResult: '',
    aiCommentBatchBusy: false,
    aiCommentBatchSummary: '',
    aiCommentBatchResults: [],
    aiCommunityBusy: false,
    aiCommunityRoleNames: '加载中…',
    aiCommunitySummary: '',
    aiCommunityPostText: '等待执行',
    aiCommunityBrowseText: '等待执行',
    aiCommunityReplyText: '等待执行',
    aiCommunityPostId: '',
    aiCommunityCommentPostId: '',
    aiCommunityReplyPostId: '',
    simulationLogs: [],
    simulationProgressText: '',
    simulationScrollTop: 0,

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
    showAssessmentRulesModal: false,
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
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    this._options = options || {}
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
      const defaultTab = this._options && this._options.tab != null
        ? Number(this._options.tab) : (initial ? (roleInfo.isHq ? 5 : (isPureSmallHost ? 10 : 0)) : this.data.currentTab)

      const isDrilledFromOptions = Boolean(roleInfo.isHq && this._options && this._options.schoolId)
      const primaryScope = roleInfo.isHq ? (isDrilledFromOptions ? this._options.schoolId : 'platform') : curId

      this.setData({
        ready: true,
        currentUserId,
        role: roleInfo.role,
        roleTitle: roleInfo.roleTitle,
        isHq: roleInfo.isHq,
        isBigHost: roleInfo.isBigHost,
        isSmallHost: roleInfo.isSmallHost,
        isHqDrilled: isDrilledFromOptions,
        primaryScope,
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
      if (roleInfo.isHq && this.data.currentTab === 5) {
        this.loadAiPostConfig()
        this.loadAiCommunityCycle()
      }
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
    const update = { currentTab: tab }
    if (tab === 5 && this.data.isHq) {
      update.isHqDrilled = false
    }
    this.setData(update)
    if (this.data.isHq && !this.data.isHqDrilled && (tab === 0 || tab === 1 || tab === 2 || tab === 3 || tab === 5 || tab === 10)) {
      this.loadHqHome(true)
    }
    this.loadCurrentTabData()
    if (tab === 5 && this.data.isHq) {
      this.loadAiPostConfig()
      this.loadAiCommunityCycle()
    }
    if (this.data.currentTab !== 3 && (this.data.isSmallHost || this.data.isBigHost)) {
      this.loadPersonalMonthlyProgress()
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
    let target = null
    let targetTab = 0

    if (type === 'applications') {
      target = schools.find(s => (s.pendingApplications || 0) > 0)
      targetTab = 3
    } else if (type === 'suggestions') {
      target = schools.find(s => (s.pendingSuggestions || 0) > 0)
      targetTab = 1
    } else if (type === 'reports') {
      target = schools.find(s => (s.pendingReports || 0) > 0)
      targetTab = 1
    } else if (type === 'appeals') {
      target = schools.find(s => (s.pendingAppeals || 0) > 0)
      targetTab = 2
    } else if (type === 'campusAuth') {
      target = schools.find(s => (s.pendingCampusAuth || 0) > 0)
      targetTab = 3
    }

    if (target) {
      this.openHqSchool({
        currentTarget: {
          dataset: {
            schoolid: target.schoolId,
            tab: targetTab
          }
        }
      })
    } else {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '全网暂无此类待办', icon: 'none' })
      }
    }
  },

  async loadAiPostConfig() {
    if (!this.data.isHq || typeof adminService.aiAutoPost !== 'function') return
    this.setData({ aiPostLoading: true })
    try {
      const res = await adminService.aiAutoPost('getConfig')
      const config = res.config || {}
      const roles = Array.isArray(config.roles) ? config.roles.filter(role => role && role.enabled !== false && role.id && role.name) : []
      const roleIds = ['', ...roles.map(role => role.id)]
      const names = roles.map(role => role.name).join('、')
      const selectedRoleId = this.data.aiPostRoleIds[this.data.aiPostRoleIndex] || ''
      this.setData({ aiPostEnabled: !!config.enabled,
        aiPostDailyLimit: Number.isInteger(config.dailyPostLimit) ? config.dailyPostLimit : 8,
        aiPostDailyTarget: Number.isInteger(config.dailyPostTarget) ? config.dailyPostTarget : 5,
        aiActiveStartHour: Number.isInteger(config.activeStartHour) ? config.activeStartHour : 9,
        aiActiveEndHour: Number.isInteger(config.activeEndHour) ? config.activeEndHour : 23,
        aiTopicBias: config.topicBias || '',
        aiMaterials: Array.isArray(config.materials) ? config.materials : [],
        aiTimeline: Array.isArray(config.timeline) ? config.timeline : [],
        aiPostRoleIds: roleIds, aiPostRoleNames: ['随机角色', ...roles.map(role => role.name)],
        aiPostRoleIndex: Math.max(0, roleIds.indexOf(selectedRoleId)),
        aiCommunityRoleNames: names || '暂无可用角色' })
      this.loadAiOperationsStatus()
    } catch (error) {
      this.setData({ aiPostResult: 'AI 发帖配置暂不可用：' + (error.message || '加载失败') })
    } finally {
      this.setData({ aiPostLoading: false })
    }
  },

  async saveAiPostConfig() {
    if (!this.data.isHq || typeof adminService.aiAutoPost !== 'function') return
    const dailyPostLimit = Number(this.data.aiPostDailyLimit) || 8
    const dailyPostTarget = Number(this.data.aiPostDailyTarget) || 5
    const activeStartHour = Number(this.data.aiActiveStartHour) || 9
    const activeEndHour = Number(this.data.aiActiveEndHour) || 23
    return adminService.aiAutoPost('updateConfig', {
      enabled: Boolean(this.data.aiPostEnabled),
      dailyPostLimit,
      dailyPostTarget,
      activeStartHour,
      activeEndHour,
      topicBias: this.data.aiTopicBias || ''
    })
  },

  async loadAiOperationsStatus() {
    try {
      const status = await adminService.aiAutoPost('getOperationsStatus')
      const failed = Array.isArray(status.failed) ? status.failed : []
      this.setData({ aiOperationsStatus: `待执行互动 ${status.pending || 0} 项；失败任务 ${failed.length} 项（最近最多显示 10 项）`,
        aiFailedTasks: failed.map(item => ({ ...item,
          kindText: item.kind === 'reply' ? '作者回复' : '一级评论',
          failedAtText: aiTaskTime(item.failedAt || item.lastFinishedAt || item.updatedAt) })) })
    } catch (_) { this.setData({ aiOperationsStatus: '互动运行状态暂不可用' }) }
  },

  showAiCommunityCycle(cycle) {
    if (!cycle) return
    const stages = cycle.stages || {}
    this.setData({ aiCommunitySummary: cycle.status === 'completed'
      ? '本次 AI 社区运营测试已结束' : 'AI 社区运营测试进行中……',
    aiCommunityPostText: aiCycleStageText(stages.post, 'post', this.data.aiPostRoleNames, this.data.aiPostRoleIds),
    aiCommunityBrowseText: aiCycleStageText(stages.browse, 'browse', this.data.aiPostRoleNames, this.data.aiPostRoleIds),
    aiCommunityReplyText: aiCycleStageText(stages.reply, 'reply', this.data.aiPostRoleNames, this.data.aiPostRoleIds),
    aiCommunityPostId: stages.post && stages.post.postId || '',
    aiCommunityCommentPostId: stages.browse && stages.browse.postId || '',
    aiCommunityReplyPostId: stages.reply && stages.reply.postId || '' })
  },

  async loadAiCommunityCycle() {
    if (!this.data.isHq || this.data.aiCommunityBusy) return
    try {
      const res = await adminService.aiAutoPost('getCommunityCycle')
      if (!res.cycle) return
      this.showAiCommunityCycle(res.cycle)
      if (res.cycle.status === 'running') await this.driveAiCommunityCycle(res.cycle)
    } catch (error) {
      this.setData({ aiCommunitySummary: `运行记录暂不可用：${aiPostErrorDetail(error) || '请重试'}` })
    }
  },

  async driveAiCommunityCycle(cycle) {
    if (this._communityRunning || !cycle || cycle.status !== 'running') return
    this._communityRunning = true
    this.setData({ aiCommunityBusy: true })
    try {
      let inProgressChecks = 0
      for (let step = 0; step < 8 && cycle.status === 'running'; step++) {
        const res = await adminService.aiAutoPost('runCommunityCycleStage', { cycleId: cycle.cycleId })
        if (!res.success) throw new Error(res.reason || '阶段执行失败')
        cycle = res.cycle
        this.showAiCommunityCycle(cycle)
        if (res.reason === 'IN_PROGRESS') {
          inProgressChecks++
          if (inProgressChecks >= 3) break
          await new Promise(resolve => setTimeout(resolve, 2000))
        } else inProgressChecks = 0
      }
      if (cycle.status === 'running') this.setData({ aiCommunitySummary: '已有阶段正在运行；重新进入本页将继续并显示结果' })
      else saveAiCommunityRequestId('')
    } catch (error) {
      this.setData({ aiCommunitySummary: `测试暂未完成：${aiPostErrorDetail(error) || '请重试'}；重新进入本页可继续` })
    } finally {
      this._communityRunning = false
      this.setData({ aiCommunityBusy: false })
    }
  },

  async runAiCommunityCycle() {
    console.log('[runAiCommunityCycle] triggered, isHq:', this.data.isHq, 'aiPostEnabled:', this.data.aiPostEnabled, 'aiCommunityBusy:', this.data.aiCommunityBusy)
    if (!this.data.isHq) {
      return this.alertAction('权限不足', '当前账号未识别为 HQ 总部管理员，暂无权运行 AI 社区运营测试。')
    }

    if (this.data.aiCommunityBusy || this._communityRunning) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: 'AI 运营测试正在进行中，请稍候...', icon: 'none' })
      }
      return
    }

    if (this._aiCommunityConfirming) return

    // 智能引导：如果开关尚未开启，弹窗询问是否一键自动开启并测试
    if (!this.data.aiPostEnabled) {
      this._aiCommunityConfirming = true
      let enableAndRun = false
      try {
        enableAndRun = await this.confirmAction('开启发帖提示', 'AI 社区运营真实测试需要开启总开关。是否立即自动开启并保存设置，然后继续真实测试？', { confirmText: '开启测试', confirmColor: '#e65100' })
      } finally {
        this._aiCommunityConfirming = false
      }

      console.log('[runAiCommunityCycle] enableAndRun:', enableAndRun)
      if (!enableAndRun) return

      if (typeof wx.showLoading === 'function') {
        wx.showLoading({ title: '正在开启总开关...', mask: true })
      }
      try {
        const dailyPostLimit = Number(this.data.aiPostDailyLimit) || 8
        const dailyPostTarget = Number(this.data.aiPostDailyTarget) || 5
        const activeStartHour = Number(this.data.aiActiveStartHour) || 9
        const activeEndHour = Number(this.data.aiActiveEndHour) || 23
        await adminService.aiAutoPost('updateConfig', {
          enabled: true,
          dailyPostLimit, dailyPostTarget, activeStartHour, activeEndHour,
          topicBias: this.data.aiTopicBias || ''
        })
        this.setData({ aiPostEnabled: true })
      } catch (saveErr) {
        if (typeof wx.hideLoading === 'function') wx.hideLoading()
        console.error('[runAiCommunityCycle] auto enable failed:', saveErr)
        return this.alertAction('开启总开关失败', `无法保存总开关：${aiPostErrorDetail(saveErr) || saveErr.message || '未知错误'}\n请检查云函数是否正常部署。`)
      }
    } else {
      // 开关已开启，进行防误触真实发布提示（微信 confirmText 最多 4 个字符）
      this._aiCommunityConfirming = true
      let confirmed = false
      try {
        confirmed = await this.confirmAction('真实发布确认', '注意：本次测试不是沙盒模拟，将真实在校园广场发布公开可见的 AI 帖子、评论与回复，并真实消耗今日发帖额度。确认继续发布？', { confirmText: '确认发布', confirmColor: '#e65100' })
      } finally {
        this._aiCommunityConfirming = false
      }

      console.log('[runAiCommunityCycle] confirmed:', confirmed)
      if (!confirmed || this.data.aiCommunityBusy) return
    }

    try {
      await this.runInterleavedSimulation()
    } catch (error) {
      console.error('[runAiCommunityCycle] error:', error)
      return this.alertAction('测试未能完成', `启动测试失败：${aiPostErrorDetail(error) || error.message || '未知原因'}`)
    }
  },

  async runInterleavedSimulation() {
    this._communityRunning = true
    this.setData({
      aiCommunityBusy: true,
      simulationLogs: [],
      simulationProgressText: '准备启动...',
      aiCommunitySummary: '全员交织演练进行中……'
    })
    try {
      const configRes = await adminService.aiAutoPost('getConfig')
      const activeRoles = (configRes.config && configRes.config.roles || []).filter(r => r.enabled !== false)
      if (!activeRoles.length) {
        throw new Error('当前无可用的 AI 角色，请先载入预置或添加角色')
      }

      // 规划交织动作队列 (Interleaved Steps)
      // 目标：活跃角色陆续发帖，同时穿插彼此串门短评与作者回复
      const steps = []
      const roleList = [...activeRoles]
      const pendingCommentIds = []
      let postCount = 0
      let commentCount = 0
      let replyCount = 0

      for (let i = 0; i < roleList.length; i++) {
        // 每发 1 篇帖
        steps.push({ actionType: 'post', roleId: roleList[i].id, roleName: roleList[i].name })
        // 当至少有 1 篇帖子后，交替穿插由其他角色评论
        if (i >= 1) {
          const commenter = roleList[(i + 1) % roleList.length]
          steps.push({ actionType: 'comment', roleId: commenter.id, roleName: commenter.name })
          // 如果有待回复的评论，安排原作者二级回复
          steps.push({ actionType: 'reply' })
        }
      }
      // 收尾再追加两次评论与回复
      if (roleList.length >= 2) {
        steps.push({ actionType: 'comment', roleId: roleList[0].id, roleName: roleList[0].name })
        steps.push({ actionType: 'reply' })
      }

      const totalSteps = steps.length
      const currentLogs = []
      let lastPublishedPostId = ''

      for (let stepIndex = 0; stepIndex < steps.length; stepIndex++) {
        const item = steps[stepIndex]
        this.setData({
          simulationProgressText: `${stepIndex + 1}/${totalSteps}：${item.actionType === 'post' ? `${item.roleName} 发帖中` : item.actionType === 'comment' ? `${item.roleName} 选帖评论` : '原作者回复'}...`,
          aiCommunitySummary: `全员交织演练进行中 (${stepIndex + 1}/${totalSteps})...`
        })

        let callParams = { actionType: item.actionType }
        if (item.actionType === 'post') {
          callParams.roleId = item.roleId
        } else if (item.actionType === 'comment') {
          callParams.roleId = item.roleId
          if (lastPublishedPostId) callParams.targetPostId = lastPublishedPostId
        } else if (item.actionType === 'reply') {
          if (!pendingCommentIds.length) continue
          callParams.commentId = pendingCommentIds.shift()
        }

        try {
          const res = await adminService.aiAutoPost('runSimulationStep', callParams)
          console.log('[runSimulationStep res]', item.actionType, item.roleName, res)
          if (res && res.success && res.status === 'published') {
            if (res.actionType === 'post' && res.postId) {
              lastPublishedPostId = res.postId
            }
            const logEntry = {
              id: `log_${Date.now()}_${stepIndex}`,
              type: res.actionType,
              roleName: res.roleName || item.roleName || 'AI角色',
              targetRoleName: res.targetRoleName || '',
              text: res.text || '',
              postId: res.postId || ''
            }
            if (res.actionType === 'post') postCount++
            else if (res.actionType === 'comment') {
              commentCount++
              if (res.commentId) pendingCommentIds.push(res.commentId)
            } else if (res.actionType === 'reply') replyCount++

            currentLogs.push(logEntry)
            this.setData({
              simulationLogs: [...currentLogs],
              simulationScrollTop: currentLogs.length * 80
            })
          } else {
            const reasonKey = (res && (res.reason || res.status)) || '未知原因'
            const reasonText = AI_CYCLE_REASONS[reasonKey] || reasonKey
            currentLogs.push({
              id: `log_${Date.now()}_${stepIndex}`,
              type: 'fail',
              roleName: item.roleName || 'AI角色',
              text: `[${item.actionType === 'post' ? '发帖' : item.actionType === 'comment' ? '评论' : '回复'}未发布] ${reasonText}`,
              postId: ''
            })
            this.setData({
              simulationLogs: [...currentLogs],
              simulationScrollTop: currentLogs.length * 80
            })
          }
        } catch (stepErr) {
          console.warn('[simulationStep failed]', stepErr)
          currentLogs.push({
            id: `log_${Date.now()}_${stepIndex}`,
            type: 'fail',
            roleName: item.roleName || 'AI角色',
            text: `[调用异常] ${aiPostErrorDetail(stepErr) || stepErr.message || '网络或服务异常'}`,
            postId: ''
          })
          this.setData({
            simulationLogs: [...currentLogs],
            simulationScrollTop: currentLogs.length * 80
          })
        }

        // 短暂缓冲 300ms，让界面视觉自然滚动
        await new Promise(resolve => setTimeout(resolve, 300))
      }

      this.setData({
        aiCommunitySummary: `全员交织演练已完成！共发帖 ${postCount} 篇，评论 ${commentCount} 条，回复 ${replyCount} 条。`,
        simulationProgressText: `演练完成 (帖:${postCount} 评:${commentCount} 回:${replyCount})`
      })
      this.alertAction('演练完成', `AI 角色已陆续完成发言与互评！\n共生成 ${postCount} 篇帖子、${commentCount} 条评论、${replyCount} 条回复。\n点击下方任意一条动态即可前往前台查看。`)
    } catch (err) {
      console.error('[runInterleavedSimulation error]', err)
      this.setData({
        aiCommunitySummary: `演练中断：${err.message || '未知错误'}`
      })
      const detail = aiPostErrorDetail(err) || err.message || '未知原因'
      this.alertAction('演练未能完成', `启动演练失败：${detail}\n\n排查建议：\n1. 请检查云函数 aiAutoPost 是否已在微信开发者工具上传并部署；\n2. 请检查云端 schools 集合中是否已导入角色配置。`)
    } finally {
      this._communityRunning = false
      this.setData({ aiCommunityBusy: false })
      await this.loadAiPostConfig()
    }
  },
  onAiPostRoleTap(e) {
    const index = Number(e.currentTarget.dataset.index)
    if (Number.isInteger(index) && index >= 0 && index < this.data.aiPostRoleIds.length) {
      this.setData({ aiPostRoleIndex: index })
    }
  },

  async loadAiCommentTargets() {
    if (!this.data.isHq || typeof adminService.aiAutoPost !== 'function') return
    this.setData({ aiCommentLoading: true })
    try {
      const res = await adminService.aiAutoPost('getCommentTargets')
      const targets = Array.isArray(res.targets) ? res.targets : []
      this.setData({ aiCommentTargets: targets,
        aiCommentTargetLabels: targets.map(item => `${item.roleName}：${item.excerpt}`),
        aiCommentTargetIndex: 0 })
    } catch (error) {
      this.setData({ aiCommentResult: 'AI 帖子列表加载失败：' + (error.message || '请重试') })
    } finally {
      this.setData({ aiCommentLoading: false })
    }
  },

  async runAiCommentNow() {
    if (!this.data.isHq || this.data.aiCommentBusy || this.data.aiCommentBatchBusy) return
    const target = this.data.aiCommentTargets[this.data.aiCommentTargetIndex]
    if (!target || !target.postId) {
      this.setData({ aiCommentResult: '暂无可评论的 AI 帖子，请刷新列表' })
      return
    }
    const roleId = this.data.aiPostRoleIds[this.data.aiPostRoleIndex] || ''
    const requestId = `ai_comment_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
    this.setData({ aiCommentBusy: true, aiCommentResult: '正在生成并检查评论…' })
    try {
      const res = await adminService.aiAutoPost('runCommentNow', { postId: target.postId, roleId, requestId })
      const message = res.status === 'published' ? '评论已发布' :
        `${res.status === 'skipped' ? '本次跳过' : '评论失败'}：${AI_COMMENT_REASONS[res.reason] || res.reason || '未知原因'}`
      this.setData({ aiCommentResult: message })
      console.info('[aiAutoComment]', { status: res.status || '', reason: res.reason || '',
        roleId: res.roleId || '', postId: target.postId, requestId })
    } catch (error) {
      this.setData({ aiCommentResult: '评论失败：' + (error.message || '请重试') })
    } finally {
      this.setData({ aiCommentBusy: false })
    }
  },

  async runAiCommentBatch() {
    if (!this.data.isHq || this.data.aiCommentBatchBusy || this.data.aiCommentBusy) return
    const batchId = `ai_interact_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
    this.setData({ aiCommentBatchBusy: true, aiCommentBatchSummary: '正在测试 AI 互动…',
      aiCommentBatchResults: [] })
    try {
      const plan = await adminService.aiAutoPost('prepareCommentBatch', { batchId })
      if (plan.status !== 'ready') {
        this.setData({ aiCommentBatchSummary: AI_COMMENT_REASONS[plan.reason] || plan.reason || '准备失败' })
        return
      }
      const tasks = Array.isArray(plan.tasks) ? plan.tasks.slice(0, 5) : []
      if (!tasks.length) {
        this.setData({ aiCommentBatchSummary: '最近没有可安排的 AI 评论任务' })
        return
      }
      const results = []
      for (let step = 0; step < tasks.length; step++) {
        const task = tasks[step]
        this.setData({ aiCommentBatchSummary: `正在测试 AI 互动（${step + 1}/${tasks.length}）` })
        let status = 'failed'
        let reason = ''
        let commentId = ''
        try {
          const res = await adminService.aiAutoPost('runCommentBatchStep', { batchId, step })
          status = res.status || 'failed'
          reason = AI_COMMENT_REASONS[res.reason] || res.reason || '未知原因'
          commentId = res.commentId || ''
        } catch (error) {
          reason = aiPostErrorDetail(error) || '调用失败'
        }
        let replyDecision = false
        let replyStatus = ''
        let replyReason = ''
        let replyText = ''
        if (status === 'published') {
          replyDecision = true
          if (commentId) {
            this.setData({ aiCommentBatchSummary: `正在测试 AI 互动（${step + 1}/${tasks.length}），原帖作者判断是否回复…` })
            try {
              const reply = await adminService.aiAutoPost('runAuthorReply', { commentId })
              replyStatus = reply.status || 'failed'
              replyReason = reply.reason || ''
              replyText = reply.replyText || ''
            } catch (error) {
              replyStatus = 'failed'
              replyReason = aiPostErrorDetail(error) || '调用失败'
            }
          } else {
            replyStatus = 'failed'
            replyReason = 'COMMENT_ID_MISSING'
          }
        }
        const roleIndex = this.data.aiPostRoleIds.indexOf(task.roleId)
        results.push({ step, postId: task.postId, excerpt: task.excerpt || '',
          roleName: roleIndex > 0 ? this.data.aiPostRoleNames[roleIndex] : task.roleId,
          status, resultText: status === 'published' ? '一级评论已发布' : status === 'skipped' ? `一级跳过：${reason}` : `一级失败：${reason}`,
          replyDecision, replyStatus, replyReason,
          replyResultText: !replyDecision ? '' : replyStatus === 'published' ? '作者已回复' :
            replyReason === 'MODEL_SKIPPED' ? '作者决定不回复' :
              `作者回复未完成：${AI_COMMENT_REASONS[replyReason] || replyReason || '未知原因'}`,
          replyText })
        this.setData({ aiCommentBatchResults: [...results] })
      }
      const published = results.filter(item => item.status === 'published').length
      const skipped = results.filter(item => item.status === 'skipped').length
      const decisions = results.filter(item => item.replyDecision)
      const replies = decisions.filter(item => item.replyStatus === 'published').length
      const noReply = decisions.filter(item => item.replyReason === 'MODEL_SKIPPED').length
      this.setData({ aiCommentBatchSummary:
        `一级尝试 ${results.length}：成功 ${published}，跳过 ${skipped}，失败 ${results.length - published - skipped}；二级判断 ${decisions.length}：回复 ${replies}，主动不回 ${noReply}，失败 ${decisions.length - replies - noReply}` })
    } catch (error) {
      this.setData({ aiCommentBatchSummary: `批次准备失败：${aiPostErrorDetail(error) || '请重试'}` })
    } finally {
      this.setData({ aiCommentBatchBusy: false })
    }
  },

  viewAiCommentPost(e) {
    const postId = e.currentTarget.dataset.id
    if (postId) wx.navigateTo({ url: `/pages/plate2/plate2?id=${encodeURIComponent(postId)}&schoolId=tjarts` })
  },

  async runAiPostNow() {
    if (!this.data.isHq) {
      this.setData({ aiPostResult: '当前账号没有总部权限，无法立即发帖' })
      console.warn('[aiAutoPost]', { stage: 'blocked', code: 'HQ_REQUIRED' })
      return
    }
    if (this.data.aiPostBusy) {
      console.info('[aiAutoPost]', { stage: 'busy' })
      return
    }
    const roleId = this.data.aiPostRoleIds[this.data.aiPostRoleIndex] || ''
    const requestId = `ai_manual_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
    this.setData({ aiPostBusy: true, aiPostResult: '正在生成并检查文字…' })
    console.info('[aiAutoPost]', { stage: 'request', action: 'runNow', roleId: roleId || 'random', requestId })
    const reasons = { DISABLED: '总开关未开启',
      MODEL_SKIPPED: '角色今天决定不发', LOW_QUALITY: '内容未通过质量检查',
      CONTENT_CHECK_FAILED: '内容安全检查未通过', MODEL_KEY_MISSING: '服务端尚未配置模型 Key',
      MODEL_FAILED: '模型生成失败', DUPLICATE_REQUEST: '请求已处理',
      PERMISSION_DENIED: '当前账号没有总部权限', SCHOOL_UNAVAILABLE: '目标学校尚未开放或记录未核实' }
    try {
      const res = await adminService.aiAutoPost('runNow', { roleId, requestId })
      const message = res.status === 'published' ? '发布成功' :
        `${res.status === 'skipped' ? '本次跳过' : '运行失败'}：${reasons[res.reason] || res.reason || '未知原因'}`
      const diagnostic = res.diagnostics || {}
      const roleIndex = this.data.aiPostRoleIds.indexOf(res.roleId)
      const details = [roleIndex > 0 ? `角色：${this.data.aiPostRoleNames[roleIndex]}` : '',
        diagnostic.motive ? `动机：${diagnostic.motive}` : '',
        diagnostic.topic ? `话题：${diagnostic.topic}` : '',
        diagnostic.boardName ? `板块：${diagnostic.boardName}${diagnostic.boardFallback ? '（默认回退）' : ''}` : '']
        .filter(Boolean).join('；')
      this.setData({ aiPostResult: details ? `${message}；${details}` : message })
      console.info('[aiAutoPost]', { stage: 'response', status: res.status || '',
        reason: res.reason || '', roleId: res.roleId || '', motive: diagnostic.motive || '',
        topic: diagnostic.topic || '', rawBoardId: diagnostic.rawBoardId || '',
        boardId: diagnostic.boardId || '', boardName: diagnostic.boardName || '',
        boardFallback: !!diagnostic.boardFallback, boardFallbackReason: diagnostic.boardFallbackReason || '',
        boardFallbacksToday: res.boardFallbacksToday || 0,
        cloudRequestId: res.requestId || '', clientRequestId: requestId })
      wx.showToast({ title: res.status === 'published' ? '发布成功' : '本次未发布，见页面说明', icon: 'none' })
    } catch (error) {
      const code = (error.result && error.result.reason) || error.code || error.errCode || 'CLOUD_FUNCTION_FAILED'
      const cloudRequestId = error.requestId || ''
      const traceLabel = cloudRequestId ? `云请求编号：${cloudRequestId}` : `本地请求编号：${requestId}`
      const detail = aiPostErrorDetail(error)
      this.setData({ aiPostResult: `运行失败：${reasons[code] || code}${detail ? `；${detail}` : ''}（${traceLabel}）` })
      console.warn('[aiAutoPost]', { stage: 'error', code, detail,
        hasServerResult: !!error.result, cloudRequestId, clientRequestId: requestId })
      wx.showToast({ title: 'AI 发帖失败，见页面说明', icon: 'none' })
    } finally {
      this.setData({ aiPostBusy: false })
    }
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
        await this.loadHqHome(true)
        if (this.data.currentTab === 0) {
          await this.loadSpamSamplesAdmin()
        } else if (this.data.currentTab === 3) {
          await Promise.all([
            this.loadGlobalBanRequests(),
            this.loadHqAdminLogs(),
            this.loadAdminSchools()
          ])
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
        // Tab 0: 内容治理
        if (typeof adminService.listHostPosts === 'function') {
          const res = await adminService.listHostPosts(schoolId, { skip: 0, limit: 20 })
          this.setData({
            posts: res.posts || [],
            postHasMore: res.hasMore,
            postSkip: res.nextSkip || 0
          })
        }
        if (this.data.isHq) {
          await this.loadSpamSamplesAdmin()
          if (!this.data.isHqDrilled) await this.loadHqHome(true)
        }
      } else if (this.data.currentTab === 1) {
        // Tab 1: 举报待办 (只显示小主持建议封禁，普通举报达10次自动封帖；旧普通举报不展示)
        const suggestionsRes = typeof adminService.listHostSuggestions === 'function' ? await adminService.listHostSuggestions(schoolId, { status: 'pending' }).catch(() => ({ suggestions: [] })) : { suggestions: [] }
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

        this.setData({
          reports: [],
          aiSuggestions: suggestions || []
        })
      } else if (this.data.currentTab === 2) {
        // Tab 2: 申诉待办 (大主持/超管)
        if ((this.data.isBigHost || this.data.isHq) && typeof adminService.listAppeals === 'function') {
          await this.loadPendingAppeals(schoolId)
        }
      } else if (this.data.currentTab === 10) {
        // Tab 10: 置顶管理 (小主持/大主持/总部)
        await this.loadPinHistory(schoolId)
      } else if (this.data.currentTab === 11) {
        // Tab 11: 我的吹哨 (小主持专属)
        await this.loadMySuggestions(schoolId)
      } else if (this.data.currentTab === 3) {
        // Tab 3: 团队与审计
        if (this.data.isHq && !this.data.isHqDrilled) {
          // HQ 全国视角：拉取全国院校概览和全局底座数据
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
          // 单校视角 (大主持或总部已下钻某校)：并发拉取该校属地人事与公告，消除串行耗时
          const tasks = [
            this.loadPersonalMonthlyProgress(),
            (async () => {
              let grants = []
              if (this.data.isHq && typeof adminService.listHostGrantsPage === 'function') {
                const res = await adminService.listHostGrantsPage(schoolId, 0).catch(() => ({ grants: [] }))
                grants = res.grants || []
              } else if (this.data.isHq && typeof adminService.listHostGrants === 'function') {
                grants = await adminService.listHostGrants(schoolId).catch(() => [])
              }
              this.setData({ hostGrants: grants || [] })
            })(),
            this.loadHostKpis(),
            (this.data.isBigHost || this.data.isHq) ? this.loadSchoolAnnouncementsAdmin(true) : Promise.resolve(),
            this.data.isHq ? this.loadHostApplicationsAdmin() : Promise.resolve(),
            this.data.isHq ? this.loadCampusAuthTodosAdmin() : Promise.resolve()
          ]
          await Promise.all(tasks)
        }
      } else if (this.data.currentTab === 4) {
        // Tab 4: 运营数据与增长归因大盘
        if (typeof adminService.getOperationsDashboard === 'function') {
          const dash = await adminService.getOperationsDashboard(schoolId)
          if (dash && dash.selectedSchool) {
            // 超管在单校视角：平铺单校专属指标，让单校运营大盘 100% 完整显示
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
        const pCampusAuth = s.pendingCampusAuth || 0
        s.unhandledCount = pSuggestions + pAppeals + pApplications + pCampusAuth
        return s
      })
      const hqTotalHiddenPosts = schools.reduce((sum, s) => sum + (s.hiddenPostsCount || 0), 0)
      const hqTotalSuggestions = schools.reduce((sum, s) => sum + (s.pendingSuggestions || 0), 0)
      const hqTotalAppeals = schools.reduce((sum, s) => sum + (s.pendingAppeals || 0), 0)
      const hqTotalApplications = schools.reduce((sum, s) => sum + (s.pendingApplications || 0), 0)
      const hqTotalCampusAuth = schools.reduce((sum, s) => sum + (s.pendingCampusAuth || 0), 0)
      const hqTotalReports = schools.reduce((sum, s) => sum + (s.pendingReports || 0), 0)
      const hqTotalTodos = hqTotalSuggestions + hqTotalAppeals + hqTotalApplications + hqTotalCampusAuth
      this.setData({
        hqSchools: schools,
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
      if (reset) {
        this.loadGlobalBanRequests()
      }
    } catch (error) {
      this.setData({ hqHomeError: errorText(error) })
    }
  },

  loadMoreHqSchools() {
    if (!this.data.hqHomeHasMore || this.data.loading) return
    this.setData({ loading: true })
    this.loadHqHome(false).finally(() => this.setData({ loading: false }))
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
      this.loadPlatformOverview()
    } else {
      // 切换到具体学校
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
      const targetTab = this.data.currentTab === 5 ? 0 : this.data.currentTab
      const schoolSummary = this.data.hqSchools.find(item => item.schoolId === schoolId) || null
      this.setData({
        primaryScope: schoolId,
        currentSchoolId: schoolId,
        currentSchoolName: school.name || school.schoolName || schoolId,
        selectedSchoolIndex: idx >= 0 ? idx : 0,
        isHqDrilled: true,
        currentTab: targetTab,
        schoolSummary
      })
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
    const schoolSummary = fromHome
    this.setData({
      primaryScope: schoolId,
      selectedSchoolIndex: idx,
      currentSchoolId: schoolId,
      currentSchoolName: school.name || school.schoolName || schoolId,
      currentTab: tab,
      isHqDrilled: true,
      schoolSummary
    })
    this.loadCurrentTabData()
  },

  /**
   * 总部管理员退出下钻，返回院校宏观大盘
   */
  exitHqDrill() {
    this.setData({
      primaryScope: 'platform',
      isHqDrilled: false,
      currentTab: 5
    })
    this.loadPlatformOverview()
  },

  switchContentSubTab(e) {
    const tab = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab) || 'posts'
    this.setData({ contentSubTab: tab })
    if (tab === 'samples') {
      this.loadSpamSamplesAdmin()
    }
  },

  switchTeamSubTab(e) {
    const tab = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab) || 'schools'
    this.setData({ teamSubTab: tab })
    if (tab === 'settings') {
      this.loadAdminSchools()
    } else {
      this.loadHqHome(true)
    }
  },

  async loadSpamSamplesAdmin() {
    if (typeof adminService.listSpamSamples !== 'function') return
    try {
      const schoolId = this.data.currentSchoolId || '*'
      const samples = await adminService.listSpamSamples(schoolId).catch(() => [])
      this.setData({ spamSamples: samples || [] })
    } catch (_) {}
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

  openAssessmentRulesModal() {
    this.setData({ showAssessmentRulesModal: true })
  },

  closeAssessmentRulesModal() {
    this.setData({ showAssessmentRulesModal: false })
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
   * 查看原帖详情
   */
  async loadPinHistory(schoolId) {
    schoolId = schoolId || this.data.currentSchoolId
    if (!schoolId) return
    try {
      this.setData({ loading: true })
      const res = await adminService.listHostPinHistory(schoolId)
      const data = (res && res.data) || res || {}
      const history = (data.history || []).map(item => {
        return Object.assign({}, item, {
          createdAtFormatted: formatTimeStr(item.createdAt),
          expiresAtFormatted: formatTimeStr(item.expiresAt)
        })
      })
      let currentPin = data.currentPin || null
      if (currentPin) {
        currentPin = Object.assign({}, currentPin, {
          startedAtFormatted: formatTimeStr(currentPin.startedAt),
          expiresAtFormatted: formatTimeStr(currentPin.expiresAt)
        })
      }
      const pinQuota = {
        role: data.actorRole || (this.data.isHq ? 'hq_admin' : (this.data.isBigHost ? 'big_host' : 'small_host')),
        limit: data.weeklyLimit !== undefined ? data.weeklyLimit : (this.data.isHq ? null : (this.data.isBigHost ? 2 : 1)),
        used: data.weeklyUsed || 0,
        remaining: data.weeklyRemaining !== undefined ? data.weeklyRemaining : (this.data.isHq ? null : (this.data.isBigHost ? 2 : 1))
      }
      this.setData({
        currentPin,
        pinHistory: history,
        pinQuota
      })
    } catch (err) {
      console.error('loadPinHistory error', err)
      this.setData({ pinHistory: [], currentPin: null })
    } finally {
      this.setData({ loading: false })
    }
  },

  async loadMySuggestions(schoolId) {
    schoolId = schoolId || this.data.currentSchoolId
    try {
      this.setData({ loading: true })
      const res = await adminService.listMyHostSuggestions(schoolId).catch(err => {
        console.warn('listMyHostSuggestions fallback:', err && err.message)
        return { suggestions: [] }
      })
      const suggestions = (res && res.suggestions) || (Array.isArray(res) ? res : [])
      const mySuggestions = suggestions.map(item => {
        return Object.assign({}, item, {
          createdAtFormatted: formatTimeStr(item.createdAt || item.time)
        })
      })
      this.setData({ mySuggestions })
    } catch (err) {
      console.warn('loadMySuggestions error handled:', err && err.message)
      this.setData({ mySuggestions: [] })
    } finally {
      this.setData({ loading: false })
    }
  },

  async handleCancelPinNow(e) {
    const postId = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.postid) || (this.data.currentPin && this.data.currentPin.postId)
    const schoolId = this.data.currentSchoolId
    if (!postId || !schoolId) return
    const isBigOrHq = this.data.isBigHost || this.data.isHq
    const title = isBigOrHq ? '暂停/结束置顶' : '取消我的置顶'
    const content = isBigOrHq ? '确定暂停并立即结束当前生效的置顶内容吗？' : '确定取消您当前生效的置顶内容吗？'
    const ok = await this.confirmAction(title, content)
    if (!ok) return
    try {
      wx.showLoading({ title: '正在操作…' })
      await adminService.cancelHostPin(postId, schoolId)
      wx.showToast({ title: '已成功结束置顶', icon: 'success' })
      await this.loadPinHistory(schoolId)
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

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
   * 举报处理：驳回/忽略
   */
  async handleResolveReportDismiss(e) {
    const dataset = e.currentTarget.dataset
    const postId = dataset.id
    const reportId = dataset.reportid
    const targetType = dataset.targettype
    const schoolId = dataset.schoolid || this.data.currentSchoolId
    const ok = await this.confirmAction('忽略举报', '确认核实该内容无违规并忽略该举报？')
    if (!ok) return
    try {
      if (targetType === 'comment' && reportId) {
        await adminService.resolveReport(postId, 'ignored', '核实内容未违规', schoolId, { reportId, targetType: 'comment' })
      } else {
        await adminService.resolveReport(postId, 'ignored', '核实内容未违规', schoolId)
      }
      wx.showToast({ title: '已忽略举报', icon: 'success' })
      this.loadCurrentTabData()
    } catch (err) {
      wx.showToast({ title: errorText(err), icon: 'none' })
    }
  },

  /**
   * 采纳建议并下架帖子（支持小主持高权建议与 AI 风险研判）
   */
  handleAdoptAiSuggestion(e) {
    const suggestionId = e.currentTarget.dataset.id
    if (!suggestionId) return
    const isHostSuggest = e.currentTarget.dataset.source === 'small_host_suggestion'
    const defaultReason = e.currentTarget.dataset.reason || ''
    const title = isHostSuggest ? '采纳小主持建议并下架' : '采纳 AI 建议并下架'
    this.promptAction(title, defaultReason ? `原因（默认：${defaultReason.slice(0, 20)}...）` : '请输入下架原因（展示给用户）', async (reason) => {
      const finalReason = reason || defaultReason || '内容违规下架'
      await adminService.resolveHostSuggestion(suggestionId, 'adopt', finalReason)
      wx.showToast({ title: '已采纳并下架', icon: 'success' })
      this.loadCurrentTabData()
    })
  },

  /**
   * 忽略/驳回建议（支持小主持高权建议与 AI 风险建议）
   */
  async handleIgnoreAiSuggestion(e) {
    const suggestionId = e.currentTarget.dataset.id
    if (!suggestionId) return
    const isHostSuggest = e.currentTarget.dataset.source === 'small_host_suggestion'
    const title = isHostSuggest ? '驳回小主持建议' : '忽略 AI 风险建议'
    const content = isHostSuggest ? '确认驳回该小主持的下架建议？帖子将继续保留展示。' : '确认核实该内容安全并忽略该 AI 建议？'
    const ok = await this.confirmAction(title, content)
    if (!ok) return
    try {
      await adminService.resolveHostSuggestion(suggestionId, 'ignore', isHostSuggest ? '大主持核实驳回建议' : '人工核实无违规')
      wx.showToast({ title: isHostSuggest ? '已驳回建议' : '已忽略放行', icon: 'success' })
      this.loadCurrentTabData()
    } catch (err) {
      wx.showToast({ title: errorText(err), icon: 'none' })
    }
  },

  /**
   * 审批申诉
   */
  handleDecideAppeal(e) {
    const appealId = e.currentTarget.dataset.id
    const decision = e.currentTarget.dataset.decision
    const isAccount = e.currentTarget.dataset.type === 'account'
    const isApprove = decision === 'approved'
    this.promptAction(
      isApprove ? (isAccount ? '批准申诉 (解除账号限制)' : '批准申诉 (恢复内容)') : (isAccount ? '驳回申诉 (维持账号处罚)' : '驳回申诉'),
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
      this._clearAllTabCache()
      this.setData({ showAppointForm: false, hostUserId: '' })
      return this.loadCurrentTabData(true)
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
      this._clearAllTabCache()
      return this.loadCurrentTabData(true)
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
      const formatted = list.map(item => Object.assign({}, item, { timeStr: formatTimeStr(item.createdAt) }))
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
      this._clearAllTabCache()
      return this.loadCurrentTabData(true)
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
      this._clearAllTabCache()
      return this.loadCurrentTabData(true)
    })
  },

  async loadCampusAuthTodosAdmin() {
    if (!this.data.isHq) return
    const schoolId = this.data.currentSchoolId
    try {
      const res = await adminService.listCampusAuthTodos({ schoolId, limit: 30 })
      const list = (res && res.todos) || []
      const formatted = list.map(item => Object.assign({}, item, { timeStr: formatTimeStr(item.createdAt) }))
      this.setData({
        campusAuthTodos: formatted,
        campusAuthTotal: (res && res.total) || formatted.length
      })
    } catch (err) {
      console.warn('加载学生学籍认证待办失败', err)
      this.setData({ campusAuthTodos: [], campusAuthTotal: 0 })
    }
  },

  refreshCampusAuthTodos() {
    return this.loadCampusAuthTodosAdmin()
  },

  previewStudentAuthPhoto(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const photo = ds.photo
    if (photo && typeof wx.previewImage === 'function') {
      wx.previewImage({
        current: photo,
        urls: [photo]
      })
    }
  },

  async handleApproveCampusAuth(e) {
    if (!this.data.isHq) return
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const authId = ds.id
    if (!authId) return

    return this.promptAction('确认通过学籍认证', '确定核对该学生证件信息无误并给予认证通过？', async () => {
      await adminService.reviewCampusAuth(authId, 'approve')
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '已认证通过', icon: 'success' })
      }
      this._clearAllTabCache()
      return this.loadCurrentTabData(true)
    })
  },

  async handleRejectCampusAuth(e) {
    if (!this.data.isHq) return
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const authId = ds.id
    if (!authId) return

    const itemList = ['证件照片模糊不清，无法辨识', '非本校在读有效证件', '学号或姓名与证件不符', '证件已过有效期', '其他原因（手填）']
    const that = this
    if (typeof wx.showActionSheet === 'function') {
      wx.showActionSheet({
        itemList,
        success(res) {
          const index = res.tapIndex
          if (index >= 0 && index < 4) {
            that._doRejectCampusAuth(authId, itemList[index])
          } else if (index === 4) {
            that.promptAction('驳回认证申请', '请输入具体驳回理由（必填）', async (reason) => {
              if (!reason || !reason.trim()) {
                if (typeof wx.showToast === 'function') wx.showToast({ title: '驳回理由必填', icon: 'none' })
                return
              }
              that._doRejectCampusAuth(authId, reason.trim())
            })
          }
        }
      })
    } else {
      that.promptAction('驳回认证申请', '请输入具体驳回理由（必填）', async (reason) => {
        if (!reason || !reason.trim()) {
          if (typeof wx.showToast === 'function') wx.showToast({ title: '驳回理由必填', icon: 'none' })
          return
        }
        that._doRejectCampusAuth(authId, reason.trim())
      })
    }
  },

  async _doRejectCampusAuth(authId, reason) {
    try {
      await adminService.reviewCampusAuth(authId, 'reject', reason)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '已驳回申请', icon: 'none' })
      }
      this._clearAllTabCache()
      return this.loadCurrentTabData(true)
    } catch (err) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' })
      }
    }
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

  /**
   * 将已下架帖子沉淀为垃圾样本
   */
  /**
   * 沉淀为垃圾样本（唤起半屏抽屉弹窗并自动填充原帖文本）
   */
  handleMakeSpamSample(e) {
    const { id, content } = (e && e.currentTarget && e.currentTarget.dataset) || {}
    this.setData({
      showSampleModal: true,
      sampleForm: {
        fromPost: true,
        postId: id || '',
        content: content || '',
        category: 'spam',
        reason: '',
        scope: '*'
      }
    })
  },

  /**
   * 手动录入新垃圾样本（唤起半屏抽屉弹窗）
   */
  handleManualCreateSample() {
    this.setData({
      showSampleModal: true,
      sampleForm: {
        fromPost: false,
        postId: '',
        content: '',
        category: 'spam',
        reason: '',
        scope: '*'
      }
    })
  },

  stopBubble() {},

  closeSampleModal() {
    this.setData({ showSampleModal: false })
  },

  selectSampleCategory(e) {
    const category = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || 'spam'
    this.setData({ 'sampleForm.category': category })
  },

  selectSampleScope(e) {
    const scope = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.scope) || '*'
    this.setData({ 'sampleForm.scope': scope })
  },

  inputSampleContent(e) {
    const content = (e && e.detail && e.detail.value) || ''
    this.setData({ 'sampleForm.content': content })
  },

  inputSampleReason(e) {
    const reason = (e && e.detail && e.detail.value) || ''
    this.setData({ 'sampleForm.reason': reason })
  },

  async submitSampleModal() {
    const form = this.data.sampleForm
    const rawContent = (form.content || '').trim()
    if (!rawContent) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '样本内容不能为空', icon: 'none' })
      }
      return
    }
    const scopeVal = form.scope === '*' ? '*' : (this.data.currentSchoolId || '*')
    const reasonVal = (form.reason || '').trim() || (form.fromPost ? '人工沉淀违规内容样本' : '管理员手动录入样本')
    const categoryVal = form.category || 'spam'

    try {
      await this.runAsyncAction({ busyKey: 'loading', successTitle: '样本已成功录入' }, async () => {
        await adminService.createSpamSample(rawContent, categoryVal, reasonVal, scopeVal, form.postId || null)
        this.setData({ showSampleModal: false })
        this._clearAllTabCache()
        await this.loadCurrentTabData(true)
      })
    } catch (_) {}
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

    try {
      await this.runAsyncAction({ loadingTitle: '创建中...', successTitle: '学校创建成功(筹备中)' }, async () => {
        await adminService.createSchool(form)
        this.setData({ showCreateSchoolModal: false })
        this.loadCurrentTabData()
      })
    } catch (_) {}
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

    try {
      await this.runAsyncAction({ loadingTitle: '保存中...', successTitle: '配置保存成功' }, async () => {
        await adminService.updateSchoolConfig(form)
        this.setData({ showEditSchoolModal: false })
        this.loadCurrentTabData()
      })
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
   * 通用二次确认弹窗封装
   */
  confirmAction(title, content, options = {}) {
    return new Promise(resolve => {
      if (typeof wx.showModal !== 'function') return resolve(false)
      wx.showModal({
        title,
        content,
        confirmColor: options.confirmColor || '#ef4444',
        confirmText: options.confirmText || '确定',
        cancelText: options.cancelText || '取消',
        showCancel: options.showCancel !== false,
        success: res => resolve(Boolean(res && res.confirm)),
        fail: () => resolve(false)
      })
    })
  },

  /**
   * 通用单按钮提示弹窗封装
   */
  alertAction(title, content) {
    return this.confirmAction(title, content, { showCancel: false, confirmText: '知道了', confirmColor: '#0f172a' })
  },

  /**
   * 通用异步提交包装器（统一加载、状态保护、异常捕获与成功提示）
   */
  async runAsyncAction(options, asyncTask) {
    const { loadingTitle, successTitle, busyKey = 'busy' } = options || {}
    if (busyKey) this.setData({ [busyKey]: true })
    if (loadingTitle && typeof wx.showLoading === 'function') {
      wx.showLoading({ title: loadingTitle, mask: true })
    }
    try {
      const res = await asyncTask()
      if (loadingTitle && typeof wx.hideLoading === 'function') wx.hideLoading()
      if (successTitle && typeof wx.showToast === 'function') {
        wx.showToast({ title: successTitle, icon: 'success' })
      }
      return res
    } catch (err) {
      if (loadingTitle && typeof wx.hideLoading === 'function') wx.hideLoading()
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: errorText(err), icon: 'none' })
      }
      throw err
    } finally {
      if (busyKey) this.setData({ [busyKey]: false })
    }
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
    try {
      await this.runAsyncAction({ loadingTitle: '正在发布…', successTitle: '发布成功' }, async () => {
        await adminService.createSchoolAnnouncement({ schoolId, title: title.trim(), content: content.trim() })
        this.closeCreateAnnouncementModal()
        this.loadSchoolAnnouncementsAdmin(true)
      })
    } catch (_) {}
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
    try {
      await this.runAsyncAction({ loadingTitle: '正在更新…', successTitle: '更新成功' }, async () => {
        await adminService.updateSchoolAnnouncement({ announcementId: id, title: title.trim(), content: content.trim() })
        this.closeEditAnnouncementModal()
        this.loadSchoolAnnouncementsAdmin(true)
      })
    } catch (_) {}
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
    try {
      await this.runAsyncAction({ loadingTitle: '正在提交考核…', successTitle: '考核记录成功' }, async () => {
        await adminService.recordHostAssessment({
          targetUserId,
          schoolId,
          period,
          rating,
          comments: comments.trim()
        })
        this.closeAssessModal()
        this.loadHostKpis()
      })
    } catch (_) {}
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
