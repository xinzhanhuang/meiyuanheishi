const adminService = require('../../services/admin-service')

const PENALTY_REASONS = [
  '低俗违规广告',
  '人身攻击辱骂',
  '虚假不良言论',
  '恶意刷屏灌水',
  '违反社区公约'
]


function resolveScopeLabel() {
  const app = typeof getApp === 'function' ? getApp() : null
  const school = app && app.currentSchool
  const name = (school && (school.name || school.shortName)) || ''
  const schoolId = (app && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) || ''
  const resolved = name || schoolId
  return resolved ? `${resolved}（仅限本校发帖/评论）` : '当前学校'
}

const RESTORE_REASONS = [
  '人工复核恢复',
  '申诉通过解除',
  '误操作解禁'
]

function formatShortTime(ts) {
  const n = Number(ts)
  if (!n || isNaN(n)) return ''
  const d = new Date(n)
  const pad = v => (v < 10 ? '0' + v : '' + v)
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function getTypeLabel(type) {
  if (type === 'comment') return '禁止评论'
  if (type === 'post') return '禁止发帖'
  if (type === 'both') return '禁言+禁发帖'
  if (type === 'emergency_freeze') return '紧急冻结'
  if (type === 'global_ban') return '全平台封禁'
  return '社区管控'
}

Component({
  properties: {
    show: {
      type: Boolean,
      value: false,
      observer(newVal) {
        if (newVal && this.data.userId) {
          this.setData({ scopeLabel: resolveScopeLabel() })
          this.loadTargetRestrictions()
        }
      }
    },
    userId: {
      type: String,
      value: '',
      observer(newVal) {
        if (newVal && this.data.show) {
          this.setData({ scopeLabel: resolveScopeLabel() })
          this.loadTargetRestrictions()
        }
      }
    },
    identityId: {
      type: String,
      value: '',
      observer(newVal) {
        if (newVal && this.data.show) {
          this.setData({ scopeLabel: resolveScopeLabel() })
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
    presetReasons: PENALTY_REASONS,
    activePresetReasons: PENALTY_REASONS,
    isRestoreMode: false,
    postRestriction: null,
    commentRestriction: null,
    hasPostRestriction: false,
    hasCommentRestriction: false,
    currentRestrictionText: '',
    violationCount: null,
    recentHistory: [],
    scopeLabel: '',
    durationDays: 7
  },

  methods: {
    preventD() {},
    preventBubble() {},

    onSelectDays(e) {
      const days = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.days)
      if ([3, 7, 30].indexOf(days) === -1) return
      this.setData({ durationDays: days })
    },

    onClose() {
      this.setData({
        reason: '',
        isSubmitting: false,
        selectedType: 'comment',
        isRestoreMode: false,
        activePresetReasons: PENALTY_REASONS
      })
      this.triggerEvent('close')
    },

    _syncReasonMode(nextType, nextHasComment, nextHasPost, currentReason) {
      const type = nextType !== undefined ? nextType : this.data.selectedType
      const hasComment = nextHasComment !== undefined ? nextHasComment : this.data.hasCommentRestriction
      const hasPost = nextHasPost !== undefined ? nextHasPost : this.data.hasPostRestriction
      const isRestore = (type === 'comment' && hasComment) || (type === 'post' && hasPost)
      const prevReason = currentReason !== undefined ? currentReason : (this.data.reason || '')

      let nextReason = prevReason
      if (isRestore) {
        if (!prevReason || PENALTY_REASONS.includes(prevReason)) {
          nextReason = RESTORE_REASONS[0]
        }
      } else {
        if (RESTORE_REASONS.includes(prevReason)) {
          nextReason = ''
        }
      }

      return {
        isRestoreMode: isRestore,
        activePresetReasons: isRestore ? RESTORE_REASONS : PENALTY_REASONS,
        reason: nextReason
      }
    },

    loadTargetRestrictions() {
      const userId = this.data.userId
      const identityId = this.data.identityId
      if (!userId && !identityId) return

      this.setData({
        violationCount: null,
        recentHistory: []
      })

      adminService.listUserRestrictions(userId, identityId).then(list => {
        const rawList = Array.isArray(list) ? list : []
        const activeList = rawList.filter(r => r && r.active && !r.expired)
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

        const sorted = rawList.slice().sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
        const recentHistory = sorted.slice(0, 3).map(r => ({
          id: r._id || `${r.createdAt || ''}_${r.type || ''}`,
          dateText: formatShortTime(r.createdAt),
          typeLabel: getTypeLabel(r.type),
          reasonText: (r.reason || '违规处置').trim(),
          statusLabel: r.expired ? '已过期' : (r.active ? '生效中' : '已解除'),
          isActive: Boolean(r.active) && !r.expired
        }))

        const hasPost = Boolean(postRes)
        const hasComment = Boolean(commentRes)
        const modeUpdate = this._syncReasonMode(this.data.selectedType, hasComment, hasPost, this.data.reason)

        this.setData({
          postRestriction: postRes,
          commentRestriction: commentRes,
          hasPostRestriction: hasPost,
          hasCommentRestriction: hasComment,
          currentRestrictionText: text,
          violationCount: rawList.length,
          recentHistory,
          ...modeUpdate
        })
      }).catch(err => {
        console.warn('获取用户当前限制状态失败:', err)
      })
    },

    onSelectType(e) {
      const type = e.currentTarget.dataset.type
      const modeUpdate = this._syncReasonMode(type, this.data.hasCommentRestriction, this.data.hasPostRestriction, this.data.reason)
      this.setData({
        selectedType: type,
        ...modeUpdate
      })
    },

    onSelectPresetReason(e) {
      const reason = e.currentTarget.dataset.reason
      this.setData({ reason })
    },

    onReasonInput(e) {
      this.setData({ reason: e.detail.value })
    },

    onSubmit() {
      const { selectedType, reason, userId, postId, hasCommentRestriction, hasPostRestriction, commentRestriction, postRestriction, isRestoreMode } = this.data
      const cleanReason = String(reason || '').trim() || (isRestoreMode ? RESTORE_REASONS[0] : '')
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
          actionPromise = adminService.setUserRestriction(userId, { comment: true }, cleanReason, this.data.durationDays, this.data.identityId)
        }
      } else if (selectedType === 'post') {
        if (hasPostRestriction && postRestriction) {
          actionPromise = adminService.restoreRestriction(postRestriction._id, cleanReason)
        } else {
          actionPromise = adminService.setUserRestriction(userId, { post: true }, cleanReason, this.data.durationDays, this.data.identityId)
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
