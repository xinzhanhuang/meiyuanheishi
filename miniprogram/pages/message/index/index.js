// pages/message/index/index.js
const app = getApp()
const messageService = require('../../../services/message-service')
const { callCloudFunction } = require('../../../utils/cloud-call')
const utils = require('../../../utils/util.js')

const SYSTEM_TYPES = new Set([
  'jubao', 'jubaoplus', 'post_moderation', 'appeal_result',
  'user_restriction', 'announcement', 'host_grant', 'host_assessment', 'reject'
])

function formatTime(val) {
  if (!val) return ''
  const date = new Date(val)
  if (isNaN(date.getTime())) return ''
  const now = new Date()

  const isToday = date.getFullYear() === now.getFullYear() &&
                  date.getMonth() === now.getMonth() &&
                  date.getDate() === now.getDate()

  const pad = n => (n < 10 ? '0' + n : n)
  const hours = pad(date.getHours())
  const minutes = pad(date.getMinutes())

  if (isToday) {
    return `${hours}:${minutes}`
  }

  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const isYesterday = date.getFullYear() === yesterday.getFullYear() &&
                      date.getMonth() === yesterday.getMonth() &&
                      date.getDate() === yesterday.getDate()

  if (isYesterday) {
    return `昨天 ${hours}:${minutes}`
  }

  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日`
  }

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function formatSummary(msg) {
  if (!msg) return ''
  const type = msg.type
  const name = msg.name || '同学'
  const isOrder = !!msg.isorder

  switch (type) {
    case 'dianzan':
      return `${name} 赞了你的${isOrder ? '派单' : '帖子'}`
    case 'pldianzan':
      return `${name} 点赞了你的评论`
    case 'shoucang':
      return `${name} 收藏了你的${isOrder ? '派单' : '帖子'}`
    case 'pinglun':
      return msg.liuyan ? `${name}: ${msg.liuyan}` : `${name} 评论了你的${isOrder ? '派单' : '帖子'}`
    case 'huifu':
      return msg.liuyan ? `${name}: ${msg.liuyan}` : `${name} 回复了你的评论`
    case 'zhoubiantype':
      return msg.bhfpl ? `${name} 回复了你的周边留言` : `${name} 留言了一条周边`
    case 'Mazhupinglun':
      return `${name} 评论了你马住的${isOrder ? '订单' : '帖子'}`
    case 'takeorder':
      return msg.isTaker ? '你已成功接单，点击查看详情' : `${name} 接了你的派单`
    case 'order_reopened':
      return '订单已重新开放接单'
    case 'order_completed':
      return '订单已顺利完成'
    case 'order_canceled':
      return '订单已被取消'
    case 'jubao':
      return `你的${isOrder ? '订单' : '帖子'}被举报隐藏`
    case 'jubaoplus':
      return `你的${isOrder ? '订单' : '帖子'}已被管理员封禁`
    case 'post_moderation':
      return msg.moderationAction === 'restored' ? '帖子已恢复正常展示' : '帖子已被管理员处理，可查看申诉'
    case 'appeal_result':
      return '帖子申诉结果已更新'
    case 'user_restriction':
      return '账号受到处罚限制通知'
    case 'announcement':
      return msg.title || '收到一条校园公告'
    case 'host_grant':
      return '校园主持人权限变动通知'
    case 'reject':
      return '派单审核未通过通知'
    default:
      if (msg.liuyan) return `${name}: ${msg.liuyan}`
      if (msg.content) return msg.content
      if (msg.title) return msg.title
      return isOrder ? '有一条派单新动态' : '有一条新互动消息'
  }
}

Page({
  data: {
    unreadCounts: {
      order: 0,
      like_fav: 0,
      comment_reply: 0,
      system: 0,
      interactive: 0
    },
    totalUnread: 0,
    totalMessages: 0,
    latestMessages: {
      order: null,
      like_fav: null,
      comment_reply: null,
      system: null,
      interactive: null
    },
    recentMessages: [],
    loading: false
  },

  onLoad() {
    this.updateMessageData()
  },

  onShow() {
    this.updateMessageData()
    if (app.ensureCurrentUser) {
      app.ensureCurrentUser({ refresh: true })
        .then(() => {
          this.updateMessageData()
        })
        .catch(err => {
          console.warn('刷新用户信息失败', err)
        })
    }
  },

  onPullDownRefresh() {
    if (app.ensureCurrentUser) {
      app.ensureCurrentUser({ refresh: true })
        .then(() => {
          this.updateMessageData()
          wx.stopPullDownRefresh()
        })
        .catch(() => {
          wx.stopPullDownRefresh()
        })
    } else {
      this.updateMessageData()
      wx.stopPullDownRefresh()
    }
  },

  updateMessageData() {
    const userInfo = app.userInfo || {}
    const visible = messageService.getVisibleUserMessages(userInfo, app)
    const categorized = visible.categorized || messageService.categorizeMessages(visible.message || [], visible.dzmessage || [])

    const sortByTime = list => (list || []).slice().sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())

    const orderList = sortByTime(categorized.order)
    const likeFavList = sortByTime(categorized.like_fav)
    const commentReplyList = sortByTime(categorized.comment_reply)
    const systemList = sortByTime(categorized.system)
    const interactiveList = sortByTime(categorized.interactive)

    const unreadCounts = {
      order: (categorized.unreadCounts && typeof categorized.unreadCounts.order === 'number') ? categorized.unreadCounts.order : orderList.filter(m => !m.read).length,
      like_fav: (categorized.unreadCounts && typeof categorized.unreadCounts.like_fav === 'number') ? categorized.unreadCounts.like_fav : likeFavList.filter(m => !m.read).length,
      comment_reply: (categorized.unreadCounts && typeof categorized.unreadCounts.comment_reply === 'number') ? categorized.unreadCounts.comment_reply : commentReplyList.filter(m => !m.read).length,
      system: (categorized.unreadCounts && typeof categorized.unreadCounts.system === 'number') ? categorized.unreadCounts.system : systemList.filter(m => !m.read).length,
      interactive: (categorized.unreadCounts && typeof categorized.unreadCounts.interactive === 'number') ? categorized.unreadCounts.interactive : interactiveList.filter(m => !m.read).length
    }

    const totalUnread = unreadCounts.order + unreadCounts.like_fav + unreadCounts.comment_reply + unreadCounts.system
    const totalMessages = orderList.length + likeFavList.length + commentReplyList.length + systemList.length

    const buildLatestItem = list => {
      if (!list || list.length === 0) return null
      const top = list[0]
      return {
        summary: formatSummary(top),
        timeText: formatTime(top.time),
        raw: top
      }
    }

    // 消息列表流汇聚业务动态（评论回复、点赞收藏、派单履约、马住等），排除被封禁与系统治理通知（系统通知统一在系统通知栏提示）
    const allList = sortByTime([
      ...orderList,
      ...likeFavList,
      ...commentReplyList
    ])

    const recentMessages = allList.slice(0, 50).map(item => {
      const isSystem = SYSTEM_TYPES.has(item.type)
      const actionText = formatSummary(item)
      let desc = item.bhfpl || item.plnr || item.ywnr || item.zbtitle || item.liuyan || item.content || ''
      if (item.type === 'post_moderation' && item.moderationReason) {
        desc = `原因：${item.moderationReason}`
      }
      return {
        id: item.id || item._id,
        ssid: item.ssid,
        postId: item.postId,
        type: item.type,
        name: item.name || (isSystem ? '系统通知' : '同学'),
        photo: item.photo || (isSystem ? '/images/icon/feng.png' : '/images/message/touxiang1.png'),
        isSystem,
        timeText: formatTime(item.time),
        actionText,
        desc,
        isOrder: !!item.isorder,
        read: !!item.read,
        previewImage: (item.tp && item.tp[0]) || (item.images && item.images[0]) || '',
        raw: item
      }
    })

    this.setData({
      unreadCounts,
      totalUnread,
      totalMessages,
      latestMessages: {
        order: buildLatestItem(orderList),
        like_fav: buildLatestItem(likeFavList),
        comment_reply: buildLatestItem(commentReplyList),
        system: buildLatestItem(systemList),
        interactive: buildLatestItem(interactiveList)
      },
      recentMessages,
      loading: false
    })

    // 同步刷新底部TabBar角标
    if (app.refreshMessageBadge) {
      app.refreshMessageBadge()
    }
  },

  navigateToCategory(e) {
    const tab = e.currentTarget.dataset.tab || 'interactive'
    wx.navigateTo({
      url: `/pages/message/xiaoxi/xiaoxi?tab=${tab}`
    })
  },

  // 点击单条动态：标为已读并精准跳转
  onMessageItemTap(e) {
    const item = e.currentTarget.dataset.item
    if (!item) return
    const raw = item.raw || item
    const type = raw.type
    const id = raw.id || item.id

    // 标为已读
    if (!raw.read && id) {
      messageService.markMessageLocallyRead(app.userInfo, id)
      this.updateMessageData()
      const isLike = type === 'dianzan' || type === 'pldianzan' || type === 'shoucang' || raw.isLike
      const tab = isLike ? 'like_fav' : (SYSTEM_TYPES.has(type) ? 'system' : (raw.isorder ? 'order' : 'comment_reply'))
      callCloudFunction('login', { action: 'markMessageRead', id, tab }).catch(err => {
        console.warn('标读失败', err)
      })
    }

    // 0. 帖子点赞或帖子收藏通知直接跳转对应帖子
    if (type === 'dianzan' || type === 'shoucang') {
      const targetPostId = raw.postId || raw.ssid || id
      const schoolId = raw.schoolId
      if (!schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return }
      wx.navigateTo({
        url: utils.getPostTargetUrl({
          postId: targetPostId,
          postType: raw.postType || 'ss',
          source: 'message',
          schoolId
        })
      })
      return
    }

    // 1. 账号处罚通知：直接弹窗提醒处罚原因与限制说明
    if (type === 'user_restriction') {
      wx.showModal({
        title: '账号状态提醒',
        content: raw.plnr || raw.content || '当前账号受到校园社区规范限制。如需咨询或申诉，请联系平台管理人员。',
        showCancel: false,
        confirmText: '我知道了'
      })
      return
    }

    // 2. 帖子违规/封禁/处置，跳转至“帖子审核详情”新页面
    const targetPostId = raw.postId || raw.ssid || id
    if (targetPostId && ['jubao', 'jubaoplus', 'post_moderation', 'reject'].includes(type)) {
      const reason = raw.moderationReason || raw.plnr || ''
      const action = raw.moderationAction || type
      const schoolId = raw.schoolId || ''
      const time = raw.time || ''
      const nr = raw.ywnr || raw.zbtitle || ''
      wx.navigateTo({
        url: `/pages/post/audit-detail/audit-detail?postId=${encodeURIComponent(targetPostId)}&reason=${encodeURIComponent(reason)}&action=${encodeURIComponent(action)}&schoolId=${encodeURIComponent(schoolId)}&time=${encodeURIComponent(time)}&nr=${encodeURIComponent(nr)}`
      })
      return
    }

    // 3. 系统公告或活动通知：弹窗阅读
    if (type === 'announcement' || type === 'host_assessment') {
      wx.showModal({
        title: raw.name || '系统公告',
        content: raw.plnr || raw.content || '暂无详细内容',
        showCancel: false,
        confirmText: '知道了'
      })
      return
    }

    // 4. 派单通知：关联具体帖子时直达帖子详情（查看接单信息与联系方式），无帖子时兜底进入派单消息分类列表
    if (raw.isorder || ['takeorder', 'order_reopened', 'order_completed', 'order_canceled'].includes(type)) {
      const orderPostId = raw.postId || raw.ssid || id
      const schoolId = raw.schoolId
      if (orderPostId && schoolId) {
        wx.navigateTo({
          url: utils.getPostTargetUrl({
            postId: orderPostId,
            postType: raw.postType || 'ss',
            source: 'message',
            schoolId
          })
        })
        return
      }
      wx.navigateTo({
        url: `/pages/message/xiaoxi/xiaoxi?tab=order`
      })
      return
    }

    // 5. 评论回复与马住帖子互动：精准定位到帖子评论区
    if (raw.schoolId) {
      const postType = raw.postType || (type === 'zhoubiantype' ? 'zhoubian' : 'ss')
      const target = utils.getPostTarget({
        postId: raw.postId || raw.ssid || id,
        postType,
        source: 'message',
        schoolId: raw.schoolId
      }, postType)
      const query = {
        id: target.postId,
        schoolId: raw.schoolId,
        source: 'message'
      }
      if (raw.commentId) {
        query.highlightCommentId = raw.commentId
      }
      wx.navigateTo({
        url: `${target.path}?${utils.toQueryString(query)}`
      })
      return
    }

    // 默认兜底：进入对应的分类列表
    wx.navigateTo({ url: '/pages/message/xiaoxi/xiaoxi?tab=comment_reply' })
  },

  // 长按单条动态：弹窗删除，解决“一条一条搁在那儿无法删除”的痛点
  onMessageItemLongPress(e) {
    const item = e.currentTarget.dataset.item
    if (!item) return
    const raw = item.raw || item
    const id = raw.id || item.id
    if (!id) return

    const isLike = item.type === 'dianzan' || item.type === 'pldianzan' || item.type === 'shoucang' || raw.isLike
    const messageType = isLike ? 'dzmessage' : 'message'

    wx.showActionSheet({
      itemList: ['删除该消息'],
      itemColor: '#fa5051',
      success: (res) => {
        if (res.tapIndex === 0) {
          callCloudFunction('login', { action: 'removeMessage', messageType, id }).then(() => {
            app.removeVisibleMessage(messageType, id)
            this.updateMessageData()
            wx.showToast({ title: '已删除', icon: 'none', duration: 800 })
          }).catch(err => {
            console.error('删除通知失败', err)
            wx.showToast({ title: '删除失败', icon: 'none' })
          })
        }
      }
    })
  },

  // 全部标为已读
  async handleMarkAllRead() {
    if (this._isMarkingAllRead) return

    if (!app.userInfo || !app.userInfo.userId) {
      wx.showToast({
        title: '请先登录',
        icon: 'none',
        duration: 1200
      })
      return
    }

    if (this.data.totalUnread === 0) {
      wx.showToast({
        title: '当前无未读消息',
        icon: 'none',
        duration: 1200
      })
      return
    }

    this._isMarkingAllRead = true

    // 本地优先快速标读
    messageService.markAllMessagesLocallyRead(app.userInfo, 'all')
    this.updateMessageData()

    try {
      const res = await callCloudFunction('login', { action: 'markMessageRead', tab: 'all' })
      if (!res || !res.result || res.result.success === false) {
        throw new Error((res && res.result && res.result.errMsg) || '云端同步失败')
      }
      if (app.refreshMessageBadge) {
        app.refreshMessageBadge()
      }
      wx.showToast({
        title: '已全部标为已读',
        icon: 'none',
        duration: 800
      })
    } catch (err) {
      console.warn('全部标读同步失败，回滚本地', err)
      if (app.ensureCurrentUser) {
        try {
          await app.ensureCurrentUser({ refresh: true })
          this.updateMessageData()
        } catch (e) {}
      }
      wx.showToast({
        title: '同步失败，请重试',
        icon: 'none',
        duration: 1500
      })
    } finally {
      this._isMarkingAllRead = false
    }
  }
})
