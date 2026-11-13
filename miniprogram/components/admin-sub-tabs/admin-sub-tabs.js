Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    items: { type: Array, value: [] },
    active: { type: String, value: '' },
    variant: { type: String, value: 'default' }
  },
  methods: {
    onTap(e) {
      const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || ''
      if (!key || key === this.data.active) return
      this.triggerEvent('change', { key })
    }
  }
})
