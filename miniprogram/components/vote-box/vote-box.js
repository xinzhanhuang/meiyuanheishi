const voteService = require('../../services/vote-service')
const { errorMessage } = require('../../utils/cloud-call')

function pad2(n) {
  return n < 10 ? '0' + n : String(n)
}

function formatMinuteTime(timestampMs) {
  const ts = Number(timestampMs)
  if (!Number.isFinite(ts) || ts <= 0) return ''
  const d = new Date(ts)
  const year = d.getFullYear()
  const month = pad2(d.getMonth() + 1)
  const day = pad2(d.getDate())
  const hour = pad2(d.getHours())
  const minute = pad2(d.getMinutes())
  return `${year}/${month}/${day} ${hour}:${minute}`
}

function normalizeVoteDetail(rawDetail) {
  if (!rawDetail || typeof rawDetail !== 'object') return null
  const options = Array.isArray(rawDetail.options)
    ? rawDetail.options.map((opt) => ({
        text: String((opt && (opt.text !== undefined ? opt.text : opt.option)) || ''),
        image: typeof (opt && opt.image) === 'string'
          ? opt.image
          : String((opt && opt.image && (opt.image.url || opt.image.path)) || ''),
        amount: Number((opt && (opt.amount !== undefined ? opt.amount : opt.voteNumber)) || 0)
      }))
    : []
  if (options.length === 0) return null
  return {
    type: Number(rawDetail.type) === 2 ? 2 : 1,
    duration: Number(rawDetail.duration || 0),
    endAt: Number(rawDetail.endAt || 0),
    amount: Number(rawDetail.amount || 0),
    options
  }
}

