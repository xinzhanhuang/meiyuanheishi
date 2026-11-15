// miniprogram/package-admin/pages/admin-governance/governance-moderation.js
// 内容整治、吹哨建议、申诉复议、置顶管理与垃圾样本库
const { formatTimeStr, errorText } = require('./governance-shared')

module.exports = ({ adminService }) => ({
  async loadPendingAppeals(schoolId) {
    if (!schoolId || !this.data.isHq ||
        typeof adminService.listAppeals !== 'function') return
    const version = (this._appealLoadVersion || 0) + 1
    this._appealLoadVersion = version
    const options = { status: 'pending' }
    const keyword = String(this.data.appealSearchKeyword || '').trim()
    if (keyword) options.keyword = keyword
    const appeals = await adminService.listAppeals(schoolId, options)
    if (version === this._appealLoadVersion && schoolId === this.data.currentSchoolId) {
      const currentUserId = String(this.data.currentUserId || '')
      const list = (appeals || [])
        .filter(item => item && item.status === 'pending')
        .map(item => Object.assign({}, item, {
          // 处罚人不能复核自己的处罚：大主持查看时标记为待总部复核
          selfReview: !this.data.isHq && Boolean(currentUserId) &&
            String(item.originalModeratorUserId || '') === currentUserId
        }))
      this.setData({ appeals: list })
    }
  },

  // 内容治理 → 被举报内容（只读，HQ 全平台 / 下钻本校）
  async loadReportedPosts(schoolId) {
    if (typeof adminService.listReports !== 'function') return []
    try {
      const reports = await adminService.listReports(schoolId || '')
      const list = Array.isArray(reports) ? reports : []
      this.setData({ reports: list, reportBadgeCount: list.length })
      if (typeof this.refreshAdminTabBadges === 'function') this.refreshAdminTabBadges()
      return list
    } catch (_) {
      this.setData({ reports: [], reportBadgeCount: 0 })
      return []
    }
  },

  async loadSpamSamplesAdmin() {
    if (typeof adminService.listSpamSamples !== 'function') return
    try {
      const schoolId = this.data.currentSchoolId || '*'
      const samples = await adminService.listSpamSamples(schoolId).catch(() => [])
      this.setData({ spamSamples: samples || [] })
      if (typeof this.refreshAdminTabBadges === 'function') this.refreshAdminTabBadges()
    } catch (_) {}
  },

  /**
   * 加载更多内容治理帖子
   */
  async loadMorePosts() {
    if (!this.data.postHasMore || this.data.loading) return
    const schoolId = this.data.currentSchoolId
    this.setData({ loading: true })
    try {
      const options = { skip: this.data.postSkip, limit: 20 }
      const keyword = String(this.data.contentSearchKeyword || '').trim()
      if (keyword) options.keyword = keyword
      const res = await adminService.listHostPosts(schoolId, options)
      this.setData({
        posts: this.data.posts.concat((res.posts || []).map(item => Object.assign({}, item, { timeText: formatTimeStr(item.time) }))),
        postHasMore: res.hasMore,
        postSkip: res.nextSkip || 0
      })
    } catch (err) {
      wx.showToast({ title: errorText(err), icon: 'none' })
    } finally {
      this.setData({ loading: false })
    }
  },

  // 内容治理：关键词搜索（防抖，服务端过滤）
  inputContentSearch(e) {
    const keyword = (e && e.detail && e.detail.value) || ''
    this.setData({ contentSearchKeyword: keyword })
    if (this._contentSearchTimer) clearTimeout(this._contentSearchTimer)
    this._contentSearchTimer = setTimeout(() => {
      this._contentSearchTimer = null
      this.reloadContentList()
    }, 300)
  },

  clearContentSearch() {
    this.setData({ contentSearchKeyword: '' })
    this.reloadContentList()
  },

  reloadContentList() {
    if (this.data.currentTab !== 0 || !this.data.currentSchoolId) return
    this.setData({ posts: [], postSkip: 0, postHasMore: false })
    this.loadCurrentTabData(true)
  },

  // 申诉列表：关键词搜索（防抖，服务端过滤）
  inputAppealSearch(e) {
    const keyword = (e && e.detail && e.detail.value) || ''
    this.setData({ appealSearchKeyword: keyword })
    if (this._appealSearchTimer) clearTimeout(this._appealSearchTimer)
    this._appealSearchTimer = setTimeout(() => {
      this._appealSearchTimer = null
      if (this.data.currentTab === 2) this.loadPendingAppeals(this.data.currentSchoolId)
    }, 300)
  },

  clearAppealSearch() {
    this.setData({ appealSearchKeyword: '' })
    if (this.data.currentTab === 2) this.loadPendingAppeals(this.data.currentSchoolId)
  },

  async loadPinHistory(schoolId) {
    schoolId = schoolId || this.data.currentSchoolId
    if (!schoolId) return
    try {
      this.setData({ loading: true })
      const res = await adminService.listHostPinHistory(schoolId)
      const data = (res && res.data) || res || {}
      const history = (data.history || []).map(item => Object.assign({}, item, {
        createdAtFormatted: formatTimeStr(item.createdAt),
        expiresAtFormatted: formatTimeStr(item.expiresAt)
      }))
      let currentPin = data.currentPin || null
      if (currentPin) {
        currentPin = Object.assign({}, currentPin, {
          startedAtFormatted: formatTimeStr(currentPin.startedAt),
          expiresAtFormatted: formatTimeStr(currentPin.expiresAt)
        })
      }
      const pinQuota = {
        role: data.actorRole || (this.data.isHq ? 'hq_admin' : (this.data.isBigHost ? 'big_host' : 'small_host')),
        limit: data.weeklyLimit !== undefined ? data.weeklyLimit : (this.data.isHq ? null : (this.data.isBigHost ? 2 : 1)),
        used: data.weeklyUsed || 0,
        remaining: data.weeklyRemaining !== undefined ? data.weeklyRemaining : (this.data.isHq ? null : (this.data.isBigHost ? 2 : 1))
      }
      this.setData({
        currentPin,
        pinHistory: history,
        pinQuota,
        pinReady: true
      })
    } catch (err) {
      console.error('loadPinHistory error', err)
      this.setData({ pinHistory: [], currentPin: null, pinQuota: {}, pinReady: true })
    } finally {
      this.setData({ loading: false })
    }
  },

  async loadMySuggestions(schoolId) {
    schoolId = schoolId || this.data.currentSchoolId
    try {
      this.setData({ loading: true })
      const res = await adminService.listMyHostSuggestions(schoolId).catch(err => {
        console.warn('listMyHostSuggestions fallback:', err && err.message)
        return { suggestions: [] }
      })
      const suggestions = (res && res.suggestions) || (Array.isArray(res) ? res : [])
      const mySuggestions = suggestions.map(item => Object.assign({}, item, {
        createdAtFormatted: formatTimeStr(item.createdAt || item.time)
      }))
      this.setData({ mySuggestions })
    } catch (err) {
      console.warn('loadMySuggestions error handled:', err && err.message)
      this.setData({ mySuggestions: [] })
    } finally {
      this.setData({ loading: false })
    }
  },

  async handleCancelPinNow(e) {
    const postId = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.postid) || (this.data.currentPin && this.data.currentPin.postId)
    const schoolId = this.data.currentSchoolId
    if (!postId || !schoolId) return
    const isBigOrHq = this.data.isBigHost || this.data.isHq
    const title = isBigOrHq ? '暂停/结束置顶' : '取消我的置顶'
    const content = isBigOrHq ? '确定暂停并立即结束当前生效的置顶内容吗？' : '确定取消您当前生效的置顶内容吗？'
    const ok = await this.confirmAction(title, content)
    if (!ok) return
    try {
      wx.showLoading({ title: '正在操作…' })
      await adminService.cancelHostPin(postId, schoolId)
      wx.showToast({ title: '已成功结束置顶', icon: 'success' })
      await this.loadPinHistory(schoolId)
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  /**
   * 恢复帖子 (大主持 / 超管)
   */
  handleRestorePost(e) {
    const postId = e.currentTarget.dataset.id
    const schoolId = this.data.currentSchoolId
    this.promptAction('确认恢复该帖子？', '请输入恢复说明', async (reason) => {
      await adminService.restoreHostPost(postId, schoolId, reason)
      wx.showToast({ title: '帖子已恢复', icon: 'success' })
      this.loadCurrentTabData()
    })
  },

  /**
   * 采纳建议并下架帖子（支持小主持高权建议与 AI 风险研判）
   */
  handleAdoptAiSuggestion(e) {
    const suggestionId = e.currentTarget.dataset.id
    if (!suggestionId) return
    const isHostSuggest = e.currentTarget.dataset.source === 'small_host_suggestion'
    const defaultReason = e.currentTarget.dataset.reason || ''
    const title = isHostSuggest ? '采纳小主持建议并下架' : '采纳 AI 建议并下架'
    this.promptAction(title, defaultReason ? `原因（默认：${defaultReason.slice(0, 20)}...）` : '请输入下架原因（展示给用户）', async (reason) => {
      const finalReason = reason || defaultReason || '内容违规下架'
      await adminService.resolveHostSuggestion(suggestionId, 'adopt', finalReason)
      wx.showToast({ title: '已采纳并下架', icon: 'success' })
      this.loadCurrentTabData()
    })
  },

  /**
   * 忽略/驳回建议（支持小主持高权建议与 AI 风险建议）
   */
  async handleIgnoreAiSuggestion(e) {
    const suggestionId = e.currentTarget.dataset.id
    if (!suggestionId) return
    const isHostSuggest = e.currentTarget.dataset.source === 'small_host_suggestion'
    const title = isHostSuggest ? '驳回小主持建议' : '忽略 AI 风险建议'
    const content = isHostSuggest ? '确认驳回该小主持的下架建议？帖子将继续保留展示。' : '确认核实该内容安全并忽略该 AI 建议？'
    const ok = await this.confirmAction(title, content)
    if (!ok) return
    try {
      await adminService.resolveHostSuggestion(suggestionId, 'ignore', isHostSuggest ? '大主持核实驳回建议' : '人工核实无违规')
      wx.showToast({ title: isHostSuggest ? '已驳回建议' : '已忽略放行', icon: 'success' })
      this.loadCurrentTabData()
    } catch (err) {
      wx.showToast({ title: errorText(err), icon: 'none' })
    }
  },

  /**
   * 普通举报：忽略（标记 dismissed，不再进入待办）
   */
  removeReportedPostFromList(postId) {
    const id = String(postId || '')
    if (!id) return
    const reports = (this.data.reports || []).filter(item => item && String(item.postId) !== id && String(item._id) !== id)
    this.setData({ reports, reportBadgeCount: reports.length })
    if (typeof this.refreshAdminTabBadges === 'function') this.refreshAdminTabBadges()
  },

  handleIgnoreReportedPost(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const id = ds.id
    const schoolid = ds.schoolid || this.data.currentSchoolId
    const reason = ds.reason
    if (!id || !schoolid) {
      if (typeof wx.showToast === 'function') wx.showToast({ title: '帖子信息不完整', icon: 'none' })
      return
    }
    this.promptAction('忽略普通举报', reason ? `举报理由：${String(reason).slice(0, 30)}` : '请选择忽略原因', async (tags) => {
      await adminService.resolveReport({
        postId: id,
        schoolId: schoolid,
        status: 'dismissed',
        reason: tags
      })
      this.removeReportedPostFromList(id)
      if (typeof wx.showToast === 'function') wx.showToast({ title: '已忽略该举报', icon: 'success' })
      // 不立即重拉当前举报列表：云端读可能短暂滞后，重拉会把刚移除的卡片又贴回来
      this._clearAllTabCache()
    })
  },

  /**
   * 普通举报：直接下架处理（原因标签）
   */
  handleHideReportedPost(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const id = ds.id
    const schoolid = ds.schoolid || this.data.currentSchoolId
    const reason = ds.reason
    if (!id || !schoolid) {
      if (typeof wx.showToast === 'function') wx.showToast({ title: '帖子信息不完整', icon: 'none' })
      return
    }
    this.promptAction('下架该帖子', reason ? `举报理由：${String(reason).slice(0, 30)}` : '请选择下架原因', async (tags) => {
      // 走 resolveReport，确保同时写入 reportStatus=resolved，举报闭环
      await adminService.resolveReport({ postId: id, schoolId: schoolid, status: 'removed', reason: tags })
      this.removeReportedPostFromList(id)
      if (typeof wx.showToast === 'function') wx.showToast({ title: '已下架', icon: 'success' })
      // 只清缓存，等用户切换 Tab 时再拉取；避免读滞后把卡片重新显示
      this._clearAllTabCache()
    })
  },

  /**
   * 审批申诉
   */
  handleDecideAppeal(e) {
    const appealId = e.currentTarget.dataset.id
    const decision = e.currentTarget.dataset.decision
    const isAccount = e.currentTarget.dataset.type === 'account'
    const isApprove = decision === 'approved'
    this.promptAction(
      isApprove ? (isAccount ? '批准申诉 (解除账号限制)' : '批准申诉 (恢复内容)') : (isAccount ? '驳回申诉 (维持账号处罚)' : '驳回申诉'),
      isApprove ? '请输入批准说明' : '请输入驳回理由',
      async (reason) => {
        await adminService.processAppeal(appealId, decision, reason)
        wx.showToast({ title: isApprove ? '申诉已批准' : '申诉已驳回', icon: 'success' })
        this.loadCurrentTabData()
      }
    )
  },

  /**
   * 沉淀为垃圾样本（唤起半屏抽屉弹窗并自动填充原帖文本）
   */
  handleMakeSpamSample(e) {
    const { id, content } = (e && e.currentTarget && e.currentTarget.dataset) || {}
    this.setData({
      showSampleModal: true,
      sampleForm: {
        fromPost: true,
        postId: id || '',
        content: content || '',
        category: 'spam',
        reason: '',
        scope: '*'
      }
    })
  },

  /**
   * 手动录入新垃圾样本（唤起半屏抽屉弹窗）
   */
  handleManualCreateSample() {
    this.setData({
      showSampleModal: true,
      sampleForm: {
        fromPost: false,
        postId: '',
        content: '',
        category: 'spam',
        reason: '',
        scope: '*'
      }
    })
  },

  closeSampleModal() {
    this.setData({ showSampleModal: false })
  },

  selectSampleCategory(e) {
    const category = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || 'spam'
    this.setData({ 'sampleForm.category': category })
  },

  selectSampleScope(e) {
    const scope = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.scope) || '*'
    this.setData({ 'sampleForm.scope': scope })
  },

  inputSampleContent(e) {
    const content = (e && e.detail && e.detail.value) || ''
    this.setData({ 'sampleForm.content': content })
  },

  inputSampleReason(e) {
    const reason = (e && e.detail && e.detail.value) || ''
    this.setData({ 'sampleForm.reason': reason })
  },

  async submitSampleModal() {
    const form = this.data.sampleForm
    const rawContent = (form.content || '').trim()
    if (!rawContent) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '样本内容不能为空', icon: 'none' })
      }
      return
    }
    const scopeVal = form.scope === '*' ? '*' : (this.data.currentSchoolId || '*')
    const reasonVal = (form.reason || '').trim() || (form.fromPost ? '人工沉淀违规内容样本' : '管理员手动录入样本')
    const categoryVal = form.category || 'spam'

    try {
      await this.runAsyncAction({ busyKey: 'loading', successTitle: '样本已成功录入' }, async () => {
        await adminService.createSpamSample(rawContent, categoryVal, reasonVal, scopeVal, form.postId || null)
        this.setData({ showSampleModal: false })
        this._clearAllTabCache()
        await this.loadCurrentTabData(true)
      })
    } catch (_) {}
  },

  /**
   * 启用/停用垃圾样本
   */
  handleToggleSampleStatus(e) {
    const { id, status } = (e && e.currentTarget && e.currentTarget.dataset) || {}
    if (!id) return
    const targetStatus = status === 'active' ? 'disabled' : 'active'
    const actText = targetStatus === 'active' ? '启用' : '停用'
    this.promptAction(`确认${actText}该样本？`, `请输入${actText}理由`, async (reason) => {
      await adminService.toggleSpamSampleStatus(id, targetStatus, reason)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: `已${actText}样本`, icon: 'success' })
      }
      this.loadCurrentTabData()
    })
  }
})
