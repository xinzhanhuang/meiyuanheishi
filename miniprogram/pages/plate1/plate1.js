var app = getApp()
var utils = require('../../utils/util')
var postService = require('../../services/post-service')
var postListService = require('../../services/post-list-service')
var sectionService = require('../../services/section-service')
var themeService = require('../../utils/theme')
var feedInteraction = require('../../utils/post-feed-interaction')

var feedInitialData = (feedInteraction && typeof feedInteraction.getFeedInitialData === 'function')
  ? feedInteraction.getFeedInitialData()
  : {}
var feedMethods = (feedInteraction && typeof feedInteraction.createFeedInteraction === 'function')
  ? feedInteraction.createFeedInteraction({ listKey: 'ss_xx' })
  : {}
var command = postListService.command
Page({
  //页面的初始数据
  data: {
    ...feedInitialData,
    ss_xx: [],
    _ss_xx: [],
    yincang: true,
    zuixinorzuire: 0,
    index: -1,
    kong: false,
    isLoadingMore: false,
    sectionGroupName: '',
    sectionGroupColor: '',
    sectionDesc: ''
  },
  //跳转到详情！！！！！！！！！！！
  // xiangqing(){
  //   wx.navigateTo({
  //     url:"../plate2/plate2"
  //   })
  // },


  // 搜索
  search(e) {

    var searchcache = this.data.searchcache

    if (searchcache == "") {
      var searchcache = this.data.ss_xx
    }

    //查询值
    //console.log(e.detail.value)
    var text = e.detail.value
    this.setData({
      shuaxin: e.detail.value,
      search: e.detail.value
    })
    if (text == "") {
      wx.showToast({
        title: '不能为空',
        icon: "none",
      })
      return
    }

    var yizhou = 0
    /////////////////
    wx.showLoading({
      title: '搜索中',
      mask: true
    })
    //console.log("查询")//
    postListService.queryPosts({ scope: 'boardSearch', board: this.data.choosetitle,
      keyword: text, sort: 'time', since: yizhou, skip: 0, limit: 20 }).then(async (res) => {
      console.log(res.data)//这里一下取回了所有
      wx.hideLoading({})
      var xx = await this.love(res.data)
      if (xx.length > 0) {
        this.setData({
          ss_xx: xx,
          kong: true
        })

        wx.showToast({
          title: '搜索完毕',
          icon: "none"
        })
      } else {
        this.setData({
          // ss_xx:searchcache,

        })

        wx.showToast({
          title: '啥也没有',
          icon: "none"

        })

      }



    })
    //这个查询就是查询all表中 字段为name中 like你传的值的所有数据
    //后面的$options:'i' 代表这个like的条件不区分大小写
    //这个模糊查询基本够用了;

  },
  //刷新！！！！！！！！！！
  shuaxin() {
    this.setData({
      shuaxin: "",
      search: "",
      kong: false,
      ss_xx: []
    })
    var shuaxin = true
    this.jiazai(shuaxin)
  },
  // 获取滚动条当前位置！！！！！！！！！！！！！！
  onPageScroll: function (e) {
    //console.log(e)
    if (e.scrollTop > 200) {
      this.setData({
        yincang: false
      });
    } else {
      this.setData({
        yincang: true
      });
    }
  },
  //生命周期函数--监听页面加载！！！！！！！！！！！！
  onLoad: function (options) {
    let logined = app.userInfo.userinfo.login;
    const isSharedEntry = options.fenxiang === 'true' || options.fenxiang === 'ture';
    const systeminfo = wx.getWindowInfo()
    const menuButtonInfo = wx.getMenuButtonBoundingClientRect()

    this.setData({
      menuButtonInfo: menuButtonInfo
    })

    console.log(menuButtonInfo)
    const { top, width, height, right } = menuButtonInfo
    const { statusBarHeight } = systeminfo
    const margin = top - statusBarHeight
    this.setData({
      navHeight: (height + statusBarHeight + (margin * 2)),
      searchMarginTop: statusBarHeight + margin, // 状态栏 + 胶囊按钮边距
      searchHeight: height,  // 与胶囊按钮同高
      searchWidth: right - width - 20// 胶囊按钮右边坐标 - 胶囊按钮宽度 = 按钮左边可使用宽度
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

            console.log("已经登录，开启监听user")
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
    if (matchedMeta) {
      sectionGroupName = matchedMeta.groupName || '校园板块'
      sectionGroupColor = matchedMeta.groupColor || ''
      sectionDesc = matchedMeta.desc || ''
    }

    this.setData({
      choosetitle: String(choosetitle),
      choosetitle1,
      sectionGroupName,
      sectionGroupColor,
      sectionDesc,
      choosetitlezhuanfa: options.choosetitle1,
      movehight: systeminfo.windowHeight,
      movehight2: systeminfo.windowHeight - 100
    })

    this.jiazai()
  },



  //加载数据(刷新状态下，data内ss_xx数组重新赋值)！！！！！！！！！！！！
  jiazai(shuaxin) {
    //console.log(shuaxin)
    var zuixinorzuire = this.data.zuixinorzuire
    if (shuaxin) {
      // wx.showLoading({
      //   title: '正在刷新',
      //   mask:true
      // })
      var head = 0
      //console.log("toushi0")
    } else {
      // wx.showLoading({
      //   title: '正在加载',
      //   mask:true
      // })
      var head = this.data.ss_xx.length
    }

    /////////////////////
    if (zuixinorzuire == 0) {
      //按照时间排取消时间限制，
      zuixinorzuire = "time"
      var yizhou = 0
    } else {
      //按照热度排行
      zuixinorzuire = "ss_xx.dianzannb"
      var yizhou = this.data.yizhou
    }
    /////////////////

    postListService.queryPosts({ scope: 'board', board: this.data.choosetitle,
      sort: zuixinorzuire === 'time' ? 'time' : 'likes', since: yizhou,
      skip: head, limit: 20 }).then(async (res) => {
      console.log(res)//这里已经取到了相应的数组
      if (res.data == "") {
        this.setData({
          kong: true,
          isLoadingMore: false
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


      this.setData({
        ss_xx: ss_xx,
        isLoadingMore: false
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
      this.setData({ isLoadingMore: false })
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
  //生命周期函数--监听页面隐藏
  onHide: function () { },
  //生命周期函数--监听页面卸载
  onUnload: function () { },
  //页面相关事件处理函数--监听用户下拉动作
  onPullDownRefresh: function () { },
  //页面上拉触底事件的处理函数！！！！！！！！！！！！！！！
  onReachBottom: function () {
    if (this.data.kong) return
    this.setData({ isLoadingMore: true })
    this.jiazai()
  },

  //点击跳到详情！！！！！！！！！！！！！！！！
  xiangqing(e) {

    //console.log(id.currentTarget.dataset.id)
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

    console.log(index1)
    wx.previewImage({
      //当前显示图片
      current: index[index1],
      //所有图片
      urls: imgs
    })
  },


  //返回组件Tabs的监听
  changetitle(e) {
    var title = e.currentTarget.dataset.title;
    var zuixinorzuire = this.data.zuixinorzuire
    if (title != zuixinorzuire) {
      //暂存待机位
      var zhongjian = this.data._ss_xx
      //赋值待机位
      var _ss_xx = this.data.ss_xx
      var ss_xx = zhongjian
      this.setData({
        zuixinorzuire: e.detail,
        ss_xx: ss_xx,
        _ss_xx: _ss_xx
      })
      console.log(ss_xx)
      if (ss_xx.length == 0) {
        this.setData({
          kong: false
        })
        console.log("数组空，加载")
        this.jiazai()
      }
    } else {
      this.shuaxin()
    }
    this.setData({
      show: false
    })
  },


  /////////////////右上角弹窗
  show: function () {

    //如果show值为true，则更改为false  反之设置true
    if (this.data.show) {
      this.setData({
        show: false
      })
    } else {
      this.setData({
        show: true
      })
    }
  },


  //下拉动作-刷新
  onPullDownRefresh: function () {
    this.shuaxin()
    //setTimeout(function (){wx.stopPullDownRefresh({})},'2000')
  },
  //处理点赞数据
  async love(e) {
    console.log(e)
    var l = e.length
    for (var i = 0; i < l; i++) {
      var yn = typeof e[i].love === 'boolean' ? (e[i].love ? 0 : -1)
        : (e[i].ss_xx.dianzanid || []).indexOf(app.userInfo.userId)
      console.log(yn)
      if (yn == -1) {
        e[i].love = false
      } else {
        e[i].love = true
      }
    }
    return e
  },


  //图片预加载zhi ss图预加载
  imageOnLoad2(e) {
    //console.log("一次")
    var index0 = e.currentTarget.dataset.index0;
    var index1 = e.currentTarget.dataset.index1;
    //console.log("打印id",id)
    var xx = 'ss_xx[' + index0 + '].ss_xx.tp2[' + index1 + '].loaded'
    this.setData({
      [xx]: true
    })
  },
  //图片预加载失败
  imageOnLoadError(e) {
    console.log("预加载失败：", e)
  },


  //点赞帖子(这里得加index)
  dianzan(e) {
    var _id = app.userInfo.userId
    var id = e.currentTarget.dataset.id
    var index = e.currentTarget.dataset.index

    var obj = wx.getLaunchOptionsSync()
    if (obj && obj.scene == 1154) {
      wx.showToast({
        title: '前往小程序👇',
        icon: 'none',
        duration: 2000,
      })
      return
    }


    if (app.userInfo.userinfo.login != true) {
      wx.showModal({
        title: '提示',
        content: '登录后才可进行此操作！是否进行授权登录？',
        showCancel: true,
        confirmText: '是',
        confirmColor: '#000000',
        cancelText: '否',
        cancelColor: '#FF4D49',
        success(res) {
          if (res.confirm) {
            console.log('用户点击确定')
            wx.switchTab({ url: "../my/wd/wd" })
            return
          } else if (res.cancel) {
            console.log('用户点击取消')
            return
          }
        }
      })
      return
    }

    // Get notification data
    var time = new Date().getTime()
    var name = app.userInfo.userinfo.username
    var photo = app.userInfo.userinfo.userphoto
    var lzid = this.data.ss_xx[index]._openid
    var ywnr = this.data.ss_xx[index].ss_xx.nr

    postService.toggleLike({
        id: id,
        schoolId: this.data.ss_xx[index].schoolId || this.data.ss_xx[index].ss_xx.schoolId,
        dzrid: _id,
        type: 'ss',
        name: name,
        photo: photo,
        time: time,
        lzid: lzid,
        ywnr: ywnr
    })
    var ss_xx = this.data.ss_xx
    if (this.data.ss_xx[index].love) {
      ss_xx[index].love = false
      ss_xx[index].ss_xx.dianzannb--
    } else {
      ss_xx[index].love = true
      ss_xx[index].ss_xx.dianzannb++
    }
    this.setData({
      ss_xx: ss_xx
    })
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
    const dataset = {
      id: item._id,
      tp: item.ss_xx.tp ? item.ss_xx.tp.length : 0,
      nr: item.ss_xx.nr
    };
    if (this.guanlifengtiezi) {
      this.guanlifengtiezi({
        currentTarget: { dataset }
      });
    } else {
      console.log("guanlifengtiezi not defined in plate1.js");
    }
  },

  onPostTopicTap(e) {
    const { choosetitle } = e.detail;
    if (!choosetitle || choosetitle === this.data.choosetitle) return
    wx.redirectTo({
      url: '/pages/plate1/plate1?choosetitle=' + encodeURIComponent(choosetitle)
    })
  },

  onPostLike(e) {
    const { item, index } = e.detail;
    const dataset = {
      index: index,
      id: item._id
    };
    this.dianzan({
      currentTarget: { dataset }
    });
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

  onShareAppMessage: function () {
    const post = this._lastSharePost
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
      title: choosetitle ? (choosetitle + '...合集') : '梅院黑市 · 校园互动',
      path: '/pages/plate1/plate1?choosetitle1=' + encodeURIComponent(choosetitle1) + '&choosetitle=' + encodeURIComponent(choosetitle) + '&fenxiang=true'
    }
  }
})
