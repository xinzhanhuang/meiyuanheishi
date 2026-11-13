// miniprogram/package-admin/pages/admin-governance/governance-shared.js
const adminService = require('../../../services/admin-service')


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
    REPORT_THRESHOLD_REVIEW_REQUIRED: '累计举报过多，需超管复核',
    SELF_REVIEW_FORBIDDEN: '不能复核自己做出的处罚，请转交总部处理',
    SELF_PUNISH_FORBIDDEN: '不能处罚自己的账号',
    TARGET_IS_ADMIN: '不能处罚管理员账号，请转交总部处理'
  }[code]
  if (mapped) return mapped
  const raw = String((error && (error.errMsg || error.message)) || '')
  if (raw.includes('-404012') || raw.includes('timeout') || raw.includes('polling exceed')) {
    return '云端响应稍有延迟，请稍后下拉刷新或点击重试'
  }
  return (error && error.message) || '操作失败'
}


// 决策原因标签库：按标题优先匹配，未命中用通用标签
const REASON_PRESETS = [
  { test: /批准申诉/, tags: ['原处罚有误', '证据不足', '已主动整改', '情节轻微', '误判'] },
  { test: /驳回申诉/, tags: ['维持原判', '违规属实', '证据不足', '情节较重', '重复申诉'] },
  { test: /批准全局封禁/, tags: ['证据充分', '违规属实', '跨校违规', '紧急冻结升级'] },
  { test: /驳回.*(封禁|冻结)/, tags: ['证据不足', '误判', '双方已和解', '需补充材料'] },
  { test: /恢复/, tags: ['误判下架', '申诉成立', '复核无误', '已整改'] },
  { test: /忽略.*举报/, tags: ['举报不成立', '内容无违规', '重复举报', '证据不足'] },
  { test: /下架|封禁|隐藏/, tags: ['广告引流', '人身攻击', '涉黄低俗', '泄露隐私', '违规交易', '其他违规'] },
  { test: /任命/, tags: ['团队补位', '原主持离任', '新增岗位'] },
  { test: /撤职/, tags: ['考核未达标', '个人申请', '违规免职', '岗位调整'] },
  { test: /通过.*申请/, tags: ['资料齐全', '符合条件', '面谈通过'] },
  { test: /通过.*认证/, tags: ['信息核对无误', '证件清晰'] },
  { test: /驳回.*认证/, tags: ['证件模糊', '信息不符', '非本校学生', '需重新认证'] },
  { test: /驳回.*申请/, tags: ['资料不全', '不符合条件', '名额已满'] },
  { test: /样本/, tags: ['样本过期', '误判收录', '规则调整', '重新启用'] },
  { test: /公告/, tags: ['内容过期', '信息有误', '活动结束', '重新启用'] },
  { test: /校区|筹备|开放|暂停/, tags: ['资质齐全', '筹备完成', '运营调整', '资质待补充'] }
]
const DEFAULT_REASONS = ['情况属实', '证据不足', '操作有误', '其他']

function reasonOptionsFor(title, placeholder) {
  const source = `${title || ''} ${placeholder || ''}`
  const hit = REASON_PRESETS.find(item => item.test.test(source))
  return hit ? hit.tags.slice() : DEFAULT_REASONS.slice()
}

