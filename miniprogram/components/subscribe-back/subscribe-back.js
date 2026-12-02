Component({
  options: {
    styleIsolation: 'apply-shared'
  },

  properties: {
    showBack: {
      type: Boolean,
      value: false
    }
  },

  data: {
    topHeight: 0
  },

  lifetimes: {
    attached() {
      let topHeight = 64
      try {
        const sysInfo = (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function')
          ? wx.getStorageSync('sysInfo')
          : null
        if (sysInfo && typeof sysInfo.topHeight === 'number' && sysInfo.topHeight > 0) {
          topHeight = sysInfo.topHeight
        } else if (typeof wx !== 'undefined') {
          const win = wx.getWindowInfo
            ? wx.getWindowInfo()
            : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : null)
          const statusBarHeight = (win && typeof win.statusBarHeight === 'number') ? win.statusBarHeight : 20
          let navBarHeight = 44
          if (typeof wx.getMenuButtonBoundingClientRect === 'function') {
            const menu = wx.getMenuButtonBoundingClientRect()
            if (menu && menu.top && menu.height) {
              navBarHeight = (menu.top - statusBarHeight) * 2 + menu.height
            }
          }
          topHeight = statusBarHeight + navBarHeight
        }
      } catch (_) {}
      this.setData({ topHeight })
    }
  },

  methods: {
    show() {
      // 保持与现有调用方接口兼容，不再弹出叠加遮罩，交由微信原生订阅弹窗干净展示
    },
    hide() {
      if (this.data.showBack) {
        this.setData({ showBack: false })
      }
    }
  }
})
