var app = getApp()
var utils = require('../../utils/util')
var postService = require('../../services/post-service')
var contentListService = require('../../services/content-list-service')
var sectionService = require('../../services/section-service')
var themeService = require('../../utils/theme')
var feedInteraction = require('../../utils/post-feed-interaction')

var feedInitialData = (feedInteraction && typeof feedInteraction.getFeedInitialData === 'function')
  ? feedInteraction.getFeedInitialData()
  : {}
var feedMethods = (feedInteraction && typeof feedInteraction.createFeedInteraction === 'function')
  ? feedInteraction.createFeedInteraction({ listKey: 'ss_xx' })
  : {}
Page({
  //页面的初始数据
  data: {
    ...feedInitialData,
    ss_xx: [],
    zuixinorzuire: 0,
    index: -1,
    kong: false,
    isLoadingMore: false,
    sectionGroupName: '',
    sectionGroupColor: '',
    sectionDesc: '',
    sectionCollapsedDesc: '',
    sectionIntroduction: '',
    sectionWarning: '',
    sectionHint: '',
    sectionSubCategories: [],
    currentSubCategory: '全部',
    isDescExpanded: false,
    plateMeta: {},
    postCountDisplay: '',
    isListLoading: false,
    movehight: 667,
    movehight2: 567,
    fabReady: false,
    fabX: 310,
    isNavSticky: false,
    menuTop: 0,
    menuHeight: 32,
    menuWidth: 87,
    menuMargin: 10,
    showBackHome: false
  },
  // 顶部沉浸式导航栏：返回
  onNavBack() {
    if (getCurrentPages().length === 1) {
      wx.switchTab({
        url: '/pages/index/index'
      })
    } else {
      wx.navigateBack({
        fail: () => {
          wx.switchTab({ url: '/pages/index/index' })
        }
      })
    }
  },

  // 顶部搜索胶囊点击：跳转统一搜索页 plate4
  onTapSearch() {
    wx.navigateTo({
      url: '/pages/plate4/plate4'
    })
  },

  // 展开/收起板块简介详情
  toggleDescExpand() {
    this.setData({
      isDescExpanded: !this.data.isDescExpanded
    })
  },

  // 阻止冒泡与背景滑动
  preventBubble() {},
  preventTouchMove() {},

  // 切换热门/最新 Tab
  onSelectTab(e) {
    const type = e.currentTarget.dataset.type
    const zuixinorzuire = type === 'hot' ? 1 : 0
    if (this.data.zuixinorzuire === zuixinorzuire) return
    this.setData({
      zuixinorzuire,
      ss_xx: [],
      kong: false,
      isListLoading: true
    })
    this.jiazai(true)
  },

  // 朵朵 1:1 切换二级子分类胶囊 (全部 / 闲置 / 讨论 / 求购)
  onSelectSubCategory(e) {
    const sub = (e.currentTarget.dataset && e.currentTarget.dataset.sub) || '全部'
    if (this.data.currentSubCategory === sub) return
    if (typeof wx.vibrateShort === 'function') {
      try {
        wx.vibrateShort({ type: 'light' })
      } catch (_) {}
    }
    this.setData({
      currentSubCategory: sub,
      ss_xx: [],
      kong: false,
      isListLoading: true
    })
    this.jiazai(true)
  },

  // 刷新列表
  shuaxin() {
    this.setData({
      kong: false,
      ss_xx: []
    })
    this.jiazai(true)
  },
  // 获取滚动条当前位置，控制导航栏吸顶
  onPageScroll: function (e) {
    const isNavSticky = e.scrollTop > 15
    if (this.data.isNavSticky !== isNavSticky) {
      this.setData({ isNavSticky })
    }
  },
  // 生命周期函数--监听页面加载
  onLoad: function (options) {
    let logined = app.userInfo.userinfo.login;
    const isSharedEntry = options.fenxiang === 'true' || options.fenxiang === 'ture';
    const systeminfo = wx.getWindowInfo()
    const menuButtonInfo = wx.getMenuButtonBoundingClientRect()

    const { top, width, height, right, left } = menuButtonInfo
    const { statusBarHeight, windowWidth, screenWidth } = systeminfo
    const actualScreenWidth = screenWidth || windowWidth || 375
    const menuMargin = actualScreenWidth - right
    const menuLeftGap = actualScreenWidth - (left || (right - width))

    this.setData({
      navHeight: height + statusBarHeight + ((top - statusBarHeight) * 2),
      searchMarginTop: top, // 状态栏与胶囊顶部精确对齐
      searchHeight: height,  // 与胶囊按钮严格同高
      menuTop: top,
      menuHeight: height,
      menuWidth: width || 87,
      menuMargin: menuMargin > 0 ? menuMargin : 10,
      menuLeftGap: menuLeftGap > 0 ? menuLeftGap : (width + 20),
      showBackHome: getCurrentPages().length === 1,
      movehight: systeminfo.windowHeight,
      movehight2: systeminfo.windowHeight - 100,
      fabX: Math.max(0, Math.round(systeminfo.windowWidth * 620 / 750))
    })




    if (isSharedEntry && logined != true) {
      /*调用云函数登录*/
      //   wx.showLoading({
      //     title: '检查登录',
      //     mask:true
      //   })
      app.ensureCurrentUser({ create: true }).then((user) => {
          this.jiazai()
          wx.hideLoading()
          if (!app.userInfo._id) {
            /*如果没有登录信息则跳转到wd*/
            //wx.switchTab({url:"../my/wd/wd"})
            //如果没有登录信息则提示未登录
            // wx.showToast({
            //   title: '未登录只可浏览',
            //   icon:'none',
            //   duration:3000
            // })
          } else {
            //登录上了就监听user

            var _id = app.userInfo._id
            var that = this
            app.startUserWatcher()
          }
      });
    } else {

      //登录上了就监听user
      if (!app.jianting) {
        //开启监听
        app.jianting = true
      }
    }
    var choosetitle1 = options.choosetitle1 ? JSON.parse(options.choosetitle1) : (app.choosetitle1 || []);
    var rawTitle = options.choosetitle || ''
    var choosetitle = rawTitle
    try {
      if (typeof rawTitle === 'string' && rawTitle.includes('%')) {
        choosetitle = decodeURIComponent(rawTitle)
      }
    } catch (e) {
      console.warn('解码 choosetitle 失败:', e)
      choosetitle = rawTitle
    }
    app.choosetitle1 = choosetitle1

    const schoolId = (app.currentSchool && (app.currentSchool.schoolId || app.currentSchool.name)) || ''
    const matchedMeta = sectionService.findSectionByName(choosetitle, schoolId, choosetitle1)
    let sectionGroupName = ''
    let sectionGroupColor = ''
    let sectionDesc = ''
    let sectionIntroduction = ''
    let sectionWarning = ''
    let sectionHint = ''
    let sectionSubCategories = []
    if (matchedMeta) {
      sectionGroupName = matchedMeta.groupName || '校园板块'
      sectionGroupColor = matchedMeta.groupColor || ''
      sectionDesc = matchedMeta.desc || matchedMeta.subTitle || ''
      sectionIntroduction = matchedMeta.introduction || matchedMeta.desc || ''
      sectionWarning = matchedMeta.warning || ''
      sectionHint = matchedMeta.hint || ''
      sectionSubCategories = matchedMeta.subCategories || []
    }

    // 板块专属图标与纯色主题色彩系统 (1:1 对齐朵朵 7 大核心纯色调色板：暖金橙黄、珊瑚粉红、科技湖蓝、薄荷青碧、翡翠青绿、梦幻罗兰、极简石墨)
    const plateHeroMetaMap = {
      // 1. 暖金橙黄 (#F79A13)
      '运动健身': { emoji: '🏋️‍♂️', iconSrc: '/images/plate/icon_plate_fitness.png', bgColor: '#F79A13', bgGradient: '#F79A13', badge: '运动' },
      '生活百货': { emoji: '🧴', bgColor: '#F79A13', bgGradient: '#F79A13', badge: '百货' },
      '吐槽爆料': { emoji: '📢', bgColor: '#F79A13', bgGradient: '#F79A13', badge: '爆料' },
      '食品饮料': { emoji: '🥤', bgColor: '#F79A13', bgGradient: '#F79A13', badge: '食品' },
      '短期兼职': { emoji: '⏱️', bgColor: '#F79A13', bgGradient: '#F79A13', badge: '兼职' },

      // 2. 珊瑚粉红 (#FF7978)
      '身边趣事': { emoji: '🎉', bgColor: '#FF7978', bgGradient: '#FF7978', badge: '趣事' },
      '创作分享': { emoji: '🎨', bgColor: '#FF7978', bgGradient: '#FF7978', badge: '创作' },
      '情感': { emoji: '💌', bgColor: '#FF7978', bgGradient: '#FF7978', badge: '情感' },
      '免费赠送': { emoji: '🎁', bgColor: '#FF7978', bgGradient: '#FF7978', badge: '赠送' },
      '美妆护肤': { emoji: '💄', bgColor: '#FF7978', bgGradient: '#FF7978', badge: '美妆' },
      '鞋服包饰': { emoji: '👕', bgColor: '#FF7978', bgGradient: '#FF7978', badge: '服饰' },

      // 3. 科技湖蓝 (#2875EE)
      '时事新闻': { emoji: '📰', bgColor: '#2875EE', bgGradient: '#2875EE', badge: '新闻' },
      '电子数码': { emoji: '💻', bgColor: '#2875EE', bgGradient: '#2875EE', badge: '数码' },
      '全职': { emoji: '💼', bgColor: '#2875EE', bgGradient: '#2875EE', badge: '全职' },
      '家教': { emoji: '👨‍🏫', bgColor: '#2875EE', bgGradient: '#2875EE', badge: '家教' },
      '电子游戏': { emoji: '🎮', bgColor: '#2875EE', bgGradient: '#2875EE', badge: '游戏' },

      // 4. 薄荷青碧 (#24C2B9)
      '日常生活': { emoji: '💡', bgColor: '#24C2B9', bgGradient: '#24C2B9', badge: '生活' },
      '寻物招领': { emoji: '🔍', bgColor: '#24C2B9', bgGradient: '#24C2B9', badge: '寻物' },

      // 5. 翡翠青绿 (#00B25F)
      '学业疑难': { emoji: '📚', bgColor: '#00B25F', bgGradient: '#00B25F', badge: '学业' },
      '新生答疑': { emoji: '🎓', bgColor: '#00B25F', bgGradient: '#00B25F', badge: '新生' },
      '租房合租': { emoji: '🏠', bgColor: '#00B25F', bgGradient: '#00B25F', badge: '租房' },
      '实习': { emoji: '🌱', bgColor: '#00B25F', bgGradient: '#00B25F', badge: '实习' },

      // 6. 梦幻罗兰 (#CC6AFF)
      '校园随想': { emoji: '☕', bgColor: '#CC6AFF', bgGradient: '#CC6AFF', badge: '随想' },
      '票卡服务': { emoji: '🎟️', bgColor: '#CC6AFF', bgGradient: '#CC6AFF', badge: '票卡' },

      // 7. 极简石墨 (#31363F)
      '书籍资料': { emoji: '📖', bgColor: '#31363F', bgGradient: '#31363F', badge: '书籍' },
      '电器家具': { emoji: '🛋️', bgColor: '#31363F', bgGradient: '#31363F', badge: '家具' }
    }
    const defaultMeta = {
      emoji: '🏷️',
      bgColor: sectionGroupColor || '#F79A13',
      bgGradient: sectionGroupColor || '#F79A13',
      badge: sectionGroupName || '话题'
    }
    const plateMeta = plateHeroMetaMap[choosetitle] || defaultMeta
    const rawCollapsed = (sectionDesc || (sectionIntroduction ? sectionIntroduction.split('\n')[0] : '') || '买卖、求购和讨论校园闲置与生活动态...').trim()
    const sectionCollapsedDesc = rawCollapsed.endsWith('...') ? rawCollapsed : `${rawCollapsed}...`

    this.setData({
      choosetitle: String(choosetitle),
      choosetitle1,
      sectionGroupName,
      sectionGroupColor,
      sectionDesc,
      sectionCollapsedDesc,
      sectionIntroduction,
      sectionWarning,
      sectionHint,
      sectionSubCategories,
      currentSubCategory: '全部',
      subPills: [],
      plateMeta,
      postCountDisplay: '',
      choosetitlezhuanfa: options.choosetitle1,
      movehight: systeminfo.windowHeight,
      movehight2: systeminfo.windowHeight - 100,
      fabX: Math.max(0, Math.round(systeminfo.windowWidth * 620 / 750)),
      isListLoading: true,
      fabReady: true
    })

    this.jiazai()
  },



  // 加载列表数据
  jiazai(shuaxin) {
    var zuixinorzuire = this.data.zuixinorzuire
    var head = shuaxin ? 0 : this.data.ss_xx.length

    if (zuixinorzuire == 0) {
      // 按照时间排
      zuixinorzuire = "time"
      var yizhou = 0
    } else {
      // 按照热度排行
      zuixinorzuire = "ss_xx.dianzannb"
      var yizhou = this.data.yizhou
    }
    /////////////////

    const queryOptions = {
      scope: 'board',
      board: this.data.choosetitle,
      subTopic: (this.data.currentSubCategory && this.data.currentSubCategory !== '全部') ? this.data.currentSubCategory : '',
      sort: zuixinorzuire === 'time' ? 'time' : 'likes',
      since: yizhou,
      skip: head,
      limit: 20
    }

    contentListService.queryPosts(queryOptions).then(async (res) => {
      if (res.data == "") {
        this.setData({
          kong: true,
          isLoadingMore: false,
          isListLoading: false
        })
        wx.stopPullDownRefresh({})
        // wx.hideLoading({})
        wx.showToast({
          title: '没有更多了',
          icon: 'none',
          duration: 800
        })
        return
      } else if (shuaxin) {

        var ss_xx = await this.love(res.data)

      } else {
        var ss_xx = this.data.ss_xx

        var xx = await this.love(res.data)
        var postStartIndex = ss_xx.length
        ss_xx.push.apply(ss_xx, xx)
      }
      if (shuaxin) var postStartIndex = 0
      //////循环评论
      for (var i = postStartIndex; i < ss_xx.length; i++) {
        var plxx = ss_xx[i].ss_xx.huifunr
        plxx.sort(function (a, b) {
          return b.pldianzannb - a.pldianzannb
        });
      }


      const countVal = (res && typeof res.total === 'number') ? res.total : (ss_xx.length > 0 ? ss_xx.length : 0)
      this.setData({
        ss_xx: ss_xx,
        isLoadingMore: false,
        isListLoading: false,
        postCountDisplay: countVal > 0 ? String(countVal) : (this.data.postCountDisplay || '0')
      })
      if (shuaxin) {
        wx.stopPullDownRefresh({})
        wx.showToast({
          title: '刷新成功',
          icon: 'none',
          duration: 800
        })
      } else {
      }
    }).catch(() => {
      this.setData({ isLoadingMore: false, isListLoading: false })
      wx.stopPullDownRefresh({})
    })
  },

  //生命周期函数--监听页面初次渲染完成
  onReady: function () {
    //写出一周前的时间戳
    var now = new Date().getTime()//现在的时间
    var yizhou = (now - 3600 * 7000 * 24)
    this.setData({
      yizhou: yizhou
    })
  },
  //生命周期函数--监听页面显示
  onShow: function () {
    if (themeService && typeof themeService.applyThemeToPage === 'function') {
      themeService.applyThemeToPage(this)
    }
    const activeSchoolId = (app.getCurrentSchoolId && app.getCurrentSchoolId()) || (app.currentSchool && (app.currentSchool.id || app.currentSchool.schoolId)) || ''
    if (this._lastPlate1SchoolId && activeSchoolId && this._lastPlate1SchoolId !== activeSchoolId) {
      this._lastPlate1SchoolId = activeSchoolId
      this.shuaxin()
    } else {
      this._lastPlate1SchoolId = activeSchoolId
    }

    // 跨页面统一状态同步 (点赞、评论数、收藏等)
    if (Array.isArray(this.data.ss_xx) && this.data.ss_xx.length > 0) {
      const { changed, list } = postService.applyPostState(this.data.ss_xx)
      if (changed) {
        this.setData({
          ss_xx: list,
          index: -1
        })
      }
    }
  },
  //页面上拉触底事件的处理函数！！！！！！！！！！！！！！！
  onReachBottom: function () {
    if (this.data.kong) return
    this.setData({ isLoadingMore: true })
    this.jiazai()
  },

  // 点击跳到详情
  xiangqing(e) {
    var id = e.currentTarget.dataset.id
    var love = e.currentTarget.dataset.love
    var index = e.currentTarget.dataset.index
    app.choosetitle1 = this.data.choosetitle1

    if (love) {
      love = 'true'
    } else {
      love = 'false'
    }


    const row = (this.data.ss_xx || []).find(item => item._id === id)
    const schoolId = e.currentTarget.dataset.schoolId || utils.getPostSchoolId(row)
    if (!schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
    wx.navigateTo({
      url: utils.getPostTargetUrl({ postId: id, postType: 'ss', source: 'category', schoolId })
    })

    this.setData({
      index: index
    })


  },

  // 预览图片
  previewImg: function (e) {
    //获取当前图片的下标
    var index1 = e.currentTarget.dataset.index1
    var index = e.currentTarget.dataset.tp[1];
    //所有图片
    var imgs = e.currentTarget.dataset.tp[1];

    wx.previewImage({
      //当前显示图片
      current: index[index1],
      //所有图片
      urls: imgs
    })
  },


  // 下拉动作-刷新
  onPullDownRefresh: function () {
    this.shuaxin()
  },
  //处理点赞数据
  async love(e) {
    var l = e.length
    for (var i = 0; i < l; i++) {
      if (!e[i] || !e[i].ss_xx || typeof e[i].ss_xx !== 'object') continue
      e[i].love = Boolean(e[i].love || e[i].isLiked)
    }
    return e
  },


  // 图片预加载
  imageOnLoad2(e) {
    var index0 = e.currentTarget.dataset.index0;
    var index1 = e.currentTarget.dataset.index1;
    var xx = 'ss_xx[' + index0 + '].ss_xx.tp2[' + index1 + '].loaded'
    this.setData({
      [xx]: true
    })
  },
  //图片预加载失败
  imageOnLoadError(e) {
    console.warn("预加载失败：", e)
  },


  ////////////////////////////
  // 发布新帖
  addnews() {
    var choosetitle = this.data.choosetitlezhuanfa || ''
    var choosetitle111 = this.data.choosetitle || ''
    var tctitle = "选择发布版块"
    var posttitle = choosetitle111 ? ("说说关于 #" + choosetitle111 + " 的新鲜事...") : "说说今天的新鲜事 "

    wx.navigateTo({
      url: '/package-post/pages/post/post?choosetitle=' + encodeURIComponent(choosetitle) + "&tctitle=" + encodeURIComponent(tctitle) + "&posttitle=" + encodeURIComponent(posttitle) + "&choosetitle111=" + encodeURIComponent(choosetitle111)
    })
  },

  //回到首页////
  blackindex() {
    var obj = wx.getLaunchOptionsSync()
    if (obj.scene == 1154) {
      wx.showToast({
        title: '前往小程序👇',
        icon: 'none',
        duration: 2000,
      })
      return
    }
    wx.switchTab({

      url: '/pages/index/index'

    });
  },



  onShareTimeline: function () {
    return {
      title: this.data.choosetitle + "...合集",
      path: "/pages/index/index"
    }
  },

  // Adapter methods for post-item component
  onPostTap(e) {
    const { item, index } = e.detail;
    const dataset = {
      id: item._id,
      schoolId: utils.getPostSchoolId(item),
      love: item.love,
      index: index,
      openid: item._openid,
      lzid: item.ss_xx.lzid,
      openlocationtitle: item.ss_xx.orderdetail.openlocationtitle,
      takeorderid: item.ss_xx.orderdetail.takeorderid,
      reping: '2222'
    };

    this.xiangqing({
      currentTarget: { dataset }
    });
  },

  onPostAvatarLongPress(e) {
    const { item } = e.detail;
    if (this.openModerationDrawer && typeof this.openModerationDrawer === 'function') {
      this.openModerationDrawer(item)
    }
  },

  onPostTopicTap(e) {
    const { choosetitle } = e.detail;
    if (!choosetitle || choosetitle === this.data.choosetitle) return
    wx.redirectTo({
      url: '/pages/plate1/plate1?choosetitle=' + encodeURIComponent(choosetitle)
    })
  },

  onPostImageLoad(e) {
    const { index0, index1 } = e.detail;
    const dataset = { index0, index1 };
    this.imageOnLoad2({
      currentTarget: { dataset }
    });
  },

  onPostImageError(e) {
    const { index0, index1 } = e.detail;
    const dataset = { index0, index1 };
    this.imageOnLoadError({
      currentTarget: { dataset }
    });
  },

  // 引入统一的信息流交互能力 (点赞/收藏/马住/更多操作/举报/删除/置顶等)
  ...feedMethods,

  onShareAppMessage: function (res) {
    const isBlockShare = res && res.from === 'button' && res.target && res.target.dataset && res.target.dataset.type === 'block'
    const post = isBlockShare ? null : this._lastSharePost
    this._lastSharePost = null
    if (post && post._id) {
      const nr = (post.ss_xx && (post.ss_xx.nr || (post.ss_xx.orderdetail && post.ss_xx.orderdetail.ordertitle))) || '校园动态与互助'
      const title = nr.length > 30 ? nr.substring(0, 30) + '...' : nr
      return {
        title: title,
        path: utils.getPostTargetUrl({ postId: post._id, postType: post.postType || 'ss', schoolId: post.schoolId })
      }
    }
    const choosetitle1 = this.data.choosetitlezhuanfa || ''
    const choosetitle = this.data.choosetitle || ''
    return {
      title: choosetitle ? (choosetitle + '...合集') : '集美Hi市 · 校园互动',
      path: '/pages/plate1/plate1?choosetitle1=' + encodeURIComponent(choosetitle1) + '&choosetitle=' + encodeURIComponent(choosetitle) + '&fenxiang=true'
    }
  }
})
