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
    targetType: {
      type: String,
      value: 'post' // 'post' | 'comment'
    },
    post: {
      type: Object,
      value: null,
      observer(newVal) {
        if (newVal && this.data.targetType !== 'comment') {
          this.parsePostDetails(newVal)
        }
      }
    },
    comment: {
      type: Object,
      value: null,
      observer(newVal) {
        if (newVal && this.data.targetType === 'comment') {
          this.parseCommentDetails(newVal)
        }
      }
    },
    postId: {
      type: String,
      value: ''
    },
    schoolId: {
      type: String,
      value: ''
    },
    canRestrict: {
      type: Boolean,
      value: false,
      observer() {
        this.syncDefaultTier()
      }
    },
    canFreeze: {
      type: Boolean,
      value: false,
      observer() {
        this.syncDefaultTier()
      }
    }
  },

  data: {
    authorName: '校园同学',
    schoolName: '',
    postSnippet: '',
    isMaskPost: false,
    targetUserId: '',
    identityId: '',

    reasons: [
      '广告兼职引流',
      '涉黄低俗色情',
      '人身攻击造谣',
      '泄露隐私违规',
      '其他违规公约'
    ],
    selectedReason: '广告兼职引流',
    selectedTier: 'hide_and_restrict', // 'hide_only' | 'hide_and_restrict' | 'hide_and_freeze'
    durationDays: 7,
    isSubmitting: false
  },

  methods: {
    preventD() {},
    preventBubble() {},

    resolveDefaultTier(isMaskPost = this.data.isMaskPost, canRestrict = this.data.canRestrict) {
      return canRestrict ? 'hide_and_restrict' : 'hide_only'
    },

    syncDefaultTier() {
      const current = this.data.selectedTier
      if (current === 'hide_and_restrict' && !this.data.canRestrict) {
        this.setData({ selectedTier: 'hide_only' })
      } else if (current === 'hide_and_freeze' && !this.data.canFreeze) {
        this.setData({ selectedTier: this.resolveDefaultTier() })
      }
    },

    initModalState() {
      this.setData({
        selectedReason: '广告兼职引流',
        selectedTier: this.resolveDefaultTier(),
        durationDays: 7,
        isSubmitting: false
      })
      if (this.data.targetType === 'comment' && this.data.comment) {
        this.parseCommentDetails(this.data.comment)
      } else if (this.data.post) {
        this.parsePostDetails(this.data.post)
      }
    },

    parseCommentDetails(comment) {
      if (!comment) return
      const isMask = Boolean(comment.isMask || comment.maskId || comment.identityId)
      const author = comment.authorName || comment.username || comment.name || '校园同学'
      const snippet = (comment.commentText || comment.wbnr || comment.content || comment.text || '').slice(0, 40)
      const targetUserId = comment.authorUserId || comment.userId || comment.plrid || ''
      const identityId = comment.identityId || comment.maskId || ''
      const schoolName = comment.schoolName || this.data.schoolId || ''
      const commentId = comment.commentId || comment._id || ''

      this.setData({
        authorName: author,
        schoolName,
        postSnippet: snippet ? `“${snippet}...”` : '',
        isMaskPost: isMask,
        targetUserId,
        identityId,
        targetCommentId: commentId,
        selectedTier: this.resolveDefaultTier(isMask, this.data.canRestrict)
      })
    },

    parsePostDetails(post) {
      if (!post) return
      const detail = post.ss_xx || {}
      const isMask = typeof adminService.isMaskPostRecord === 'function'
        ? adminService.isMaskPostRecord(post)
        : Boolean(post.isMask || detail.isMask || post.identityId || detail.identityId || post.maskId || detail.maskId || detail.niming1)
      const author = detail.username || post.username || '校园同学'
      const snippet = (detail.nr || detail.content || post.content || '').slice(0, 40)
      const targetUserId = post.userId || post.authorId || detail.lzid || post._openid || ''
      const identityId = post.identityId || detail.identityId || post.maskId || detail.maskId || ''
      const schoolName = post.schoolName || this.data.schoolId || ''

      this.setData({
        authorName: author,
        schoolName,
        postSnippet: snippet ? `“${snippet}...”` : '',
        isMaskPost: isMask,
        targetUserId,
        identityId,
        selectedTier: this.resolveDefaultTier(isMask, this.data.canRestrict)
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

      // 分支一：评论处置
      if (this.data.targetType === 'comment') {
        const commentId = this.data.targetCommentId || (this.data.comment && (this.data.comment.commentId || this.data.comment._id))
        const effectivePostId = this.data.postId || (this.data.post && this.data.post._id) || (this.data.comment && this.data.comment.postId) || ''
        if (!commentId) {
          wx.showToast({ title: '评论信息丢失', icon: 'none' })
          return
        }
        if (this.data.selectedTier === 'hide_and_restrict' && !this.data.canRestrict && !this.data.canFreeze) {
          wx.showToast({ title: '无作者禁言权限', icon: 'none' })
          return
        }
        if (this.data.selectedTier === 'hide_and_freeze' && !this.data.canFreeze) {
          wx.showToast({ title: '无紧急冻结权限', icon: 'none' })
          return
        }

        this.setData({ isSubmitting: true })

        try {
          const payload = {
            postId: effectivePostId,
            commentId,
            schoolId: this.data.schoolId || '',
            userId: this.data.targetUserId,
            identityId: this.data.identityId,
            reason: this.data.selectedReason,
            tier: this.data.selectedTier,
            durationDays: this.data.durationDays,
            isMask: this.data.isMaskPost
          }

          const res = await adminService.moderateCommentAndAuthor(payload)

          wx.showToast({
            title: this.data.selectedTier === 'hide_only' ? '评论已下架' : '处置成功已生效',
            icon: 'success'
          })

          this.triggerEvent('success', {
            targetType: 'comment',
            commentId,
            postId: effectivePostId,
            comment: this.data.comment,
            payload,
            result: res
          })
          this.onClose()
        } catch (err) {
          console.error('[post-moderation-modal] 评论处置失败:', err)
          wx.showToast({
            title: (err && err.message) || '处置操作失败',
            icon: 'none'
          })
          this.setData({ isSubmitting: false })
        }
        return
      }

      // 分支二：帖子处置（原有逻辑）
      const post = this.data.post
      if (!post || !post._id) {
        wx.showToast({ title: '帖子信息丢失', icon: 'none' })
        return
      }
      if (this.data.selectedTier === 'hide_and_restrict' && !this.data.canRestrict && !this.data.canFreeze) {
        wx.showToast({ title: '无作者禁言权限', icon: 'none' })
        return
      }
      if (this.data.selectedTier === 'hide_and_freeze' && !this.data.canFreeze) {
        wx.showToast({ title: '无紧急冻结权限', icon: 'none' })
        return
      }

      this.setData({ isSubmitting: true })

      try {
        const payload = {
          postId: post._id,
          schoolId: this.data.schoolId || post.schoolId || '',
          userId: this.data.targetUserId,
          identityId: this.data.identityId,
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
