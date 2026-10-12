const admin = require('../../services/admin-service')

function errorText(error) {
  const code = error && error.result && error.result.code
  return {
    PERMISSION_DENIED: '总部权限已失效', SCHOOL_SCOPE_DENIED: '无该校管理权限',
    INVALID_SCHOOL: '学校不可用', USER_NOT_FOUND: '用户不存在',
    ROLE_CHANGE_REQUIRED: '请先撤职，再任命另一角色', GRANT_CONFLICT: '授权记录冲突，需核查'
  }[code] || error && error.message || '操作失败'
}

Page({
  data: { ready: false, loading: false, busy: false, tab: 0, legacyHq: false,
    roles: [], requests: [], appeals: [], logs: [], hostGrants: [], hostSkip: 0, hostHasMore: false,
    hostSchools: [], hostSchoolNames: [], hostSchoolId: '', hostUserId: '', hostRole: 'small_host',
    userId: '', schoolIds: '', role: 'school_moderator' },

  onLoad(options) { this._options = options || {}; this._skipNextShow = true; this.checkAccess(true) },
  onShow() { if (this._skipNextShow) { this._skipNextShow = false; return } this.checkAccess(false) },
  checkAccess(initial) {
    return admin.getAdminContext().then(ctx => {
      const legacyHq = ctx.role === 'super_admin'
      if (!legacyHq && !(ctx.v2 && ctx.v2.isHqAdmin)) throw new Error('总部权限已失效')
      if (initial) {
        const catalog = getApp().getSchools ? getApp().getSchools() : []
        const schools = (Array.isArray(catalog) ? catalog : Object.keys(catalog).map(id => Object.assign({ id }, catalog[id])))
          .filter(s => s && (s.id || s.schoolId || s._id) && (!s.status || ['active', 'preparing'].includes(s.status)))
        const preferred = this._options.schoolId
        const selected = schools.find(s => (s.id || s.schoolId || s._id) === preferred) || schools[0]
        this.setData({ ready: true, legacyHq, tab: this._options.tab === '3' || !legacyHq ? 3 : 0,
          hostSchools: schools, hostSchoolNames: schools.map(s => s.name || s.id || s.schoolId || s._id),
          hostSchoolId: selected && (selected.id || selected.schoolId || selected._id) || '' })
      } else this.setData({ ready: true, legacyHq })
      return this.load()
    }).catch(error => {
      this.setData({ ready: false, hostGrants: [] })
      wx.showToast({ title: errorText(error), icon: 'none' })
      setTimeout(() => wx.navigateBack({ delta: 1 }), 500)
    })
  },
  switchTab(e) {
    const tab = Number(e.currentTarget.dataset.tab)
    if (!this.data.legacyHq && tab !== 3) return
    this.setData({ tab }); this.load()
  },
  load() {
    if (this.data.tab === 3) return this.loadHostGrants(false)
    const action = [() => admin.listAdminRoles(), () => admin.listGlobalBanRequests(), () => admin.listAppeals()][this.data.tab]
    if (!action) return Promise.resolve()
    this.setData({ loading: true })
    return action().then(list => {
      this.setData({ [['roles', 'requests', 'appeals'][this.data.tab]]: list, loading: false })
      if (this.data.tab === 2) return admin.listLogs().then(logs => this.setData({ logs }))
    }).catch(error => { this.setData({ loading: false }); wx.showToast({ title: errorText(error), icon: 'none' }) })
  },
  loadHostGrants(append) {
    if (!this.data.hostSchoolId) { this.setData({ hostGrants: [], hostHasMore: false }); return Promise.resolve() }
    const skip = append ? this.data.hostSkip : 0
    this.setData({ loading: true })
    return admin.listHostGrantsPage(this.data.hostSchoolId, skip).then(page => {
      this.setData({ hostGrants: append ? this.data.hostGrants.concat(page.grants) : page.grants,
        hostSkip: page.nextSkip, hostHasMore: page.hasMore, loading: false })
    }).catch(error => { this.setData({ loading: false }); wx.showToast({ title: errorText(error), icon: 'none' }) })
  },
  loadMoreHostGrants() { if (this.data.hostHasMore && !this.data.loading) this.loadHostGrants(true) },
  selectHostSchool(e) {
    const school = this.data.hostSchools[Number(e.detail.value)]
    if (!school) return
    this.setData({ hostSchoolId: school.id || school.schoolId || school._id, hostGrants: [], hostSkip: 0 })
    this.loadHostGrants(false)
  },
  selectHostRole(e) { this.setData({ hostRole: ['small_host', 'big_host'][Number(e.detail.value)] }) },
  inputHostUser(e) { this.setData({ hostUserId: e.detail.value }) },
  appointHost() {
    const data = this.data
    const userId = data.hostUserId.trim()
    if (!data.hostSchoolId || !userId) return wx.showToast({ title: '请选择学校并填写用户 ID', icon: 'none' })
    this.reason('确认任命主持人', reason => admin.appointHost(userId, data.hostSchoolId, data.hostRole, reason), 'appointed')
  },
  revokeHost(e) {
    const { userid, schoolid } = e.currentTarget.dataset
    this.reason('确认撤销主持人', reason => admin.revokeHost(userid, schoolid, reason), 'revoked')
  },
  input(e) { const key = e.currentTarget.dataset.key; this.setData({ [key]: key === 'role' ? ['school_admin', 'school_moderator'][Number(e.detail.value)] : e.detail.value }) },
  createRole() {
    const data = this.data
    if (!data.userId || !data.schoolIds) return wx.showToast({ title: '请填写用户 ID 和学校', icon: 'none' })
    wx.showModal({ title: '确认授权', content: `${data.userId} · ${data.role}`, success: result => {
      if (result.confirm) admin.createAdminRole(data.userId.trim(), data.role, data.schoolIds.split(',').map(s => s.trim()).filter(Boolean))
        .then(() => this.load()).catch(error => wx.showToast({ title: errorText(error), icon: 'none' }))
    } })
  },
  deactivate(e) { this.reason('确认停用管理员', reason => admin.deactivateAdminRole(e.currentTarget.dataset.id, reason)) },
  decideBan(e) { this.reason('处理封禁申请', reason => admin[e.currentTarget.dataset.decision](e.currentTarget.dataset.id, reason)) },
  decideAppeal(e) { this.reason('处理申诉', reason => admin.processAppeal(e.currentTarget.dataset.id, e.currentTarget.dataset.decision, reason)) },
  reason(title, done, kind) {
    if (this.data.busy) return
    wx.showModal({ title, editable: true, placeholderText: '请输入理由（必填）', success: result => {
      const reason = String(result.content || '').trim()
      if (!result.confirm) return
      if (!reason) return wx.showToast({ title: '理由必填', icon: 'none' })
      this.setData({ busy: true })
      done(reason).then(response => {
        const message = response && response.alreadyAppointed ? '已任命，无需重复操作'
          : response && response.alreadyRevoked ? '已撤职，无需重复操作'
            : kind === 'appointed' ? '任命成功' : kind === 'revoked' ? '撤职成功' : '已处理'
        wx.showToast({ title: message, icon: 'none' })
        return this.load()
      }).catch(error => {
        wx.showToast({ title: errorText(error), icon: 'none' })
        if (error && error.result && error.result.code === 'PERMISSION_DENIED') this.checkAccess(false)
      }).finally(() => this.setData({ busy: false }))
    } })
  }
})
