Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    show: { type: Boolean, value: false },
    form: { type: Object, value: {} },
    categories: { type: Array, value: [] },
    isHq: { type: Boolean, value: false }
  },
  methods: {
    close() { this.triggerEvent('close') },
    onCategory(e) { this.triggerEvent('category', { key: (e.currentTarget.dataset && e.currentTarget.dataset.key) || '' }) },
    onContent(e) { this.triggerEvent('inputcontent', { value: (e.detail && e.detail.value) || '' }) },
    onReason(e) { this.triggerEvent('inputreason', { value: (e.detail && e.detail.value) || '' }) },
    onScope(e) { this.triggerEvent('scope', { scope: (e.currentTarget.dataset && e.currentTarget.dataset.scope) || '' }) },
    submit() { this.triggerEvent('submit') },
    noop() {}
  }
})
