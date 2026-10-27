const app = getApp()
const utils = require('../../utils/util')
const userService = require('../../services/user-service')
const postListService = require('../../services/post-list-service')

Page({
  data: {
    keyword: '',
    searchedKeyword: '',
    hasSearched: false,
    currentSort: 'time', // 'time' (最新) 或 'hot' (最热)
    posts: [],
    totalCount: null,
    isLoading: false,
    isLoadingMore: false,
    noMore: false,
    page: 0,
    pageSize: 20
  },

  onLoad: function (options) {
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

  onInput: function (e) {
    this.setData({
      keyword: e.detail.value
    })
  },

  onClearInput: function () {
    this.setData({
      keyword: ''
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

  switchSort: function (e) {
    const sort = e.currentTarget.dataset.sort
    if (sort === this.data.currentSort) return

    this.setData({
      currentSort: sort
    }, () => {
      if (this.data.searchedKeyword) {
        this.doSearch(true)
      }
    })
  },

  /**
   * 执行搜索
   * @param {boolean} isRefresh 是否重置刷新
   */
  doSearch: async function (isRefresh = false) {
    const rawKeyword = (this.data.keyword || '').trim()
    if (!rawKeyword) return

    if (isRefresh) {
      this.setData({
        isLoading: true,
        noMore: false,
        page: 0
      })
    } else {
      if (this.data.isLoadingMore || this.data.noMore) return
      this.setData({
        isLoadingMore: true
      })
    }

    // 关键词处理：拆分为正则匹配模式
    const keywordsArray = rawKeyword.split(' ').filter(Boolean)
    const regexPattern = keywordsArray.map(kw => `.*${kw}.*`).join('|')

    const skip = isRefresh ? 0 : this.data.posts.length
    const limit = this.data.pageSize

    try {
      const res = await postListService.queryPosts({
        scope: 'globalSearch',
        keyword: regexPattern,
        sort: this.data.currentSort,
        skip: skip,
        limit: limit
      })

      const list = (res && res.data) ? res.data : []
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

  onPostLike: function (e) {
    const { item, index } = e.detail
    if (!item) return
    const id = item._id

    // 点赞开关与本地乐观更新
    postListService.toggleLike(id).then(res => {
      if (res && res.updatedPost) {
        const key = `posts[${index}]`
        this.setData({
          [key]: res.updatedPost
        })
      }
    }).catch(err => {
      console.error('点赞失败:', err)
    })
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
