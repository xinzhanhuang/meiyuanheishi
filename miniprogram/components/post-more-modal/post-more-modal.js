Component({
  options: {
    styleIsolation: 'apply-shared'
  },
  properties: {
    show: {
      type: Boolean,
      value: false
    },
    post: {
      type: Object,
      value: null
    },
    index: {
      type: Number,
      value: -1
    },
    isOwner: {
      type: Boolean,
      value: false
    },
    isAdmin: {
      type: Boolean,
      value: false
    },
    hostMenuAction: {
      type: String,
      value: ''
    },
    hostModerationRole: {
      type: String,
      value: ''
    },
    hostCanPin: {
      type: Boolean,
      value: false
    },
    hostPinMenuMode: {
      type: String,
      value: 'pin'
    },
    canRestrictAuthor: {
      type: Boolean,
      value: false
    },
    showReport: {
      type: Boolean,
      value: false
    },
    reportDialogSubtitle: {
      type: String,
      value: '请选择举报原因（可多选），共同维护校园真实友善氛围'
    },
    reportSubmitBtnText: {
      type: String,
      value: '提交'
    },
    reportReasons: {
      type: Array,
      value: [
        '广告引流、兼职刷单',
        '涉黄低俗、色情信息',
        '人身攻击、造谣诽谤',
        '泄露隐私、违规交易',
        '其他违规有害信息'
      ]
    },
    checkedReportMap: {
      type: Object,
      value: {}
    },
    checkedReportIndex: {
      type: Number,
      value: -1
    },
    isSubmittingReport: {
      type: Boolean,
      value: false
    }
  },

  data: {
    selectedReasonsCount: 0
  },

  observers: {
    'checkedReportMap, checkedReportIndex': function (map, idx) {
      let count = 0
      if (map && typeof map === 'object') {
        count = Object.values(map).filter(Boolean).length
      }
      if (count === 0 && idx !== undefined && idx !== -1) {
        count = 1
      }
      this.setData({ selectedReasonsCount: count })
    }
  },

  methods: {
    preventD() {},
    preventBubble() {},

    onClose() {
      this.triggerEvent('close')
    },

    onShareFriend(e) {
      this.triggerEvent('sharefriend', { post: this.data.post, index: this.data.index })
    },

    onShareTimeline() {
      this.triggerEvent('sharetimeline', { post: this.data.post, index: this.data.index })
    },

    onEdit() {
      this.triggerEvent('edit', { post: this.data.post, index: this.data.index })
    },

    onStatus() {
      this.triggerEvent('status', { post: this.data.post, index: this.data.index })
    },

    onHostAction() {
      this.triggerEvent('hostaction', {
        post: this.data.post,
        index: this.data.index,
        action: this.data.hostMenuAction,
        role: this.data.hostModerationRole
      })
    },

    onHostPin() {
      this.triggerEvent('hostpin', {
        post: this.data.post,
        index: this.data.index,
        mode: this.data.hostPinMenuMode
      })
    },

    onRestrictAuthor() {
      this.triggerEvent('restrictauthor', {
        post: this.data.post,
        index: this.data.index
      })
    },

    onOpenReport() {
      this.triggerEvent('openreport', { post: this.data.post, index: this.data.index })
    },

    onCloseReport() {
      this.triggerEvent('closereport')
    },

    onToggleReportReason(e) {
      const idx = e.currentTarget.dataset.index
      this.triggerEvent('togglereport', { index: idx })
    },

    onSubmitReport() {
      this.triggerEvent('submitreport', { post: this.data.post, index: this.data.index })
    },

    onCloseEdit() {
      this.triggerEvent('closeedit')
    },

    onContentInput(e) {
      this.triggerEvent('editinput', { field: 'content', value: (e && e.detail && e.detail.value) || '' })
    },

    onFieldInput(e) {
      const field = e.currentTarget.dataset.field
      const value = (e && e.detail && e.detail.value) || ''
      this.triggerEvent('editinput', { field, value })
    },

    onSubmitEdit() {
      this.triggerEvent('submitedit', { post: this.data.post, index: this.data.index })
    }
  }
})
