Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    show: { type: Boolean, value: false },
    primaryScope: { type: String, value: '' },
    currentSchoolName: { type: String, value: '' },
    hqTotalTodos: { type: Number, value: 0 },
    keyword: { type: String, value: '' },
    onlyTodo: { type: Boolean, value: false },
    list: { type: Array, value: [] },
    hasMore: { type: Boolean, value: false }
  },
  methods: {
    close() { this.triggerEvent('close') },
    noop() {},
    onInput(e) { this.triggerEvent('input', { value: (e.detail && e.detail.value) || '' }) },
    clear() { this.triggerEvent('clear') },
    toggleOnly() { this.triggerEvent('toggleonly') },
    pick(e) {
      const ds = (e.currentTarget && e.currentTarget.dataset) || {}
      this.triggerEvent('pick', { schoolId: ds.schoolid || '' })
    },
    loadMore() { this.triggerEvent('more') }
  }
})
