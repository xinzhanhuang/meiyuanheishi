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
    }
  },

  data: {
    wordInfo: null,
    rendered: true,
    isFading: false
  },

  lifetimes: {
    attached() {
      const word = getRandomWord()
      this.setData({ wordInfo: word })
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
    }
  }
})
