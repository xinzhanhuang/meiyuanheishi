var app = getApp()
var utils = require('../../utils/util')
var adminService = require('../../services/admin-service')
var userService = require('../../services/user-service')
var postService = require('../../services/post-service')
var themeService = require('../../utils/theme')

function formatTime(timestamp) {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  if (isNaN(date.getTime())) return ''
  const Y = date.getFullYear() + '-'
  const M = (date.getMonth() + 1 < 10 ? '0' + (date.getMonth() + 1) : date.getMonth() + 1) + '-'
  const D = (date.getDate() < 10 ? '0' + date.getDate() : date.getDate()) + ' '
  const h = (date.getHours() < 10 ? '0' + date.getHours() : date.getHours()) + ':'
  const m = (date.getMinutes() < 10 ? '0' + date.getMinutes() : date.getMinutes())
  return Y + M + D + h + m
}

Page({

  data: {
    wenzhang: [],
    favorites: [],
    isFavoritesMode: false,
    canshu: false,
    item: "",
    ISorder: '',
    pageTitle: '我的发布',
    emptyTipText: '暂无发布内容~',
    footerTipText: '左滑可删除内容',
    appealsMap: {},
    slideButtons: [{
      text: '删除',
      type: 'warn',
      extClass: 'delete-btn'
    }]
  },

  onShow() {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
  },

  async onLoad(options) {
    this._targetPostId = options && (options.postId || options.id || options.ssid) || null
    const canshu = (options && options.canshu) || ''
    const ISorder = (options && String(options.ISorder)) || ''
    const isFavoritesMode = canshu === 'shoucang'

    let pageTitle = '我的发布'
    let emptyTipText = '暂无发布内容~'
    let footerTipText = '左滑可删除内容'

    if (isFavoritesMode) {
      pageTitle = '我的收藏'
      emptyTipText = '暂无收藏内容，去首页逛逛吧~'
    } else if (ISorder === '1') {
      pageTitle = '我的帖子'
      emptyTipText = '暂无发布的帖子~'
      footerTipText = '左滑可删除帖子'
    } else if (ISorder === '2') {
      pageTitle = '我的派单'
      emptyTipText = '暂无发布的派单~'
      footerTipText = '左滑可删除派单'
    }
    wx.setNavigationBarTitle({ title: pageTitle })
    this.setData({ pageTitle, emptyTipText, footerTipText, isFavoritesMode, ISorder })

    var originalArray = app.userInfo && app.userInfo.wenzhang || []
    let initialList = this.normalizeWenzhang(originalArray, {})
    if (ISorder === '1') {
      initialList = initialList.filter(item => item.type !== 'order')
    } else if (ISorder === '2') {
      initialList = initialList.filter(item => item.type === 'order')
    }

    this.setData({
      isFavoritesMode,
      wenzhang: initialList,
      canshu: canshu,
      ISorder: ISorder,
      emptyTipText,
      footerTipText
    })
  },

  onShow() {
    this.refreshList()
  },

  normalizeWenzhang(rawList, appealsMap) {
    return (Array.isArray(rawList) ? rawList : []).map(item => {
      const postId = item.id || item.postId || ''
      const type = item.type || 'post'
      // 状态真实性以 moderationStatus 为第一依据：
      // 1. 若为 hidden，则明确为隐藏；
      // 2. 若为 active，则为正常（覆盖可能残留的旧 weigui 标记）；
      // 3. 缺失 moderationStatus 时，兼容历史普通帖的 weigui: true。
      let isModeratedHidden = false
      if (item.moderationStatus === 'hidden') {
        isModeratedHidden = true
      } else if (item.moderationStatus === 'active') {
        isModeratedHidden = false
      } else if (type !== 'order' && type !== 'zhoubiantype' && item.weigui === true) {
        isModeratedHidden = true
      }

      const appeal = appealsMap && appealsMap[postId] || null
      const appealStatus = appeal ? appeal.status : ''
      let appealText = '申诉'
      if (appealStatus === 'pending') appealText = '申诉处理中'
      else if (appealStatus === 'approved') appealText = '申诉已通过'
      else if (appealStatus === 'rejected') appealText = '申诉被驳回'

      return Object.assign({}, item, {
        postId,
        isModeratedHidden,
        moderationReason: item.moderationReason || (isModeratedHidden ? '因违反校园社区规范被隐藏' : ''),
        formattedModeratedAt: item.moderatedAt ? formatTime(item.moderatedAt) : '',
        appealStatus,
        appealText
      })
    })
  },

  refreshList() {
    if (this.data.isFavoritesMode) {
      return userService.getMyFavorites().then(favorites => {
        this.setData({
          favorites: favorites || [],
          isLoading: false
        })
      }).catch(err => {
        console.error('加载收藏列表失败:', err)
        this.setData({ favorites: [], isLoading: false })
      })
    }

    return Promise.all([
      app.ensureCurrentUser({ refresh: true }).catch(() => null),
      adminService.listMyAppeals().catch(() => [])
    ]).then(([user, appeals]) => {
      const appealsList = Array.isArray(appeals) ? appeals : []
      const appealsMap = {}
      appealsList.forEach(a => {
        if (a && a.postId) appealsMap[a.postId] = a
      })
      const rawList = Array.isArray(user && user.wenzhang) ? user.wenzhang : (app.userInfo && app.userInfo.wenzhang || [])
      let wenzhang = this.normalizeWenzhang(rawList, appealsMap)
      if (this.data.ISorder === '1') {
        wenzhang = wenzhang.filter(item => item.type !== 'order')
      } else if (this.data.ISorder === '2') {
        wenzhang = wenzhang.filter(item => item.type === 'order')
      }
      this.setData({ wenzhang, appealsMap })
    })
  },

  chakanFavorite(e) {
    const { postId, postType, schoolId, isUnavailable, unavailableReason } = e.currentTarget.dataset
    if (!postId) return
    if (isUnavailable) {
      wx.showToast({ title: unavailableReason || '该内容已被删除或下架', icon: 'none' })
      return
    }
    const finalSchoolId = schoolId || (app.currentSchool && app.currentSchool.schoolId) || ''
    wx.navigateTo({
      url: utils.getPostTargetUrl({
        postId,
        postType: postType || 'ss',
        schoolId: finalSchoolId,
        source: 'favorites'
      })
    })
  },

  async onRemoveFavorite(e) {
    const { postId, index } = e.currentTarget.dataset
    if (!postId) return
    try {
      const fav = (this.data.favorites && this.data.favorites[index]) || {}
      await postService.toggleFavorite({
        id: postId,
        schoolId: fav.schoolId || (app.currentSchool && app.currentSchool.schoolId) || '',
        postType: fav.postType || 'ss'
      })
      const favorites = this.data.favorites.filter((_, i) => i !== index)
      this.setData({ favorites })
      wx.showToast({ title: '已取消收藏', icon: 'none' })
    } catch (err) {
      console.error('取消收藏失败:', err)
      wx.showToast({ title: '取消收藏失败', icon: 'none' })
    }
  },

  showHiddenExplanation(article) {
    const reason = article.moderationReason || '该帖已被隐藏，具体原因暂不可查'
    const appealStatus = article.appealStatus
    let content = reason
    if (appealStatus === 'pending') content += '\n\n【申诉状态：正在审核中】'
    else if (appealStatus === 'approved') content += '\n\n【申诉状态：已通过并恢复】'
    else if (appealStatus === 'rejected') content += '\n\n【申诉状态：已被驳回】'

    wx.showModal({
      title: '帖子已隐藏',
      content: content,
      showCancel: !article.appealStatus,
      confirmText: !article.appealStatus ? '我要申诉' : '知道了',
      cancelText: '知道了',
      success: (res) => {
        if (res && res.confirm && !article.appealStatus) {
          this.startAppealByPost(article)
        }
      }
    })
  },

  startAppeal(e) {
    const index = Number(e.currentTarget.dataset.index)
    const article = (this.data.wenzhang || [])[index]
    if (!article) return
    this.startAppealByPost(article)
  },

  startAppealByPost(article) {
    const postId = article.id || article.postId
    const schoolId = article.schoolId || ''
    if (article.appealStatus === 'pending') {
      wx.showToast({ title: '申诉正在处理中', icon: 'none' })
      return
    }
    wx.showModal({
      title: '提交申诉',
      content: '请填写申诉理由（作者可见，将由管理员复核）：',
      editable: true,
      placeholderText: '请输入申诉理由',
      success: modal => {
        if (!modal.confirm) return
        const reason = String(modal.content || '').trim()
        if (!reason) return wx.showToast({ title: '理由必填', icon: 'none' })
        wx.showLoading({ title: '提交中' })
        adminService.createPostAppeal(postId, reason, schoolId).then(() => {
          wx.hideLoading()
          wx.showToast({ title: '申诉已提交' })
          this.refreshList()
        }).catch(err => {
          wx.hideLoading()
          wx.showToast({ title: err.message || '提交失败', icon: 'none' })
        })
      }
    })
  },

  /* WeUI Slideview Button Tap */
  slideButtonTap(e) {
    console.log('slide button tap', e.detail)
    if (e.detail.index === 0) {
      this.delete(e);
    }
  },

  delete(e) {
    var that = this
    wx.showModal({
      title: '提示',
      content: '删除后无法恢复',
      showCancel: true,
      confirmText: '确认删除',
      confirmColor: '#FF4D49',
      cancelText: '取消',
      cancelColor: '#000000',
      success(res) {
        if (res.confirm) {
          var ssid = e.currentTarget.dataset.id || e.currentTarget.dataset.postId
          var type = e.currentTarget.dataset.type
          var index = e.currentTarget.dataset.index
          var collection = type == 'zhoubiantype' ? 'tianmeizhoubian' : 'ss'
          wx.showLoading({ title: '删除中', mask: true })
          postService.deletePost(ssid, app.getCurrentSchoolId ? app.getCurrentSchoolId() : '', collection).then((response) => {
            if (!response || response.success !== true) {
              throw new Error((response && response.errCode) || 'DELETE_POST_FAILED')
            }
            var wenzhang = that.data.wenzhang.slice()
            wenzhang.splice(index, 1)
            var x = []
            x[index] = 0
            if (app.userInfo && Array.isArray(app.userInfo.wenzhang)) {
              app.userInfo.wenzhang = app.userInfo.wenzhang.filter(item => (item.id || item.postId) !== ssid)
            }
            that.setData({
              wenzhang,
              x
            })
            wx.hideLoading()
            wx.showToast({ title: '删除成功', icon: 'none' })
          }).catch((err) => {
            wx.hideLoading()
            console.error('删除帖子失败', err)
            wx.showToast({ title: '删除失败', icon: 'none' })
          })
        }
      }
    })
  },

  imageOnLoad(e) {
    const index = e.currentTarget.dataset.index;
    const wenzhang = this.data.wenzhang;
    if (wenzhang[index]) {
      wenzhang[index].loaded = true;
      this.setData({
        [`wenzhang[${index}].loaded`]: true
      });
    }
  },

  chakan(e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const ssid = dataset.ssid
    const type = dataset.type
    const article = (this.data.wenzhang || [])[Number(dataset.index)] || {}
    const schoolId = dataset.schoolId || article.schoolId || article.authorSchoolId ||
      (app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
      (app.currentSchool && app.currentSchool.schoolId) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''

    if (!ssid) return

    wx.navigateTo({
      url: utils.getPostTargetUrl({
        postId: ssid,
        postType: type === 'zhoubiantype' ? 'zhoubian' : (type === 'order' ? 'order' : 'ss'),
        source: 'profile',
        schoolId: schoolId,
        restoreSchoolId: app.getCurrentSchoolId && app.getCurrentSchoolId()
      })
    })
  }

})
