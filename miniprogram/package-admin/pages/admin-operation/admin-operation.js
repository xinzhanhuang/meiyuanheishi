const adminService = require('../../../services/admin-service')
const session = require('../../common/admin-session')
const scope = require('../../common/admin-scope')

function timeText(value) {
  if (!value) return '近期'
  return new Date(Number(value)).toLocaleDateString()
}

const TABS = [
  { key: 'team', label: '团队', icon: '👥' },
  { key: 'review', label: '申请认证', icon: '📥' },
  { key: 'announcements', label: '公告', icon: '📢' },
  { key: 'data', label: '运营数据', icon: '📊' }
]

Page({
  data: {
    ready: false, loading: false, schoolId: '', schoolName: '', roleInfo: null,
    tabs: TABS, tab: 'team',
    grants: [], applications: [], authTodos: [], announcements: [], dashboard: null,
    hostUserId: '', hostRole: 'small_host',
    announcementModal: { show: false, mode: 'create', form: { title: '', content: '' } }
  },
  async onLoad(options) {
    this._options = options || {}
    const roleInfo = await session.load().catch(() => null)
    const resolved = roleInfo ? scope.resolve(this._options, roleInfo) : null
    if (!resolved || !resolved.schoolId) {
      wx.redirectTo({ url: '/package-admin/pages/admin-workbench/admin-workbench' })
      return
    }
    const allowed = ['team', 'review', 'announcements', 'data']
    const initialTab = (this._options && allowed.includes(this._options.tab)) ? this._options.tab : 'team'
    this.setData({ ready: true, roleInfo, schoolId: resolved.schoolId, schoolName: resolved.name })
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
      else if (tab === 'announcements') await this.loadAnnouncements()
      else if (tab === 'data') await this.loadDashboard()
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
    this.setData({ authTodos: (res.todos || []).map(item => Object.assign({}, item, { timeText: timeText(item.createdAt) })) })
  },
  async loadAnnouncements() {
    const res = await adminService.listSchoolAnnouncementsAdmin(this.data.schoolId, 0, 20).catch(() => ({ announcements: [] }))
    this.setData({ announcements: (res.announcements || []).map(item => Object.assign({}, item, { timeText: timeText(item.createdAt) })) })
  },
  async loadDashboard() {
    const dash = await adminService.getOperationsDashboard(this.data.schoolId).catch(() => null)
    const selected = (dash && (dash.selectedSchool || dash)) || null
    this.setData({ dashboard: selected })
  },
  inputHostUser(e) { this.setData({ hostUserId: (e.detail && e.detail.value) || '' }) },
  changeHostRole(e) { this.setData({ hostRole: e.detail.value === '0' ? 'big_host' : 'small_host' }) },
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
  async resolveApplication(e) {
    const { id, decision } = e.currentTarget.dataset
    if (!id || !decision) return
    wx.showModal({ title: decision === 'approved' ? '通过申请' : (decision === 'talent' ? '加入人才库' : '驳回申请'), editable: true, placeholderText: '填写处理理由', success: async res => {
      if (!res.confirm) return
      try {
        await adminService.resolveHostApplication(id, decision, res.content || '院校审核')
        wx.showToast({ title: '已处理', icon: 'success' })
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
  openCreateAnnouncement() {
    this.setData({ announcementModal: { show: true, mode: 'create', form: { title: '', content: '' } } })
  },
  openEditAnnouncement(e) {
    const id = e.currentTarget.dataset.id
    const item = this.data.announcements.find(a => (a._id || a.id) === id)
    if (!item) return
    this.setData({ announcementModal: { show: true, mode: 'edit', form: { title: item.title || '', content: item.content || '', announcementId: id } } })
  },
  closeAnnouncement() { this.setData({ announcementModal: { show: false, mode: 'create', form: { title: '', content: '' } } }) },
  onAnnouncementInput(e) {
    const detail = e.detail || {}
    const form = Object.assign({}, this.data.announcementModal.form)
    form[detail.field] = detail.value
    this.setData({ announcementModal: Object.assign({}, this.data.announcementModal, { form }) })
  },
  async submitAnnouncement() {
    const modal = this.data.announcementModal
    if (!modal.form.title || !modal.form.content) return wx.showToast({ title: '标题和正文必填', icon: 'none' })
    try {
      if (modal.mode === 'edit') {
        await adminService.updateSchoolAnnouncement({ announcementId: modal.form.announcementId, title: modal.form.title, content: modal.form.content })
      } else {
        await adminService.createSchoolAnnouncement({ schoolId: this.data.schoolId, title: modal.form.title, content: modal.form.content })
      }
      wx.showToast({ title: '已保存', icon: 'success' })
      this.closeAnnouncement()
      this.loadAnnouncements()
    } catch (_) { wx.showToast({ title: '保存失败', icon: 'none' }) }
  },
  async toggleAnnouncement(e) {
    const { id, status } = e.currentTarget.dataset
    if (!id) return
    try {
      await adminService.setSchoolAnnouncementStatus(id, status, status === 'offline' ? '院校下线' : '重新上线')
      wx.showToast({ title: '已更新', icon: 'success' })
      this.loadAnnouncements()
    } catch (_) { wx.showToast({ title: '操作失败', icon: 'none' }) }
  }
})
