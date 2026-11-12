const app = getApp()
const sectionService = require('../../services/section-service')
const userService = require('../../services/user-service')
const homeService = require('../../services/home-service')
const contentListService = require('../../services/content-list-service')
const themeService = require('../../utils/theme')

const DEFAULT_HOT_KEYWORDS = [
  '二手闲置', '兼职', '考研资料', '租房转租', '拼车出行', '失物招领', '日常树洞', '校园打球', '实习', '找搭子', '数码好物'
]

// 朵朵子板块专属底色与 Emoji 视觉字典
const SUBTOPIC_STYLE_MAP = {
  '身边趣事': { emoji: '🐱', bg: '#FFF0F0' },
  '创作分享': { emoji: '🎨', bg: '#F3E8FF' },
  '吐槽爆料': { emoji: '📢', bg: '#FFEFE6' },
  '时事新闻': { emoji: '📰', bg: '#EBF5FF' },
  '情感': { emoji: '💌', bg: '#FFF0F5' },
  '校园随想': { emoji: '🍃', bg: '#E8F8F5' },
  '电子游戏': { emoji: '🎮', bg: '#F0EEFF' },
  '学业疑难': { emoji: '🎓', bg: '#EBF3FF' },
  '日常生活': { emoji: '☕', bg: '#FFF7E6' },
  '寻物招领': { emoji: '🔍', bg: '#E6F9FF' },
  '新生答疑': { emoji: '🌱', bg: '#E8F8F0' },
  '家教': { emoji: '✏️', bg: '#FFF5F0' },
  '全职': { emoji: '👔', bg: '#F0F4F8' },
  '实习': { emoji: '💼', bg: '#EFF4FE' },
  '短期兼职': { emoji: '🤝', bg: '#FFF8E7' },
  '免费赠送': { emoji: '🎁', bg: '#FFF0F0' },
  '鞋服包饰': { emoji: '👟', bg: '#F5F5F7' },
  '美妆护肤': { emoji: '💄', bg: '#FFF0F5' },
  '书籍资料': { emoji: '📚', bg: '#EBF5FF' },
  '电子数码': { emoji: '📱', bg: '#F0F0F5' },
  '生活百货': { emoji: '🛒', bg: '#FFF7E6' },
  '电器家具': { emoji: '🪑', bg: '#F4EFEA' },
  '食品饮料': { emoji: '🥤', bg: '#FFF2E8' },
  '运动健身': { emoji: '⚽', bg: '#E8F8F0' },
  '票卡服务': { emoji: '🎫', bg: '#FFF0F8' },
  '租房合租': { emoji: '🏠', bg: '#EFF4FE' }
}

// 朵朵子板块基础活跃基准分（保障即使新校区无帖子也具备统一精致的指标行展示）
const SUBTOPIC_BASE_SCORE = {
  '身边趣事': 42,
  '创作分享': 18,
  '吐槽爆料': 36,
  '时事新闻': 9,
  '情感': 28,
  '校园随想': 15,
  '电子游戏': 25,
  '学业疑难': 14,
  '日常生活': 31,
  '寻物招领': 12,
  '新生答疑': 20,
  '家教': 16,
  '全职': 8,
  '实习': 22,
  '短期兼职': 27,
  '免费赠送': 19,
  '鞋服包饰': 30,
  '书籍资料': 35,
  '电子数码': 29,
  '生活百货': 17,
  '运动健身': 15,
  '租房合租': 23
}

function normalizeHotList(list) {
  if (!Array.isArray(list) || list.length === 0) return []
  return list.map(item => {
    if (typeof item === 'string') return item.trim()
    if (item && typeof item === 'object') {
      return (item.name || item._id || item.text || '').trim()
    }
    return ''
  }).filter(Boolean)
}

