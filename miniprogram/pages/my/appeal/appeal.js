// miniprogram/pages/my/appeal/appeal.js
const adminService = require('../../../services/admin-service')

Page({
  data: {
    activeTab: 0,
    loading: false,
    busy: false,
    moderatedPosts: [],
    restrictions: [],
    appeals: [],
    reason: '' // 兼容旧属性
  },

  onLoad(options) {
    if (options && options.tab != null) {
      this.setData({ activeTab: Number(options.tab) })
    }
    this.load()
  },

  onPullDownRefresh() {
    this.load().finally(() => {
      if (typeof wx.stopPullDownRefresh === 'function') {
        wx.stopPullDownRefresh()
      }
    })
  },

  switchTab(e) {
    const tab = Number(e.currentTarget.dataset.tab)
    if (tab === this.data.activeTab) return
    this.setData({ activeTab: tab })
  },

  async load() {
    this.setData({ loading: true })
    try {
      const [restrictions, appeals, moderated] = await Promise.all([
        (typeof adminService.getMyRestrictions === 'function' ? adminService.getMyRestrictions() : Promise.resolve([])).catch(() => []),
        (typeof adminService.listMyAppeals === 'function' ? adminService.listMyAppeals() : Promise.resolve([])).catch(() => []),
        (typeof adminService.getMyModeratedPosts === 'function' ? adminService.getMyModeratedPosts() : Promise.resolve([])).catch(() => [])
      ])

      // 将申诉进度信息与被隐藏的帖子聚合关联
      const postAppealMap = new Map()
      appeals.forEach(a => {
        if (a && a.postId) {
          postAppealMap.set(a.postId, a)
        }
      })

      const mergedPosts = (moderated || []).map(p => {
        const ap = postAppealMap.get(p.postId)
        return Object.assign({}, p, {
          appealStatus: ap ? ap.status : null,
          processReason: ap ? (ap.processReason || '') : '',
          appealId: ap ? ap._id : null
        })
      })

      this.setData({
        restrictions: restrictions || [],
        appeals: appeals || [],
        moderatedPosts: mergedPosts,
        loading: false
      })
    } catch (err) {
      console.error('加载处罚与申诉数据异常:', err)
      this.setData({ loading: false })
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '加载失败', icon: 'none' })
      }
    }
  },

  /**
   * 帖子复议申诉
   */
  startPostAppeal(e) {
    const postId = e.currentTarget.dataset.postid
    const schoolId = e.currentTarget.dataset.schoolid
    if (!postId) return

    this.promptAppeal('内容复查申诉', '请详细说明您的申诉理由及情况（必填）', async (reason) => {
      await adminService.createPostAppeal(postId, reason, schoolId)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '申诉已提交', icon: 'success' })
      }
      this.setData({ activeTab: 2 }) // 自动切到申诉进度
      return this.load()
    })
  },

  /**
   * 账号受限申诉
   */
  startRestrictionAppeal(e) {
    const restrictionId = e.currentTarget.dataset.id
    if (!restrictionId) return

    this.promptAppeal('账号处罚申诉', '请说明您的申诉陈述与情况（必填）', async (reason) => {
      await adminService.createAppeal(restrictionId, reason)
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '申诉已提交', icon: 'success' })
      }
      this.setData({ activeTab: 2 }) // 自动切到申诉进度
      return this.load()
    })
  },

  /**
   * 兼容旧版 input 输入
   */
  input(e) {
    this.setData({ reason: e.detail.value })
  },

  /**
   * 兼容旧版按 index 申诉方法
   */
  appeal(e) {
    const idx = Number(e.currentTarget.dataset.index)
    const item = this.data.restrictions[idx]
    const reason = (this.data.reason || '').trim()
    if (!item || !item.active || !reason) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '请填写申诉理由', icon: 'none' })
      }
      return
    }

    adminService.createAppeal(item._id, reason, { restriction: item }).then(() => {
      this.setData({ reason: '' })
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '已提交', icon: 'success' })
      }
      this.load()
    }).catch(() => {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '提交失败', icon: 'none' })
      }
    })
  },

  /**
   * 通用申诉理由弹窗
   */
  promptAppeal(title, placeholder, submitFn) {
    if (this.data.busy) return
    wx.showModal({
      title,
      editable: true,
      placeholderText: placeholder,
      success: async (res) => {
        if (!res.confirm) return
        const reason = String(res.content || '').trim()
        if (!reason) {
          if (typeof wx.showToast === 'function') {
            wx.showToast({ title: '请填写申诉理由', icon: 'none' })
          }
          return
        }

        this.setData({ busy: true })
        try {
          await submitFn(reason)
        } catch (err) {
          console.error(title + '失败:', err)
          const msg = (err && err.message) || (err && err.result && err.result.message) || '提交失败'
          if (typeof wx.showToast === 'function') {
            wx.showToast({ title: msg, icon: 'none' })
          }
        } finally {
          this.setData({ busy: false })
        }
      }
    })
  }
})
