const adminService = require('../../../services/admin-service')
const session = require('../../common/admin-session')
const scope = require('../../common/admin-scope')

function timeText(value) {
  if (!value) return '近期'
  return new Date(Number(value)).toLocaleDateString()
}

function decodeName(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  if (!/%[0-9A-Fa-f]{2}/.test(raw)) return raw
  try {
    return decodeURIComponent(raw)
  } catch (_) {
    return raw
  }
}

const TABS = [
  { key: 'team', label: '团队', icon: '👥' },
  { key: 'review', label: '申请认证', icon: '📥' }
]

Page({
  data: {
    ready: false, loading: false, schoolId: '', schoolName: '', roleInfo: null,
    tabs: TABS, tab: 'team',
    grants: [], applications: [], authTodos: [],
    hostUserId: '', hostRole: 'small_host',
  },
  async onLoad(options) {
    this._options = options || {}
    const roleInfo = await session.load().catch(() => null)
    const resolved = roleInfo ? scope.resolve(this._options, roleInfo) : null
    if (!resolved || !resolved.schoolId) {
      wx.redirectTo({ url: '/package-admin/pages/admin-workbench/admin-workbench' })
      return
    }
    const isHq = Boolean(roleInfo.isHq || roleInfo.role === 'hq_admin')
    if (!isHq) {
      // 院校运营暂只对总部开放；大主持入口先关闭，后续再逐步开放
      const backUrl = roleInfo.isBigHost
        ? `/package-admin/pages/admin-school-home/admin-school-home?schoolId=${encodeURIComponent(resolved.schoolId)}`
        : '/package-admin/pages/admin-governance/admin-governance'
      wx.redirectTo({ url: backUrl })
      return
    }
    const tabs = isHq ? TABS : TABS.filter(item => item.key === 'team')
    const allowed = tabs.map(item => item.key)
    const initialTab = (this._options && allowed.includes(this._options.tab)) ? this._options.tab : 'team'
    const displayName = decodeName((this._options && this._options.name) || resolved.name) || resolved.schoolId
    this.setData({ ready: true, roleInfo, schoolId: resolved.schoolId, schoolName: displayName, tabs })
    this.applyTitle(displayName)
    await this.loadTab(initialTab)
  },
  back() { wx.navigateBack() },
  switchTab(e) {
    const key = e.detail && e.detail.key
    if (key && key !== this.data.tab) this.loadTab(key)
  },
  async loadTab(tab) {
    this.setData({ tab, loading: true })
    try {
      if (tab === 'team') await this.loadTeam()
      else if (tab === 'review') await Promise.all([this.loadApplications(), this.loadAuthTodos()])
    } finally {
      this.setData({ loading: false })
    }
  },
  async loadTeam() {
    const res = await adminService.listHostGrantsPage(this.data.schoolId, 0, 50).catch(() => ({ grants: [] }))
    this.setData({ grants: (res.grants || []).map(item => Object.assign({}, item, { timeText: timeText(item.createdAt) })) })
  },
  async loadApplications() {
    const res = await adminService.listHostApplicationsAdmin({ schoolId: this.data.schoolId, status: 'pending' }).catch(() => ({ applications: [] }))
    const list = (res && (res.applications || (res.data && res.data.applications))) || []
    this.setData({ applications: list.map(item => Object.assign({}, item, { timeText: timeText(item.createdAt) })) })
  },
  async loadAuthTodos() {
    const res = await adminService.listCampusAuthTodos({ schoolId: this.data.schoolId, limit: 30 }).catch(() => ({ todos: [] }))
    const list = (res && (res.todos || (res.data && res.data.todos))) || []
    this.setData({ authTodos: list.map(item => Object.assign({}, item, { timeText: timeText(item.createdAt) })) })
  },
  previewAuthPhoto(e) {
    const url = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.url
    if (!url) return
    wx.previewImage({ current: url, urls: [url] })
  },
  async submitAppoint() {
    const userId = String(this.data.hostUserId || '').trim()
    if (!userId) return wx.showToast({ title: '请输入用户 ID', icon: 'none' })
    wx.showModal({ title: '任命主持人', editable: true, placeholderText: '填写任命理由', success: async res => {
      if (!res.confirm) return
      try {
        await adminService.appointHost(userId, this.data.schoolId, this.data.hostRole, res.content || '院校任命')
        wx.showToast({ title: '已任命', icon: 'success' })
        this.setData({ hostUserId: '' })
        this.loadTeam()
      } catch (_) { wx.showToast({ title: '任命失败', icon: 'none' }) }
    } })
  },
  async revokeHost(e) {
    const userId = e.currentTarget.dataset.userid
    if (!userId) return
    wx.showModal({ title: '撤销主持人', editable: true, placeholderText: '填写撤职理由', success: async res => {
      if (!res.confirm) return
      try {
        await adminService.revokeHost(userId, this.data.schoolId, res.content || '院校撤职')
        wx.showToast({ title: '已撤职', icon: 'success' })
        this.loadTeam()
      } catch (_) { wx.showToast({ title: '撤职失败', icon: 'none' }) }
    } })
  },
  viewApplicant(e) {
    const userId = e.currentTarget.dataset.userid
    if (!userId) return
    wx.navigateTo({ url: `/pages/user-home/user-home?userId=${encodeURIComponent(userId)}` })
  },

  copyApplicantContact(e) {
    const contact = String((e.currentTarget.dataset && e.currentTarget.dataset.contact) || '').trim()
    if (!contact) return
    if (typeof wx.setClipboardData === 'function') {
      wx.setClipboardData({ data: contact })
    }
  },

  async resolveApplication(e) {
    const { id, decision } = e.currentTarget.dataset
    if (!id || !decision) return
    if (decision === 'talent') {
      try {
        await adminService.resolveHostApplication(id, 'talent', '')
        wx.showToast({ title: '已通过备选', icon: 'success' })
        this.loadApplications()
      } catch (_) {
        wx.showToast({ title: '处理失败', icon: 'none' })
      }
      return
    }
    wx.showModal({ title: '驳回申请', editable: true, placeholderText: '填写驳回理由', success: async res => {
      if (!res.confirm) return
      if (!String(res.content || '').trim()) return wx.showToast({ title: '驳回理由必填', icon: 'none' })
      try {
        await adminService.resolveHostApplication(id, 'rejected', res.content.trim())
        wx.showToast({ title: '已驳回', icon: 'none' })
        this.loadApplications()
      } catch (_) { wx.showToast({ title: '处理失败', icon: 'none' }) }
    } })
  },
  async reviewAuth(e) {
    const { id, decision } = e.currentTarget.dataset
    if (!id || !decision) return
    wx.showModal({ title: decision === 'approve' ? '通过学籍认证' : '驳回学籍认证', editable: decision === 'reject', placeholderText: '填写驳回理由', success: async res => {
      if (!res.confirm) return
      if (decision === 'reject' && !res.content) return wx.showToast({ title: '驳回理由必填', icon: 'none' })
      try {
        await adminService.reviewCampusAuth(id, decision, res.content || '')
        wx.showToast({ title: '已处理', icon: 'success' })
        this.loadAuthTodos()
      } catch (_) { wx.showToast({ title: '处理失败', icon: 'none' }) }
    } })
  },

  applyTitle(name) {
    const title = decodeName(name)
    if (!title || typeof wx.setNavigationBarTitle !== 'function') return
    wx.setNavigationBarTitle({ title })
  }

})
