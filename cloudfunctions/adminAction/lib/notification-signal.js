'use strict'
/**
 * 云函数共享：消息红点信号（user_notification_signals）
 * ------------------------------------------------------------------
 * 背景：本项目此前在 6 个云函数里各放了一份同名实现，且已经漂移：
 *   - fbpl 版先 update、失败后再 ensureSignal 重试（修复过"信号文档缺失导致红点不动"）
 *   - 其余 5 份先 ensureSignal 再 update，没有重试分支
 * 结果：同一件"给用户红点 +1"的事，随触发入口不同而表现不同。
 *
 * 本模块把两种实现合并为唯一口径：
 *   1) 先直接 update（正常路径只花 1 次写）
 *   2) 若 SDK 明确返回 updated === 0（文档不存在），再 ensureSignal 并重试
 *   3) 若 update 抛错，同样走 ensureSignal + 重试
 *   4) 若返回值无法判定（旧 SDK / 测试桩没有 stats），按成功处理，保持旧行为
 *
 * 注意：本文件是源文件，位于 scripts/cloud-shared/。
 * 云函数按目录独立部署，无法跨目录 require，因此由 scripts/sync-cloud-shared.js
 * 复制到 cloudfunctions/<fn>/lib/notification-signal.js。请勿直接改复制件。
 */

const COLLECTION = 'user_notification_signals'

function patchData(db) {
  return {
    version: db.command.inc(1),
    updatedAt: Date.now()
  }
}

async function ensureSignal(db, user) {
  if (!db || !user || !user.userId || !user._openid) return false
  try {
    await db.collection(COLLECTION).doc(user.userId).get()
    return true
  } catch (error) {
    // 集合可能从未创建过：先尝试建集合，再写入信号文档
    try {
      if (typeof db.createCollection === 'function') await db.createCollection(COLLECTION)
    } catch (_) {}
    try {
      await db.collection(COLLECTION).add({
        data: {
          _id: user.userId,
          _openid: user._openid,
          userId: user.userId,
          version: 0,
          updatedAt: Date.now()
        }
      })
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
  if (!db || !user || !user.userId) return false
  const update = () => db.collection(COLLECTION).doc(user.userId).update({ data: patchData(db) })

  let updatedCount = null
  try {
    const result = await update()
    const stats = result && result.stats
    if (stats && typeof stats.updated === 'number') updatedCount = stats.updated
    else return true // 无法判定时按成功处理（兼容旧 SDK / 测试桩）
  } catch (error) {
    updatedCount = 0
  }

  if (updatedCount === 0) {
    if (!(await ensureSignal(db, user))) return false
    try {
      await update()
      return true
    } catch (error) {
      console.error('通知信号更新失败', user.userId, error)
      return false
    }
  }
  return true
}

async function bumpForDocumentId(db, documentId) {
  if (!db || !documentId) return false
  try {
    const result = await db.collection('users').doc(documentId).get()
    return bumpForUser(db, result.data)
  } catch (error) {
    console.error('通知信号用户解析失败', documentId, error)
    return false
  }
}

async function bumpForOpenId(db, openid) {
  if (!db || !openid) return false
  try {
    const result = await db.collection('users').where({ _openid: openid }).limit(1).get()
    return bumpForUser(db, result.data && result.data[0])
  } catch (error) {
    console.error('通知信号用户解析失败', error)
    return false
  }
}

module.exports = { ensureSignal, bumpForUser, bumpForDocumentId, bumpForOpenId }
