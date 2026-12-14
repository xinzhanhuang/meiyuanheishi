const app = getApp()
const utils = require('../../utils/util')
const contentListService = require('../../services/content-list-service')
const themeService = require('../../utils/theme')

// 朵朵风格预设热门版块视觉与元数据（降级与补齐用）
const DEFAULT_HOT_TOPICS = [
  {
    name: '日常生活',
    emoji: '⚠️',
    bgGradient: 'linear-gradient(135deg, #ffe066 0%, #ffd13b 100%)',
    baseScore: 4532,
    defaultPreview: '有知道今天北食堂几点关门的学友吗？'
  },
  {
    name: '学业疑难',
    emoji: '🎓',
    bgGradient: 'linear-gradient(135deg, #ffc0c8 0%, #ffa3b0 100%)',
    baseScore: 1502,
    defaultPreview: '求问，拿了国励，三奖和一个比三奖高的校奖能同时拿吗？'
  },
  {
    name: '身边趣事',
    emoji: '🐱',
    bgGradient: 'linear-gradient(135deg, #ffd8a8 0%, #ffc078 100%)',
    baseScore: 1199,
    defaultPreview: '西区草坪偶遇一只超级不怕人的大橘猫，太可爱了！'
  },
  {
    name: '租房合租',
    emoji: '🏠',
    bgGradient: 'linear-gradient(135deg, #d3f9d8 0%, #b2f2bb 100%)',
    baseScore: 886,
    defaultPreview: '个人转租｜独卫朝南一居室，近地铁站无中介费'
  },
  {
    name: '电子游戏',
    emoji: '🎮',
    bgGradient: 'linear-gradient(135deg, #d0ebff 0%, #a5d8ff 100%)',
    baseScore: 754,
    defaultPreview: '今晚王者荣耀五排缺一个打野，有无上分车队~'
  }
]

// 板块视觉与 Emoji 映射字典
const TOPIC_STYLE_MAP = {
  '日常生活': { emoji: '⚠️', bgGradient: 'linear-gradient(135deg, #ffe066 0%, #ffd13b 100%)' },
  '学业疑难': { emoji: '🎓', bgGradient: 'linear-gradient(135deg, #ffc0c8 0%, #ffa3b0 100%)' },
  '身边趣事': { emoji: '🐱', bgGradient: 'linear-gradient(135deg, #ffd8a8 0%, #ffc078 100%)' },
  '租房合租': { emoji: '🏠', bgGradient: 'linear-gradient(135deg, #d3f9d8 0%, #b2f2bb 100%)' },
  '电子游戏': { emoji: '🎮', bgGradient: 'linear-gradient(135deg, #d0ebff 0%, #a5d8ff 100%)' },
  '吐槽爆料': { emoji: '📢', bgGradient: 'linear-gradient(135deg, #ffc9c9 0%, #ff922b 100%)' },
  '时事新闻': { emoji: '📰', bgGradient: 'linear-gradient(135deg, #e7f5ff 0%, #74c0fc 100%)' },
  '情感':     { emoji: '💌', bgGradient: 'linear-gradient(135deg, #fcc2d7 0%, #f06595 100%)' },
  '创作分享': { emoji: '🎨', bgGradient: 'linear-gradient(135deg, #eebefa 0%, #cc5de8 100%)' },
  '校园随想': { emoji: '🍃', bgGradient: 'linear-gradient(135deg, #e6fcf5 0%, #63e6be 100%)' },
  '寻物招领': { emoji: '🔍', bgGradient: 'linear-gradient(135deg, #fff3bf 0%, #fab005 100%)' },
  '新生答疑': { emoji: '🌱', bgGradient: 'linear-gradient(135deg, #d3f9d8 0%, #69db7c 100%)' },
  '书籍资料': { emoji: '📚', bgGradient: 'linear-gradient(135deg, #dbe4ff 0%, #748ffc 100%)' },
  '电子数码': { emoji: '📱', bgGradient: 'linear-gradient(135deg, #e3fafc 0%, #3bc9db 100%)' },
  '家教':     { emoji: '✏️', bgGradient: 'linear-gradient(135deg, #ffe8cc 0%, #ffa94d 100%)' },
  '实习':     { emoji: '💼', bgGradient: 'linear-gradient(135deg, #d8f5a2 0%, #8ce99a 100%)' }
}