Component({
  options: {
    styleIsolation: 'isolated'
  },

  properties: {
    snsId: {
      type: String,
      value: ''
    },
    schoolId: {
      type: String,
      value: ''
    },
    voteDetail: {
      type: Object,
      value: null
    },
    voteResult: {
      type: Array,
      value: []
    },
    voteExpired: {
      type: Boolean,
      value: false
    },
    createTime: {
      type: null,
      value: 0
    },
    detailMode: {
      type: Boolean,
      value: false
    }
  },

  data: {
    checkedList: [],
    voteDetailRes: null,
    ableOperateVote: false,
    voteAni: false,
    recordVoteResult: [],
    voteState: 0,
    votePercentList: [],
    confirmVoteText: '确认投票',
    bottomText: '',
    hasImg: false,
    max: 3,
    needShrink: false,
    shareTitle: ''
  },

  observers: {
    'voteDetail, voteResult, voteExpired, detailMode, createTime': function () {
      this.syncVoteState()
    }
  },

  lifetimes: {
    attached() {
      this.syncVoteState()
    }
  },

  methods: {
    oOops() {},

    handleVoteTime(detail, isExpired) {
      let endMs = Number(detail.endAt || 0)
      if (!endMs) {
        const baseMs = Number(this.data.createTime) || new Date(this.data.createTime).getTime() || Date.now()
        const durationSec = Number(detail.duration || 86400)
        endMs = baseMs + durationSec * 1000
      }
      const statusText = isExpired ? '已结束' : '结束'
      const formatted = formatMinuteTime(endMs)
      return formatted ? `${formatted} ${statusText}` : statusText
    },

    syncVoteState(overrideDetail, overrideResult) {
      const normalized = normalizeVoteDetail(overrideDetail || this.data.voteDetail)
      if (!normalized) {
        this.setData({ voteDetailRes: null })
        return
      }

      const propResult = Array.isArray(this.data.voteResult)
        ? this.data.voteResult.map((v) => parseInt(v, 10)).filter(Number.isInteger)
        : []
      const localResult = Array.isArray(overrideResult)
        ? overrideResult
        : (Array.isArray(this.data.recordVoteResult) && this.data.recordVoteResult.length > 0
            ? this.data.recordVoteResult
            : propResult)

      const endMs = Number(normalized.endAt || 0) ||
        ((Number(this.data.createTime) || 0) + Number(normalized.duration || 0) * 1000)
      const isExpired = Boolean(this.data.voteExpired || (endMs > 0 && Date.now() > endMs))

      const checkedList = Array.isArray(this.data.checkedList) ? this.data.checkedList : []
      normalized.friendly_time = this.handleVoteTime(normalized, isExpired)
      normalized.options.forEach((opt, idx) => {
        opt.choose = localResult.indexOf(idx) !== -1
        opt.checked = localResult.length === 0 && checkedList.indexOf(idx) !== -1
      })

      let voteState = 0
      if (localResult.length > 0) {
        voteState = 1
      } else if (isExpired) {
        voteState = 2
      }

      const ableOperateVote = voteState === 0
      const totalAmount = Number(normalized.amount || 0)
      const votePercentList = normalized.options.map((opt) => {
        if (!totalAmount || totalAmount <= 0) return 0
        return Math.floor((10000 * (Number(opt.amount) || 0)) / totalAmount) / 100 || 0
      })
      const confirmVoteText = { 0: '确认投票', 1: '已投票', 2: '已结束' }[voteState]
      const bottomText = ` ${normalized.friendly_time} · ${totalAmount} 人已参与`
      const hasImg = normalized.options.some((opt) => Boolean(opt && opt.image))
      const max = hasImg ? 2 : 3
      const needShrink = !this.data.detailMode && normalized.options.length > max
      const shareTitle = localResult.length > 0
        ? `我在投票中选了“${localResult.map((idx) => (normalized.options[idx] && normalized.options[idx].text) || `选项${idx + 1}`).join('、')}”，你也来看看`
        : ''

      this.setData({
        voteDetailRes: normalized,
        recordVoteResult: localResult,
        voteState,
        ableOperateVote,
        votePercentList,
        confirmVoteText,
        bottomText,
        hasImg,
        max,
        needShrink,
        shareTitle
      })
    },

    voteChange(e) {
      if (this.data.needShrink || !this.data.ableOperateVote || !this.data.voteDetailRes) return
      const val = e && e.detail ? e.detail.value : []
      let nextChecked = []
      if (Array.isArray(val)) {
        nextChecked = val.map((v) => parseInt(v, 10)).filter(Number.isInteger)
      } else if (val !== undefined && val !== null && val !== '') {
        const parsed = parseInt(val, 10)
        if (Number.isInteger(parsed)) nextChecked = [parsed]
      }
      const options = this.data.voteDetailRes.options.map((opt, idx) =>
        Object.assign({}, opt, { checked: nextChecked.indexOf(idx) !== -1 })
      )
      this.setData({
        'voteDetailRes.options': options,
        checkedList: nextChecked
      })
    },

    previewVoteImage(e) {
      if (this.data.needShrink) {
        this.toDetail()
        return
      }
      const current = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.current
      if (!current || !this.data.voteDetailRes) return
      const urls = this.data.voteDetailRes.options
        .filter((opt) => opt && opt.image)
        .map((opt) => opt.image)
      wx.previewImage({ current, urls })
    },

    async voteConfirm() {
      if (this.voting || this.data.recordVoteResult.length > 0 || this.data.voteState !== 0) return
      const checkedList = Array.isArray(this.data.checkedList) ? this.data.checkedList.slice() : []
      if (checkedList.length <= 0) {
        wx.showToast({ title: '请选择投票选项', icon: 'none' })
        return
      }
      const prevDetail = JSON.parse(JSON.stringify(this.data.voteDetailRes))
      const optimisticDetail = JSON.parse(JSON.stringify(this.data.voteDetailRes))
      optimisticDetail.amount = (Number(optimisticDetail.amount) || 0) + 1
      checkedList.forEach((idx) => {
        if (optimisticDetail.options[idx]) {
          optimisticDetail.options[idx].amount = (Number(optimisticDetail.options[idx].amount) || 0) + 1
        }
      })

      this.voting = true
      this.setData({ voteAni: true })
      this.syncVoteState(optimisticDetail, checkedList)

      try {
        const app = typeof getApp === 'function' ? getApp() : null
        const schoolId = this.data.schoolId || (app && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) || ''
        const res = await voteService.castVote({
          postId: this.data.snsId,
          schoolId,
          voteValue: checkedList
        })
        const finalDetail = (res && res.voteDetail) || optimisticDetail
        const finalResult = (res && Array.isArray(res.voteResult)) ? res.voteResult : checkedList
        this.syncVoteState(finalDetail, finalResult)
        this.triggerEvent('voted', {
          snsId: this.data.snsId,
          voteDetail: finalDetail,
          voteResult: finalResult
        })
      } catch (err) {
        this.setData({ recordVoteResult: [] })
        this.syncVoteState(prevDetail, [])
        wx.showToast({ title: errorMessage(err, '投票失败，请重试'), icon: 'none' })
      } finally {
        this.voting = false
      }
    },

    toDetail() {
      if (this.data.detailMode) return
      this.triggerEvent('todetail', { snsId: this.data.snsId })
    },

    tapBox() {
      if (this.data.needShrink || !this.data.ableOperateVote) {
        this.toDetail()
      }
    }
  }
})
