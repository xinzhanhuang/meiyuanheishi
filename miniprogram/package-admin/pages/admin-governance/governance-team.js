// miniprogram/package-admin/pages/admin-governance/governance-team.js
// 校级主持团队管理、申请审批、学籍认证、校园公告与主持人月度考核
const { formatTimeStr, errorText } = require('./governance-shared')

module.exports = ({ adminService }) => ({
  /**
   * 折叠/展开任命主持人表单
   */
  toggleAppointHostModal() {
    if (!this.data.isHq) return
    this.setData({
      showAppointForm: !this.data.showAppointForm,
      hostUserId: '',
      hostRole: 'small_host',
      hostRoleIndex: 0
    })
  },

  inputHostUserId(e) {
    this.setData({ hostUserId: e.detail.value.trim() })
  },

  onHostRoleChange(e) {
    const idx = Number(e.detail.value)
    const role = this.data.isHq ? (idx === 1 ? 'big_host' : 'small_host') : 'small_host'
    this.setData({ hostRoleIndex: idx, hostRole: role })
  },

  /**
   * 任命主持人 (同时支持页面直接提交与 appointHost 别名)
   */
  appointHost() {
    return this.submitAppointHost()
  },

  submitAppointHost() {
    if (!this.data.isHq) return Promise.resolve()
    const userId = this.data.hostUserId
    const schoolId = this.data.currentSchoolId
    const role = this.data.hostRole
    if (!userId) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '请输入用户永久 ID', icon: 'none' })
      }
      return Promise.resolve()
    }

    return this.promptAction('确认任命主持人', '请输入任命理由（必填）', async (reason) => {
      const result = await adminService.appointHost(userId, schoolId, role, reason)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: result.notificationPending ? '任命成功，通知待重试' : '任命成功', icon: 'none' })
      }
      this._clearAllTabCache()
      this.setData({ showAppointForm: false, hostUserId: '' })
      return this.loadCurrentTabData(true)
    })
  },

  /**
   * 撤销主持人 (同时兼容 handleRevokeHost 与 revokeHost 别名)
   */
  revokeHost(e) {
    return this.handleRevokeHost(e)
  },

  handleRevokeHost(e) {
    if (!this.data.isHq) return Promise.resolve()
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const userid = ds.userid
    const schoolid = ds.schoolid || this.data.currentSchoolId
    if (!userid || !schoolid) return Promise.resolve()
    return this.promptAction('确认撤职主持人', '请输入撤职理由（必填）', async (reason) => {
      const result = await adminService.revokeHost(userid, schoolid, reason)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: result.notificationPending ? '撤职成功，通知待重试' : '撤职成功', icon: 'none' })
      }
      this._clearAllTabCache()
      return this.loadCurrentTabData(true)
    })
  },

  /**
   * 加载本校待审核小主持申请
   */
  switchTeamDrillTab(e) {
    const tab = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab) || 'team'
    if (!['team', 'review', 'announcements'].includes(tab)) return
    this.setData({ teamDrillTab: tab, teamSearchKeyword: '' })
    this._clearAllTabCache()
    return this.loadTeamDrillTab()
  },

  async loadTeamDrillTab() {
    const schoolId = this.data.currentSchoolId
    if (!schoolId) return
    const tab = this.data.isHq ? (this.data.teamDrillTab || 'team') : 'announcements'
    const tasks = [this.loadPersonalMonthlyProgress()]

    // 进入团队页即预取公告数量，保证三个子段的角标不用点开才出现
    if ((this.data.isBigHost || this.data.isHq) && this._announcementBadgeSchool !== schoolId) {
      this._announcementBadgeSchool = schoolId
      this.loadSchoolAnnouncementsAdmin(true).catch(() => {})
    }

    if (this.data.isHq && tab === 'team') {
      tasks.push((async () => {
        let grants = []
        if (typeof adminService.listHostGrantsPage === 'function') {
          const res = await adminService.listHostGrantsPage(schoolId, 0).catch(() => ({ grants: [] }))
          grants = res.grants || []
        } else if (typeof adminService.listHostGrants === 'function') {
          grants = await adminService.listHostGrants(schoolId).catch(() => [])
        }
        this.setData({ hostGrants: grants || [] })
      })())
      tasks.push(this.loadHostKpis())
    }

    if (this.data.isHq && tab === 'review') {
      tasks.push(this.loadHostApplicationsAdmin())
      tasks.push(this.loadCampusAuthTodosAdmin())
    }

    if ((this.data.isBigHost || this.data.isHq) && tab === 'announcements') {
      tasks.push(this.loadSchoolAnnouncementsAdmin(true))
    }

    await Promise.all(tasks)
  },

  async loadHostApplicationsAdmin() {
    const schoolId = this.data.currentSchoolId
    if (!schoolId) return
    try {
      const filter = this.data.applicationFilter || 'pending'
      const res = await adminService.listHostApplicationsAdmin({ schoolId, status: filter === 'all' ? '' : filter })
      const list = (res && (res.applications || (res.data && res.data.applications))) || []
      const formatted = list.map(item => Object.assign({}, item, { timeStr: formatTimeStr(item.createdAt) }))
      this.setData({ hostApplications: formatted })
      if (typeof this.refreshAdminTabBadges === 'function') this.refreshAdminTabBadges()
    } catch (err) {
      console.warn('加载主持人申请待办失败', err)
      this.setData({ hostApplications: [] })
    }
  },

  refreshHostApplications() {
    return this.loadHostApplicationsAdmin()
  },

  selectApplicationFilter(e) {
    const filter = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.filter) || 'pending'
    this.setData({ applicationFilter: filter })
    return this.loadHostApplicationsAdmin()
  },

  copyApplicationContact(e) {
    const contact = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.contact) || ''
    if (!contact) return
    if (typeof wx.setClipboardData === 'function') {
      wx.setClipboardData({ data: String(contact) })
    }
  },

  handleTalentApplication(e) {
    if (!this.data.isHq) return Promise.resolve()
    const appId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
    if (!appId) return Promise.resolve()
    return this.promptAction('加入主持人人才库', '可备注后续联系安排（可选）', async (reason) => {
      await adminService.resolveHostApplication(appId, 'talent', reason || '加入人才库')
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '已加入人才库', icon: 'success' })
      }
      this._clearAllTabCache()
      return this.loadCurrentTabData(true)
    })
  },

  handleApproveApplication(e) {
    if (!this.data.isHq) return Promise.resolve()
    const appId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
    if (!appId) return Promise.resolve()
    return this.promptAction('通过主持人申请', '请输入审批意见（可选）', async (reason) => {
      await adminService.resolveHostApplication(appId, 'approved', reason || '符合要求，同意录用')
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '已通过并任命', icon: 'success' })
      }
      this._clearAllTabCache()
      return this.loadCurrentTabData(true)
    })
  },

  handleRejectApplication(e) {
    if (!this.data.isHq) return Promise.resolve()
    const appId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
    if (!appId) return Promise.resolve()
    return this.promptAction('驳回主持人申请', '请输入驳回理由（必填）', async (reason) => {
      if (!reason || !reason.trim()) {
        if (typeof wx.showToast === 'function') wx.showToast({ title: '驳回理由必填', icon: 'none' })
        return
      }
      await adminService.resolveHostApplication(appId, 'rejected', reason.trim())
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '已驳回申请', icon: 'none' })
      }
      this._clearAllTabCache()
      return this.loadCurrentTabData(true)
    })
  },

  async loadCampusAuthTodosAdmin() {
    if (!this.data.isHq) return
    const schoolId = this.data.currentSchoolId
    try {
      const res = await adminService.listCampusAuthTodos({ schoolId, limit: 30 })
      const list = (res && res.todos) || []
      const formatted = list.map(item => Object.assign({}, item, { timeStr: formatTimeStr(item.createdAt) }))
      this.setData({
        campusAuthTodos: formatted,
        campusAuthTotal: (res && res.total) || formatted.length
      })
      if (typeof this.refreshAdminTabBadges === 'function') this.refreshAdminTabBadges()
    } catch (err) {
      console.warn('加载学生学籍认证待办失败', err)
      this.setData({ campusAuthTodos: [], campusAuthTotal: 0 })
    }
  },

  refreshCampusAuthTodos() {
    return this.loadCampusAuthTodosAdmin()
  },

  previewStudentAuthPhoto(e) {
    const photo = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.photo
    if (photo && typeof wx.previewImage === 'function') {
      wx.previewImage({
        current: photo,
        urls: [photo]
      })
    }
  },

  async handleApproveCampusAuth(e) {
    if (!this.data.isHq) return
    const authId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
    if (!authId) return

    return this.promptAction('确认通过学籍认证', '确定核对该学生证件信息无误并给予认证通过？', async () => {
      await adminService.reviewCampusAuth(authId, 'approve')
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '已认证通过', icon: 'success' })
      }
      this._clearAllTabCache()
      return this.loadCurrentTabData(true)
    })
  },

  _promptRejectCampusAuth(authId) {
    return this.promptAction('驳回认证申请', '请输入具体驳回理由（必填）', async (reason) => {
      if (!reason || !reason.trim()) {
        if (typeof wx.showToast === 'function') wx.showToast({ title: '驳回理由必填', icon: 'none' })
        return
      }
      this._doRejectCampusAuth(authId, reason.trim())
    })
  },

  async handleRejectCampusAuth(e) {
    if (!this.data.isHq) return
    const authId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
    if (!authId) return

    const itemList = ['证件照片模糊不清，无法辨识', '非本校在读有效证件', '学号或姓名与证件不符', '证件已过有效期', '其他原因（手填）']
    if (typeof wx.showActionSheet === 'function') {
      wx.showActionSheet({
        itemList,
        success: (res) => {
          const index = res.tapIndex
          if (index >= 0 && index < 4) {
            this._doRejectCampusAuth(authId, itemList[index])
          } else if (index === 4) {
            this._promptRejectCampusAuth(authId)
          }
        }
      })
    } else {
      this._promptRejectCampusAuth(authId)
    }
  },

  async _doRejectCampusAuth(authId, reason) {
    try {
      await adminService.reviewCampusAuth(authId, 'reject', reason)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '已驳回申请', icon: 'none' })
      }
      this._clearAllTabCache()
      return this.loadCurrentTabData(true)
    } catch (err) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' })
      }
    }
  },

  async loadSchoolAnnouncementsAdmin(reset = true) {
    const schoolId = this.data.currentSchoolId
    if (!schoolId || (!this.data.isHq && !this.data.isBigHost)) return
    const skip = reset ? 0 : this.data.adminAnnouncementsSkip
    try {
      const res = await adminService.listSchoolAnnouncementsAdmin(schoolId, skip, 20)
      const list = (res.announcements || []).map(item => ({
        ...item,
        createdAtStr: item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''
      }))
      this.setData({
        adminAnnouncements: reset ? list : this.data.adminAnnouncements.concat(list),
        adminAnnouncementsTotal: res.total || 0,
        adminAnnouncementsSkip: skip + list.length,
        adminAnnouncementsHasMore: Boolean(res.hasMore)
      })
      if (typeof this.refreshAdminTabBadges === 'function') this.refreshAdminTabBadges()
    } catch (err) {
      console.warn('拉取管理公告失败', err)
    }
  },

  openCreateAnnouncementModal() {
    this.setData({
      announcementModal: { show: true, mode: 'create', form: { id: '', title: '', content: '' } }
    })
  },

  openEditAnnouncementModal(e) {
    const id = e.currentTarget.dataset.id
    const item = (this.data.adminAnnouncements || []).find(a => (a._id === id || a.id === id))
    if (!item) return
    this.setData({
      announcementModal: {
        show: true,
        mode: 'edit',
        form: { id, title: item.title || '', content: item.content || '' }
      }
    })
  },

  closeAnnouncementModal() {
    this.setData({ 'announcementModal.show': false })
  },

  inputAnnouncementField(e) {
    const field = e.currentTarget.dataset.field
    this.setData({ [`announcementModal.form.${field}`]: e.detail.value })
  },

  async submitAnnouncement() {
    const { mode, form } = this.data.announcementModal
    const title = String(form.title || '').trim()
    const content = String(form.content || '').trim()
    if (!title) return wx.showToast({ title: '请输入公告标题', icon: 'none' })
    if (!content) return wx.showToast({ title: '请输入公告正文', icon: 'none' })
    const schoolId = this.data.currentSchoolId
    try {
      await this.runAsyncAction(
        mode === 'edit'
          ? { loadingTitle: '正在更新…', successTitle: '更新成功' }
          : { loadingTitle: '正在发布…', successTitle: '发布成功' },
        async () => {
          if (mode === 'edit') {
            await adminService.updateSchoolAnnouncement({ announcementId: form.id, title, content })
          } else {
            await adminService.createSchoolAnnouncement({ schoolId, title, content })
          }
          this.closeAnnouncementModal()
          this.loadSchoolAnnouncementsAdmin(true)
        }
      )
    } catch (_) {}
  },

  handleToggleAnnouncementStatus(e) {
    const id = e.currentTarget.dataset.id
    const targetStatus = e.currentTarget.dataset.status
    const item = (this.data.adminAnnouncements || []).find(a => (a._id === id || a.id === id))
    if (!item || !targetStatus) return

    const isOffline = targetStatus === 'offline'
    const promptTitle = isOffline ? '下线校园公告' : '重新上线公告'
    const promptPlaceholder = isOffline ? '请输入下线理由（必填）' : '请输入重新上线理由（必填）'

    this.promptAction(promptTitle, promptPlaceholder, async (reason) => {
      await adminService.setSchoolAnnouncementStatus(id, targetStatus, reason)
      if (typeof wx.showToast === 'function') wx.showToast({ title: isOffline ? '已成功下线' : '已重新上线', icon: 'success' })
      this.loadSchoolAnnouncementsAdmin(true)
    })
  },

  async loadPersonalMonthlyProgress() {
    const schoolId = this.data.currentSchoolId
    if (!schoolId || (!this.data.smallHostSchoolIds.includes(schoolId) &&
        !this.data.bigHostSchoolIds.includes(schoolId))) {
      this.setData({ smallHostMonthlyProgress: null, bigHostMonthlyProgress: null, personalMonthlyError: '' })
      return
    }
    const [small, big] = await Promise.all([
      this.data.smallHostSchoolIds.includes(schoolId)
        ? adminService.getSmallHostMonthlyProgress(schoolId)
          .then(value => ({ value })).catch(error => ({ error })) : Promise.resolve(null),
      this.data.bigHostSchoolIds.includes(schoolId)
        ? adminService.getBigHostMonthlyProgress(schoolId)
          .then(value => ({ value })).catch(error => ({ error })) : Promise.resolve(null)
    ])
    if (schoolId === this.data.currentSchoolId) this.setData({
      smallHostMonthlyProgress: small && small.value || null,
      bigHostMonthlyProgress: big && big.value || null,
      personalMonthlyError: small && small.error ? errorText(small.error)
        : big && big.error ? errorText(big.error) : ''
    })
  },

  openAssessmentRulesModal() {
    this.setData({ showAssessmentRulesModal: true })
  },

  closeAssessmentRulesModal() {
    this.setData({ showAssessmentRulesModal: false })
  },

  /**
   * 加载主持人月度考核列表
   */
  async loadHostKpis() {
    const schoolId = this.data.currentSchoolId
    if (!schoolId) return
    try {
      if (this.data.isHq || this.data.isBigHost) await this.loadSmallHostMonthlyResults(true)
      if (this.data.isHq) await this.loadBigHostMonthlyResults(true)
    } catch (err) {
      console.warn('加载主持人月度考核失败:', err)
    }
  },

  async loadSmallHostMonthlyResults(reset) {
    if ((!this.data.isHq && !this.data.isBigHost) || !this.data.currentSchoolId) return
    const schoolId = this.data.currentSchoolId
    const month = this.data.smallHostMonthlyMonth
    const skip = reset ? 0 : this.data.smallHostMonthlyResults.length
    try {
      const result = await adminService.listSmallHostMonthlyResults(schoolId, month, skip)
      if (this.data.currentSchoolId !== schoolId ||
          this.data.smallHostMonthlyMonth !== month) return
      this.setData({ smallHostMonthlyResults: reset ? result.list || [] : this.data.smallHostMonthlyResults.concat(result.list || []),
        smallHostMonthlyHasMore: !!result.hasMore, smallHostMonthlyError: '' })
    } catch (error) {
      if (reset) this.setData({ smallHostMonthlyResults: [], smallHostMonthlyHasMore: false })
      this.setData({ smallHostMonthlyError: errorText(error) })
    }
  },

  onSmallHostMonthlyMonthChange(e) {
    const month = String(e.detail.value || '').slice(0, 7)
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return
    this.setData({ smallHostMonthlyMonth: month })
    this.loadSmallHostMonthlyResults(true)
    if (this.data.isHq) this.loadBigHostMonthlyResults(true)
  },

  loadMoreSmallHostMonthlyResults() {
    if (this.data.smallHostMonthlyHasMore) this.loadSmallHostMonthlyResults(false)
  },

  async loadBigHostMonthlyResults(reset) {
    if (!this.data.isHq || !this.data.currentSchoolId) return
    const schoolId = this.data.currentSchoolId
    const month = this.data.smallHostMonthlyMonth
    const skip = reset ? 0 : this.data.bigHostMonthlyResults.length
    try {
      const result = await adminService.listBigHostMonthlyResults(schoolId, month, skip)
      if (this.data.currentSchoolId !== schoolId || this.data.smallHostMonthlyMonth !== month) return
      this.setData({ bigHostMonthlyResults: reset ? result.list || [] : this.data.bigHostMonthlyResults.concat(result.list || []),
        bigHostMonthlyHasMore: !!result.hasMore })
    } catch (_) {
      if (reset) this.setData({ bigHostMonthlyResults: [], bigHostMonthlyHasMore: false })
    }
  },

  loadMoreBigHostMonthlyResults() {
    if (this.data.bigHostMonthlyHasMore) this.loadBigHostMonthlyResults(false)
  }
})
