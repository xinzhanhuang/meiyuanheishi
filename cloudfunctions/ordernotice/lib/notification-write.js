/**
 * 站内通知写入的统一入口。
 *
 * 各云函数此前各自拼 payload、各自 update push、各自决定红点信号，
 * 字段与时机容易漂移。这里只收敛两件事：
 *   1. payload 的公共字段（id / time）
 *   2. 写入方式（push 到 users 文档的 message / dzmessage 数组）
 *
 * 红点信号（bumpForUser / bumpForDocumentId / bumpForOpenId）仍由调用方负责：
 * 有的在事务内写入、事务外 bump，有的按 openid 定位用户，收敛进来会改变行为。
 */

function newNotificationId() {
  return Date.now().toString() + Math.random().toString(36).slice(2, 11)
}

/**
 * 补齐通知的公共字段。调用方已提供 id / time 时保持原值，保证行为不变。
 */
function buildNotification(fields) {
  const payload = Object.assign({}, fields || {})
  if (!payload.id) payload.id = newNotificationId()
  if (!payload.time) payload.time = Date.now()
  return payload
}

async function pushNotification(collection, documentId, field, payload, command) {
  if (typeof collection !== 'function' || !documentId || !field || !payload) return false
  if (!command || typeof command.push !== 'function') {
    throw new Error('notification-write: 缺少 db.command（无法构造 push 操作）')
  }
  await collection('users').doc(documentId).update({ data: { [field]: command.push({ each: [payload], slice: -99 }) } })
  return true
}

async function pushNotificationByOpenId(db, openid, field, payload, command) {
  if (!db || !openid || !field || !payload) return false
  if (!command || typeof command.push !== 'function') {
    throw new Error('notification-write: 缺少 db.command（无法构造 push 操作）')
  }
  await db.collection('users').where({ _openid: openid }).update({ data: { [field]: command.push({ each: [payload], slice: -99 }) } })
  return true
}

module.exports = { newNotificationId, buildNotification, pushNotification, pushNotificationByOpenId }
