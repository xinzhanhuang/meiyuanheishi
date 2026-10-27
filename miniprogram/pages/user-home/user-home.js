const app = getApp()
const userService = require('../../services/user-service')
const postService = require('../../services/post-service')
const postListService = require('../../services/post-list-service')
const identityService = require('../../services/identity-service')
const utils = require('../../utils/util')

function safeDecode(val) {
  if (typeof val !== 'string' || !val) return ''
  let res = val
  try {
    for (let i = 0; i < 2; i++) {
      if (typeof res === 'string' && res.includes('%')) {
        const decoded = decodeURIComponent(res)
        if (decoded === res) break
        res = decoded
      } else {
        break
      }
    }
    return res
  } catch (_) {
    return val
  }
}

function checkIsOwnProfile(targetUserId, targetMaskId, profile) {
  if (profile && profile.isSelf === true) return true
  const currentUser = (app && app.userInfo) || {}
  const currentUserId = currentUser.userId || currentUser._id || ''
  if (targetUserId && currentUserId && targetUserId === currentUserId) return true
  if (targetMaskId && Array.isArray(currentUser.masks)) {
    return currentUser.masks.some(m => m && (m.identityId === targetMaskId || m.maskId === targetMaskId))
  }
  return false
}

Page({
  data: {
    userId: '',
    maskId: '',
    isOwnProfile: false,
    profile: null,
    posts: [],
    isLoading: true,
    isLoadingMore: false,
    noMore: false,
    page: 0,
    pageSize: 20,
    recentVisitors: [],
    visitorCount: 0,
    popularity: 7,
    showVisitorSheet: false
  },

  checkIsOwnProfile: checkIsOwnProfile,

  onLoad: function (options) {
    const rawOptions = options || {}
    const decodedOptions = Object.assign({}, rawOptions)
    if (rawOptions.maskName) decodedOptions.maskName = safeDecode(rawOptions.maskName)
    if (rawOptions.maskAvatar) decodedOptions.maskAvatar = safeDecode(rawOptions.maskAvatar)
    if (rawOptions.maskId) decodedOptions.maskId = safeDecode(rawOptions.maskId)
    if (rawOptions.userId) decodedOptions.userId = safeDecode(rawOptions.userId)
    if (rawOptions.schoolId) decodedOptions.schoolId = safeDecode(rawOptions.schoolId)

    const userId = decodedOptions.userId || ''
    const maskId = decodedOptions.maskId || ''

    const currentUserId = (app.userInfo && (app.userInfo.userId || app.userInfo._id)) || ''
    const effectiveUserId = (!userId && !maskId) ? currentUserId : userId
    const isOwnProfile = checkIsOwnProfile(effectiveUserId, maskId, null)

    this.setData({
      userId: effectiveUserId,
      maskId: maskId,
      isOwnProfile: isOwnProfile,
      options: decodedOptions
    })

    this.loadProfileAndPosts(true)
  },

  onShow: function () {
    if (this.data.isOwnProfile && this.data.userId) {
      userService.getPublicUserProfile(this.data.userId, {
        maskId: this.data.maskId,
        maskName: this.data.options && this.data.options.maskName,
        maskAvatar: this.data.options && this.data.options.maskAvatar,
        schoolId: this.data.options && this.data.options.schoolId
      }).then(profile => {
        if (profile) {
          const rawSchool = profile.schoolId || profile.homeSchoolId || ''
          profile.schoolLabel = rawSchool ? utils.getSchoolLabel(rawSchool) : '梅院'
          this.setData({ profile })
        }
      }).catch(() => {})
    }
    if (Array.isArray(this.data.posts) && this.data.posts.length > 0) {
      const { changed, list } = postService.applyPostState(this.data.posts)
      if (changed) {
        this.setData({ posts: list })
      }
    }
  },

  formatVisitorTime: function (timestamp) {
    if (!timestamp) return ''
    const diff = Date.now() - Number(timestamp)
    if (diff < 60 * 1000) return '刚刚'
    if (diff < 60 * 60 * 1000) return `${Math.floor(diff / (60 * 1000))}分钟前`
    if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / (60 * 60 * 1000))}小时前`
    if (diff < 7 * 24 * 60 * 60 * 1000) return `${Math.floor(diff / (24 * 60 * 60 * 1000))}天前`
    const d = new Date(Number(timestamp))
    if (isNaN(d.getTime())) return ''
    return `${d.getMonth() + 1}-${d.getDate()}`
  },

  formatVisitorItem: function (item) {
    if (!item) return null
    return {
      visitorUserId: item.visitorUserId,
      visitorName: item.visitorName || '校园同学',
      visitorAvatar: item.visitorAvatar || '/images/user/default-avatar.png',
      visitorGender: item.visitorGender || '保密',
      timeText: this.formatVisitorTime(item.visitedAt),
      count: item.visitCount || 1
    }
  },

  openVisitorSheet: function () {
    this.setData({ showVisitorSheet: true })
  },

  closeVisitorSheet: function () {
    this.setData({ showVisitorSheet: false })
  },

  preventTouchMove: function () {
    // 阻止底层页面滚动穿透
  },

  onVisitorTap: function (e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const visitorUserId = dataset.userId
    if (!visitorUserId) return
    this.setData({ showVisitorSheet: false })
    wx.navigateTo({
      url: `/pages/user-home/user-home?userId=${encodeURIComponent(visitorUserId)}`
    })
  },

  loadProfileAndPosts: async function (isRefresh = false) {
    let { userId, maskId, options } = this.data

    // 若 userId 与 maskId 均为空，自动兜底尝试获取当前登录用户
    if (!userId && !maskId) {
      if (app.userInfo && (app.userInfo.userId || app.userInfo._id)) {
        userId = app.userInfo.userId || app.userInfo._id
      } else {
        try {
          const u = await userService.ensureUser()
          if (u) userId = u.userId || u._id || ''
        } catch (_) {}
      }
      this.setData({ userId })
    }

    if (isRefresh) {
      this.setData({
        isLoading: true,
        noMore: false,
        page: 0
      })
    } else {
      if (this.data.isLoadingMore || this.data.noMore) return
      this.setData({ isLoadingMore: true })
    }

    try {
      // 1. 加载用户公开资料 (仅在首次或刷新时加载)
      if (isRefresh || !this.data.profile) {
        const profile = await userService.getPublicUserProfile(userId, {
          maskId: maskId,
          maskName: options && options.maskName,
          maskAvatar: options && options.maskAvatar,
          schoolId: options && options.schoolId
        })
        if (profile) {
          const rawSchool = profile.schoolId || profile.homeSchoolId || '';
          profile.schoolLabel = rawSchool ? utils.getSchoolLabel(rawSchool) : '梅院';
        }
        const isOwnProfile = checkIsOwnProfile(userId, maskId, profile)
        const recentVisitors = (Array.isArray(profile.recentVisitors) ? profile.recentVisitors : [])
          .map(v => this.formatVisitorItem(v))
          .filter(Boolean)
        const visitorCount = typeof profile.visitorCount === 'number' ? profile.visitorCount : recentVisitors.length

        const popularity = profile.popularity || (visitorCount > 0 ? visitorCount * 2 + 5 : 7)

        this.setData({
          profile: profile || {},
          isOwnProfile,
          recentVisitors,
          visitorCount,
          popularity
        })

        // 仅在他人主页且非马甲主页时，静默记录访问足迹
        if (!isOwnProfile && userId && !maskId) {
          const currentSchoolId = (options && options.schoolId) || (app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''
          userService.recordProfileVisit(userId, currentSchoolId).then(res => {
            if (res && res.success && Array.isArray(res.recentVisitors)) {
              const count = typeof res.visitorCount === 'number' ? res.visitorCount : res.recentVisitors.length
              this.setData({
                recentVisitors: res.recentVisitors.map(v => this.formatVisitorItem(v)).filter(Boolean),
                visitorCount: count,
                popularity: count > 0 ? count * 2 + 5 : 7
              })
            }
          }).catch(() => {})
        }

        // 动态设置导航栏标题
        if (profile && profile.username) {
          const displayTitle = safeDecode(profile.username)
          wx.setNavigationBarTitle({
            title: `${displayTitle} 的主页`
          })
        }
      }

      // 2. 加载公开帖子列表
      const skip = isRefresh ? 0 : this.data.posts.length
      const limit = this.data.pageSize

      const newPosts = await userService.getPublicUserPosts(userId, {
        maskId: maskId,
        skip: skip,
        limit: limit
      })

      const posts = isRefresh ? newPosts : this.data.posts.concat(newPosts)
      const noMore = newPosts.length < limit

      this.setData({
        posts: posts,
        isLoading: false,
        isLoadingMore: false,
        noMore: noMore
      })
    } catch (err) {
      console.error('加载公开主页失败:', err)
      this.setData({
        isLoading: false,
        isLoadingMore: false
      })
    } finally {
      wx.stopPullDownRefresh()
    }
  },

  onPullDownRefresh: function () {
    this.loadProfileAndPosts(true)
  },

  onReachBottom: function () {
    if (!this.data.noMore && !this.data.isLoading && !this.data.isLoadingMore) {
      this.loadProfileAndPosts(false)
    }
  },

  previewAvatar: function () {
    const avatar = this.data.profile && this.data.profile.userphoto
    if (avatar) {
      wx.previewImage({
        urls: [avatar],
        current: avatar
      })
    }
  },

  toUserSettings: function () {
    wx.navigateTo({
      url: '/pages/my/set/set'
    })
  },

  // 马甲身份管理面板（在我的主页内切换主身份/马甲主页或创建新马甲）
  toMaskManagement: function () {
    const user = (app && app.userInfo) || null
    const currentUserId = (user && (user.userId || user._id)) || ''
    if (!user || !currentUserId) {
      wx.showToast({ title: '请先登录', icon: 'none' })
      return
    }
    const info = identityService.buildIdentities(user)
    const masks = info.masks || []
    const itemList = ['查看我的真实公开主页']
    masks.forEach((m) => {
      itemList.push(`查看马甲: ${m.nickname}`)
    })
    if (masks.length < 2) {
      itemList.push('+ 创建新马甲身份')
    }

    wx.showActionSheet({
      itemList: itemList,
      success: (res) => {
        const tapIdx = res.tapIndex
        if (tapIdx === 0) {
          this.setData({
            userId: currentUserId,
            maskId: '',
            isOwnProfile: true,
            profile: null,
            options: { userId: currentUserId }
          })
          this.loadProfileAndPosts(true)
        } else if (tapIdx <= masks.length) {
          const selectedMask = masks[tapIdx - 1]
          this.setData({
            userId: '',
            maskId: selectedMask.identityId,
            isOwnProfile: true,
            profile: null,
            options: {
              maskId: selectedMask.identityId,
              maskName: selectedMask.nickname,
              maskAvatar: selectedMask.avatar
            }
          })
          this.loadProfileAndPosts(true)
        } else {
          identityService.createMask(user).then(() => {
            wx.showToast({ title: '马甲创建成功', icon: 'success' })
          }).catch(err => {
            wx.showToast({ title: (err && err.message) || '创建失败', icon: 'none' })
          })
        }
      }
    })
  },

  // 帖子事件代理
  onPostTap: function (e) {
    const { item } = e.detail
    if (!item || !item._id) return

    const schoolId = utils.getPostSchoolId(item) ||
      (this.data.profile && this.data.profile.schoolId) ||
      (app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || 'tjarts'

    wx.navigateTo({
      url: utils.getPostTargetUrl({
        postId: item._id,
        postType: item.postType || 'ss',
        schoolId: schoolId,
        source: 'user_home'
      })
    })
  },

  onPostTopicTap: function (e) {
    const { choosetitle } = e.detail
    if (!choosetitle) return
    wx.navigateTo({
      url: `/pages/plate1/plate1?choosetitle=${encodeURIComponent(choosetitle)}`
    })
  },

  onPostLike: function (e) {
    const { item, index } = e.detail
    if (!item || !item._id) return

    this._likeLocks = this._likeLocks || {}
    if (this._likeLocks[item._id]) return
    this._likeLocks[item._id] = true

    const schoolId = utils.getPostSchoolId(item) ||
      (this.data.profile && this.data.profile.schoolId) ||
      (app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''

    const originalLove = !!item.love
    const originalCount = (item.ss_xx && Number(item.ss_xx.dianzannb)) || 0
    const newLove = !originalLove
    const newCount = newLove ? originalCount + 1 : Math.max(0, originalCount - 1)

    const keyLove = `posts[${index}].love`
    const keyCount = `posts[${index}].ss_xx.dianzannb`
    this.setData({
      [keyLove]: newLove,
      [keyCount]: newCount
    })

    return postService.toggleLike({
      id: item._id,
      schoolId: schoolId,
      type: 'ss'
    }).then(res => {
      if (!res || res.success === false) {
        this.setData({
          [keyLove]: originalLove,
          [keyCount]: originalCount
        })
        wx.showToast({ title: (res && res.errMsg) || '点赞失败', icon: 'none' })
      }
    }).catch(err => {
      console.error('点赞请求失败:', err)
      this.setData({
        [keyLove]: originalLove,
        [keyCount]: originalCount
      })
      wx.showToast({ title: '网络异常，点赞失败', icon: 'none' })
    }).finally(() => {
      delete this._likeLocks[item._id]
    })
  },

  onPostFavorite: function (e) {
    const { item, index } = e.detail
    if (!item || !item._id) return

    this._favLocks = this._favLocks || {}
    if (this._favLocks[item._id]) return
    this._favLocks[item._id] = true

    const schoolId = utils.getPostSchoolId(item) ||
      (this.data.profile && this.data.profile.schoolId) ||
      (app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''

    const originalFav = !!item.isFavorite
    const newFav = !originalFav
    const keyFav = `posts[${index}].isFavorite`
    this.setData({ [keyFav]: newFav })

    return postService.toggleFavorite({
      id: item._id,
      schoolId: schoolId,
      postType: item.postType || 'ss'
    }).then(res => {
      if (!res || res.success === false) {
        this.setData({ [keyFav]: originalFav })
        wx.showToast({ title: (res && res.errMsg) || '收藏失败', icon: 'none' })
      } else {
        wx.showToast({ title: newFav ? '已收藏' : '已取消收藏', icon: 'none' })
      }
    }).catch(err => {
      console.error('收藏失败:', err)
      this.setData({ [keyFav]: originalFav })
      wx.showToast({ title: '网络异常，收藏失败', icon: 'none' })
    }).finally(() => {
      delete this._favLocks[item._id]
    })
  }
})
