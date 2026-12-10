var app = getApp()
var utils = require('../../utils/util')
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
    hasMorePosts: false,
    favorites: [],
    isFavoritesMode: false,
    canshu: false,
    item: "",
    ISorder: '',
    pageTitle: '我的发布',
    emptyTipText: '暂无发布内容~',
    footerTipText: '左滑可删除内容',
    slideButtons: [{
      text: '删除',
      type: 'warn',
      extClass: 'delete-btn'
    }]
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

    this.setData({
      isFavoritesMode,
      wenzhang: [],
      canshu: canshu,
      ISorder: ISorder,
      emptyTipText,
      footerTipText
    })
    this._skipNextShowRefresh = true
    return this.refreshList().catch(() => {})
  },

  onShow() {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    if (this._skipNextShowRefresh) {
      this._skipNextShowRefresh = false
      return
    }
    this.refreshList()
  },

  resolveSchoolLabel(item) {
    const schoolId = String((item && item.schoolId) || '').trim()
    if (!schoolId) return ''
    try {
      const schools = (app && typeof app.getSchools === 'function' && app.getSchools()) || (app && app.schools) || null
      const school = schools && schools[schoolId]
      if (school) return school.shortName || school.name || schoolId
    } catch (_) {}
    if (item && item.schoolName) return String(item.schoolName).trim()
    return schoolId
  },

  normalizeFavorites(rawList) {
    return (Array.isArray(rawList) ? rawList : []).map(item => Object.assign({}, item, {
      schoolLabel: this.resolveSchoolLabel(item)
    }))
  },

  normalizeWenzhang(rawList) {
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
      } else if (type !== 'order' && item.weigui === true) {
        isModeratedHidden = true
      }

      return Object.assign({}, item, {
        postId,
        schoolLabel: this.resolveSchoolLabel(item),
        isModeratedHidden,
        moderationReason: item.moderationReason || (isModeratedHidden ? '因违反校园社区规范被隐藏' : ''),
        formattedModeratedAt: item.moderatedAt ? formatTime(item.moderatedAt) : ''
      })
    })
  },

  refreshList() {
    if (this.data.isFavoritesMode) {
      return userService.getMyFavorites().then(favorites => {
        this.setData({
          favorites: this.normalizeFavorites(favorites),
          isLoading: false
        })
      }).catch(err => {
        console.error('加载收藏列表失败:', err)
        this.setData({ favorites: [], isLoading: false })
      })
    }

    const type = this.data.ISorder === '1' ? 'post' : (this.data.ISorder === '2' ? 'order' : '')
    return userService.getMyPosts({ limit: 20, type }).then(list => {
      this.setData({
        wenzhang: this.normalizeWenzhang(list),
        hasMorePosts: list.length >= 20
      })
    }).catch(err => {
      console.error('加载我的发布失败', err)
      this.setData({ wenzhang: [], hasMorePosts: false })
    })
  },

  onReachBottom() {
    if (this.data.isFavoritesMode || !this.data.hasMorePosts || this._loadingMorePosts) return
    const type = this.data.ISorder === '1' ? 'post' : (this.data.ISorder === '2' ? 'order' : '')
    this._loadingMorePosts = true
    userService.getMyPosts({ skip: this.data.wenzhang.length, limit: 20, type }).then(list => {
      const next = this.data.wenzhang.concat(this.normalizeWenzhang(list))
      this.setData({ wenzhang: next, hasMorePosts: list.length >= 20 })
    }).catch(err => {
      console.error('加载更多发布失败', err)
    }).finally(() => {
      this._loadingMorePosts = false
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

  /* WeUI Slideview Button Tap */
  slideButtonTap(e) {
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
          var collection = 'ss'
          wx.showLoading({ title: '删除中', mask: true })
          postService.deletePost(ssid, app.getCurrentSchoolId ? app.getCurrentSchoolId() : '', collection).then((response) => {
            if (!response || response.success !== true) {
              throw new Error((response && response.errCode) || 'DELETE_POST_FAILED')
            }
            var wenzhang = that.data.wenzhang.slice()
            wenzhang.splice(index, 1)
            var x = []
            x[index] = 0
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
        postType: type === 'order' ? 'order' : 'ss',
        source: 'profile',
        schoolId: schoolId,
        restoreSchoolId: app.getCurrentSchoolId && app.getCurrentSchoolId()
      })
    })
  }

})