const sharedActions = {
  // 管理端列表本地搜索：scope = sample / suggestion / team
  inputAdminListSearch(e) {
    const scope = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.scope) || ''
    if (!scope) return
    // 内容与申诉走服务端搜索（300ms 防抖），其余列表本地过滤
    if (scope === 'content' && typeof this.inputContentSearch === 'function') {
      return this.inputContentSearch(e)
    }
    if (scope === 'appeal' && typeof this.inputAppealSearch === 'function') {
      return this.inputAppealSearch(e)
    }
    this.setData({ [scope + 'SearchKeyword']: (e && e.detail && e.detail.value) || '' })
  },

  clearAdminListSearch(e) {
    const scope = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.scope) || ''
    if (!scope) return
    this.setData({ [scope + 'SearchKeyword']: '' })
    if (scope === 'content' && typeof this.reloadContentList === 'function') {
      this.reloadContentList()
    } else if (scope === 'appeal' && this.data.currentTab === 2 && typeof this.loadPendingAppeals === 'function') {
      this.loadPendingAppeals(this.data.currentSchoolId)
    }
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
   * 统一搜索组件事件：转成原有列表搜索处理
   */
  handleAdminSearchChange(e) {
    const detail = (e && e.detail) || {}
    this.inputAdminListSearch({
      detail: { value: detail.value || '' },
      currentTarget: { dataset: { scope: detail.scope || '' } }
    })
  },

  handleAdminSearchClear(e) {
    const detail = (e && e.detail) || {}
    this.clearAdminListSearch({ currentTarget: { dataset: { scope: detail.scope || '' } } })
  },

  buildAdminTabs() {
    const isHq = this.data.isHq
    const isBigHost = this.data.isBigHost
    const content = [{ key: 'posts', label: '违规内容', icon: '🏫' }]
    if (isHq) content.push({ key: 'samples', label: 'AI 样本库', icon: '🛡️' })
    if (isHq || isBigHost) content.push({ key: 'pins', label: '置顶管理', icon: '📌' })
    this.setData({
      adminContentTabs: content,
      adminReportTabs: [
        { key: 'whistle', label: '吹哨举报' },
        { key: 'ordinary', label: '普通举报' }
      ],
      adminTeamPlatformTabs: [
        { key: 'schools', label: '各院校团队一览', icon: '🏫' },
        { key: 'settings', label: '全平台院校与审计', icon: '🏛️' }
      ],
      adminTeamDrillTabs: [
        { key: 'team', label: '团队与考核', icon: '👥' },
        { key: 'review', label: '申请与认证', icon: '📥' },
        { key: 'announcements', label: '校园公告', icon: '📢' }
      ]
    })
    this.refreshAdminTabBadges()
  },

  refreshAdminTabBadges() {
    if (this._adminBadgeTimer) return
    this._adminBadgeTimer = setTimeout(() => {
      this._adminBadgeTimer = null
      this.refreshAdminTabBadgesNow()
    }, 30)
  },

  refreshAdminTabBadgesNow() {
    const d = this.data || {}
    const badges = {
      posts: (d.posts || []).length,
      samples: (d.spamSamples || []).length,
      whistle: (d.aiSuggestions || []).length,
      ordinary: (d.reports || []).length || d.reportBadgeCount || 0,
      schools: (d.hqSchools || []).length,
      team: (d.hostGrants || []).length,
      review: ((d.hostApplications || []).length || (d.schoolSummary && d.schoolSummary.pendingApplications) || 0) +
        ((d.campusAuthTodos || []).length || (d.schoolSummary && d.schoolSummary.pendingCampusAuth) || 0),
      announcements: d.adminAnnouncementsTotal || (d.adminAnnouncements || []).length
    }
    const merge = (list) => (list || []).map(item => Object.assign({}, item, { badge: badges[item.key] || 0 }))
    this.setData({
      adminContentTabs: merge(d.adminContentTabs),
      adminReportTabs: merge(d.adminReportTabs),
      adminTeamPlatformTabs: merge(d.adminTeamPlatformTabs),
      adminTeamDrillTabs: merge(d.adminTeamDrillTabs)
    })
  },

  handleSchoolInput(e) {
    const detail = (e && e.detail) || {}
    this.inputSchoolField({ currentTarget: { dataset: { field: detail.field || '' } }, detail: { value: detail.value || '' } })
  },

  handleAnnouncementInput(e) {
    const detail = (e && e.detail) || {}
    this.inputAnnouncementField({ currentTarget: { dataset: { field: detail.field || '' } }, detail: { value: detail.value || '' } })
  },

  handleSampleCategory(e) {
    const key = (e && e.detail && e.detail.key) || ''
    if (key) this.selectSampleCategory({ currentTarget: { dataset: { key } } })
  },

  handleSampleContent(e) {
    this.inputSampleContent({ detail: { value: (e && e.detail && e.detail.value) || '' } })
  },

  handleSampleReason(e) {
    this.inputSampleReason({ detail: { value: (e && e.detail && e.detail.value) || '' } })
  },

  handleSampleScope(e) {
    const scope = (e && e.detail && e.detail.scope) || ''
    if (scope) this.selectSampleScope({ currentTarget: { dataset: { scope } } })
  },

  handlePinPanelCancel(e) {
    const postId = (e && e.detail && e.detail.postId) || ''
    if (postId) this.handleCancelPinNow({ currentTarget: { dataset: { postid: postId } } })
  },

  handlePinPanelView(e) {
    const id = (e && e.detail && e.detail.id) || ''
    if (id) this.viewPostDetail({ currentTarget: { dataset: { id } } })
  },

  handlePinPanelPreview(e) {
    const detail = (e && e.detail) || {}
    if (detail.urls && detail.urls.length) {
      this.previewPostImage({ currentTarget: { dataset: { urls: detail.urls, current: detail.current } } })
    }
  },

  onContentTabChange(e) {
    const key = (e && e.detail && e.detail.key) || ''
    if (key) this.switchContentSubTab({ currentTarget: { dataset: { tab: key } } })
  },

  onReportTabChange(e) {
    const key = (e && e.detail && e.detail.key) || ''
    if (key) this.switchReportSubTab({ currentTarget: { dataset: { tab: key } } })
  },

  onTeamPlatformTabChange(e) {
    const key = (e && e.detail && e.detail.key) || ''
    if (key) this.switchTeamSubTab({ currentTarget: { dataset: { tab: key } } })
  },

  onTeamDrillTabChange(e) {
    const key = (e && e.detail && e.detail.key) || ''
    if (key) this.switchTeamDrillTab({ currentTarget: { dataset: { tab: key } } })
  },

  /**
   * 统一决策弹窗：标签选择由组件负责，页面只处理结果
   */
  promptAction(title, placeholder, actionFn, options) {
    if (this.data.busy) return Promise.resolve()
    const tags = (Array.isArray(options) && options.length) ? options : reasonOptionsFor(title, placeholder)
    return new Promise(resolve => {
      this._reasonResolve = resolve
      this._reasonAction = actionFn
      this.setData({
        reasonSheet: {
          show: true,
          title: title || '请选择原因',
          subtitle: placeholder || '',
          options: tags,
          confirmText: '确认提交'
        }
      })
    })
  },

  async handleReasonConfirm(e) {
    if (this.data.busy) return
    const labels = (e && e.detail && e.detail.labels) || []
    if (!labels.length) return
    const actionFn = this._reasonAction
    const resolve = this._reasonResolve
    this._reasonAction = null
    this._reasonResolve = null
    this.setData({
      reasonSheet: { show: false, title: '', subtitle: '', options: [] },
      busy: true
    })
    try {
      if (typeof actionFn === 'function') await actionFn(labels.join('；'))
    } catch (err) {
      if (typeof wx.showToast === 'function') wx.showToast({ title: errorText(err), icon: 'none' })
    } finally {
      this.setData({ busy: false })
      if (typeof resolve === 'function') resolve(true)
    }
  },

  handleReasonCancel() {
    const resolve = this._reasonResolve
    this._reasonResolve = null
    this._reasonAction = null
    this.setData({ reasonSheet: { show: false, title: '', subtitle: '', options: [] } })
    if (typeof resolve === 'function') resolve(false)
  }

}

module.exports = {
  formatTimeStr,
  assessmentMonth,
  errorText,
  sharedActions
}
