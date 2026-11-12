'use strict'
/**
 * 云函数共享：业务身份判定（唯一口径）
 * ------------------------------------------------------------------
 * 背景：历史数据里同一个用户可能有三种标识
 *   - userId     2.0 业务主键（usr_xxx），新写入一律使用它
 *   - _id        云数据库文档 ID（旧管理表 / 周边帖曾把它当作者 ID）
 *   - _openid    微信应用登录映射，不是业务主键
 *
 * 各云函数此前各自手写 `x === userId || x === _id || x === _openid`，
 * 口径散落、容易漏掉某一路，也是"周边帖写 _id"长期无法收敛的原因之一。
 *
 * 本模块只做**判断**，不做迁移：
 *   - 新数据写入仍必须使用 userId（见 AGENTS.md 第 6 条）
 *   - 读取沿用三路兼容，直到历史数据回填完成
 *
 * 注意：本文件是源文件，位于 scripts/cloud-shared/。
 * 由 scripts/sync-cloud-shared.js 复制到 cloudfunctions/<fn>/lib/identity.js。
 */

function actorIds(actor) {
  if (!actor || typeof actor !== 'object') return []
  const ids = []
  if (typeof actor.userId === 'string' && actor.userId) ids.push(actor.userId)
  if (typeof actor._id === 'string' && actor._id) ids.push(actor._id)
  if (typeof actor._openid === 'string' && actor._openid) ids.push(actor._openid)
  return Array.from(new Set(ids))
}

/**
 * 单个候选值是否指向该用户（兼容 userId / _id / _openid）。
 */
function isActor(actor, candidate) {
  if (typeof candidate !== 'string' || !candidate) return false
  return actorIds(actor).includes(candidate)
}

/**
 * 数组中是否包含该用户的任一标识（用于 dianzanid / Mazhu / jubao 等历史数组）。
 */
function isAmong(actor, candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) return false
  const ids = actorIds(actor)
  if (ids.length === 0) return false
  return candidates.some(item => typeof item === 'string' && ids.includes(item))
}

/**
 * 两个用户对象是否指向同一个人（任一路标识相交即认为是同一人）。
 */
function sameActor(a, b) {
  const left = actorIds(a)
  if (left.length === 0) return false
  return actorIds(b).some(id => left.includes(id))
}

/**
 * 新数据写入使用的作者主键：只允许 userId。
 * 返回空字符串表示该账号缺少 2.0 主键，调用方应拒绝写入而不是退回 _id。
 */
function businessUserId(actor) {
  return actor && typeof actor.userId === 'string' ? actor.userId : ''
}

module.exports = { actorIds, isActor, isAmong, sameActor, businessUserId }
