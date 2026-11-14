Component({
  options: { styleIsolation: 'apply-shared', multipleSlots: true },
  properties: {
    show: { type: Boolean, value: false },
    requests: { type: Array, value: [] },
    pendingCount: { type: Number, value: 0 }
  },
  methods: {
    close() { this.triggerEvent('close') },
    noop() {},
    onApprove(e) { this.triggerEvent('approve', { id: (e.currentTarget.dataset || {}).id || '' }) },
    onReject(e) { this.triggerEvent('reject', { id: (e.currentTarget.dataset || {}).id || '' }) },
    onViewUser(e) { this.triggerEvent('viewuser', { userId: (e.currentTarget.dataset || {}).userid || '' }) },
    onPreview(e) {
      const ds = e.currentTarget.dataset || {}
      this.triggerEvent('preview', { urls: ds.urls || [], current: ds.current || '' })
    }
  }
})
