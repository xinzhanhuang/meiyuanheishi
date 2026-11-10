// miniprogram/package-admin/pages/ai-operations/ai-operations.js
const adminService = require('../../../services/admin-service')

function aiPostErrorDetail(error) {
  const raw = String(error && (error.errMsg || error.message) || '')
  return raw.replace(/https?:\/\/\S+/gi, '[网址已隐藏]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [已隐藏]')
    .replace(/sk-[A-Za-z0-9_-]+/gi, '[密钥已隐藏]')
    .replace(/(?:openid|userId|token|apiKey)\s*[:=]\s*[^\s,;]+/gi, '[身份或凭据已隐藏]')
    .replace(/\bo[A-Za-z0-9_-]{24,}\b/g, '[身份标识已隐藏]')
    .replace(/usr_[A-Za-z0-9_-]+/gi, '[用户标识已隐藏]')
    .replace(/[A-Za-z0-9_-]{32,}/g, '[长标识已隐藏]')
    .slice(0, 240)
}

function aiTaskTime(timestamp) {
  if (!Number.isFinite(Number(timestamp))) return '时间未知'
  const date = new Date(Number(timestamp) + 8 * 3600000)
  return `${date.getUTCMonth() + 1}月${date.getUTCDate()}日 ${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}`
}

const AI_CYCLE_REASONS = {
  DISABLED: 'AI 总开关未开启', POST_UNAVAILABLE: '帖子已下架或不可评论',
  SELF_COMMENT_DENIED: '原帖作者不能评论自己的帖子', ALREADY_COMMENTED: '该角色已评论过这篇帖子',
  IN_PROGRESS: '相同请求正在处理', MODEL_SKIPPED: '角色决定本次不评论',
  LOW_QUALITY: '评论内容未通过质量检查', CONTENT_CHECK_FAILED: '评论内容安全检查未通过',
  POST_CHANGED: '原帖状态或内容已变化', MODEL_KEY_MISSING: '服务端尚未配置模型 Key',
  MODEL_FAILED: '模型生成失败', DUPLICATE_REQUEST: '请求已处理',
  BATCH_NOT_FOUND: '批次已失效', INVALID_STEP: '批次步骤无效',
  REPLY_TARGET_UNAVAILABLE: '评论或原帖已不可回复', TARGET_CHANGED: '评论或原帖内容已变化',
  LIMIT_REACHED: '已达到发帖上限', TOPIC_MISSING: '未能生成有效话题'
}

