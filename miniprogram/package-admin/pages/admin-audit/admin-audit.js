const adminService = require('../../../services/admin-service')
const session = require('../../common/admin-session')

Page({
  data: { ready: false, loading: true, loadingMore: false, error: '', logs: [], allLogs: [], keyword: '', logsHasMore: false, logsTotal: 0 },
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
  async loadLogs(reset = true) {
    if (reset) this.setData({ loading: true, error: '', allLogs: [], logs: [] })
    else this.setData({ loadingMore: true })
    try {
      const skip = reset ? 0 : this.data.allLogs.length
      const page = typeof adminService.listLogsPage === 'function'
        ? await adminService.listLogsPage(20, skip)
        : { logs: await adminService.listLogs(20), total: 0, hasMore: false }
      const list = (page.logs || []).map(item => Object.assign({}, item, {
        createdAtText: item.createdAt ? new Date(Number(item.createdAt)).toLocaleString() : ''
      }))
      const allLogs = reset ? list : this.data.allLogs.concat(list)
      this.setData({
        allLogs,
        logs: this.filterLogs(allLogs, this.data.keyword),
        logsHasMore: Boolean(page.hasMore),
        logsTotal: Number(page.total) || allLogs.length,
        loading: false,
        loadingMore: false
      })
    } catch (_) {
      this.setData({ loading: false, loadingMore: false, error: '日志加载失败' })
    }
  },
  loadMoreLogs() {
    if (this.data.loading || this.data.loadingMore || !this.data.logsHasMore) return
    this.loadLogs(false)
  },
  filterLogs(logs, keyword) {
    const key = String(keyword || '').trim().toLowerCase()
    if (!key) return logs || []
    return (logs || []).filter(item => [item.action, item.actorId, item.actorUserId, item.actorRole, item.schoolId]
      .filter(Boolean).join(' ').toLowerCase().includes(key))
  },
  onSearchChange(e) {
    this.applyFilter((e.detail && e.detail.value) || '')
  },
  onSearchClear() { this.applyFilter('') },
  applyFilter(keyword) {
    this.setData({ keyword, logs: this.filterLogs(this.data.allLogs, keyword) })
  },
  back() { wx.navigateBack() },
  retry() { this.loadLogs(true) }
})
