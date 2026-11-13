Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    value: { type: String, value: '' },
    placeholder: { type: String, value: '搜索' },
    scope: { type: String, value: '' }
  },
  methods: {
    onInput(e) {
      this.triggerEvent('change', {
        value: (e && e.detail && e.detail.value) || '',
        scope: this.data.scope
      })
    },
    onClear() {
      this.triggerEvent('clear', { scope: this.data.scope })
    }
  }
})
