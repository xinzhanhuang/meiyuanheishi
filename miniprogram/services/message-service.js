function records(value) {
  return Array.isArray(value) ? value : []
}

const SYSTEM_TYPES = new Set([
  'jubao', 'jubaoplus', 'post_moderation', 'appeal_result',
  'user_restriction', 'announcement', 'host_grant', 'host_assessment', 'reject',
  'comment_audit_fail', 'comment_moderation', 'post_audit_fail', 'post_network_retry'
])

function filterMessages(value, app) {
  // 消息属于用户；按消息自身的内容学校跳转，不受当前浏览学校过滤。
  // 系统通知类（公告、账号治理等）属于全局或用户账号本身，即使历史遗留未绑定 schoolId 亦保留呈现
  return records(value).filter(message => {
    if (!message) return false
    if (typeof message.schoolId === 'string' && message.schoolId.trim()) return true
    if (SYSTEM_TYPES.has(message.type)) return true
    return false
  })
}

function isVisibleMessage(message, app) {
  return filterMessages([message], app).length === 1
}

function removeMessage(value, id, app) {
  return records(value).filter(message => !(message && message.id === id))
}

function clearMessages(value, app) {
  return records(value).filter(message => !isVisibleMessage(message, app))
}

const ORDER_TYPES = new Set([
  'takeorder', 'order_reopened', 'order_completed', 'order_canceled'
])

function sortByTimeDesc(list) {
  return records(list).slice().sort((a, b) => {
    const tA = Number(a && a.time) || (a && a.time ? new Date(a.time).getTime() : 0)
    const tB = Number(b && b.time) || (b && b.time ? new Date(b.time).getTime() : 0)
    return tB - tA
  })
}

const LIKE_FAV_TYPES = new Set(['dianzan', 'pldianzan', 'shoucang'])

function categorizeMessages(messages, dzmessages = []) {
  const interactive = []
  const like_fav = []
  const comment_reply = []
  const track = []
  const order = []
  const system = []

  records(messages).forEach(msg => {
    if (!msg) return
    if (SYSTEM_TYPES.has(msg.type)) {
      system.push(msg)
    } else if (ORDER_TYPES.has(msg.type) || msg.isorder) {
      order.push(msg)
    } else if (LIKE_FAV_TYPES.has(msg.type)) {
      like_fav.push(msg)
      interactive.push(msg)
    } else if (msg.type === 'Mazhupinglun') {
      track.push(msg)
      interactive.push(msg)
    } else {
      comment_reply.push(msg)
      interactive.push(msg)
    }
  })

  // 将点赞与收藏消息聚合至 like_fav 及互动消息流
  records(dzmessages).forEach(dz => {
    if (!dz) return
    const resolvedType = (dz.type === 'pldianzan' || dz.type === 'shoucang') ? dz.type : 'dianzan'
    const item = Object.assign({}, dz, { type: resolvedType, isLike: true })
    like_fav.push(item)
    interactive.push(item)
  })

  const unreadCounts = {
    order: order.filter(m => !m.read).length,
    like_fav: like_fav.filter(m => !m.read).length,
    comment_reply: comment_reply.filter(m => !m.read).length,
    system: system.filter(m => !m.read).length,
    track: track.filter(m => !m.read).length,
    interactive: interactive.filter(m => !m.read).length
  }
  const totalUnread = unreadCounts.order + unreadCounts.like_fav + unreadCounts.comment_reply + unreadCounts.system + unreadCounts.track

  return {
    interactive,
    like_fav,
    comment_reply,
    track,
    order,
    system,
    unreadCounts,
    totalUnread
  }
}

function getVisibleUserMessages(user, app) {
  const visible = filterMessages(user && user.message, app)
  const visibleDz = filterMessages(user && user.dzmessage, app)
  const categorized = categorizeMessages(visible, visibleDz)
  return {
    message: visible,
    dzmessage: visibleDz,
    categorized
  }
}

function markMessageLocallyRead(user, messageId) {
  if (!user || !messageId) return false
  let changed = false
  const matchId = (item) => item && (item.id === messageId || item._id === messageId || item.ssid === messageId)
  const markList = (list) => {
    if (!Array.isArray(list)) return
    for (const item of list) {
      if (matchId(item) && !item.read) {
        item.read = true
        changed = true
      }
    }
  }
  markList(user.message)
  markList(user.dzmessage)

  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      const local = wx.getStorageSync('local_audit_fail_notices') || []
      if (Array.isArray(local) && local.length > 0) {
        let localChanged = false
        const updated = local.map(n => {
          if (matchId(n) && !n.read) {
            localChanged = true
            return Object.assign({}, n, { read: true })
          }
          return n
        })
        if (localChanged) {
          wx.setStorageSync('local_audit_fail_notices', updated)
        }
      }
    }
  } catch (_) {}

  return changed
}

