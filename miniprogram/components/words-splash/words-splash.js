const { getRandomWord } = require('../../utils/dict-words')

Component({
  properties: {
    show: {
      type: Boolean,
      value: true,
      observer(newVal) {
        if (!newVal && this.data.rendered) {
          this._startFadeOut()
        } else if (newVal && !this.data.rendered) {
          this.setData({ rendered: true, isFading: false })
        }
      }
    },
    // 动图是否静止（极端情况加载受阻时静止定格）
    loadingPaused: {
      type: Boolean,
      value: false
    }
  },

  data: {
    wordInfo: null,
    rendered: true,
    isFading: false,
    statusBarHeight: 20,
    navBarHeight: 44
  },

  lifetimes: {
    attached() {
      const word = getRandomWord()
      let statusBarHeight = 20
      let navBarHeight = 44

      try {
        const cachedSys = (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function')
          ? wx.getStorageSync('sysInfo')
          : null
        if (cachedSys && typeof cachedSys.statusBarHeight === 'number' && typeof cachedSys.navigationBarHeight === 'number') {
          statusBarHeight = cachedSys.statusBarHeight
          navBarHeight = cachedSys.navigationBarHeight
        } else {
          const sys = wx.getWindowInfo ? wx.getWindowInfo() : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : null)
          if (sys && typeof sys.statusBarHeight === 'number') {
            statusBarHeight = sys.statusBarHeight
          }
          if (typeof wx.getMenuButtonBoundingClientRect === 'function') {
            const menu = wx.getMenuButtonBoundingClientRect()
            if (menu && menu.top && menu.height) {
              navBarHeight = (menu.top - statusBarHeight) * 2 + menu.height
            }
          }
        }
      } catch (_) {}

      this.setData({
        wordInfo: word,
        statusBarHeight,
        navBarHeight
      })
    },
    detached() {
      if (this._fadeTimer) {
        clearTimeout(this._fadeTimer)
        this._fadeTimer = null
      }
    }
  },

  methods: {
    /**
     * 执行淡出动画并在 320ms 后触发 dismiss
     */
    _startFadeOut() {
      if (this.data.isFading) return
      this.setData({ isFading: true })
      if (this._fadeTimer) clearTimeout(this._fadeTimer)
      this._fadeTimer = setTimeout(() => {
        this.setData({ rendered: false, isFading: false })
        this.triggerEvent('dismiss')
      }, 320)
    },

    /**
     * 点击顶部加载动图/静止图区域，触发重试
     */
    onLoadingTap() {
      if (this.data.loadingPaused) {
        this.triggerEvent('retry')
      }
    }
  }
})
