const COLLECTION = 'user_notification_signals'

async function ensureSignal(db, user) {
  if (!user || !user.userId || !user._openid) return false
  try {
    await db.collection(COLLECTION).doc(user.userId).get()
    return true
  } catch (error) {
    try {
      await db.collection(COLLECTION).add({ data: {
        _id: user.userId,
        _openid: user._openid,
        userId: user.userId,
        version: 0,
        updatedAt: Date.now()
      } })
      return true
    } catch (createError) {
      // 并发首次登录可能已由另一请求创建。
      try {
        await db.collection(COLLECTION).doc(user.userId).get()
        return true
      } catch (_) {
        console.error('通知信号初始化失败', user.userId, createError)
        return false
      }
    }
  }
}

async function bumpForUser(db, user) {
  if (!user || !user.userId) return false
  try {
    const res = await db.collection(COLLECTION).doc(user.userId).update({
      data: {
        version: db.command.inc(1),
        updatedAt: Date.now()
      }
    })
    if (res && res.stats && res.stats.updated > 0) return true
    if (await ensureSignal(db, user)) {
      await db.collection(COLLECTION).doc(user.userId).update({
        data: { version: db.command.inc(1), updatedAt: Date.now() }
      }).catch(() => {})
      return true
    }
  } catch (error) {
    if (await ensureSignal(db, user)) {
      try {
        await db.collection(COLLECTION).doc(user.userId).update({
          data: { version: db.command.inc(1), updatedAt: Date.now() }
        })
        return true
      } catch (_) {}
    }
    console.error('通知信号更新失败', user.userId, error)
    return false
  }
}

async function bumpForDocumentId(db, documentId) {
  if (!documentId) return false
  try {
    const result = await db.collection('users').doc(documentId).get()
    return bumpForUser(db, result.data)
  } catch (error) {
    console.error('通知信号用户解析失败', documentId, error)
    return false
  }
}

async function bumpForOpenId(db, openid) {
  if (!openid) return false
  try {
    const result = await db.collection('users').where({ _openid: openid }).limit(1).get()
    return bumpForUser(db, result.data && result.data[0])
  } catch (error) {
    console.error('通知信号用户解析失败', error)
    return false
  }
}

module.exports = { ensureSignal, bumpForUser, bumpForDocumentId, bumpForOpenId }
