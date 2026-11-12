'use strict'
/**
 * 云函数共享：admin_roles 授权判定（唯一口径）
 * ------------------------------------------------------------------
 * 背景：admin_roles 同时存在两种记录形态
 *   1) v2 grant：{ schemaVersion: 2, subjectIdType: 'userId', userId, role, schoolId,
 *                  active, startsAt, expiresAt, revokedAt, schoolIds }
 *   2) legacy grant：{ userId, role, schoolId, active }（无 schemaVersion）
 *
 * 此前各云函数各自实现判定，出现 3 种严格度：部分实现只查 active:true，
 * 不校验 revokedAt / startsAt / expiresAt，导致「治理中心已失效的授权，
 * 在详情页/删除通路仍然有效」。
 *
 * 本模块统一两种形态的判定，并强制：active === true、未撤销、未生效/已过期拦截。
 * v2 记录额外要求 subjectIdType === 'userId' 且不得使用 schoolIds。
 *
 * 注意：本文件是源文件，位于 scripts/cloud-shared/。
 * 云函数按目录独立部署，无法跨目录 require，因此由 scripts/sync-cloud-shared.js
 * 复制到 cloudfunctions/<fn>/lib/auth.js。请勿直接改复制件，改动会被覆盖。
 */

const ROLES = ['hq_admin', 'big_host', 'small_host']
const COLLECTION = 'admin_roles'
const PAGE_LIMIT = 100

function text(value, max = 128) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function finiteTime(value) {
  return Number.isFinite(value)
}

/**
 * 记录本身是否仍然有效（与学校无关）。
 * @param {object} record admin_roles 文档
 * @param {string} userId 业务用户 ID（usr_xxx）
 * @param {number} now 当前时间戳
 */
function grantIsActive(record, userId, now = Date.now()) {
  if (!record || typeof record !== 'object') return false
  if (record.active !== true) return false

  const expectedUserId = text(userId)
  if (!expectedUserId || text(record.userId) !== expectedUserId) return false
  if (!ROLES.includes(record.role)) return false
  if (record.revokedAt != null) return false

  if (record.startsAt != null && (!finiteTime(record.startsAt) || record.startsAt > now)) return false
  if (record.expiresAt != null && (!finiteTime(record.expiresAt) || record.expiresAt <= now)) return false

  if (record.schemaVersion === 2) {
    if (record.subjectIdType !== 'userId') return false
    if (record.schoolIds != null) return false
  }
  return true
}

/**
 * 记录是否覆盖目标学校。
 * hq_admin 覆盖 '*' 或指定学校；其它角色只覆盖自身 schoolId。
 * 兼容旧字段 scopeSchoolId（历史管理表遗留，仅对无 schemaVersion 的记录生效）。
 */
function grantCoversSchool(record, schoolId) {
  if (!record || typeof record !== 'object') return false
  const target = text(schoolId)
  if (!target) return false

  if (record.role === 'hq_admin') {
    return text(record.schoolId) === '*' || text(record.schoolId) === target
  }
  if (text(record.schoolId) === target) return true
  if (record.schemaVersion !== 2) {
    const scope = text(record.scopeSchoolId)
    return scope === '*' || scope === target
  }
  return false
}

/**
 * 读取用户当前 active 的授权记录（单页上限 100，授权数量天然很小）。
 */
async function loadGrants(db, userId) {
  const target = text(userId)
  if (!db || !target) return []
  try {
    const result = await db.collection(COLLECTION)
      .where({ userId: target, active: true })
      .limit(PAGE_LIMIT)
      .get()
    return Array.isArray(result && result.data) ? result.data : []
  } catch (_) {
    return []
  }
}

/**
 * 是否具备目标学校的管理权（默认：总部 或 该校任一主持人）。
 *
 * options:
 *   roles      只接受指定角色，例如 ['hq_admin', 'big_host']
 *   requireV2  只接受 schemaVersion === 2 的记录（用于"必须走新版授权"的高危入口）
 *   now        注入时间，便于测试
 */
async function isAdminForSchool(db, userId, schoolId, options = {}) {
  const now = options.now != null ? options.now : Date.now()
  if (!text(userId) || !text(schoolId)) return false
  const roles = Array.isArray(options.roles) && options.roles.length ? options.roles : ROLES
  const requireV2 = options.requireV2 === true
  const records = await loadGrants(db, userId)
  return records.some(record => {
    if (!grantIsActive(record, userId, now)) return false
    if (!roles.includes(record.role)) return false
    if (requireV2 && record.schemaVersion !== 2) return false
    // v2 总部授权必须是全局 '*'；带具体 schoolId 的 v2 hq 记录按脏数据拒绝
    if (requireV2 && record.role === 'hq_admin' && text(record.schoolId) !== '*') return false
    return grantCoversSchool(record, schoolId)
  })
}

/**
 * 是否为总部管理员（hq_admin）。
 * v2 记录要求 schoolId === '*'；legacy 记录保持历史宽松口径（可用 requireV2 关闭）。
 *
 * options:
 *   requireV2   只接受 schemaVersion === 2 的记录
 *   exactlyOne  必须"恰好一条"有效总部授权（与 adminAction 的 hq.length === 1 口径一致）
 *   now         注入时间，便于测试
 */
async function isHqAdmin(db, userId, options = {}) {
  const now = options.now != null ? options.now : Date.now()
  const target = text(userId)
  if (!target) return false
  const requireV2 = options.requireV2 === true
  const records = await loadGrants(db, target)
  const matched = records.filter(record => {
    if (!grantIsActive(record, target, now)) return false
    if (record.role !== 'hq_admin') return false
    if (requireV2 && record.schemaVersion !== 2) return false
    if (record.schemaVersion === 2) return text(record.schoolId) === '*'
    return true
  })
  return options.exactlyOne === true ? matched.length === 1 : matched.length > 0
}

module.exports = {
  ROLES,
  grantIsActive,
  grantCoversSchool,
  loadGrants,
  isAdminForSchool,
  isHqAdmin
}