Page({
  data: {
    isHq: false,
    loading: true,
    aiPostLoading: false,
    aiPostBusy: false,
    aiPostEnabled: false,
    aiPostDailyLimit: 8,
    aiPostDailyTarget: 5,
    aiActiveStartHour: 9,
    aiActiveEndHour: 23,
    aiTopicBias: '',
    aiMaterials: [],
    aiTimeline: [],
    aiMaterialForm: { title: '', summary: '', source: '', category: '', expiresAt: '' },
    aiTimelineForm: { label: '', topic: '', startMonthDay: '', endMonthDay: '' },
    aiContextExpanded: false,
    aiCommunityRoleNames: '',
    aiPostResult: '',
    aiOperationsStatus: '',
    aiFailedTasks: [],
    aiCommunityBusy: false,
    aiCommunitySummary: '',
    simulationLogs: [],
    simulationProgressText: '',
    simulationScrollTop: 0
  },

  onLoad() {
    this.checkAccess()
  },

  onPullDownRefresh() {
    this.loadAiPostConfig().finally(() => {
      if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh()
    })
  },

  async checkAccess() {
    this.setData({ loading: true })
    try {
      const ctx = await adminService.getContextCached()
      const isHq = ctx && ctx.v2 && ctx.v2.isHqAdmin === true
      this.setData({ isHq, loading: false })
      if (!isHq) {
        wx.showModal({
          title: '无权访问',
          content: '该页面仅限总部超级管理员访问',
          showCancel: false,
          success: () => wx.navigateBack()
        })
        return
      }
      this.loadAiPostConfig()
    } catch (err) {
      this.setData({ loading: false })
      wx.showToast({ title: '权限校验失败', icon: 'none' })
    }
  },

  async loadAiPostConfig() {
    if (!this.data.isHq || typeof adminService.aiAutoPost !== 'function') return
    this.setData({ aiPostLoading: true })
    try {
      const res = await adminService.aiAutoPost('getConfig')
      const config = res.config || {}
      const roles = Array.isArray(config.roles) ? config.roles.filter(role => role && role.enabled !== false && role.id && role.name) : []
      const names = roles.map(role => role.name).join('、')
      this.setData({
        aiPostEnabled: !!config.enabled,
        aiPostDailyLimit: Number.isInteger(config.dailyPostLimit) ? config.dailyPostLimit : 8,
        aiPostDailyTarget: Number.isInteger(config.dailyPostTarget) ? config.dailyPostTarget : 5,
        aiActiveStartHour: Number.isInteger(config.activeStartHour) ? config.activeStartHour : 9,
        aiActiveEndHour: Number.isInteger(config.activeEndHour) ? config.activeEndHour : 23,
        aiTopicBias: config.topicBias || '',
        aiMaterials: Array.isArray(config.materials) ? config.materials : [],
        aiTimeline: Array.isArray(config.timeline) ? config.timeline : [],
        aiCommunityRoleNames: names || '暂无可用角色'
      })
      this.loadAiOperationsStatus()
    } catch (error) {
      this.setData({ aiPostResult: 'AI 发帖配置暂不可用：' + (error.message || '加载失败') })
    } finally {
      this.setData({ aiPostLoading: false })
    }
  },

  onAiPostEnabledChange(e) { this.setData({ aiPostEnabled: !!e.detail.value }) },
  onAiPostDailyLimitInput(e) { this.setData({ aiPostDailyLimit: e.detail.value }) },
  onAiPostDailyTargetInput(e) { this.setData({ aiPostDailyTarget: e.detail.value }) },
  onAiActiveStartHourInput(e) { this.setData({ aiActiveStartHour: e.detail.value }) },
  onAiActiveEndHourInput(e) { this.setData({ aiActiveEndHour: e.detail.value }) },
  onAiTopicBiasInput(e) { this.setData({ aiTopicBias: e.detail.value }) },
  toggleAiContext() { this.setData({ aiContextExpanded: !this.data.aiContextExpanded }) },
  onAiMaterialInput(e) { this.setData({ [`aiMaterialForm.${e.currentTarget.dataset.key}`]: e.detail.value }) },
  onAiTimelineInput(e) { this.setData({ [`aiTimelineForm.${e.currentTarget.dataset.key}`]: e.detail.value }) },

  async loadAiOperationsStatus() {
    try {
      const status = await adminService.aiAutoPost('getOperationsStatus')
      const failed = Array.isArray(status.failed) ? status.failed : []
      this.setData({
        aiOperationsStatus: `待执行互动 ${status.pending || 0} 项；失败任务 ${failed.length} 项（最多显示 10 项）`,
        aiFailedTasks: failed.map(item => ({
          ...item,
          kindText: item.kind === 'reply' ? '作者回复' : '一级评论',
          failedAtText: aiTaskTime(item.failedAt || item.lastFinishedAt || item.updatedAt)
        }))
      })
    } catch (_) {
      this.setData({ aiOperationsStatus: '互动运行状态暂不可用' })
    }
  },

  async saveAiPostConfig() {
    if (!this.data.isHq || this.data.aiPostBusy) return
    const dailyPostLimit = Number(this.data.aiPostDailyLimit)
    const dailyPostTarget = Number(this.data.aiPostDailyTarget)
    const activeStartHour = Number(this.data.aiActiveStartHour)
    const activeEndHour = Number(this.data.aiActiveEndHour)
    if (!Number.isInteger(dailyPostLimit) || dailyPostLimit < 0 || dailyPostLimit > 100) {
      return wx.showToast({ title: '上限需在 0～100 之间', icon: 'none' })
    }
    this.setData({ aiPostBusy: true })
    try {
      await adminService.aiAutoPost('updateConfig', {
        enabled: !!this.data.aiPostEnabled,
        dailyPostLimit,
        dailyPostTarget,
        activeStartHour,
        activeEndHour,
        topicBias: this.data.aiTopicBias || ''
      })
      wx.showToast({ title: '设置已保存', icon: 'success' })
      this.setData({ aiPostResult: '设置已保存' })
    } catch (error) {
      this.setData({ aiPostResult: `保存失败：${error.message || '请重试'}` })
    } finally {
      this.setData({ aiPostBusy: false })
    }
  },

  async addAiContextEntry(e) {
    if (!this.data.isHq || this.data.aiPostBusy) return
    const kind = e.currentTarget.dataset.kind
    const action = kind === 'timeline' ? 'addTimeline' : 'addMaterial'
    const entry = kind === 'timeline' ? this.data.aiTimelineForm : this.data.aiMaterialForm
    this.setData({ aiPostBusy: true })
    try {
      const res = await adminService.aiAutoPost(action, { entry })
      this.setData({
        aiMaterials: res.config.materials || [],
        aiTimeline: res.config.timeline || [],
        aiPostResult: '校园资料已保存',
        ...(kind === 'timeline'
          ? { aiTimelineForm: { label: '', topic: '', startMonthDay: '', endMonthDay: '' } }
          : { aiMaterialForm: { title: '', summary: '', source: '', category: '', expiresAt: '' } })
      })
    } catch (error) {
      this.setData({ aiPostResult: `保存失败：${error.message || '请检查填写内容'}` })
    } finally {
      this.setData({ aiPostBusy: false })
    }
  },

  async removeAiContextEntry(e) {
    if (!this.data.isHq || this.data.aiPostBusy) return
    this.setData({ aiPostBusy: true })
    try {
      const res = await adminService.aiAutoPost('removeContextEntry', {
        kind: e.currentTarget.dataset.kind,
        id: e.currentTarget.dataset.id
      })
      this.setData({
        aiMaterials: res.config.materials || [],
        aiTimeline: res.config.timeline || [],
        aiPostResult: '已移除'
      })
    } catch (error) {
      this.setData({ aiPostResult: `移除失败：${error.message || '请重试'}` })
    } finally {
      this.setData({ aiPostBusy: false })
    }
  },

  async toggleAiContextEntry(e) {
    if (!this.data.isHq || this.data.aiPostBusy) return
    this.setData({ aiPostBusy: true })
    try {
      const res = await adminService.aiAutoPost('toggleContextEntry', {
        kind: e.currentTarget.dataset.kind,
        id: e.currentTarget.dataset.id
      })
      this.setData({
        aiMaterials: res.config.materials || [],
        aiTimeline: res.config.timeline || [],
        aiPostResult: '状态已更新'
      })
    } catch (error) {
      this.setData({ aiPostResult: `操作失败：${error.message || '请重试'}` })
    } finally {
      this.setData({ aiPostBusy: false })
    }
  },

  async importXiamenArtsPreset() {
    if (!this.data.isHq || this.data.aiPostBusy || this.data.aiCommunityBusy) return
    const modalRes = await new Promise(resolve => {
      wx.showModal({
        title: '载入预置',
        content: '将载入厦门工美 10 个特色角色画像、8 条校园真实素材与 6 个话题节点，确认载入？',
        confirmText: '确认载入',
        cancelText: '取消',
        success: res => resolve(res.confirm)
      })
    })
    if (!modalRes) return
    this.setData({ aiPostBusy: true })
    try {
      const res = await adminService.aiAutoPost('importPreset', { presetName: 'xiamen-arts' })
      if (!res.success) throw new Error(res.reason || '载入失败')
      wx.showToast({ title: '载入成功', icon: 'success' })
      await this.loadAiPostConfig()
    } catch (error) {
      this.setData({ aiPostResult: `载入失败：${error.message || '请重试'}` })
    } finally {
      this.setData({ aiPostBusy: false })
    }
  },

  async runAiCommunityCycle() {
    if (!this.data.isHq) return
    if (this.data.aiCommunityBusy) {
      return wx.showToast({ title: '演练正在进行中...', icon: 'none' })
    }

    if (!this.data.aiPostEnabled) {
      const enableAndRun = await new Promise(resolve => wx.showModal({
        title: '开启发帖提示',
        content: 'AI 社区运营真实测试需要开启总开关。是否立即自动开启并保存设置，然后继续真实测试？',
        confirmText: '开启测试',
        cancelText: '取消',
        confirmColor: '#e65100',
        success: res => resolve(!!res.confirm)
      }))
      if (!enableAndRun) return

      try {
        await adminService.aiAutoPost('updateConfig', {
          enabled: true,
          dailyPostLimit: Number(this.data.aiPostDailyLimit) || 8,
          dailyPostTarget: Number(this.data.aiPostDailyTarget) || 5,
          activeStartHour: Number(this.data.aiActiveStartHour) || 9,
          activeEndHour: Number(this.data.aiActiveEndHour) || 23,
          topicBias: this.data.aiTopicBias || ''
        })
        this.setData({ aiPostEnabled: true })
      } catch (saveErr) {
        return wx.showModal({
          title: '开启总开关失败',
          content: `无法保存：${saveErr.message || '未知错误'}`,
          showCancel: false
        })
      }
    } else {
      const confirmed = await new Promise(resolve => wx.showModal({
        title: '真实发布确认',
        content: '注意：本次测试不是沙盒模拟，将真实在校园广场发布公开可见的 AI 帖子、评论与回复，并真实消耗今日发帖额度。确认继续？',
        confirmText: '确认发布',
        cancelText: '取消',
        confirmColor: '#e65100',
        success: res => resolve(!!res.confirm)
      }))
      if (!confirmed) return
    }

    try {
      await this.runInterleavedSimulation()
    } catch (error) {
      wx.showModal({
        title: '测试未能完成',
        content: `启动失败：${aiPostErrorDetail(error) || error.message || '未知原因'}`,
        showCancel: false
      })
    }
  },

  async runInterleavedSimulation() {
    this.setData({
      aiCommunityBusy: true,
      simulationLogs: [],
      simulationProgressText: '准备启动...',
      aiCommunitySummary: '全员交织演练进行中……'
    })
    try {
      const configRes = await adminService.aiAutoPost('getConfig')
      const activeRoles = (configRes.config && configRes.config.roles || []).filter(r => r.enabled !== false)
      if (!activeRoles.length) {
        throw new Error('当前无可用的 AI 角色，请先载入预置或添加角色')
      }

      const steps = []
      const roleList = [...activeRoles]
      const pendingCommentIds = []
      let postCount = 0
      let commentCount = 0
      let replyCount = 0

      for (let i = 0; i < roleList.length; i++) {
        steps.push({ actionType: 'post', roleId: roleList[i].id, roleName: roleList[i].name })
        if (i >= 1) {
          const commenter = roleList[(i + 1) % roleList.length]
          steps.push({ actionType: 'comment', roleId: commenter.id, roleName: commenter.name })
          steps.push({ actionType: 'reply' })
        }
      }
      if (roleList.length >= 2) {
        steps.push({ actionType: 'comment', roleId: roleList[0].id, roleName: roleList[0].name })
        steps.push({ actionType: 'reply' })
      }

      const totalSteps = steps.length
      const currentLogs = []
      let lastPublishedPostId = ''

      for (let stepIndex = 0; stepIndex < steps.length; stepIndex++) {
        const item = steps[stepIndex]
        this.setData({
          simulationProgressText: `${stepIndex + 1}/${totalSteps}：${item.actionType === 'post' ? `${item.roleName} 发帖中` : item.actionType === 'comment' ? `${item.roleName} 选帖评论` : '原作者回复'}...`,
          aiCommunitySummary: `全员交织演练进行中 (${stepIndex + 1}/${totalSteps})...`
        })

        let callParams = { actionType: item.actionType }
        if (item.actionType === 'post') {
          callParams.roleId = item.roleId
        } else if (item.actionType === 'comment') {
          callParams.roleId = item.roleId
          if (lastPublishedPostId) callParams.targetPostId = lastPublishedPostId
        } else if (item.actionType === 'reply') {
          if (!pendingCommentIds.length) continue
          callParams.commentId = pendingCommentIds.shift()
        }

        try {
          const res = await adminService.aiAutoPost('runSimulationStep', callParams)
          if (res && res.success && res.status === 'published') {
            if (res.actionType === 'post' && res.postId) lastPublishedPostId = res.postId
            const logEntry = {
              id: `log_${Date.now()}_${stepIndex}`,
              type: res.actionType,
              roleName: res.roleName || item.roleName || 'AI角色',
              targetRoleName: res.targetRoleName || '',
              text: res.text || '',
              postId: res.postId || ''
            }
            if (res.actionType === 'post') postCount++
            else if (res.actionType === 'comment') {
              commentCount++
              if (res.commentId) pendingCommentIds.push(res.commentId)
            } else if (res.actionType === 'reply') replyCount++

            currentLogs.push(logEntry)
            this.setData({
              simulationLogs: [...currentLogs],
              simulationScrollTop: currentLogs.length * 80
            })
          } else {
            const reasonKey = (res && (res.reason || res.status)) || '未知原因'
            const reasonText = AI_CYCLE_REASONS[reasonKey] || reasonKey
            currentLogs.push({
              id: `log_${Date.now()}_${stepIndex}`,
              type: 'fail',
              roleName: item.roleName || 'AI角色',
              text: `[${item.actionType === 'post' ? '发帖' : item.actionType === 'comment' ? '评论' : '回复'}未发布] ${reasonText}`,
              postId: ''
            })
            this.setData({
              simulationLogs: [...currentLogs],
              simulationScrollTop: currentLogs.length * 80
            })
          }
        } catch (stepErr) {
          currentLogs.push({
            id: `log_${Date.now()}_${stepIndex}`,
            type: 'fail',
            roleName: item.roleName || 'AI角色',
            text: `[调用异常] ${aiPostErrorDetail(stepErr) || stepErr.message || '网络或服务异常'}`,
            postId: ''
          })
          this.setData({
            simulationLogs: [...currentLogs],
            simulationScrollTop: currentLogs.length * 80
          })
        }
        await new Promise(resolve => setTimeout(resolve, 300))
      }

      this.setData({
        aiCommunitySummary: `全员交织演练已完成！共发帖 ${postCount} 篇，评论 ${commentCount} 条，回复 ${replyCount} 条。`,
        simulationProgressText: `演练完成 (帖:${postCount} 评:${commentCount} 回:${replyCount})`
      })
      wx.showModal({
        title: '演练完成',
        content: `AI 角色已陆续完成发言与互评！\n共生成 ${postCount} 篇帖子、${commentCount} 条评论、${replyCount} 条回复。\n点击下方任意一条动态即可前往前台查看。`,
        showCancel: false
      })
    } catch (err) {
      this.setData({ aiCommunitySummary: `演练中断：${err.message || '未知错误'}` })
    } finally {
      this.setData({ aiCommunityBusy: false })
    }
  },

  viewAiCommentPost(e) {
    const postId = e.currentTarget.dataset.id
    if (!postId) return
    wx.navigateTo({
      url: `/pages/plate2/plate2?id=${encodeURIComponent(postId)}`
    })
  }
})
