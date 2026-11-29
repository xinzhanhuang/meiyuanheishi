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

function createEmptyRoleForm(defaultScope = 'global') {
  return {
    id: '',
    name: '',
    scope: defaultScope,
    gender: '',
    grade: '',
    major: '',
    bio: '',
    personality: '',
    values: '',
    voice: '',
    speechHabits: '',
    thinkingStyle: '',
    emotionStyle: '',
    interests: '',
    postWeight: 1,
    commentWeight: 1,
    enabled: true,
    examplesText: ''
  }
}

function withSchoolParam(ctx, payload = {}) {
  const schoolId = ctx && ctx.data && typeof ctx.data.selectedSchoolId === 'string'
    ? ctx.data.selectedSchoolId.trim()
    : ''
  if (schoolId) {
    return { schoolId, ...payload }
  }
  return { ...payload }
}

const FIXED_AI_SCHEDULE = Object.freeze({
  dailyPostTarget: 16,
  dailyPostLimit: 20,
  activeStartHour: 9,
  activeEndHour: 23
})

function applyConfigToState(ctx, config = {}, extra = {}) {
  const allRoles = Array.isArray(config.roles)
    ? config.roles.filter(role => role && role.id && role.name)
    : []
  const activeRoles = allRoles.filter(role => role.enabled !== false)
  const names = activeRoles.map(role => role.name).join('、')
  ctx.setData({
    ...extra,
    aiPostEnabled: !!config.enabled,
    aiTopicBias: config.topicBias || '',
    aiMaterials: Array.isArray(config.materials) ? config.materials : [],
    aiTimeline: Array.isArray(config.timeline) ? config.timeline : [],
    aiRoles: allRoles,
    activeRoleCount: activeRoles.length,
    aiCommunityRoleNames: names || '暂无可用角色'
  })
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
    selectedSchoolId: '',
    selectedSchoolName: '',
    schoolList: [],
    aiPostLoading: false,
    aiPostBusy: false,
    aiPostEnabled: false,
    aiTopicBias: '',
    aiMaterials: [],
    aiTimeline: [],
    aiRoles: [],
    activeRoleCount: 0,
    roleListExpanded: false,
    showRoleForm: false,
    isEditingRole: false,
    roleForm: createEmptyRoleForm('global'),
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

  onLoad(options = {}) {
    if (options && typeof options.schoolId === 'string' && options.schoolId.trim()) {
      this.setData({ selectedSchoolId: options.schoolId.trim() })
    }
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

  onSelectSchool(e) {
    if (this.data.aiPostBusy || this.data.aiCommunityBusy) return
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const nextId = String(dataset.schoolId || '').trim()
    if (!nextId || nextId === this.data.selectedSchoolId) return
    this.setData({
      selectedSchoolId: nextId,
      selectedSchoolName: dataset.schoolName || nextId,
      simulationLogs: [],
      simulationProgressText: ''
    })
    this.loadAiPostConfig()
  },

  _applyConfigToState(config = {}, extra = {}) {
    applyConfigToState(this, config, extra)
  },

  async loadAiPostConfig() {
    if (!this.data.isHq || typeof adminService.aiAutoPost !== 'function') return
    this.setData({ aiPostLoading: true })
    const appInst = typeof getApp === 'function' ? getApp() : null
    const schoolId = (this.data && this.data.selectedSchoolId)
      || (appInst && typeof appInst.getCurrentSchoolId === 'function' ? appInst.getCurrentSchoolId() : '')
      || ''
    if (schoolId && !this.data.selectedSchoolId) {
      this.setData({ selectedSchoolId: schoolId })
    }
    try {
      const reqData = withSchoolParam(this)
      const res = await adminService.aiAutoPost(
        'getConfig',
        Object.keys(reqData).length ? reqData : undefined
      )
      const config = res.config || {}
      const resolvedSchoolId = res.schoolId || schoolId
      const schoolList = Array.isArray(res.schools) ? res.schools : (this.data.schoolList || [])
      const matchedSchool = schoolList.find(s => s && s.schoolId === resolvedSchoolId)
      const resolvedSchoolName = res.schoolName || (matchedSchool && matchedSchool.name) || this.data.selectedSchoolName || resolvedSchoolId
      applyConfigToState(this, config, {
        selectedSchoolId: resolvedSchoolId,
        selectedSchoolName: resolvedSchoolName,
        schoolList
      })
      this.loadAiOperationsStatus()
    } catch (error) {
      this.setData({ aiPostResult: 'AI 发帖配置暂不可用：' + (error.message || '加载失败') })
    } finally {
      this.setData({ aiPostLoading: false })
    }
  },

  onAiPostEnabledChange(e) { this.setData({ aiPostEnabled: !!e.detail.value }) },
  onAiTopicBiasInput(e) { this.setData({ aiTopicBias: e.detail.value }) },
  toggleAiContext() { this.setData({ aiContextExpanded: !this.data.aiContextExpanded }) },
  toggleRoleList() { this.setData({ roleListExpanded: !this.data.roleListExpanded }) },
  onAiMaterialInput(e) { this.setData({ [`aiMaterialForm.${e.currentTarget.dataset.key}`]: e.detail.value }) },
  onAiTimelineInput(e) { this.setData({ [`aiTimelineForm.${e.currentTarget.dataset.key}`]: e.detail.value }) },

  // AI 用户表单交互（像广告系统一样支持 global 全平台通用 / school 当前学校专属）
  openNewRoleForm() {
    this.setData({
      showRoleForm: true,
      isEditingRole: false,
      roleForm: createEmptyRoleForm('global')
    })
  },

  openEditRoleForm(e) {
    const roleId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
    const target = (this.data.aiRoles || []).find(r => r.id === roleId)
    if (!target) return
    this.setData({
      showRoleForm: true,
      isEditingRole: true,
      roleForm: {
        id: target.id,
        name: target.name || '',
        scope: target.scope === 'school' ? 'school' : 'global',
        gender: target.gender || '',
        grade: target.grade || '',
        major: target.major || '',
        bio: target.bio || '',
        personality: target.personality || '',
        values: target.values || '',
        voice: target.voice || '',
        speechHabits: target.speechHabits || '',
        thinkingStyle: target.thinkingStyle || '',
        emotionStyle: target.emotionStyle || '',
        interests: target.interests || '',
        postWeight: Number(target.postWeight) || 1,
        commentWeight: Number(target.commentWeight) || 1,
        enabled: target.enabled !== false,
        examplesText: Array.isArray(target.examples) ? target.examples.join('\n') : ''
      }
    })
  },

  closeRoleForm() {
    this.setData({ showRoleForm: false, isEditingRole: false })
  },

  onRoleScopeSelect(e) {
    const scope = e.currentTarget.dataset.scope === 'school' ? 'school' : 'global'
    this.setData({ 'roleForm.scope': scope })
  },

  onRoleFormInput(e) {
    const key = e.currentTarget.dataset.key
    if (!key) return
    this.setData({ [`roleForm.${key}`]: e.detail.value })
  },

  async submitRoleForm() {
    if (!this.data.isHq || this.data.aiPostBusy) return
    const form = this.data.roleForm || {}
    const id = String(form.id || '').trim().toLowerCase()
    const name = String(form.name || '').trim()
    if (!/^[a-z][a-z0-9_]{1,23}$/.test(id)) {
      return wx.showToast({ title: 'ID需为2~24位小写英文/数字', icon: 'none' })
    }
    if (!name) {
      return wx.showToast({ title: '请填写角色昵称', icon: 'none' })
    }
    const schoolId = this.data.selectedSchoolId || 'tjarts'
    const scope = form.scope === 'school' ? 'school' : 'global'
    this.setData({ aiPostBusy: true })
    try {
      const res = await adminService.aiAutoPost('saveRole', {
        schoolId,
        scope,
        role: {
          ...form,
          id,
          name,
          postWeight: Number(form.postWeight) || 1,
          commentWeight: Number(form.commentWeight) || 1,
          examples: String(form.examplesText || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 3)
        }
      })
      if (!res || !res.success) throw new Error((res && res.reason) || '保存失败')
      applyConfigToState(this, res.config, {
        showRoleForm: false,
        isEditingRole: false,
        roleListExpanded: true,
        aiPostResult: `AI 用户「${name}」已保存（${scope === 'global' ? '全平台通用' : '本校专属'}）`
      })
      wx.showToast({ title: '保存成功', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message || '保存失败', icon: 'none' })
    } finally {
      this.setData({ aiPostBusy: false })
    }
  },

  async handleToggleRole(e) {
    if (!this.data.isHq || this.data.aiPostBusy) return
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const roleId = ds.id
    if (!roleId) return
    const nextEnabled = !ds.enabled
    const scope = ds.scope === 'global' ? 'global' : 'school'
    const schoolId = this.data.selectedSchoolId || 'tjarts'
    this.setData({ aiPostBusy: true })
    try {
      const res = await adminService.aiAutoPost('toggleRole', {
        schoolId,
        roleId,
        scope,
        enabled: nextEnabled
      })
      if (!res || !res.success) throw new Error((res && res.reason) || '更新失败')
      applyConfigToState(this, res.config, { aiPostResult: '角色状态已更新' })
      wx.showToast({ title: nextEnabled ? '已启用' : '已停用', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message || '操作失败', icon: 'none' })
    } finally {
      this.setData({ aiPostBusy: false })
    }
  },

  async handleDeleteRole(e) {
    if (!this.data.isHq || this.data.aiPostBusy) return
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const roleId = ds.id
    const scope = ds.scope === 'global' ? 'global' : 'school'
    if (!roleId) return
    const confirmed = await new Promise(resolve => wx.showModal({
      title: '删除 AI 用户',
      content: scope === 'global'
        ? '该角色为「全平台通用」角色，删除后将从全局通用池移除。确认删除？'
        : '确认从当前学校移除该专属 AI 用户？',
      confirmText: '删除',
      confirmColor: '#dc2626',
      success: r => resolve(!!r.confirm)
    }))
    if (!confirmed) return
    const schoolId = this.data.selectedSchoolId || 'tjarts'
    this.setData({ aiPostBusy: true })
    try {
      const res = await adminService.aiAutoPost('deleteRole', { schoolId, roleId, scope })
      if (!res || !res.success) throw new Error((res && res.reason) || '删除失败')
      applyConfigToState(this, res.config, { aiPostResult: '角色已删除' })
      wx.showToast({ title: '已删除', icon: 'success' })
    } catch (error) {
      wx.showToast({ title: error.message || '删除失败', icon: 'none' })
    } finally {
      this.setData({ aiPostBusy: false })
    }
  },

  async loadAiOperationsStatus() {
    try {
      const reqData = withSchoolParam(this)
      const status = await adminService.aiAutoPost(
        'getOperationsStatus',
        Object.keys(reqData).length ? reqData : undefined
      )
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
    const schoolId = (this.data && this.data.selectedSchoolId) || ''
    this.setData({ aiPostBusy: true })
    try {
      await adminService.aiAutoPost('updateConfig', withSchoolParam(this, {
        enabled: !!this.data.aiPostEnabled,
        dailyPostLimit: FIXED_AI_SCHEDULE.dailyPostLimit,
        dailyPostTarget: FIXED_AI_SCHEDULE.dailyPostTarget,
        activeStartHour: FIXED_AI_SCHEDULE.activeStartHour,
        activeEndHour: FIXED_AI_SCHEDULE.activeEndHour,
        topicBias: this.data.aiTopicBias || ''
      }))
      const nextSchools = (this.data && Array.isArray(this.data.schoolList) ? this.data.schoolList : []).map(s =>
        s.schoolId === schoolId ? { ...s, aiEnabled: !!this.data.aiPostEnabled } : s
      )
      wx.showToast({ title: '设置已保存', icon: 'success' })
      this.setData({
        aiPostResult: '设置已保存',
        ...(Array.isArray(this.data && this.data.schoolList) ? { schoolList: nextSchools } : {})
      })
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
    const schoolId = (this.data && this.data.selectedSchoolId) || 'tjarts'
    this.setData({ aiPostBusy: true })
    try {
      const res = await adminService.aiAutoPost(action, { schoolId, entry })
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
    const schoolId = (this.data && this.data.selectedSchoolId) || 'tjarts'
    this.setData({ aiPostBusy: true })
    try {
      const res = await adminService.aiAutoPost('removeContextEntry', {
        schoolId,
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
    const schoolId = (this.data && this.data.selectedSchoolId) || 'tjarts'
    this.setData({ aiPostBusy: true })
    try {
      const res = await adminService.aiAutoPost('toggleContextEntry', {
        schoolId,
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

  async runAiCommunityCycle() {
    if (!this.data.isHq) return
    if (this.data.aiCommunityBusy) {
      return wx.showToast({ title: '演练正在进行中...', icon: 'none' })
    }
    const schoolId = (this.data && this.data.selectedSchoolId) || 'tjarts'

    if (!this.data.aiPostEnabled) {
      const enableAndRun = await new Promise(resolve => wx.showModal({
        title: '开启发帖提示',
        content: 'AI 社区运营真实测试需要开启当前学校总开关。是否立即自动开启并保存设置，然后继续真实测试？',
        confirmText: '开启测试',
        cancelText: '取消',
        confirmColor: '#e65100',
        success: res => resolve(!!res.confirm)
      }))
      if (!enableAndRun) return

      try {
        await adminService.aiAutoPost('updateConfig', {
          schoolId,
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
        content: '注意：本次测试不是沙盒模拟，将真实在当前选中校园广场发布公开可见的 AI 帖子、评论与回复，并真实消耗今日发帖额度。确认继续？',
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
    const schoolId = (this.data && this.data.selectedSchoolId) || 'tjarts'
    this.setData({
      aiCommunityBusy: true,
      simulationLogs: [],
      simulationProgressText: '准备启动...',
      aiCommunitySummary: '全员交织演练进行中……'
    })
    try {
      const configRes = await adminService.aiAutoPost('getConfig', { schoolId })
      const activeRoles = (configRes.config && configRes.config.roles || []).filter(r => r.enabled !== false)
      if (!activeRoles.length) {
        throw new Error('当前无可用的 AI 角色，请先在数据库配置或添加角色')
      }

      const steps = []
      const roleList = [...activeRoles]
      const pendingCommentIds = []
      let postCount = 0
      let commentCount = 0
      let replyCount = 0

      if (roleList.length <= 2) {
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
      } else {
        const countWeights = [1, 2, 2, 3, 3, 4]
        // 当在岗角色扩充到 20~30 人时，每轮演练随机抽取最多 10 名作者发帖（防步数过多耗时太久），评论者仍从全员池按 commentWeight 加权抽取
        const shuffledAuthors = [...roleList]
        for (let k = shuffledAuthors.length - 1; k > 0; k--) {
          const j = Math.floor(Math.random() * (k + 1))
          const tmp = shuffledAuthors[k]
          shuffledAuthors[k] = shuffledAuthors[j]
          shuffledAuthors[j] = tmp
        }
        const selectedAuthors = shuffledAuthors.slice(0, Math.min(shuffledAuthors.length, 10))
        for (let i = 0; i < selectedAuthors.length; i++) {
          const author = selectedAuthors[i]
          steps.push({ actionType: 'post', roleId: author.id, roleName: author.name })
          const rawOthers = roleList.filter(r => r.id !== author.id)
          const plannedComments = Math.min(
            rawOthers.length,
            countWeights[Math.floor(Math.random() * countWeights.length)]
          )
          // 按 commentWeight 加权无放回抽取评论者，让高评论权重常驻角色（如活地图/吃瓜史官/嘴替）自然更常出现在评论区
          const remainingPool = [...rawOthers]
          const selectedCommenters = []
          while (selectedCommenters.length < plannedComments && remainingPool.length > 0) {
            const totalW = remainingPool.reduce((sum, r) => sum + (Number(r.commentWeight) > 0 ? Number(r.commentWeight) : 1), 0)
            let pick = Math.random() * totalW
            let pickedIdx = 0
            for (let idx = 0; idx < remainingPool.length; idx++) {
              pick -= (Number(remainingPool[idx].commentWeight) > 0 ? Number(remainingPool[idx].commentWeight) : 1)
              if (pick <= 0) { pickedIdx = idx; break }
            }
            selectedCommenters.push(remainingPool.splice(pickedIdx, 1)[0])
          }
          for (let cIdx = 0; cIdx < selectedCommenters.length; cIdx++) {
            const commenter = selectedCommenters[cIdx]
            // 选择性回复：约 65% 的评论触发二级回复，35% 自然留白不回
            const willReply = Math.random() < 0.65
            steps.push({ actionType: 'comment', roleId: commenter.id, roleName: commenter.name, expectReply: willReply })
            if (willReply) {
              // 60% 概率楼主本人回复，40% 概率其他 AI 网友楼中楼接话/互怼
              const isAuthorReply = Math.random() < 0.60
              let replyRole = author
              if (!isAuthorReply) {
                const peerPool = rawOthers.filter(r => r.id !== commenter.id)
                if (peerPool.length > 0) {
                  replyRole = peerPool[Math.floor(Math.random() * peerPool.length)]
                }
              }
              // 约 30% 概率触发楼中楼第 2 回合来回拉扯（1 楼评论者针对刚才的回复再追回一句）
              const willSecondRound = Math.random() < 0.30
              steps.push({
                actionType: 'reply',
                replyRoleId: replyRole.id,
                roleName: replyRole.name,
                isPeerReply: replyRole.id !== author.id,
                expectSecondRound: willSecondRound
              })
              if (willSecondRound) {
                steps.push({
                  actionType: 'reply',
                  replyRoleId: commenter.id,
                  roleName: commenter.name,
                  isPeerReply: commenter.id !== author.id,
                  isSecondRound: true
                })
              }
            }
          }
        }
      }

      const totalSteps = steps.length
      const currentLogs = []
      let lastPublishedPostId = ''
      let lastRound1Target = null

      for (let stepIndex = 0; stepIndex < steps.length; stepIndex++) {
        const item = steps[stepIndex]
        const progressLabel = item.actionType === 'post'
          ? `${item.roleName} 发帖中`
          : item.actionType === 'comment'
            ? (item.allowSelfFollowUp ? `${item.roleName} 1楼自评补充` : `${item.roleName} 选帖评论`)
            : (item.isSecondRound ? `${item.roleName} 楼中楼追回` : (item.isPeerReply ? `${item.roleName} 楼中楼接话` : `${item.roleName || '原作者'}回复`))
        this.setData({
          simulationProgressText: `${stepIndex + 1}/${totalSteps}：${progressLabel}...`,
          aiCommunitySummary: `全员交织演练进行中 (${stepIndex + 1}/${totalSteps})...`
        })

        let callParams = { schoolId, actionType: item.actionType }
        if (item.actionType === 'post') {
          callParams.roleId = item.roleId
        } else if (item.actionType === 'comment') {
          callParams.roleId = item.roleId
          if (lastPublishedPostId) callParams.targetPostId = lastPublishedPostId
          if (item.allowSelfFollowUp) callParams.allowSelfFollowUp = true
        } else if (item.actionType === 'reply') {
          if (item.isSecondRound) {
            if (!lastRound1Target || !lastRound1Target.commentId || !lastRound1Target.replyId) continue
            callParams.commentId = lastRound1Target.commentId
            callParams.parentReplyId = lastRound1Target.replyId
            if (item.replyRoleId) callParams.replyRoleId = item.replyRoleId
            lastRound1Target = null
          } else {
            if (!pendingCommentIds.length) continue
            callParams.commentId = pendingCommentIds.shift()
            if (item.replyRoleId) callParams.replyRoleId = item.replyRoleId
          }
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
              boardName: res.boardName || '',
              text: res.text || '',
              postId: res.postId || ''
            }
            if (res.actionType === 'post') postCount++
            else if (res.actionType === 'comment') {
              commentCount++
              if (res.commentId && item.expectReply !== false) pendingCommentIds.push(res.commentId)
            } else if (res.actionType === 'reply') {
              replyCount++
              if (item.expectSecondRound && res.replyId && callParams.commentId) {
                lastRound1Target = { commentId: callParams.commentId, replyId: res.replyId }
              } else {
                lastRound1Target = null
              }
            }

            currentLogs.push(logEntry)
            this.setData({
              simulationLogs: [...currentLogs],
              simulationScrollTop: currentLogs.length * 80
            })
          } else {
            const reasonKey = (res && (res.reason || res.status)) || '未知原因'
            const reasonText = AI_CYCLE_REASONS[reasonKey] || reasonKey
            const detailSuffix = res && res.modelError ? ` (${res.modelError})` : ''
            currentLogs.push({
              id: `log_${Date.now()}_${stepIndex}`,
              type: 'fail',
              roleName: item.roleName || 'AI角色',
              text: `[${item.actionType === 'post' ? '发帖' : item.actionType === 'comment' ? '评论' : '回复'}未发布] ${reasonText}${detailSuffix}`,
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
        await new Promise(resolve => setTimeout(resolve, 600))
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

  copySimulationLogs() {
    const logs = (this.data && Array.isArray(this.data.simulationLogs)) ? this.data.simulationLogs : []
    if (!logs.length) {
      wx.showToast({ title: '暂无可复制的演练记录', icon: 'none' })
      return
    }
    const schoolLabel = (this.data && (this.data.selectedSchoolName || this.data.selectedSchoolId)) || '当前学校'
    const posts = logs.filter(item => item && item.type === 'post')
    const comments = logs.filter(item => item && item.type === 'comment')
    const replies = logs.filter(item => item && item.type === 'reply')
    const fails = logs.filter(item => item && item.type === 'fail')

    const lines = [
      `【AI 演练内容汇总｜${schoolLabel}｜帖:${posts.length} 评:${comments.length} 回:${replies.length} 提示:${fails.length}】`,
      ''
    ]
    let postSeq = 0
    for (const item of logs) {
      if (!item || item.type === 'fail') continue
      if (item.type === 'post') {
        postSeq += 1
        const boardTag = item.boardName ? `｜${item.boardName}` : ''
        if (postSeq > 1) lines.push('')
        lines.push(`${postSeq}. [发帖${boardTag}] ${item.roleName}：${item.text}`)
      } else if (item.type === 'comment') {
        const target = item.targetRoleName ? `（评 ${item.targetRoleName}）` : ''
        lines.push(`   - [评论] ${item.roleName}${target}：${item.text}`)
      } else if (item.type === 'reply') {
        lines.push(`     ↳ [回复] ${item.roleName}：${item.text}`)
      }
    }
    if (fails.length) {
      lines.push('')
      lines.push('【未发布/异常提示】')
      for (const f of fails) {
        lines.push(`- ${f.roleName}：${f.text}`)
      }
    }
    const reportText = lines.join('\n').trim()
    this.setData({ copyExportText: reportText })
    wx.setClipboardData({
      data: reportText,
      success: () => {
        this.setData({ copyLogsBtnText: `✓ 已复制（${reportText.length} 字）`, showCopyFallbackBox: false })
        wx.showToast({ title: '已复制演练内容', icon: 'success' })
        setTimeout(() => {
          this.setData({ copyLogsBtnText: '' })
        }, 2000)
      },
      fail: (err) => {
        const msg = (err && err.errMsg) || '剪贴板写入被拒绝'
        this.setData({ showCopyFallbackBox: true, copyLogsBtnText: '已展开纯文本（请长按全选复制）' })
        wx.showToast({ title: '已展开文本框，长按可全选复制', icon: 'none', duration: 2500 })
        console.warn('[copySimulationLogs clipboard fail]', msg)
      }
    })
  },

  closeCopyFallbackBox() {
    this.setData({ showCopyFallbackBox: false, copyLogsBtnText: '' })
  },

  viewAiCommentPost(e) {
    const postId = e.currentTarget.dataset.id
    if (!postId) return
    const schoolId = (this.data && this.data.selectedSchoolId) || 'tjarts'
    wx.navigateTo({
      url: `/pages/plate2/plate2?id=${encodeURIComponent(postId)}&schoolId=${encodeURIComponent(schoolId)}`
    })
  }
})
