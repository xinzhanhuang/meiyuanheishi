
const STORAGE_KEY = 'ADD-MYAPP'

Component({
  /**
   * 组件的属性列表
   */
  properties: {
    // 提示文字
    text: {
      type: String,
      value: '「添加我的小程序」防失联 🙋‍♂️ '
    },
    top: {
      type: String,
      value: ''
    }
  },

  /**
   * 组件的初始数据
   */
  data: {
    SHOW_TOP: false,
    boxRight: 7,
    arrowRight: 56
  },

  lifetimes: {
    attached() {
      this._initCapsuleMetrics()
      this._initVisibility()
    }
  },

  ready() {
    this._initCapsuleMetrics()
    this._initVisibility()
  },

  /**
   * 组件的方法列表
   */
  methods: {
    _initCapsuleMetrics() {
      try {
        const menuRect = typeof wx.getMenuButtonBoundingClientRect === 'function'
          ? wx.getMenuButtonBoundingClientRect()
          : null
        const winInfo = typeof wx.getWindowInfo === 'function'
          ? wx.getWindowInfo()
          : (typeof wx.getSystemInfoSync === 'function' ? wx.getSystemInfoSync() : null)
        if (menuRect && winInfo && winInfo.windowWidth > 0) {
          const boxRight = Math.max(0, Math.round(winInfo.windowWidth - menuRect.right))
          const arrowRight = Math.max(8, Math.round(menuRect.width * 0.75 - 10))
          if (boxRight !== this.data.boxRight || arrowRight !== this.data.arrowRight) {
            this.setData({ boxRight, arrowRight })
          }
        }
      } catch (_) {}
    },

    _initVisibility() {
      let dismissed = false
      try {
        dismissed = Boolean(wx.getStorageSync(STORAGE_KEY))
      } catch (_) {}
      if (dismissed) return
      // 未主动关闭则一直常驻提示，直至用户点击左侧关闭按钮或移除小程序重置本地存储
      if (!this.data.SHOW_TOP) {
        this.setData({ SHOW_TOP: true })
      }
    },

    onClose() {
      this.setData({ SHOW_TOP: false })
      try {
        wx.setStorageSync(STORAGE_KEY, Date.now())
      } catch (_) {
        wx.setStorage({
          key: STORAGE_KEY,
          data: Date.now()
        })
      }
    },

    // 兼容旧事件名
    showModal() {
      this.onClose()
    }
  }
})
