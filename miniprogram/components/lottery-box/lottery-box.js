const app = getApp()
const { callCloudFunction } = require('../../utils/cloud-call')

function formatDateTime(timestamp) {
  if (!timestamp) return '近期'
  const date = new Date(Number(timestamp))
  if (isNaN(date.getTime())) return '近期'
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${d} ${hh}:${mm}`
}

Component({
  options: {
    styleIsolation: 'apply-shared'
  },

  properties: {
    lottery: {
      type: Object,
      value: null,
      observer: function (newVal) {
        if (newVal) {
          this.initLotteryState(newVal)
        }
      }
    },
    postId: {
      type: String,
      value: ''
    },
    authorId: {
      type: String,
      value: ''
    },
    authorName: {
      type: String,
      value: ''
    },
    isAuthor: {
      type: Boolean,
      value: false
    }
  },

  data: {
    hasJoin: false,
    formattedDrawTime: '',
    isEnd: false,
    winners: [],
    isWinner: false,
    canViewContact: false,
    contact: '',
    showWinnersModal: false
  },

  lifetimes: {
    attached() {
      if (this.data.lottery) {
        this.initLotteryState(this.data.lottery)
      }
    }
  },

  methods: {
    initLotteryState(lottery) {
      if (!lottery) return
      const currentUserId = (app.userInfo && app.userInfo.userId) || ''
      const joinList = Array.isArray(lottery.joinUserIds) ? lottery.joinUserIds : []
      const hasJoin = Boolean(currentUserId && joinList.includes(currentUserId))
      const isEnd = Boolean(lottery.isEnd)
      const winners = Array.isArray(lottery.winners) ? lottery.winners : []
      const isWinner = Boolean(lottery.isWinner || (isEnd && currentUserId && winners.some(w => w && w.userId === currentUserId)))
      const contact = String(lottery.contact || '').trim()
      const canViewContact = Boolean(lottery.canViewContact || (contact && (isWinner || this.data.isAuthor)))
      const formattedDrawTime = formatDateTime(lottery.drawTime)

      this.setData({
        hasJoin,
        isEnd,
        winners,
        isWinner,
        canViewContact,
        contact: canViewContact ? contact : '',
        formattedDrawTime
      })

      // 惰性检测：如果到了开奖时间且尚未开奖，自动触发一次开奖
      if (!isEnd && lottery.drawTime && Date.now() >= lottery.drawTime) {
        this.triggerAutoDraw()
      }
    },

    // 评论发表成功后自动加入抽奖 (朵朵 1:1 joinLotteryAfterComment)
    async autoJoinAfterComment() {
      if (this.data.isEnd || this.data.hasJoin) return
      const currentUserId = (app.userInfo && app.userInfo.userId) || ''
      if (this.data.authorId && currentUserId && this.data.authorId === currentUserId) return

      try {
        const res = await callCloudFunction('getPublicContent', {
          action: 'joinLottery',
          postId: this.data.postId,
          op: 'join'
        })
        if (res && res.success && res.hasJoin) {
          this.setData({ hasJoin: true })
          wx.showToast({ title: '已自动参与抽奖', icon: 'success' })
          this.triggerEvent('lotteryChange', { hasJoin: true })
        }
      } catch (e) {
        console.warn('autoJoinAfterComment error:', e)
      }
    },

    // 自动到期开奖
    async triggerAutoDraw() {
      try {
        const res = await callCloudFunction('getPublicContent', {
          action: 'drawLottery',
          postId: this.data.postId
        })
        if (res && res.success && res.isEnd) {
          const winners = res.winners || []
          const currentUserId = (app.userInfo && app.userInfo.userId) || ''
          const isWinner = Boolean(res.isWinner || (currentUserId && winners.some(w => w && w.userId === currentUserId)))
          const contact = String(res.contact || '').trim()
          const canViewContact = Boolean(res.canViewContact || (contact && (isWinner || this.data.isAuthor)))
          this.setData({
            isEnd: true,
            winners,
            isWinner,
            canViewContact,
            contact: canViewContact ? contact : ''
          })
          this.triggerEvent('lotteryEnded', { winners })
        }
      } catch (e) {
        console.warn('triggerAutoDraw error:', e)
      }
    },

    onCopyContactTap() {
      const contact = this.data.contact
      if (!contact) return
      wx.setClipboardData({
        data: contact,
        success: () => {
          wx.showToast({ title: '领奖联系方式已复制', icon: 'success' })
        }
      })
    },

    onShowWinnersTap() {
      this.setData({ showWinnersModal: true })
    },

    onCloseWinnersTap() {
      this.setData({ showWinnersModal: false })
    },

    onWinnerTap(e) {
      const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
      const idx = Number(ds.index)
      const winner = (Number.isInteger(idx) && Array.isArray(this.data.winners) && this.data.winners[idx]) || {}
      const userId = String(winner.userId || winner.uid || winner._id || ds.userid || '').trim()
      const maskId = String(winner.maskId || '').trim()
      const username = String(winner.username || '校园同学').trim()
      const avatar = String(winner.userphoto || '/images/message/touxiang1.png').trim()

      let url = ''
      if (maskId) {
        url = `/pages/user-home/user-home?maskId=${encodeURIComponent(maskId)}&maskName=${encodeURIComponent(username)}&maskAvatar=${encodeURIComponent(avatar)}`
      } else if (userId) {
        url = `/pages/user-home/user-home?userId=${encodeURIComponent(userId)}`
      }
      if (!url) return

      this.setData({ showWinnersModal: false })
      wx.navigateTo({
        url,
        fail: () => {
          wx.redirectTo({ url })
        }
      })
    },

    preventTouchMove() {}
  }
})
