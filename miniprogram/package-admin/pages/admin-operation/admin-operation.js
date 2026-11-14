const session = require('../../common/admin-session')
const scope = require('../../common/admin-scope')

Page({
  data: { ready: false, schoolId: '', schoolName: '' },
  async onLoad(options) {
    this._options = options || {}
    const roleInfo = await session.load().catch(() => null)
    const resolved = roleInfo ? scope.resolve(this._options, roleInfo) : null
    if (!resolved || !resolved.schoolId) {
      wx.redirectTo({ url: '/package-admin/pages/admin-workbench/admin-workbench' })
      return
    }
    this.setData({ ready: true, schoolId: resolved.schoolId, schoolName: resolved.name })
  },
  back() { wx.navigateBack() },
  openLegacy() {
    wx.redirectTo({ url: scope.buildUrl('/package-admin/pages/admin-governance/admin-governance', this.data.schoolId, { tab: 3 }) })
  }
})
