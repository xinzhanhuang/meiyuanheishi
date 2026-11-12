/**
 * 帖子点赞 / 收藏（马住）关系存储。
 *
 * 原先喜欢和收藏的用户 ID 直接内嵌在帖子文档的 ss_xx.dianzanid / ss_xx.Mazhu 数组里，
 * 热门内容会让单文档逼近 1MB，并且每次点赞都要重写整篇帖子。
 * 这里把关系拆成独立集合：一条关系一个文档，_id 使用 userId_postId 保证唯一。
 *
 * 过渡期兼容：新代码优先读集合，读不到时回退旧数组；写入时同步把本人从旧数组里 pull 掉，
 * 旧数组只减不增。
 */

const LIKE_COLLECTION = 'post_likes'
const BOOKMARK_COLLECTION = 'post_bookmarks'

function relationId(userId, postId) {
  return `${userId}_${postId}`
}

async function ensureRelationCollection(db, name) {
  try {
    if (db && typeof db.createCollection === 'function') await db.createCollection(name)
  } catch (_) {}
}

function legacyIncludes(list, userId) {
  return Array.isArray(list) && Boolean(userId) && list.includes(userId)
}

async function hasRelation(db, collection, userId, postId) {
  if (!db || !userId || !postId) return false
  try {
    const res = await db.collection(collection).doc(relationId(userId, postId)).get()
    return Boolean(res && res.data && res.data.userId)
  } catch (_) {
    return false
  }
}

/**
 * 批量查询当前用户对一组帖子的关系，返回 { postId: true }
 */
async function relationsOf(db, collection, userId, postIds) {
  const result = {}
  if (!db || !userId || !Array.isArray(postIds) || postIds.length === 0) return result
  const ids = postIds.filter(Boolean).slice(0, 100)
  if (ids.length === 0) return result
  try {
    const _ = db.command
    const res = await db.collection(collection)
      .where({ userId, postId: _.in(ids) })
      .limit(ids.length)
      .get()
    ;(res.data || []).forEach(item => {
      if (item && item.postId) result[item.postId] = true
    })
  } catch (_) {}
  return result
}

/**
 * 查询收藏了某帖子的用户（用于评论时给马住用户发通知）
 */
async function listBookmarkUserIds(db, postId, limit = 200) {
  if (!db || !postId) return []
  try {
    const res = await db.collection(BOOKMARK_COLLECTION)
      .where({ postId })
      .limit(Math.min(Math.max(Number(limit) || 200, 1), 500))
      .get()
    return (res.data || []).map(item => item && item.userId).filter(Boolean)
  } catch (_) {
    return []
  }
}

module.exports = {
  LIKE_COLLECTION,
  BOOKMARK_COLLECTION,
  relationId,
  ensureRelationCollection,
  legacyIncludes,
  hasRelation,
  relationsOf,
  listBookmarkUserIds
}
