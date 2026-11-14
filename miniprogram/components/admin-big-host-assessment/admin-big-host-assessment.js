Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    progress: { type: Object, value: null }
  },
  methods: {
    openRules() { this.triggerEvent('rules') }
  }
})
