Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { show: { type: Boolean, value: false } },
  methods: {
    close() {
      this.triggerEvent('close')
    }
  }
})
