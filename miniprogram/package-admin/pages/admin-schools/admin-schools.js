const adminService = require('../../../services/admin-service')
const session = require('../../common/admin-session')

function emptyForm() {
  return { id: '', schoolId: '', name: '', shortName: '', city: '', description: '', communityQrCode: '', contact: '', status: 'preparing' }
}

Page({
  data: {
    ready: false,
    loading: true,
    error: '',
    schools: [],
    schoolModal: { show: false, mode: 'create', form: emptyForm() }
  },
  onLoad() { this.bootstrap() },
  async bootstrap() {
    const roleInfo = await session.load().catch(() => null)
    if (!roleInfo || roleInfo.role !== 'hq_admin') {
      wx.redirectTo({ url: '/package-admin/pages/admin-workbench/admin-workbench' })
      return
    }
    this.setData({ ready: true })
    await this.loadSchools()
  },
  async loadSchools() {
    this.setData({ loading: true, error: '' })
    try {
      const res = await adminService.listSchoolsAdmin()
      const schools = Array.isArray(res)
        ? res
        : ((res && (res.schools || (res.data && res.data.schools))) || [])
      if (schools.length) {
        this.setData({ schools, loading: false })
        return
      }
      // 兜底：总部首页接口至少能返回已开放院校，避免空白页
      const home = await adminService.getHqHome(0).catch(() => null)
      const fallback = (home && home.schools) || []
      this.setData({ schools: fallback, loading: false, error: fallback.length ? '' : '' })
    } catch (err) {
      this.setData({ loading: false, error: (err && (err.message || err.errMsg)) || '院校加载失败，请重试' })
    }
  },
  retry() { this.loadSchools() },
  openCreate() {
    this.setData({ schoolModal: { show: true, mode: 'create', form: emptyForm() } })
  },
  openEdit(e) {
    const ds = e.currentTarget.dataset || {}
    const school = this.data.schools.find(item => (item.schoolId || item.id || item._id) === ds.schoolid)
    if (!school) return
    this.setData({
      schoolModal: {
        show: true,
        mode: 'edit',
        form: Object.assign(emptyForm(), school, { schoolId: school.schoolId || school.id || school._id })
      }
    })
  },
  closeSchoolModal() {
    this.setData({ schoolModal: { show: false, mode: 'create', form: emptyForm() } })
  },
  onSchoolInput(e) {
    const detail = (e && e.detail) || {}
    const form = Object.assign({}, this.data.schoolModal.form)
    form[detail.field] = detail.value
    this.setData({ schoolModal: Object.assign({}, this.data.schoolModal, { form }) })
  },
  async submitSchoolForm() {
    const modal = this.data.schoolModal
    const form = modal.form
    if (!form.name || !form.name.trim()) {
      wx.showToast({ title: '请填写学校全称', icon: 'none' })
      return
    }
    try {
      if (modal.mode === 'edit') {
        await adminService.updateSchoolConfig(Object.assign({}, form, { schoolId: form.schoolId }))
      } else {
        await adminService.createSchool(form)
      }
      wx.showToast({ title: modal.mode === 'edit' ? '已保存' : '已创建', icon: 'success' })
      this.closeSchoolModal()
      this.loadSchools()
    } catch (err) {
      wx.showToast({ title: '保存失败', icon: 'none' })
    }
  },
  async toggleStatus(e) {
    const ds = e.currentTarget.dataset || {}
    const next = ds.status === 'active' ? 'paused' : 'active'
    try {
      await adminService.setSchoolStatus(ds.schoolid, next, '总部调整')
      wx.showToast({ title: next === 'active' ? '已恢复运营' : '已暂停', icon: 'success' })
      this.loadSchools()
    } catch (_) {
      wx.showToast({ title: '操作失败', icon: 'none' })
    }
  }
})
