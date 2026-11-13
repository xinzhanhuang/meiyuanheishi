Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '' },
    subtitle: { type: String, value: '' },
    options: { type: Array, value: [] },
    confirmText: { type: String, value: '确认提交' }
  },
  data: { selected: [] },
  observers: {
    'show, options'(show, options) {
      if (!show) return
      const list = Array.isArray(options) ? options : []
      this.setData({ selected: list.map(() => false) })
    }
  },
  methods: {
    toggle(e) {
      const index = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index)
      if (!Number.isInteger(index) || index < 0 || index >= this.data.options.length) return
      const selected = this.data.selected.slice()
      selected[index] = !selected[index]
      this.setData({ selected })
    },
    cancel() {
      this.triggerEvent('cancel')
    },
    confirm() {
      const labels = this.data.options.filter((_, index) => this.data.selected[index])
      if (!labels.length) {
        if (typeof wx.showToast === 'function') wx.showToast({ title: '请至少选择一个原因', icon: 'none' })
        return
      }
      this.triggerEvent('confirm', { labels })
    },
    noop() {}
  }
})
