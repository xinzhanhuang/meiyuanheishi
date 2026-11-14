Component({
  options: { styleIsolation: 'apply-shared', multipleSlots: true },
  properties: {
    title: { type: String, value: '' },
    subtitle: { type: String, value: '' },
    back: { type: Boolean, value: false },
    showHeader: { type: Boolean, value: true },
    backLabel: { type: String, value: '返回' }
  },
  methods: {
    onBack() { this.triggerEvent('back') }
  }
})
