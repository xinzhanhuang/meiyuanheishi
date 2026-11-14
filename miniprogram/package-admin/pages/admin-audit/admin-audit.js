const adminService = require('../../../services/admin-service')
const session = require('../../common/admin-session')

Page({
  data: { ready: false, loading: true, error: '', logs: [], allLogs: [], keyword: '' },
  onLoad() { this.bootstrap() },
  async bootstrap() {
    const roleInfo = await session.load().catch(() => null)
    if (!roleInfo || roleInfo.role !== 'hq_admin') {
      wx.redirectTo({ url: '/package-admin/pages/admin-workbench/admin-workbench' })
      return
    }
    this.setData({ ready: true })
    await this.loadLogs()
  },
  async loadLogs() {
    this.setData({ loading: true, error: '' })
    try {
      const logs = await adminService.listLogs(100)
      const allLogs = (logs || []).map(item => Object.assign({}, item, {
        createdAtText: item.createdAt ? new Date(Number(item.createdAt)).toLocaleString() : ''
      }))
      this.setData({ allLogs, logs: allLogs, loading: false })
    } catch (_) {
      this.setData({ loading: false, error: '日志加载失败' })
    }
  },
  onSearchChange(e) {
    this.applyFilter((e.detail && e.detail.value) || '')
  },
  onSearchClear() { this.applyFilter('') },
  applyFilter(keyword) {
    const key = String(keyword || '').trim().toLowerCase()
    const logs = key
      ? (this.data.allLogs || []).filter(item => [item.action, item.actorId, item.actorUserId, item.actorRole, item.schoolId]
        .filter(Boolean).join(' ').toLowerCase().includes(key))
      : (this.data.allLogs || [])
    this.setData({ keyword, logs })
  },
  back() { wx.navigateBack() },
  retry() { this.loadLogs() }
})
