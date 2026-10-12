const app = getApp()
const schoolHomeService = require('../../services/school-home-service')
const adminService = require('../../services/admin-service')

Page({
  data: {
    loading: true, error: '', school: null, announcements: [], communityQrCode: '',
    hosts: [], showApplyModal: false, applyContact: 'blackmarket_admin',
    election: null, voting: false
  },

  onLoad() { this._skipNextShow = true; this.loadSchool() },
  onShow() {
    if (this._skipNextShow) { this._skipNextShow = false; return }
    if (this.data.school && this.data.school.id !== app.getCurrentSchoolId()) this.loadSchool()
  },

  loadSchool() {
    const loadId = (this._loadId || 0) + 1
    this._loadId = loadId
    this.setData({ loading: true, error: '', school: null, announcements: [], communityQrCode: '', hosts: [], election: null })
    return schoolHomeService.load(app).then(result => {
      if (loadId !== this._loadId) return
      if (result.school && result.school.id !== app.getCurrentSchoolId()) return this.loadSchool()
      if (!result.school) {
        this.setData({ loading: false, error: '当前学校不存在或未开放' })
        return
      }
      this.setData({
        loading: false,
        school: result.school,
        announcements: result.announcements,
        communityQrCode: result.communityQrCode,
        hosts: result.hosts || [],
        election: result.election || null
      })
    }).catch(error => {
      if (loadId !== this._loadId) return
      console.warn('加载学校主页失败', error)
      this.setData({ loading: false, error: '学校信息加载失败，请重试' })
      wx.showToast({ title: '学校信息加载失败', icon: 'none' })
    })
  },

  showApplyModal() {
    this.setData({ showApplyModal: true })
  },
  closeApplyModal() {
    this.setData({ showApplyModal: false })
  },
  copyApplyContact() {
    const contact = this.data.applyContact || 'blackmarket_admin'
    wx.setClipboardData({
      data: contact,
      success: () => wx.showToast({ title: '微信已复制，请添加并备注申请学校', icon: 'none' })
    })
  },
  goToElection() {
    if (this.data.election && this.data.election.status === 'open') {
      wx.showToast({ title: '竞选正在进行中，请在下方投票', icon: 'none' })
    } else {
      wx.showToast({ title: '当前非竞选期，敬请期待', icon: 'none' })
    }
  },

  voteCandidate(e) {
    const candidateUserId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.userId
    const election = this.data.election
    if (!candidateUserId || !election || !election._id) return
    if (this.data.voting) return
    if (election.hasVoted) {
      wx.showToast({ title: '您已参与过本轮投票', icon: 'none' })
      return
    }

    const doVote = () => {
      this.setData({ voting: true })
      return adminService.castHostElectionVote({
        electionId: election._id,
        candidateUserId
      }).then(() => {
        wx.showToast({ title: '投票成功', icon: 'success' })
        const updatedCandidates = (election.candidates || []).map(c => {
          if (c.userId === candidateUserId) {
            return Object.assign({}, c, { voteCount: (c.voteCount || 0) + 1 })
          }
          return c
        })
        this.setData({
          voting: false,
          election: Object.assign({}, election, {
            hasVoted: true,
            votedCandidateUserId: candidateUserId,
            candidates: updatedCandidates
          })
        })
      }).catch(err => {
        this.setData({ voting: false })
        const errMsg = err && (err.message || err.errMsg) || '投票失败，请重试'
        wx.showToast({ title: errMsg, icon: 'none' })
      })
    }

    if (typeof wx.showModal === 'function') {
      wx.showModal({
        title: '确认投票',
        content: '每位认证同学每轮仅有一票，确认投给该候选人吗？',
        success: res => {
          if (res.confirm) doVote()
        }
      })
    } else {
      doVote()
    }
  },

  browsePosts() { wx.switchTab({ url: '/pages/index/index' }) },
  chooseSchool() {
    wx.navigateTo({ url: '/pages/school-selector/school-selector?returnUrl=pages/school-home/school-home' })
  },
  previewCommunity() {
    if (this.data.communityQrCode) wx.previewImage({ urls: [this.data.communityQrCode] })
  },
  copySchoolContact() {
    const contact = this.data.school && this.data.school.status === 'preparing'
      ? this.data.school.contact : ''
    if (!contact) return
    wx.setClipboardData({ data: contact,
      success: () => wx.showToast({ title: '联系方式已复制', icon: 'none' }),
      fail: () => wx.showToast({ title: '复制失败，请重试', icon: 'none' }) })
  },
  goBack() {
    wx.navigateBack({ delta: 1, fail: () => this.browsePosts() })
  }
})
