const adminService = require('../../services/admin-service')

Component({
  properties: {
    show: {
      type: Boolean,
      value: false,
      observer(newVal) {
        if (newVal) {
          this.initModalState()
        }
      }
    },
    post: {
      type: Object,
      value: null,
      observer(newVal) {
        if (newVal) {
          this.parsePostDetails(newVal)
        }
      }
    },
    schoolId: {
      type: String,
      value: ''
    },
    canFreeze: {
      type: Boolean,
      value: true
    }
  },

  data: {
    authorName: '校园同学',
    schoolName: '',
    postSnippet: '',
    isMaskPost: false,
    targetUserId: '',

    reasons: [
      '广告引流、兼职刷单',
      '涉黄低俗、色情信息',
      '人身攻击、造谣诽谤',
      '泄露隐私、违规交易',
      '其他违规公约信息'
    ],
    selectedReason: '广告引流、兼职刷单',
    selectedTier: 'hide_and_restrict', // 'hide_only' | 'hide_and_restrict' | 'hide_and_freeze'
    durationDays: 7,
    isSubmitting: false
  },

  methods: {
    preventD() {},
    preventBubble() {},

    initModalState() {
      this.setData({
        selectedReason: '广告引流、兼职刷单',
        selectedTier: 'hide_and_restrict',
        durationDays: 7,
        isSubmitting: false
      })
    },

    parsePostDetails(post) {
      if (!post) return
      const detail = post.ss_xx || {}
      const isMask = Boolean(post.isMask || detail.isMask || post.identityId || detail.identityId || detail.niming1)
      const author = detail.username || post.username || '校园同学'
      const snippet = (detail.nr || detail.content || post.content || '').slice(0, 40)
      const targetUserId = post.userId || post.authorId || detail.lzid || post._openid || ''
      const schoolName = post.schoolName || this.data.schoolId || ''

      this.setData({
        authorName: author,
        schoolName,
        postSnippet: snippet ? `“${snippet}...”` : '',
        isMaskPost: isMask,
        targetUserId,
        selectedTier: 'hide_and_restrict'
      })
    },

    onSelectReason(e) {
      const reason = e.currentTarget.dataset.reason
      if (reason) {
        this.setData({ selectedReason: reason })
      }
    },

    onSelectTier(e) {
      const tier = e.currentTarget.dataset.tier
      if (!tier) return
      this.setData({ selectedTier: tier })
    },

    onSelectDays(e) {
      const days = Number(e.currentTarget.dataset.days) || 7
      this.setData({ durationDays: days })
    },

    onClose() {
      this.setData({ isSubmitting: false })
      this.triggerEvent('close')
    },

    async onSubmit() {
      if (this.data.isSubmitting) return
      const post = this.data.post
      if (!post || !post._id) {
        wx.showToast({ title: '帖子信息丢失', icon: 'none' })
        return
      }

      this.setData({ isSubmitting: true })

      try {
        const payload = {
          postId: post._id,
          schoolId: this.data.schoolId || post.schoolId || '',
          userId: this.data.targetUserId,
          reason: this.data.selectedReason,
          tier: this.data.selectedTier,
          durationDays: this.data.durationDays,
          isMask: this.data.isMaskPost
        }

        const res = await adminService.moderatePostAndAuthor(payload)

        wx.showToast({
          title: this.data.selectedTier === 'hide_only' ? '帖子已下架' : '处置成功已生效',
          icon: 'success'
        })

        this.triggerEvent('success', {
          postId: post._id,
          payload,
          result: res
        })
        this.onClose()
      } catch (err) {
        console.error('[post-moderation-modal] 处置失败:', err)
        wx.showToast({
          title: (err && err.message) || '处置操作失败',
          icon: 'none'
        })
        this.setData({ isSubmitting: false })
      }
    }
  }
})
