const adminService = require('../../services/admin-service')

Component({
  properties: {
    show: {
      type: Boolean,
      value: false,
      observer(newVal) {
        if (newVal && this.data.userId) {
          this.loadTargetRestrictions()
        }
      }
    },
    userId: {
      type: String,
      value: '',
      observer(newVal) {
        if (newVal && this.data.show) {
          this.loadTargetRestrictions()
        }
      }
    },
    postId: {
      type: String,
      value: ''
    },
    targetUser: {
      type: Object,
      value: null
    },
    canFreeze: {
      type: Boolean,
      value: false
    }
  },

  data: {
    selectedType: 'comment', // 'comment' | 'post' | 'freeze'
    reason: '',
    isSubmitting: false,
    presetReasons: [
      '低俗违规与广告营销',
      '恶意人身攻击与辱骂',
      '发布虚假不实与不良言论',
      '无意义刷屏与恶意灌水',
      '违反校园黑市社区公约'
    ],
    postRestriction: null,
    commentRestriction: null,
    hasPostRestriction: false,
    hasCommentRestriction: false,
    currentRestrictionText: ''
  },

  methods: {
    preventD() {},
    preventBubble() {},

    onClose() {
      this.setData({
        reason: '',
        isSubmitting: false
      })
      this.triggerEvent('close')
    },

    loadTargetRestrictions() {
      const userId = this.data.userId
      if (!userId) return

      adminService.listUserRestrictions(userId).then(list => {
        const activeList = Array.isArray(list) ? list.filter(r => r.active) : []
        const postRes = activeList.find(r => r.type === 'post') || null
        const commentRes = activeList.find(r => r.type === 'comment' || r.type === 'both') || null

        let text = ''
        if (postRes && commentRes) {
          text = '禁言中 + 禁发帖中'
        } else if (commentRes) {
          text = '禁言中'
        } else if (postRes) {
          text = '禁发帖中'
        }

        this.setData({
          postRestriction: postRes,
          commentRestriction: commentRes,
          hasPostRestriction: Boolean(postRes),
          hasCommentRestriction: Boolean(commentRes),
          currentRestrictionText: text
        })
      }).catch(err => {
        console.warn('获取用户当前限制状态失败:', err)
      })
    },

    onSelectType(e) {
      const type = e.currentTarget.dataset.type
      this.setData({ selectedType: type })
    },

    onSelectPresetReason(e) {
      const reason = e.currentTarget.dataset.reason
      this.setData({ reason })
    },

    onReasonInput(e) {
      this.setData({ reason: e.detail.value })
    },

    onSubmit() {
      const { selectedType, reason, userId, postId, hasCommentRestriction, hasPostRestriction, commentRestriction, postRestriction } = this.data
      const cleanReason = String(reason || '').trim()
      if (!cleanReason) {
        wx.showToast({ title: '请填写处置理由', icon: 'none' })
        return
      }

      this.setData({ isSubmitting: true })

      let actionPromise = null

      if (selectedType === 'comment') {
        if (hasCommentRestriction && commentRestriction) {
          actionPromise = adminService.restoreRestriction(commentRestriction._id, cleanReason)
        } else {
          actionPromise = adminService.setUserRestriction(userId, { comment: true }, cleanReason)
        }
      } else if (selectedType === 'post') {
        if (hasPostRestriction && postRestriction) {
          actionPromise = adminService.restoreRestriction(postRestriction._id, cleanReason)
        } else {
          actionPromise = adminService.setUserRestriction(userId, { post: true }, cleanReason)
        }
      } else if (selectedType === 'freeze') {
        actionPromise = adminService.emergencyFreeze(userId, cleanReason, postId)
      }

      if (!actionPromise) {
        this.setData({ isSubmitting: false })
        return
      }

      actionPromise.then(() => {
        wx.showToast({
          title: selectedType === 'comment' && hasCommentRestriction ? '已解除禁言' :
                 selectedType === 'post' && hasPostRestriction ? '已解除禁发帖' :
                 selectedType === 'freeze' ? '已紧急冻结' : '处置已生效',
          icon: 'success'
        })
        this.triggerEvent('success', { userId, type: selectedType })
        this.onClose()
      }).catch(err => {
        console.error('处置执行失败:', err)
        wx.showToast({ title: err.message || '操作失败，请重试', icon: 'none' })
        this.setData({ isSubmitting: false })
      })
    }
  }
})
