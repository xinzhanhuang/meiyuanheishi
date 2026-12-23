const app = getApp()
const { DEFAULT_SCHOOL_ID } = require('../../config/schools')
const userService = require('../../services/user-service')
const ccService = require('../../services/consciousness-code-service')
const postService = require('../../services/post-service')
const identityService = require('../../services/identity-service')
const adminService = require('../../services/admin-service')
const identityMaskSheet = require('../../utils/identity-mask-sheet')
const createIdentityMaskMethods = (identityMaskSheet && typeof identityMaskSheet.createIdentityMaskMethods === 'function')
  ? identityMaskSheet.createIdentityMaskMethods
  : () => ({})
const utils = require('../../utils/util')
const themeService = require('../../utils/theme')
const feedInteraction = require('../../utils/post-feed-interaction')

const feedInitialData = (feedInteraction && typeof feedInteraction.getFeedInitialData === 'function')
  ? feedInteraction.getFeedInitialData()
  : {}
const feedMethods = (feedInteraction && typeof feedInteraction.createFeedInteraction === 'function')
  ? feedInteraction.createFeedInteraction({ listKey: 'posts' })
  : {}

// 个人主页顶部导航栏采用与头像用户名区域（.profile-card）完全相同的底色，并去除标题文字
const PROFILE_CARD_GREY = '#6c7381'
const PROFILE_CARD_DARK = '#3b4049'

function applyUserHomeNavStyle() {
  if (typeof wx !== 'undefined') {
    if (typeof wx.setNavigationBarColor === 'function') {
      try {
        const isDark = Boolean(themeService && typeof themeService.isDarkMode === 'function' && themeService.isDarkMode())
        wx.setNavigationBarColor({
          frontColor: '#ffffff',
          backgroundColor: isDark ? PROFILE_CARD_DARK : PROFILE_CARD_GREY
        })
      } catch (_) {}
    }
    if (typeof wx.setNavigationBarTitle === 'function') {
      try {
        wx.setNavigationBarTitle({
          title: ''
        })
      } catch (_) {}
    }
  }
}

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

