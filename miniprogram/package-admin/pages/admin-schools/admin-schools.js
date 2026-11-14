const adminService = require('../../../services/admin-service')
const session = require('../../common/admin-session')

function emptyForm() {
  return { id: '', schoolId: '', name: '', shortName: '', city: '', description: '', communityQrCode: '', contact: '', status: 'preparing' }
}

Page({
  data: {
    ready: false,
    loading: true,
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
    this.setData({ loading: true })
    try {
      const res = await adminService.listSchoolsAdmin()
      this.setData({ schools: (res && res.schools) || [], loading: false })
    } catch (_) {
      this.setData({ loading: false })
    }
  },
  back() { wx.navigateBack() },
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