const DEFAULT_GRADIENT_POOL = [
  'linear-gradient(135deg, #ffe066 0%, #ffd13b 100%)',
  'linear-gradient(135deg, #ffc0c8 0%, #ffa3b0 100%)',
  'linear-gradient(135deg, #ffd8a8 0%, #ffc078 100%)',
  'linear-gradient(135deg, #d3f9d8 0%, #b2f2bb 100%)',
  'linear-gradient(135deg, #d0ebff 0%, #a5d8ff 100%)'
]

function getTopicVisual(name, index = 0) {
  if (TOPIC_STYLE_MAP[name]) {
    return TOPIC_STYLE_MAP[name]
  }
  return {
    emoji: '🔥',
    bgGradient: DEFAULT_GRADIENT_POOL[index % DEFAULT_GRADIENT_POOL.length]
  }
}


function formatFriendlyTime(timestamp) {
  if (!timestamp) return '近期'
  const time = Number(timestamp)
  if (isNaN(time) || time <= 0) return '近期'
  const diff = Date.now() - time
  if (diff < 60 * 1000) return '刚刚'
  if (diff < 3600 * 1000) return Math.floor(diff / (60 * 1000)) + '分钟前'
  if (diff < 24 * 3600 * 1000) return Math.floor(diff / (3600 * 1000)) + '小时前'
  if (diff < 7 * 24 * 3600 * 1000) return Math.floor(diff / (24 * 3600 * 1000)) + '天前'
  const date = new Date(time)
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

Page({
  data: {
    navTotalHeight: 64,
    showList: false,
    loadingHidden: false,
    activeAreaId: 'hotTen', // hotTen | hotTopic | hotHistory
    showSearchFab: true,
    topTenList: [],
    hotTopicList: [],
    historyList: [],
    hotReadMap: {}
  },

  onLoad: function () {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    try {
      const sys = wx.getWindowInfo ? wx.getWindowInfo() : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : { statusBarHeight: 20 })
      const statusBarHeight = sys.statusBarHeight || 20
      this.setData({ navTotalHeight: statusBarHeight + 44 })
    } catch (e) {}

    // 读取已读置灰记录
    try {
      const readIds = wx.getStorageSync('hot_read_ids') || []
      const map = {}
      readIds.forEach(id => { map[id] = true })
      this.setData({ hotReadMap: map })
    } catch (e) {}

    if (app.ensureCurrentUser) {
      app.ensureCurrentUser().catch(() => {})
    }

    this.loadAllData()

    setTimeout(() => {
      this.setData({
        showList: true,
        loadingHidden: true
      })
    }, 500)
  },

  onShow: function () {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}

    const activeSchoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) || (app.currentSchool && (app.currentSchool.id || app.currentSchool.schoolId)) || ''
    if (this._lastHotSchoolId && activeSchoolId && this._lastHotSchoolId !== activeSchoolId) {
      this._lastHotSchoolId = activeSchoolId
      this.loadAllData()
    } else {
      this._lastHotSchoolId = activeSchoolId
    }

    if (app.shuaxin) {
      this.loadAllData()
      app.shuaxin = false
    }
  },

  onPullDownRefresh: function () {
    this.loadAllData({ force: true }).finally(() => {
      wx.stopPullDownRefresh()
    })
  },

  // 页面滚动监听：对齐首页，上滑或到顶时展开双按钮，下滑浏览时收起为单按钮
  onPageScroll: function (e) {
    const scrollTop = Math.max(0, Number(e && e.scrollTop) || 0)
    const prevScrollTop = typeof this._lastScrollTop === 'number' ? this._lastScrollTop : 0
    const delta = scrollTop - prevScrollTop
    this._lastScrollTop = scrollTop

    let nextShowSearchFab = this.data.showSearchFab
    if (scrollTop <= 10) {
      nextShowSearchFab = true
    } else if (delta > 4) {
      nextShowSearchFab = false
    } else if (delta < -4) {
      nextShowSearchFab = true
    }

    if (nextShowSearchFab !== this.data.showSearchFab) {
      this.setData({
        showSearchFab: nextShowSearchFab
      })
    }
  },

  // 吸顶 Tab 点击：平滑锚点定位到对应的板块
  onTapAreaItem: function (e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    this.setData({ activeAreaId: id })

    if (wx.pageScrollTo) {
      wx.pageScrollTo({
        selector: `#${id}`,
        offsetTop: -50,
        duration: 250
      })
    }
  },

  // 一站式加载全部数据（校内十大 + 热门版块 + 历史热帖），15 分钟同校本地缓存，下拉刷新强制穿透
  loadAllData(options = {}) {
    const force = Boolean(options && options.force)
    const schoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) || (app.currentSchool && (app.currentSchool.id || app.currentSchool.schoolId)) || ''
    const HOT_RANK_CACHE_TTL_MS = 15 * 60 * 1000
    const cacheKey = schoolId ? `hot_rank_bundle_v1_${schoolId}` : ''
    const readMap = this.data.hotReadMap || {}

    if (!force && cacheKey && typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      try {
        const cached = wx.getStorageSync(cacheKey)
        if (cached && cached.savedAt && Date.now() - cached.savedAt < HOT_RANK_CACHE_TTL_MS) {
          const topTenList = Array.isArray(cached.topTenList)
            ? cached.topTenList.map(item => ({ ...item, hasRead: !!readMap[item._id], friendlyTime: formatFriendlyTime(item.time) }))
            : []
          const historyList = Array.isArray(cached.historyList)
            ? cached.historyList.map(item => ({ ...item, hasRead: !!readMap[item._id], friendlyTime: formatFriendlyTime(item.time) }))
            : []
          const hotTopicList = Array.isArray(cached.hotTopicList) ? cached.hotTopicList : []
          this.setData({ topTenList, hotTopicList, historyList })
          return Promise.resolve([topTenList, hotTopicList, historyList])
        }
      } catch (_) {}
    }

    const now = Date.now()
    const weekAgo = now - 7 * 24 * 3600 * 1000
    let fetchedTopTen = null
    let fetchedTopics = null
    let fetchedHistory = null

    // 1. 加载“校内十大”（7 天内评论数降序前 10 条）
    const p1 = contentListService.queryPosts({
      scope: 'hot',
      sort: 'comments',
      since: weekAgo,
      limit: 10,
      skip: 0
    }).then(res => {
      const rows = (res && Array.isArray(res.data)) ? res.data : []
      const curReadMap = this.data.hotReadMap || {}
      const topTenList = rows.map(item => {
        const itemObj = { ...item }
        itemObj.hasRead = !!curReadMap[itemObj._id]
        itemObj.friendlyTime = formatFriendlyTime(itemObj.time)
        return itemObj
      })
      fetchedTopTen = topTenList
      this.setData({ topTenList })
    }).catch(err => console.error('校内十大加载失败:', err))

    // 2. 加载“热门版块”（聚合统计或采用朵朵预设体系，并获取各版块最新一条帖子预览）
    const p2 = this.loadHotTopics().then(list => {
      if (Array.isArray(list)) fetchedTopics = list
      return list
    })

    // 3. 加载“历史热帖”（高评论精选热帖）
    const p3 = contentListService.queryPosts({
      scope: 'hot',
      sort: 'comments',
      since: 0,
      minComments: 10,
      limit: 10,
      skip: 0
    }).then(res => {
      const rows = (res && Array.isArray(res.data)) ? res.data : []
      const curReadMap = this.data.hotReadMap || {}
      const historyList = rows.map(item => {
        const itemObj = { ...item }
        itemObj.hasRead = !!curReadMap[itemObj._id]
        itemObj.friendlyTime = formatFriendlyTime(itemObj.time)
        return itemObj
      })
      fetchedHistory = historyList
      this.setData({ historyList })
    }).catch(err => console.error('历史热帖加载失败:', err))

    return Promise.all([p1, p2, p3]).then(res => {
      if (cacheKey && typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function' &&
          (Array.isArray(fetchedTopTen) || Array.isArray(fetchedTopics) || Array.isArray(fetchedHistory))) {
        try {
          wx.setStorageSync(cacheKey, {
            savedAt: Date.now(),
            topTenList: Array.isArray(fetchedTopTen) ? fetchedTopTen : (this.data.topTenList || []),
            hotTopicList: Array.isArray(fetchedTopics) ? fetchedTopics : (this.data.hotTopicList || []),
            historyList: Array.isArray(fetchedHistory) ? fetchedHistory : (this.data.historyList || [])
          })
        } catch (_) {}
      }
      return res
    })
  },

  // 真实动态板块加载与最新动态填充
  loadHotTopics() {
    const schoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''
    return contentListService.getHotBoards({ schoolId, limit: 5 }).then(list => {
      const realList = Array.isArray(list) ? list : []
      const usedNames = new Set(realList.map(item => item.name))

      // 若动态真实板块少于 5 个，从预设官方板块中平滑补齐
      const mergedList = [...realList]
      for (const def of DEFAULT_HOT_TOPICS) {
        if (mergedList.length >= 5) break
        if (!usedNames.has(def.name)) {
          mergedList.push({
            name: def.name,
            hotScore: def.baseScore,
            lastContent: def.defaultPreview,
            postCount: 0
          })
          usedNames.add(def.name)
        }
      }

      const formatted = mergedList.slice(0, 5).map((item, index) => {
        const visual = getTopicVisual(item.name, index)
        return {
          name: item.name,
          emoji: visual.emoji,
          bgGradient: visual.bgGradient,
          hotScore: item.hotScore || (100 - index * 10),
          lastContent: item.lastContent || '快来发布本版块的第一条动态吧~'
        }
      })

      this.setData({ hotTopicList: formatted })
      return formatted
    }).catch(err => {
      console.warn('获取真实热门板块失败，使用降级展示:', err)
      this.setData({ hotTopicList: DEFAULT_HOT_TOPICS })
    })
  },

  // 点击帖子跳转详情（已读置灰）
  toPostDetail: function (e) {
    const { item, index } = e.currentTarget.dataset
    if (!item || !item._id) return

    const postId = item._id
    item.hasRead = true

    const updatedMap = { ...(this.data.hotReadMap || {}) }
    updatedMap[postId] = true
    this.setData({ hotReadMap: updatedMap })

    try {
      const readIds = wx.getStorageSync('hot_read_ids') || []
      if (!readIds.includes(postId)) {
        readIds.unshift(postId)
        wx.setStorageSync('hot_read_ids', readIds.slice(0, 100))
      }
    } catch (e) {}

    const schoolId = utils.getPostSchoolId(item) || (app.getCurrentSchoolId && app.getCurrentSchoolId()) || ''
    const targetUrl = utils.getPostTargetUrl({
      id: postId,
      postId: postId,
      postType: 'ss',
      schoolId: schoolId,
      source: 'hot_rank'
    })

    wx.navigateTo({ url: targetUrl })
  },

  // 点击版块卡片跳转版块页面
  toTopicPage: function (e) {
    const name = e.currentTarget.dataset.name
    if (!name) return
    wx.navigateTo({
      url: `/pages/plate1/plate1?choosetitle=${encodeURIComponent(name)}`
    })
  },

  // 点击时光机
  onTapTimeMachine: function () {
    wx.showToast({
      title: '正在搭乘时光机…',
      icon: 'none',
      duration: 1000
    })
  },

  // 点击右下角搜索放大镜
  toSearchAndTopic: function () {
    wx.navigateTo({
      url: '/pages/plate4/plate4'
    })
  },

  // 点击回到首页
  goHome: function () {
    wx.switchTab({
      url: '/pages/index/index'
    })
  },

  changetitle: function (e) {
    const val = Number(e.currentTarget.dataset.value)
    const map = ['hotTen', 'hotTopic', 'hotHistory']
    const id = map[val] || 'hotTen'
    this.onTapAreaItem({ currentTarget: { dataset: { id } } })
  }
})
