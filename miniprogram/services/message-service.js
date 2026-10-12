function records(value) {
  return Array.isArray(value) ? value : []
}

function filterMessages(value, app) {
  // 消息属于用户；按消息自身的内容学校跳转，不受当前浏览学校过滤。
  return records(value).filter(message => message && typeof message.schoolId === 'string' && message.schoolId.trim())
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

const SYSTEM_TYPES = new Set([
  'jubao', 'jubaoplus', 'post_moderation', 'appeal_result',
  'user_restriction', 'announcement', 'host_grant', 'reject'
])
const ORDER_TYPES = new Set(['takeorder'])

function categorizeMessages(messages) {
  const interactive = []
  const order = []
  const system = []
  records(messages).forEach(msg => {
    if (!msg) return
    if (SYSTEM_TYPES.has(msg.type)) {
      system.push(msg)
    } else if (ORDER_TYPES.has(msg.type) || msg.isorder) {
      order.push(msg)
    } else {
      interactive.push(msg)
    }
  })
  return { interactive, order, system }
}

function getVisibleUserMessages(user, app) {
  const visible = filterMessages(user && user.message, app)
  const categorized = categorizeMessages(visible)
  return {
    message: visible,
    dzmessage: filterMessages(user && user.dzmessage, app),
    categorized
  }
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

module.exports = { filterMessages, getVisibleUserMessages, removeMessage, clearMessages, subscribeCurrentUser, categorizeMessages, SYSTEM_TYPES, ORDER_TYPES }
