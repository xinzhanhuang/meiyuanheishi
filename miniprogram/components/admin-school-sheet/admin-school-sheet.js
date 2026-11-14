Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    show: { type: Boolean, value: false },
    modal: { type: Object, value: {} }
  },
  methods: {
    close() { this.triggerEvent('close') },
    onInput(e) {
      const ds = e.currentTarget.dataset || {}
      this.triggerEvent('input', { field: ds.field || '', value: (e.detail && e.detail.value) || '' })
    },
    submit() { this.triggerEvent('submit') },
    noop() {}
  }
})
