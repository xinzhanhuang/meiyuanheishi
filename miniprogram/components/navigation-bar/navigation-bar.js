/**
 * 朵朵 1:1 自研统一顶部导航栏组件 NavigationBar
 */
Component({
  options: {
    multipleSlots: true
  },

  properties: {
    // 标题文本（兼容 title 或 navigationBarTitleText 传参）
    title: {
      type: String,
      value: ''
    },
    navigationBarTitleText: {
      type: String,
      value: ''
    },
    // 导航栏底色，默认朵朵纯白
    navigationBarBackgroundColor: {
      type: String,
      value: '#ffffff'
    },
    // 状态栏底色，默认跟随导航栏
    statusBarBackgroundColor: {
      type: String,
      value: ''
    },
    // 标题颜色，默认朵朵深黑 #111827
    navigationBarTitleColor: {
      type: String,
      value: '#111827'
    },
    // 是否启用返回按钮
    enableBack: {
      type: Boolean,
      value: true
    },
    // 当栈深为1（例如单页/分享打开）时是否自动降级为 Home 图标
    enableHome: {
      type: Boolean,
      value: true
    },
    // 回首页的路径
    homePath: {
      type: String,
      value: '/pages/index/index'
    },
    // 是否显示朵朵标志性 0.5px 极细底边分割线
    showDivide: {
      type: Boolean,
      value: true
    },
    // 是否在文档流顶部撑开占位空间，防止页面内容被遮挡
    showPlaceholder: {
      type: Boolean,
      value: true
    },
    // 是否透明背景（用于个人主页等沉浸大图）
    backTransparent: {
      type: Boolean,
      value: false
    },
    // 是否深色模式（深色模式下图标和文字为纯白）
    dark: {
      type: Boolean,
      value: false
    },
    // 是否已传入自定义 left 插槽（传入则不渲染默认返回/Home）
    hasLeftSlot: {
      type: Boolean,
      value: false
    }
  },

  data: {
    statusBarHeight: 20,
    navigationBarHeight: 44,
    menuButtonRightPadding: 90,
    navLeftWidth: 80,
    isFirstPage: false
  },

  lifetimes: {
    attached() {
      this.initNavGeometry()
    }
  },

  pageLifetimes: {
    show() {
      this.checkHistoryStack()
    }
  },

  methods: {
    /**
     * 计算并对齐胶囊几何数据（绝对像素级垂直居中与水平居中）
     */
    initNavGeometry() {
      try {
        let statusBarHeight = 20
        if (wx.getWindowInfo) {
          statusBarHeight = wx.getWindowInfo().statusBarHeight || 20
        } else if (wx.getSystemInfoSync) {
          statusBarHeight = wx.getSystemInfoSync().statusBarHeight || 20
        }

        let navBarHeight = 44
        let rightPadding = 90
        let leftWidth = 80
        let menuHeight = 32

        if (wx.getMenuButtonBoundingClientRect) {
          const rect = wx.getMenuButtonBoundingClientRect()
          let windowWidth = 375
          if (wx.getWindowInfo) {
            windowWidth = wx.getWindowInfo().windowWidth || 375
          } else if (wx.getSystemInfoSync) {
            windowWidth = wx.getSystemInfoSync().windowWidth || 375
          }

          if (rect && rect.top && rect.height) {
            menuHeight = rect.height
            // 胶囊到状态栏底部的间距（上下对称）
            const margin = Math.max(0, rect.top - statusBarHeight)
            // 导航内容行总高 = 胶囊高度 + 上下对称边距
            navBarHeight = rect.height + (margin * 2)
            // 右侧安全避让宽度：屏幕总宽 - 胶囊最左侧，外加留白
            rightPadding = windowWidth - rect.left + 4
            leftWidth = rightPadding
          }
        }

        this.setData({
          statusBarHeight,
          navigationBarHeight: navBarHeight,
          menuButtonRightPadding: rightPadding,
          navLeftWidth: leftWidth,
          menuHeight
        })
      } catch (err) {
        console.warn('initNavGeometry error', err)
      }

      this.checkHistoryStack()
    },

    /**
     * 检查页面历史栈深度
     */
    checkHistoryStack() {
      try {
        const pages = getCurrentPages ? getCurrentPages() : []
        const isFirstPage = pages.length <= 1
        if (this.data.isFirstPage !== isFirstPage) {
          this.setData({ isFirstPage })
        }
      } catch (e) {}
    },

    /**
     * 返回上一页
     */
    handleBack() {
      this.triggerEvent('back')
      wx.navigateBack({
        delta: 1,
        fail: () => {
          // 兜底回首页
          wx.reLaunch({ url: this.data.homePath })
        }
      })
    },

    /**
     * 回首页
     */
    handleHome() {
      this.triggerEvent('home')
      wx.reLaunch({ url: this.data.homePath })
    },

    /**
     * 点击标题
     */
    handleTitleTap() {
      this.triggerEvent('titleTap')
    }
  }
})
