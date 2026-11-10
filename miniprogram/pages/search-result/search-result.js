const app = getApp()
const utils = require('../../utils/util')
const userService = require('../../services/user-service')
const postListService = require('../../services/post-list-service')
const themeService = require('../../utils/theme')
const feedInteraction = require('../../utils/post-feed-interaction')

const feedInitialData = (feedInteraction && typeof feedInteraction.getFeedInitialData === 'function')
  ? feedInteraction.getFeedInitialData()
  : {}
const feedMethods = (feedInteraction && typeof feedInteraction.createFeedInteraction === 'function')
  ? feedInteraction.createFeedInteraction({ listKey: 'posts' })
  : {}

Page({
  data: {
    ...feedInitialData,
    keyword: '',
    searchedKeyword: '',
    hasSearched: false,
    inputFocus: false,
    navHeight: 88,
    searchMarginTop: 44,
    searchHeight: 32,
    backLeft: 8,
    backWidth: 32,
    searchLeft: 46,
    searchWidth: 220,
    schoolId: '',
    currentSort: 'time', // 'time' (最新) 或 'hot' (最热)
    // 轻量直观 3 大核心分类 (全部 / 动态帖子 / 校园派单)
    typeTabs: [
      { id: 'all', name: '全部' },
      { id: 'post', name: '动态帖子' },
      { id: 'order', name: '校园派单' }
    ],
    currentType: 'all',
    currentTypeName: '结果',
    suggestedKeywords: ['二手', '闲置', '拼车', '兼职', '考研', '四级'],
    posts: [],
    totalCount: null,
    isLoading: false,
    isLoadingMore: false,
    noMore: false,
    pageSize: 20
  },

  onLoad: function (options) {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    const schoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || 'tjarts'
    this.setData({ schoolId })
    this.initNavBar()

    // 异步拉取推荐热搜词用于空状态智能推荐
    postListService.getHotKeywords().then(list => {
      if (Array.isArray(list) && list.length > 0) {
        this.setData({ suggestedKeywords: list.slice(0, 8) })
      }
    }).catch(() => {})

    if (options && options.keyword) {
      const keyword = decodeURIComponent(options.keyword).trim()
      this.setData({
        keyword: keyword
      })
      if (keyword) {
        this.doSearch(true)
      }
    }
  },

  /**
   * 初始化沉浸式自定义导航栏尺寸 (对齐微信胶囊高度与水平轴，左右拉满)
   */
  initNavBar: function () {
    try {
      const systeminfo = wx.getSystemInfoSync()
      const menuButtonInfo = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null
      const statusBarHeight = systeminfo.statusBarHeight || 20
      const top = menuButtonInfo ? menuButtonInfo.top : statusBarHeight + 6
      const height = menuButtonInfo ? menuButtonInfo.height : 32
      const windowWidth = systeminfo.windowWidth || 375
      const capsuleLeft = menuButtonInfo ? menuButtonInfo.left : windowWidth - 95
      const margin = top - statusBarHeight
      const navHeight = height + statusBarHeight + (margin * 2)
      const searchMarginTop = top
      const searchHeight = height

      const backLeft = 8
      const backWidth = 32
      const searchLeft = backLeft + backWidth + 6
      const searchGap = 8
      const searchWidth = Math.max(capsuleLeft - searchLeft - searchGap, 160)

      this.setData({
        navHeight,
        searchMarginTop,
        searchHeight,
        backLeft,
        backWidth,
        searchLeft,
        searchWidth
      })
    } catch (e) {
      this.setData({
        navHeight: 88,
        searchMarginTop: 44,
        searchHeight: 32,
        backLeft: 8,
        backWidth: 32,
        searchLeft: 46,
        searchWidth: 220
      })
    }
  },

  onShow: function () {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
  },

  onInput: function (e) {
    this.setData({
      keyword: e.detail.value
    })
  },

  onClearInput: function () {
    this.setData({
      keyword: '',
      inputFocus: true
    })
  },

  onConfirmSearch: function () {
    const kw = (this.data.keyword || '').trim()
    if (!kw) {
      wx.showToast({
        title: '请输入搜索关键词',
        icon: 'none'
      })
      return
    }
    this.doSearch(true)
  },

  onNavigateBack: function () {
    const pages = getCurrentPages()
    if (pages && pages.length > 1) {
      wx.navigateBack({ delta: 1 })
    } else {
      wx.switchTab({ url: '/pages/index/index' })
    }
  },

  onTapSuggestedKeyword: function (e) {
    const kw = e.currentTarget.dataset.keyword
    if (!kw) return
    this.setData({
      keyword: kw
    }, () => {
      this.doSearch(true)
    })
  },

  /**
   * 点击 Tab 切换品类 (全部 / 动态帖子 / 校园派单)
   */
  onTapTab: function (e) {
    const type = e.currentTarget.dataset.type
    if (type === this.data.currentType) return
    const tab = this.data.typeTabs.find(t => t.id === type)
    this.setData({
      currentType: type,
      currentTypeName: tab ? (type === 'all' ? '结果' : tab.name) : '结果'
    }, () => {
      this.doSearch(true)
    })
  },

  /**
   * 选择排序方式 (最新 / 最热)
   */
  onSelectSortOption: function (e) {
    const sort = e.currentTarget.dataset.sort
    if (sort === this.data.currentSort) return

    this.setData({
      currentSort: sort
    }, () => {
      this.doSearch(true)
    })
  },

  // 兼容旧接口调用
  switchType: function (e) {
    this.onTapTab(e)
  },

  switchSort: function (e) {
    this.onSelectSortOption(e)
  },

  /**
   * 执行搜索
   * @param {boolean} isRefresh 是否重置刷新
   */
  doSearch: async function (isRefresh = false) {
    const rawKeyword = (this.data.keyword || this.data.searchedKeyword || '').trim()
    if (!rawKeyword) return

    if (isRefresh) {
      this.setData({
        isLoading: true,
        noMore: false
      })
    } else {
      if (this.data.isLoadingMore || this.data.noMore) return
      this.setData({
        isLoadingMore: true
      })
    }

    // 关键词处理：去除多余空白，传递纯净关键词
    const cleanKeyword = rawKeyword.replace(/\s+/g, ' ').trim()
    const sortParam = this.data.currentSort === 'hot' ? 'likes' : 'time'

    const skip = isRefresh ? 0 : this.data.posts.length
    const limit = this.data.pageSize

    const schoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || 'tjarts'

    try {
      let res
      try {
        res = await postListService.queryPosts({
          scope: 'globalSearch',
          keyword: cleanKeyword,
          sort: sortParam,
          contentType: this.data.currentType,
          schoolId: schoolId,
          skip: skip,
          limit: limit
        })
      } catch (queryErr) {
        // 容错降级：如果云端尚未部署最新代码或返回 INVALID_SORT，安全回退到 'time' 重新请求
        const errMsg = (queryErr && (queryErr.message || queryErr.errMsg)) || ''
        if (errMsg.includes('INVALID_SORT') && sortParam !== 'time') {
          console.warn('云端尚未支持该排序，已自动安全降级为 time 排序重试')
          res = await postListService.queryPosts({
            scope: 'globalSearch',
            keyword: cleanKeyword,
            sort: 'time',
            contentType: this.data.currentType,
            schoolId: schoolId,
            skip: skip,
            limit: limit
          })
        } else {
          throw queryErr
        }
      }

      let list = (res && res.data) ? res.data : []

      // 客户端降级排序保障：当选择最热且服务端按时间返回时，前端按点赞数降序重排
      if (this.data.currentSort === 'hot' && list.length > 1) {
        list = list.slice().sort((a, b) => {
          const countA = (a.ss_xx && (a.ss_xx.dianzannb || (Array.isArray(a.ss_xx.dianzanid) ? a.ss_xx.dianzanid.length : 0))) || 0
          const countB = (b.ss_xx && (b.ss_xx.dianzannb || (Array.isArray(b.ss_xx.dianzanid) ? b.ss_xx.dianzanid.length : 0))) || 0
          return countB - countA
        })
      }

      // 客户端品类过滤双保险
      if (this.data.currentType === 'order') {
        list = list.filter(item => Boolean(item.ss_xx && item.ss_xx.orderdetail && item.ss_xx.orderdetail.openlocationtitle))
      } else if (this.data.currentType === 'post') {
        list = list.filter(item => !Boolean(item.ss_xx && item.ss_xx.orderdetail && item.ss_xx.orderdetail.openlocationtitle))
      }

      const nextPosts = isRefresh ? list : this.data.posts.concat(list)
      const noMore = list.length < limit

      this.setData({
        posts: nextPosts,
        searchedKeyword: rawKeyword,
        hasSearched: true,
        isLoading: false,
        isLoadingMore: false,
        noMore: noMore
      })

      // 仅在首次或刷新成功后沉淀搜索历史
      if (isRefresh) {
        this.recordSearchHistory(rawKeyword)
      }
    } catch (err) {
      console.error('搜索帖子失败:', err)
      wx.showToast({
        title: '搜索异常，请稍后重试',
        icon: 'none'
      })
      this.setData({
        isLoading: false,
        isLoadingMore: false
      })
    } finally {
      wx.stopPullDownRefresh()
    }
  },

  /**
   * 沉淀历史搜索词
   */
  recordSearchHistory: function (keyword) {
    if (!keyword) return

    // 1. 本地全局状态同步
    if (!app.userInfo) {
      app.userInfo = {}
    }
    if (!Array.isArray(app.userInfo.search)) {
      app.userInfo.search = []
    }
    const idx = app.userInfo.search.indexOf(keyword)
    if (idx !== -1) {
      app.userInfo.search.splice(idx, 1)
    }
    app.userInfo.search.push(keyword)

    // 2. 异步同步服务端
    userService.runUserAction('recordSearch', { keyword: keyword }).catch(e => {
      console.warn('记录搜索历史失败(忽略):', e)
    })
  },

  onPullDownRefresh: function () {
    this.doSearch(true)
  },

  onReachBottom: function () {
    if (!this.data.noMore && !this.data.isLoading && !this.data.isLoadingMore) {
      this.doSearch(false)
    }
  },

  // 帖子列表事件代理
  onPostTap: function (e) {
    const { item } = e.detail
    if (!item || !item._id) return

    const schoolId = utils.getPostSchoolId(item) ||
      (app.getCurrentSchoolId && app.getCurrentSchoolId()) ||
      (app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) || 'tjarts'

    wx.navigateTo({
      url: utils.getPostTargetUrl({
        postId: item._id,
        postType: item.postType || 'ss',
        schoolId: schoolId,
        source: 'search'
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
      const nr = (post.ss_xx && post.ss_xx.nr) || '梅院黑市校园动态'
      const title = nr.length > 30 ? nr.substring(0, 30) + '...' : nr
      return {
        title: title,
        path: utils.getPostTargetUrl({ postId: post._id, postType: post.postType || 'ss', schoolId: post.schoolId })
      }
    }
    return {
      title: `梅院黑市搜索：${this.data.searchedKeyword || '校园内容'}`,
      path: `/pages/search-result/search-result?keyword=${encodeURIComponent(this.data.searchedKeyword || '')}`
    }
  },

  onPostAvatarLongPress: function (e) {
    const { item } = e.detail
    if (!item) return
    // 权限校验或提示
    if (!app.userInfo || !app.userInfo.userinfo || !app.userInfo.userinfo.login) {
      return
    }
    wx.showActionSheet({
      itemList: ['复制帖子ID', '举报该内容'],
      success: (res) => {
        if (res.tapIndex === 0) {
          wx.setClipboardData({ data: item._id })
        } else if (res.tapIndex === 1) {
          wx.navigateTo({
            url: `/pages/my/appeal/appeal?postId=${item._id}&type=report`
          })
        }
      }
    })
  }
})
