Component({
  properties: {
    item: {
      type: Object,
      value: null
    },
    showAction: {
      type: Boolean,
      value: false
    },
    selected: {
      type: Boolean,
      value: false
    },
    zIndex: {
      type: Number,
      value: 3200
    }
  },

  methods: {
    onClose() {
      this.triggerEvent('close')
    },

    onToggle() {
      const item = this.properties.item
      if (!item || !item.codeId) return
      this.triggerEvent('toggle', { codeId: item.codeId })
    },

    noop() {}
  }
})