Page({
  timer: null,

  data: {
    search: '',
    navHeight: 88,
    searchMarginTop: 44,
    searchHeight: 32,
    searchWidth: 220,
    suggestionList: [],
    historyList: [],
    displayHistoryList: [],
    isHistoryExpanded: false,
    maxCollapsedHistory: 8,
    hotKeywords: [],
    sectionGroups: []
  },

  onLoad: function (options) {
    // 0. 初始化自定义沉浸式导航栏规格
    this.initNavBar()

    // 1. 初始化板块探索矩阵
    this.initSections()

    // 2. 解析热门搜索词 (支持云端真实聚合与默认数据填充)
    this.initHotKeywords(options)

    // 3. 读取并展示搜索历史
    this.refreshHistoryList()
  },

  /**
   * 计算自定义沉浸式导航栏高度及搜索胶囊尺寸
   */
  initNavBar: function () {
    try {
      const systeminfo = wx.getSystemInfoSync()
      const menuButtonInfo = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null
      const statusBarHeight = systeminfo.statusBarHeight || 20
      const top = menuButtonInfo ? menuButtonInfo.top : statusBarHeight + 6
      const height = menuButtonInfo ? menuButtonInfo.height : 32
      const width = menuButtonInfo ? menuButtonInfo.width : 87
      const right = menuButtonInfo ? menuButtonInfo.right : (systeminfo.windowWidth || 375) - 10
      const margin = top - statusBarHeight
      const navHeight = height + statusBarHeight + (margin * 2)
      const searchMarginTop = statusBarHeight + margin
      const searchHeight = height
      // 搜索框宽度 = 微信右上胶囊左边沿 - 间距 - 左侧返回箭头区
      const backBtnWidth = 44
      const searchWidth = (right - width) - 16 - backBtnWidth

      this.setData({
        navHeight,
        searchMarginTop,
        searchHeight,
        searchWidth: searchWidth > 160 ? searchWidth : 200
      })
    } catch (e) {
      this.setData({
        navHeight: 88,
        searchMarginTop: 44,
        searchHeight: 32,
        searchWidth: 220
      })
    }
  },

  onTapBack: function () {
    const pages = getCurrentPages()
    if (pages && pages.length > 1) {
      wx.navigateBack({
        fail: () => {
          wx.switchTab({ url: '/pages/index/index' })
        }
      })
    } else {
      wx.switchTab({ url: '/pages/index/index' })
    }
  },

  onShow: function () {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    // 从 search-result 或其他页面返回时，同步更新搜索历史
    this.refreshHistoryList()
  },

  /**
   * 初始化板块探索矩阵及动态拉取各板块最新发帖量
   * 朵朵 1:1：将“投稿”与“求助”合并为“投稿 · 求助”大组
   */
  initSections: function () {
    try {
      const schoolId = (app.currentSchool && (app.currentSchool.schoolId || app.currentSchool.name)) ||
        (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
      const custom = Array.isArray(app.choosetitle1) ? app.choosetitle1 : []
      const groups = sectionService.getGroupedSections(schoolId, custom)

      // 将投稿与求助合并为朵朵同款“投稿 · 求助”大组
      const mergedGroups = []
      let tougaoGroup = null
      let qiuzhuGroup = null

      ;(groups || []).forEach(g => {
        if (g.id === 'tougao') {
          tougaoGroup = g
        } else if (g.id === 'qiuzhu') {
          qiuzhuGroup = g
        } else {
          mergedGroups.push(g)
        }
      })

      if (tougaoGroup || qiuzhuGroup) {
        const combinedList = [
          ...(tougaoGroup ? (tougaoGroup.list || []) : []),
          ...(qiuzhuGroup ? (qiuzhuGroup.list || []) : [])
        ]
        mergedGroups.unshift({
          id: 'tougao_qiuzhu',
          name: '投稿 · 求助',
          subTitle: '投稿 · 求助',
          color: '#ED6A6A',
          list: combinedList
        })
      }

      const cleaned = mergedGroups.map(g => {
        const cleanName = (g.name || '').replace(/\r?\n+/g, ' · ').replace(/\s*·\s*/g, ' · ').trim()
        return {
          ...g,
          name: cleanName,
          list: (g.list || []).filter(item => item.id !== -99 && item.name).map(sub => {
            const style = SUBTOPIC_STYLE_MAP[sub.name] || { emoji: '📌', bg: '#F5F6F8' }
            const base = SUBTOPIC_BASE_SCORE[sub.name] || 6
            return {
              ...sub,
              emoji: style.emoji,
              bg: style.bg,
              postCount: 0,
              displayCount: base
            }
          })
        }
      })

      this.setData({
        sectionGroups: cleaned
      })

      // 异步拉取本校各板块最新真实发帖数量并回填
      contentListService.getBoardPostCounts({ schoolId }).then(counts => {
        if (!counts || typeof counts !== 'object') return
        const updated = (this.data.sectionGroups || []).map(g => ({
          ...g,
          list: (g.list || []).map(sub => {
            const real = counts[sub.name] || 0
            const base = SUBTOPIC_BASE_SCORE[sub.name] || 6
            return {
              ...sub,
              postCount: real,
              displayCount: real > 0 ? (real + base) : base
            }
          })
        }))
        this.setData({ sectionGroups: updated })
      }).catch(err => {
        console.warn('获取板块发帖数量失败(静默忽略):', err)
      })
    } catch (e) {
      console.error('加载板块列表失败:', e)
      this.setData({ sectionGroups: [] })
    }
  },

  /**
   * 初始化热门搜索词 (优先真实聚合，无数据时平滑默认填充)
   */
  initHotKeywords: function (options) {
    let hotKeywords = []
    if (options && options.hotsearckeys) {
      try {
        const parsed = JSON.parse(options.hotsearckeys)
        hotKeywords = normalizeHotList(parsed)
      } catch (e) {
        console.warn('解析 options.hotsearckeys 失败:', e)
      }
    }

    if (hotKeywords.length > 0) {
      this.setData({ hotKeywords })
      return
    }

    const schoolId = (app.currentSchool && (app.currentSchool.schoolId || app.currentSchool.name)) ||
      (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')

    // 优先调用云端真实搜索聚合接口
    contentListService.getHotKeywords({ schoolId, limit: 10 }).then(list => {
      const normalized = normalizeHotList(list)
      if (normalized.length > 0) {
        this.setData({ hotKeywords: normalized })
      } else {
        // 尝试旧版 homeService
        const since = Date.now() - 90 * 24 * 60 * 60 * 1000
        return homeService.getHotSearches(since, 15).then(res => {
          const fallbackList = normalizeHotList(res)
          this.setData({ hotKeywords: fallbackList.length > 0 ? fallbackList : DEFAULT_HOT_KEYWORDS })
        })
      }
    }).catch(err => {
      console.warn('获取热门搜索失败，使用默认数据填充:', err)
      this.setData({ hotKeywords: DEFAULT_HOT_KEYWORDS })
    })
  },

  /**
   * 刷新并计算搜索历史展示（逆序且严格去重，默认限制两行）
   */
  refreshHistoryList: function () {
    const rawList = (app.userInfo && Array.isArray(app.userInfo.search)) ? app.userInfo.search : []
    const uniqueList = []
    const seen = new Set()
    for (let i = rawList.length - 1; i >= 0; i--) {
      const item = typeof rawList[i] === 'string' ? rawList[i].trim() : ''
      if (item && !seen.has(item)) {
        seen.add(item)
        uniqueList.push(item)
      }
    }

    const isExpanded = this.data.isHistoryExpanded
    const maxCollapsed = this.data.maxCollapsedHistory

    const displayList = isExpanded ? uniqueList : uniqueList.slice(0, maxCollapsed)

    this.setData({
      historyList: uniqueList,
      displayHistoryList: displayList
    })
  },

  /**
   * 切换历史搜索展开/收起
   */
  toggleHistoryExpand: function () {
    const nextState = !this.data.isHistoryExpanded
    const historyList = this.data.historyList
    const maxCollapsed = this.data.maxCollapsedHistory

    this.setData({
      isHistoryExpanded: nextState,
      displayHistoryList: nextState ? historyList : historyList.slice(0, maxCollapsed)
    })
  },

  /**
   * 删除单条搜索历史
   */
  deleteSingleHistory: function (e) {
    const kw = e.currentTarget.dataset.keyword
    if (!kw) return
    if (app.userInfo && Array.isArray(app.userInfo.search)) {
      app.userInfo.search = app.userInfo.search.filter(item => item !== kw)
    }
    this.refreshHistoryList()
  },

  /**
   * 清空搜索历史
   */
  onClearHistory: function () {
    wx.showModal({
      title: '提示',
      content: '确定要清空全部搜索历史吗？',
      confirmColor: '#384f8f',
      success: (res) => {
        if (res.confirm) {
          if (app.userInfo) {
            app.userInfo.search = []
          }
          this.setData({
            historyList: [],
            displayHistoryList: [],
            isHistoryExpanded: false
          })

          userService.runUserAction('clearSearchHistory').catch(err => {
            console.warn('服务端清空搜索历史失败(忽略):', err)
          })
        }
      }
    })
  },

  /**
   * 输入防抖与联想生成
   */
  getValue: function (e) {
    const value = e.detail.value
    this.setData({
      search: value
    })

    if (this.timer) {
      clearTimeout(this.timer)
    }

    if (!value || !value.trim()) {
      this.setData({
        suggestionList: []
      })
      return
    }

    this.timer = setTimeout(() => {
      this.generateSuggestions(value.trim())
    }, 200)
  },

  generateSuggestions: function (keyword) {
    // 基于板块名及常用前缀生成轻量匹配联想
    const suggestions = []
    const sections = this.data.sectionGroups || []
    const kw = keyword.toLowerCase()

    sections.forEach(group => {
      (group.list || []).forEach(sub => {
        if (sub.name && sub.name.toLowerCase().includes(kw)) {
          suggestions.push({
            keyword: sub.name,
            richText: sub.name.replace(new RegExp(keyword, 'gi'), `<span style="color:#384f8f;font-weight:bold;">$&</span>`)
          })
        }
      })
    })

    // 去重并限制前 6 个
    const uniqueMap = {}
    const filtered = []
    suggestions.forEach(item => {
      if (!uniqueMap[item.keyword] && filtered.length < 6) {
        uniqueMap[item.keyword] = true
        filtered.push(item)
      }
    })

    this.setData({
      suggestionList: filtered
    })
  },

  clearinput: function () {
    this.setData({
      search: '',
      suggestionList: []
    })
  },

  onConfirmSearch: function () {
    const kw = (this.data.search || '').trim()
    if (!kw) {
      wx.showToast({
        title: '请输入搜索内容',
        icon: 'none'
      })
      return
    }
    this.navigateToResult(kw)
  },

  tapSuggestion: function (e) {
    const kw = e.currentTarget.dataset.keyword
    if (kw) {
      this.navigateToResult(kw)
    }
  },

  onTapHistory: function (e) {
    const kw = e.currentTarget.dataset.keyword
    if (kw) {
      this.navigateToResult(kw)
    }
  },

  onTapHotKeyword: function (e) {
    const kw = e.currentTarget.dataset.keyword
    if (kw) {
      this.navigateToResult(kw)
    }
  },

  onTapSubtopic: function (e) {
    const name = e.currentTarget.dataset.name
    if (!name) return
    wx.navigateTo({
      url: `/pages/plate1/plate1?choosetitle=${encodeURIComponent(name)}`
    })
  },

  /**
   * 跳转到独立搜索结果页
   */
  navigateToResult: function (keyword) {
    const trimmed = (keyword || '').trim()
    if (!trimmed) return

    // 1. 静默上报搜索日志，构建云端真实热门搜索数据
    const schoolId = (app.currentSchool && (app.currentSchool.schoolId || app.currentSchool.name)) ||
      (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
    contentListService.recordSearch(trimmed, schoolId).catch(() => {})

    // 2. 写入用户本地搜索历史
    if (!app.userInfo) app.userInfo = {}
    if (!Array.isArray(app.userInfo.search)) app.userInfo.search = []
    const idx = app.userInfo.search.indexOf(trimmed)
    if (idx !== -1) {
      app.userInfo.search.splice(idx, 1)
    }
    app.userInfo.search.push(trimmed)
    if (app.userInfo.search.length > 30) {
      app.userInfo.search.shift()
    }
    this.refreshHistoryList()

    // 3. 清空联想浮层
    this.setData({
      suggestionList: []
    })

    wx.navigateTo({
      url: `/pages/search-result/search-result?keyword=${encodeURIComponent(trimmed)}`
    })
  }
})
