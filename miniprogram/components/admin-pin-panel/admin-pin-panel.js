Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    quota: { type: Object, value: null },
    currentPin: { type: Object, value: null },
    history: { type: Array, value: [] },
    isHq: { type: Boolean, value: false },
    isBigHost: { type: Boolean, value: false },
    isSmallHost: { type: Boolean, value: false }
  },
  methods: {
    onCancelPin(e) {
      this.triggerEvent('cancel', { postId: (e.currentTarget.dataset && e.currentTarget.dataset.postid) || '' })
    },
    onViewPost(e) {
      this.triggerEvent('viewpost', { id: (e.currentTarget.dataset && e.currentTarget.dataset.id) || '' })
    },
    onPreview(e) {
      const ds = e.currentTarget.dataset || {}
      this.triggerEvent('preview', { urls: ds.urls || [], current: ds.current || '' })
    }
  }
})