function resolveEducationText(profile) {
  if (!profile) return ''
  let dept = String(profile.department || profile.college || '').trim()
  if (!dept && Array.isArray(profile.zhuanye) && profile.zhuanye.length > 0) {
    dept = String(profile.zhuanye[0] || '').trim()
  }

  // 若 dept 本身已是完整学历状态（如“本科在读”“已毕业校友”），直接返回避免拼出“本科在读 ｜ 在读”
  if (dept && (dept.includes('在读') || dept.includes('毕业'))) {
    return dept
  }

  const rawEdu = String(profile.educationLevel || '').trim()
  let status = ''
  if (profile.isGraduated === true) {
    status = '毕业'
  } else if (rawEdu) {
    status = rawEdu.includes('毕业') ? '毕业' : '在读'
  } else if (profile.grade) {
    status = String(profile.grade).includes('毕业') ? '毕业' : '在读'
  } else if (Array.isArray(profile.zhuanye) && profile.zhuanye.length > 1) {
    const rawG = String(profile.zhuanye[1] || '')
    status = rawG.includes('毕业') ? '毕业' : (rawG ? '在读' : '')
  } else if (profile.isCampusVerified) {
    status = '在读'
  }

  if (dept && status) {
    return `${dept} ｜ ${status}`
  }
  if (dept) return dept
  if (rawEdu) return rawEdu
  if (status) return status
  return ''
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

const VISIBILITY_MAP = {
  all: '全部公开',
  half_year: '半年可见',
  three_months: '三个月可见',
  three_days: '三天可见',
  private: '仅自己可见'
}

Page({
  data: {
    ...feedInitialData,
    theme: null,
    themeStyle: '',
    userId: '',
    maskId: '',
    isOwnProfile: false,
    profile: null,
    postVisibility: 'all',
    visibilityLabel: '仅自己可见',
    posts: [],
    isLoading: true,
    isLoadingMore: false,
    noMore: false,
    pageSize: 20,
    recentVisitors: [],
    visitorCount: 0,
    popularity: 7,
    showVisitorSheet: false,
    canRestrictUser: false,
    canFreezeUser: false,
    showUserRestrictionModal: false,
    showPostModerationModal: false,
    moderationActivePost: null,
    restrictionTargetUserId: '',
    restrictionTargetUser: null,

    // 个人意识代码卡片与半屏代码墙状态
    consciousnessAllList: [],
    sharedConsciousnessCount: 0,
    showConsciousnessWall: false,
    activeCodeEncyclopedia: null,

    // 切换账号抽屉与创建马甲状态
    showIdentitySheet: false,
    activeIdentity: null,
    primaryIdentity: null,
    maskList: [],
    showCreateMaskModal: false,
    newMaskNickname: '',
    newMaskAvatar: '',
    selectedEmoji: '',
    emojiPickerList: [],
    createMaskLoading: false
  },

  checkIsOwnProfile: checkIsOwnProfile,

  applyUserHomeNavStyle: applyUserHomeNavStyle,

  onLoad: function (options) {
    try {
      if (themeService && typeof themeService.applyThemeToPage === 'function') {
        themeService.applyThemeToPage(this)
      }
    } catch (_) {}
    applyUserHomeNavStyle()
    if (typeof this._bindThemeSubscription === 'function') {
      this._bindThemeSubscription()
    }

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
    try {
      if (themeService && typeof themeService.applyThemeToPage === 'function') {
        themeService.applyThemeToPage(this)
      }
    } catch (_) {}
    applyUserHomeNavStyle()
    if (this.data.isOwnProfile && this.data.userId) {
      userService.getPublicUserProfile(this.data.userId, {
        maskId: this.data.maskId,
        maskName: this.data.options && this.data.options.maskName,
        maskAvatar: this.data.options && this.data.options.maskAvatar,
        schoolId: this.data.options && this.data.options.schoolId
      }).then(profile => {
        if (profile) {
          if (profile.isSelf || this.data.isOwnProfile) {
            const storedShowPersonal = typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' ? wx.getStorageSync('showPersonalInfo') : undefined
            if (typeof storedShowPersonal === 'boolean') {
              profile.showPersonalInfo = storedShowPersonal
            } else if (app.userInfo && typeof app.userInfo.showPersonalInfo === 'boolean') {
              profile.showPersonalInfo = app.userInfo.showPersonalInfo
            }

            const storedShowId = typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' ? wx.getStorageSync('showIdOnProfile') : undefined
            if (typeof storedShowId === 'boolean') {
              profile.showIdOnProfile = storedShowId
            } else if (app.userInfo && typeof app.userInfo.showIdOnProfile === 'boolean') {
              profile.showIdOnProfile = app.userInfo.showIdOnProfile
            }

            if (profile.showPersonalInfo === false) {
              profile.gender = '保密'
              profile.hometown = ''
              profile.consciousnessCodes = []
            }
          }

          const rawSchool = profile.schoolId || profile.homeSchoolId || ''
          profile.schoolLabel = profile.schoolName || (rawSchool ? utils.getSchoolLabel(rawSchool) : '梅院')
          if (Array.isArray(profile.zhuanye) && profile.zhuanye.length > 0) {
            profile.zhuanyeText = profile.zhuanye.join(' · ')
          }
          profile.educationText = resolveEducationText(profile)
          const visibility = profile.postVisibility || 'all'
          const recentVisitors = (Array.isArray(profile.recentVisitors) ? profile.recentVisitors : [])
            .map(v => this.formatVisitorItem(v))
            .filter(Boolean)
          const visitorCount = typeof profile.visitorCount === 'number' ? profile.visitorCount : recentVisitors.length
          const popularity = profile.popularity || (visitorCount > 0 ? visitorCount * 2 + 5 : 7)
          this.setData({
            profile,
            postVisibility: visibility,
            visibilityLabel: VISIBILITY_MAP[visibility] || '全部公开',
            recentVisitors,
            visitorCount,
            popularity
          })
          // 同步刷新个人意识代码展示列表（编辑返回后立即生效）
          this._syncConsciousnessCodes(profile, true)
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
      visitorAvatar: item.visitorAvatar || '/images/message/touxiang1.png',
      visitorGender: item.visitorGender || '保密',
      timeText: this.formatVisitorTime(item.visitedAt),
      count: item.visitCount || 1
    }
  },

  openVisitorSheet: function () {
    this.setData({ showVisitorSheet: true })
    const targetId = (this.data.profile && this.data.profile.userId) || this.data.userId || ''
    const maskId = this.data.maskId || ''
    if ((targetId || maskId) && typeof userService.getPublicUserProfile === 'function') {
      userService.getPublicUserProfile(targetId, {
        maskId: maskId,
        maskName: this.data.options && this.data.options.maskName,
        maskAvatar: this.data.options && this.data.options.maskAvatar,
        schoolId: this.data.options && this.data.options.schoolId
      }).then(profile => {
        if (!profile) return
        const recentVisitors = (Array.isArray(profile.recentVisitors) ? profile.recentVisitors : [])
          .map(v => this.formatVisitorItem(v))
          .filter(Boolean)
        const visitorCount = typeof profile.visitorCount === 'number' ? profile.visitorCount : recentVisitors.length
        const popularity = profile.popularity || (visitorCount > 0 ? visitorCount * 2 + 5 : 7)
        this.setData({ recentVisitors, visitorCount, popularity })
      }).catch(() => {})
    }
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
        noMore: false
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
          const isOwn = checkIsOwnProfile(userId, maskId, profile)
          if (profile.isSelf || isOwn) {
            const storedShowPersonal = typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' ? wx.getStorageSync('showPersonalInfo') : undefined
            if (typeof storedShowPersonal === 'boolean') {
              profile.showPersonalInfo = storedShowPersonal
            } else if (app.userInfo && typeof app.userInfo.showPersonalInfo === 'boolean') {
              profile.showPersonalInfo = app.userInfo.showPersonalInfo
            }

            const storedShowId = typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' ? wx.getStorageSync('showIdOnProfile') : undefined
            if (typeof storedShowId === 'boolean') {
              profile.showIdOnProfile = storedShowId
            } else if (app.userInfo && typeof app.userInfo.showIdOnProfile === 'boolean') {
              profile.showIdOnProfile = app.userInfo.showIdOnProfile
            }

            if (profile.showPersonalInfo === false) {
              profile.gender = '保密'
              profile.hometown = ''
              profile.consciousnessCodes = []
            }
          }

          const rawSchool = profile.schoolId || profile.homeSchoolId || '';
          profile.schoolLabel = profile.schoolName || (rawSchool ? utils.getSchoolLabel(rawSchool) : '梅院');
          if (Array.isArray(profile.zhuanye) && profile.zhuanye.length > 0) {
            profile.zhuanyeText = profile.zhuanye.join(' · ')
          }
          profile.educationText = resolveEducationText(profile)
        }
        const isOwnProfile = checkIsOwnProfile(userId, maskId, profile)
        const recentVisitors = (Array.isArray(profile.recentVisitors) ? profile.recentVisitors : [])
          .map(v => this.formatVisitorItem(v))
          .filter(Boolean)
        const visitorCount = typeof profile.visitorCount === 'number' ? profile.visitorCount : recentVisitors.length

        const popularity = profile.popularity || (visitorCount > 0 ? visitorCount * 2 + 5 : 7)

        const visibility = (profile && profile.postVisibility) || 'all'
        const visibilityLabel = VISIBILITY_MAP[visibility] || '全部公开'

        this.setData({
          profile: profile || {},
          postVisibility: visibility,
          visibilityLabel: visibilityLabel,
          isOwnProfile,
          recentVisitors,
          visitorCount,
          popularity
        })

        // 异步解析个人意识代码（仅主身份且允许展示时生效，马甲严格隐藏）
        this._syncConsciousnessCodes(profile, isOwnProfile)

        const currentSchoolId = (options && options.schoolId) || (app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''
        // 非本人主页时静默记录访问足迹（包含普通主账号、AI 角色与马甲主页，各自独立统计）
        if (!isOwnProfile && (maskId || userId)) {
          const visitTargetUserId = maskId ? '' : ((profile && profile.userId) || userId)
          userService.recordProfileVisit(visitTargetUserId, currentSchoolId, { maskId }).then(res => {
            if (res && res.success && Array.isArray(res.recentVisitors)) {
              const count = typeof res.visitorCount === 'number' ? res.visitorCount : res.recentVisitors.length
              this.setData({
                recentVisitors: res.recentVisitors.map(v => this.formatVisitorItem(v)).filter(Boolean),
                visitorCount: count,
                popularity: count > 0 ? count * 2 + 5 : 7
              })
            } else if (res && res.success === false) {
              console.warn('[user-home] recordProfileVisit rejected:', res.message || res)
            }
          }).catch(err => {
            console.warn('[user-home] recordProfileVisit failed:', err)
          })
        }

        // 仅在他人主页且非马甲主页时，校验管理处罚权限
        if (!isOwnProfile && userId && !maskId) {
          // 仅总部管理员或目标用户所在学校的大主持且具备 restrictUser 权限时展示【管理处罚】入口（含 AI 账号）
          const targetSchoolId = (profile && (profile.schoolId || profile.homeSchoolId)) || currentSchoolId || ''
          if (typeof adminService.getContextCached === 'function') {
            adminService.getContextCached().then(ctx => {
              const v2 = (ctx && ctx.v2) || {}
              const grant = (v2.schools || []).find(s => s.schoolId === targetSchoolId)
              const isHqAdmin = v2.isHqAdmin === true
              const isBigHost = !isHqAdmin && Boolean(grant && grant.role === 'big_host')
              const hasPerm = (perm) => typeof adminService.hasSchoolPermission === 'function'
                ? adminService.hasSchoolPermission(ctx, targetSchoolId, perm)
                : adminService.hasPermission(ctx && ctx.permissions, perm)
              const canRestrict = (isHqAdmin || isBigHost) && hasPerm('restrictUser')
              const canFreeze = (isHqAdmin || isBigHost) && hasPerm('emergencyFreeze')
              this.setData({ canRestrictUser: Boolean(canRestrict), canFreezeUser: Boolean(canFreeze) })
            }).catch(() => {})
          }
        }

        // 顶部导航栏与头像用户名区域保持一致的灰色背景，并去除标题文字
        applyUserHomeNavStyle()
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

  async _syncConsciousnessCodes(profile, isOwnProfile) {
    if (!profile || profile.isMask || profile.showPersonalInfo === false) {
      this.setData({
        consciousnessAllList: [],
        sharedConsciousnessCount: 0
      })
      return
    }
    const targetCodeIds = ccService.getUserCodeIds(profile)
    if (targetCodeIds.length === 0) {
      this.setData({
        consciousnessAllList: [],
        sharedConsciousnessCount: 0
      })
      return
    }
    const schoolId = profile.homeSchoolId || profile.schoolId || (app && app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''
    try {
      const catalog = await ccService.getCatalog(schoolId)
      const items = (catalog && Array.isArray(catalog.items)) ? catalog.items : []
      const selfCodes = (!isOwnProfile && app && app.userInfo) ? ccService.getUserCodeIds(app.userInfo) : []
      const { sharedCount, orderedList } = ccService.computeSharedCodes(targetCodeIds, selfCodes, items)
      this.setData({
        consciousnessAllList: orderedList,
        sharedConsciousnessCount: sharedCount
      })
    } catch (err) {
      console.warn('[user-home] 解析意识代码失败', err)
    }
  },

  onTapProfileMore: function () {
    if (!this.data.canRestrictUser || this.data.isOwnProfile || (this.data.profile && (this.data.profile.isSelf || this.data.profile.isMask))) {
      return
    }
    wx.showActionSheet({
      itemList: ['管理处罚'],
      itemColor: '#dd4f4f',
      success: (res) => {
        if (res && res.tapIndex === 0 && typeof this.openUserRestrictionModal === 'function') {
          this.openUserRestrictionModal()
        }
      }
    })
  },

  openConsciousnessWall: function () {
    if (!this.data.consciousnessAllList || this.data.consciousnessAllList.length === 0) return
    this.setData({ showConsciousnessWall: true })
  },

  closeConsciousnessWall: function () {
    this.setData({ showConsciousnessWall: false })
  },

  onTapCodeWord: function (e) {
    const codeId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
    if (!codeId) return
    const found = (this.data.consciousnessAllList || []).find(it => it.codeId === codeId)
    if (!found) return
    this.setData({ activeCodeEncyclopedia: found })
  },

  closeCodeEncyclopedia: function () {
    this.setData({ activeCodeEncyclopedia: null })
  },

  toEditConsciousnessCode: function () {
    this.setData({ showConsciousnessWall: false })
    const user = (app && app.userInfo) || null
    const profileStatus = (userService && typeof userService.checkRequiredProfile === 'function')
      ? userService.checkRequiredProfile(user)
      : { isComplete: true }
    if (!profileStatus.isComplete) {
      const content = profileStatus.missingText
        ? `设置个人意识代码前请先完善必填信息【${profileStatus.missingText}】`
        : '请先完善个人信息后再设置个人意识代码'
      wx.showModal({
        title: '提示',
        content,
        showCancel: true,
        confirmText: '去完善',
        confirmColor: '#384f8f',
        cancelText: '取消',
        cancelColor: '#8d8d8d',
        success(res) {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/my/set/set' })
          }
        }
      })
      return
    }
    wx.navigateTo({
      url: '/pages/my/consciousness-code/consciousness-code'
    })
  },

  openUserRestrictionModal: function () {
    const profile = this.data.profile || {}
    this.setData({
      showUserRestrictionModal: true,
      restrictionTargetUserId: this.data.userId,
      restrictionTargetUser: {
        userId: this.data.userId,
        name: profile.username || '校园同学',
        avatar: profile.userphoto || '/images/message/touxiang1.png',
        schoolName: profile.schoolLabel || profile.schoolName || ''
      }
    })
  },

  closeUserRestrictionModal: function () {
    this.setData({
      showUserRestrictionModal: false,
      restrictionTargetUserId: '',
      restrictionTargetUser: null
    })
  },

  // 同步并加载马甲与主身份数据
  loadIdentityState: function () {
    const user = (app && app.userInfo) || null
    if (!user) return
    const { primary, masks, all } = identityService.buildIdentities(user)
    let active = null
    if (this.data.maskId) {
      active = masks.find(m => m.identityId === this.data.maskId) || null
    }
    if (!active) {
      active = primary
    }
    this.setData({
      primaryIdentity: primary,
      maskList: masks,
      activeIdentity: active
    })
  },

  // 动态可见范围快捷设置（全部公开、半年可见、仅自己可见）
  onTapVisibilitySetting: function () {
    if (!this.data.isOwnProfile) return
    const itemList = ['全部公开', '半年可见', '仅自己可见']
    const valueList = ['all', 'half_year', 'private']
    wx.showActionSheet({
      itemList: itemList,
      success: async (res) => {
        const chosenValue = valueList[res.tapIndex]
        if (!chosenValue || chosenValue === this.data.postVisibility) return
        wx.showLoading({ title: '设置中...', mask: true })
        try {
          const updateRes = await userService.updateProfile({ postVisibility: chosenValue })
          wx.hideLoading()
          if (updateRes && updateRes.success) {
            const newLabel = VISIBILITY_MAP[chosenValue] || '全部公开'
            this.setData({
              postVisibility: chosenValue,
              visibilityLabel: newLabel
            })
            if (this.data.profile) {
              this.data.profile.postVisibility = chosenValue
            }
            if (app.userInfo) {
              app.userInfo.postVisibility = chosenValue
            }
            wx.showToast({ title: `已设为${newLabel}`, icon: 'success' })
          } else {
            wx.showToast({ title: '设置失败', icon: 'none' })
          }
        } catch (err) {
          wx.hideLoading()
          wx.showToast({ title: '设置失败', icon: 'none' })
        }
      }
    })
  },

  // 马甲身份管理面板（在我的主页内弹出切换账号半屏抽屉，复用统一马甲模块：openCreateMaskModal / randomizeMaskEmoji / submitCreateMask / deleteMaskItem）
  toMaskManagement: function () {
    const user = (app && app.userInfo) || null
    const currentUserId = (user && (user.userId || user._id)) || ''
    if (!user || !currentUserId) {
      wx.showToast({ title: '请先登录', icon: 'none' })
      return
    }
    const profileStatus = (userService && typeof userService.checkRequiredProfile === 'function')
      ? userService.checkRequiredProfile(user)
      : { isComplete: true }
    if (!profileStatus.isComplete) {
      const content = profileStatus.missingText
        ? `使用马甲前请先完善必填信息【${profileStatus.missingText}】`
        : '请先完善个人信息后再使用马甲功能'
      wx.showModal({
        title: '提示',
        content,
        showCancel: true,
        confirmText: '去完善',
        confirmColor: '#384f8f',
        cancelText: '取消',
        cancelColor: '#8d8d8d',
        success(res) {
          if (res.confirm) {
            wx.navigateTo({ url: '/pages/my/set/set' })
          }
        }
      })
      return
    }
    this.loadIdentityState()
    const { primary, all } = identityService.buildIdentities(user)
    const curMaskId = this.data.maskId || ''
    const matched = curMaskId
      ? all.find(item => item && item.identityId === curMaskId)
      : primary
    this.setData({
      activeIdentity: matched || primary,
      showIdentitySheet: true
    })
  },

  ...createIdentityMaskMethods({
    getApp: () => app,
    pageName: 'user-home',
    closeSheetOnCreate: false,
    createSuccessToast: '马甲创建成功',
    onSelectIdentityCustom(identityId) {
      const user = (app && app.userInfo) || null
      const currentUserId = (user && (user.userId || user._id)) || ''
      const { primary, all } = identityService.buildIdentities(user)
      const target = all.find(item => item.identityId === identityId) || primary

      if (target && target.identityId && typeof identityService.setActiveIdentityId === 'function') {
        identityService.setActiveIdentityId(target.identityId)
      }

      this.setData({
        activeIdentity: target,
        showIdentitySheet: false
      })

      if (target.isPrimary) {
        this.setData({
          userId: currentUserId,
          maskId: '',
          isOwnProfile: true,
          profile: null,
          options: { userId: currentUserId }
        })
        this.loadProfileAndPosts(true)
        wx.showToast({ title: '已切换为主号主页', icon: 'none' })
      } else {
        this.setData({
          userId: '',
          maskId: target.identityId,
          isOwnProfile: true,
          profile: null,
          options: {
            maskId: target.identityId,
            maskName: target.nickname,
            maskAvatar: target.avatar
          }
        })
        this.loadProfileAndPosts(true)
        wx.showToast({ title: `已切换为马甲: ${target.nickname}`, icon: 'none' })
      }
    },
    onAfterDeleteMask(identityId) {
      if (this.data.maskId === identityId) {
        const currentUserId = (app && app.userInfo && (app.userInfo.userId || app.userInfo._id)) || ''
        this.setData({
          userId: currentUserId,
          maskId: '',
          isOwnProfile: true,
          profile: null,
          options: { userId: currentUserId }
        })
        this.loadProfileAndPosts(true)
      }
    }
  }),

  // 帖子事件代理
  onPostTap: function (e) {
    const { item } = e.detail
    if (!item || !item._id) return

    const schoolId = utils.getPostSchoolId(item) ||
      (this.data.profile && this.data.profile.schoolId) ||
      (app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || ''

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

  // 引入统一的信息流交互能力 (点赞/收藏/马住/更多操作/举报/删除/置顶等)
  ...feedMethods,

  onShareAppMessage: function () {
    const post = this._lastSharePost
    if (post && post._id) {
      const nr = (post.ss_xx && post.ss_xx.nr) || '集美Hi市校园动态'
      const title = nr.length > 30 ? nr.substring(0, 30) + '...' : nr
      return {
        title: title,
        path: utils.getPostTargetUrl({ postId: post._id, postType: post.postType || 'ss', schoolId: post.schoolId })
      }
    }
    const name = (this.data.profile && this.data.profile.nickname) || '同学的主页'
    return {
      title: `${name} 的校园主页`,
      path: `/pages/user-home/user-home?userId=${encodeURIComponent(this.data.userId || '')}`
    }
  },

  onUnload: function () {
    if (typeof this._unbindThemeSubscription === 'function') {
      this._unbindThemeSubscription()
    }
  },

  _bindThemeSubscription: function () {
    if (this._themeUnsubscribe) return
    if (themeService && typeof themeService.subscribeThemeChange === 'function') {
      this._themeUnsubscribe = themeService.subscribeThemeChange((newTheme) => {
        try {
          this.setData({
            theme: newTheme,
            themeStyle: themeService.getThemeCssVariables(newTheme)
          })
          applyUserHomeNavStyle()
        } catch (_) {}
      })
    }
  },

  _unbindThemeSubscription: function () {
    if (this._themeUnsubscribe) {
      try {
        this._themeUnsubscribe()
      } catch (_) {}
      this._themeUnsubscribe = null
    }
  }
})
