const { getRandomWord } = require('../../utils/dict-words')
const { getSchool } = require('../../config/schools')

function resolveSchoolNameById(schoolId) {
  if (!schoolId) return ''
  const fromCatalog = typeof getSchool === 'function' ? getSchool(schoolId) : null
  if (fromCatalog && fromCatalog.name && fromCatalog.name !== schoolId) {
    return fromCatalog.name
  }
  return ''
}

function resolveCachedSchoolTitle() {
  try {
    if (typeof wx === 'undefined' || typeof wx.getStorageSync !== 'function') return ''
    const homeId = String(wx.getStorageSync('userHomeSchoolId') || '').trim()
    const cachedId = String(wx.getStorageSync('currentSchoolId') || homeId || '').trim()
    // 1. 优先读内存目录中云端最新同步的校名
    const liveName = resolveSchoolNameById(homeId || cachedId)
    if (liveName) return liveName
    // 2. 其次读上一次云端同步后写入本地的真实校名（不硬编码旧校名）
    const cachedName = String(wx.getStorageSync('currentSchoolName') || '').trim()
    if (cachedName && cachedName !== cachedId && cachedName !== homeId) {
      return cachedName
    }
    const update = wx.getStorageSync('SELECTED_SCHOOL_UPDATE')
    if (update && update.schoolName && update.schoolName !== update.schoolId) {
      return String(update.schoolName).trim()
    }
  } catch (_) {}
  return ''
}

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
    },
    // 与首页左上角共享同一份校名，确保屏保与首页标题严格一致
    schoolTitle: {
      type: String,
      value: '',
      observer(newVal) {
        const next = String(newVal || '').trim()
        if (next && next !== this.data.splashTitle) {
          this.setData({ splashTitle: next })
        }
      }
    }
  },

  data: {
    wordInfo: null,
    rendered: true,
    isFading: false,
    statusBarHeight: 20,
    navBarHeight: 44,
    splashTitle: '集美Hi市'
  },

  lifetimes: {
    attached() {
      const word = getRandomWord()
      let statusBarHeight = 20
      let navBarHeight = 44
      const splashTitle = String(this.properties.schoolTitle || '').trim() || resolveCachedSchoolTitle() || '集美Hi市'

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
        navBarHeight,
        splashTitle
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