function markPostMessagesLocallyRead(user, postId) {
  if (!user || !postId) return false
  let changed = false
  const matchPost = (item) => item && (item.postId === postId || item.ssid === postId)
  const markList = (list) => {
    if (!Array.isArray(list)) return
    for (const item of list) {
      if (matchPost(item) && !item.read) {
        item.read = true
        changed = true
      }
    }
  }
  markList(user.message)
  markList(user.dzmessage)

  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      const local = wx.getStorageSync('local_audit_fail_notices') || []
      if (Array.isArray(local) && local.length > 0) {
        let localChanged = false
        const updated = local.map(n => {
          if (matchPost(n) && !n.read) {
            localChanged = true
            return Object.assign({}, n, { read: true })
          }
          return n
        })
        if (localChanged) {
          wx.setStorageSync('local_audit_fail_notices', updated)
        }
      }
    }
  } catch (_) {}

  return changed
}

function markAllMessagesLocallyRead(user, tab) {
  if (!user) return false
  let changed = false
  const markItem = (item) => {
    if (item && !item.read) {
      item.read = true
      changed = true
    }
  }
  if (!tab || tab === 'all') {
    (user.message || []).forEach(markItem);
    (user.dzmessage || []).forEach(markItem);
  } else if (tab === 'like_fav') {
    (user.message || []).filter(m => LIKE_FAV_TYPES.has(m.type)).forEach(markItem);
    (user.dzmessage || []).forEach(markItem);
  } else if (tab === 'comment_reply') {
    (user.message || []).filter(m => !SYSTEM_TYPES.has(m.type) && !ORDER_TYPES.has(m.type) && !m.isorder && !LIKE_FAV_TYPES.has(m.type)).forEach(markItem);
  } else if (tab === 'interactive') {
    (user.message || []).filter(m => !SYSTEM_TYPES.has(m.type) && !ORDER_TYPES.has(m.type) && !m.isorder).forEach(markItem);
    (user.dzmessage || []).forEach(markItem);
  } else if (tab === 'order') {
    (user.message || []).filter(m => ORDER_TYPES.has(m.type) || m.isorder).forEach(markItem);
  } else if (tab === 'system') {
    (user.message || []).filter(m => SYSTEM_TYPES.has(m.type)).forEach(markItem);
  }

  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      if (!tab || tab === 'all' || tab === 'system') {
        const local = wx.getStorageSync('local_audit_fail_notices') || []
        if (Array.isArray(local) && local.length > 0) {
          const updated = local.map(n => Object.assign({}, n, { read: true }))
          wx.setStorageSync('local_audit_fail_notices', updated)
        }
      }
    }
  } catch (_) {}

  return changed
}

// 只监听当前用户的轻量信号；消息正文始终通过 login 的白名单接口取得。
function subscribeCurrentUser(userId, onChange, onError, options = {}) {
  if (!userId || !wx.cloud || !wx.cloud.database) throw new Error('NOTIFICATION_WATCH_UNAVAILABLE')
  const userService = require('./user-service')
  const maxRetries = Number.isInteger(options.maxRetries) ? options.maxRetries : 3
  let closed = false
  let watcher = null
  let retryTimer = null
  let retries = 0
  let version = null
  let pendingVersion = null
  let fetching = false
  let fingerprint = ''

  function refresh() {
    if (closed || fetching || pendingVersion === null) return
    fetching = true
    const requestedVersion = pendingVersion
    pendingVersion = null
    userService.getUserUpdates().then(user => {
      if (closed || !user || user.userId !== userId) return
      const next = JSON.stringify(user)
      if (next !== fingerprint) {
        fingerprint = next
        onChange(user)
      }
    }).catch(error => {
      if (!closed && onError) onError(error)
      // 当前版本未成功读取时，下一次前台同步仍会补偿。
    }).finally(() => {
      fetching = false
      if (!closed && pendingVersion !== null && pendingVersion !== requestedVersion) refresh()
    })
  }

  function connect() {
    if (closed || watcher) return
    try {
      watcher = wx.cloud.database().collection('user_notification_signals').doc(userId).watch({
        onChange(snapshot) {
          if (closed) return
          const doc = snapshot && snapshot.docs && snapshot.docs[0]
          if (!doc || doc.userId !== userId || !Number.isFinite(Number(doc.version))) return
          const nextVersion = Number(doc.version)
          if (version === nextVersion) return
          version = nextVersion
          pendingVersion = nextVersion
          refresh()
        },
        onError(error) {
          if (closed) return
          if (retryTimer) return
          if (watcher) watcher.close()
          watcher = null
          if (onError) onError(error)
          if (retries >= maxRetries) return
          const delay = Math.min(1000 * (2 ** retries), 8000)
          retries += 1
          retryTimer = setTimeout(() => { retryTimer = null; connect() }, delay)
        }
      })
    } catch (error) {
      watcher = null
      if (onError) onError(error)
      if (retries < maxRetries) {
        const delay = Math.min(1000 * (2 ** retries), 8000)
        retries += 1
        retryTimer = setTimeout(() => { retryTimer = null; connect() }, delay)
      }
    }
  }

  connect()
  return {
    close() {
      closed = true
      if (retryTimer) clearTimeout(retryTimer)
      if (watcher) watcher.close()
      retryTimer = null
      watcher = null
    }
  }
}

module.exports = {
  filterMessages,
  getVisibleUserMessages,
  removeMessage,
  clearMessages,
  subscribeCurrentUser,
  categorizeMessages,
  markMessageLocallyRead,
  markPostMessagesLocallyRead,
  markAllMessagesLocallyRead,
  sortByTimeDesc,
  SYSTEM_TYPES,
  ORDER_TYPES
}
