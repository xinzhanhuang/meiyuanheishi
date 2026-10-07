const schoolContext = require('./school-context-service')

// 回滚开关：跨院校隔离验证失败时改为 false，可立即恢复旧查询结果。
// 迁移完成后仍只改此策略入口，不在页面散落学校判断。
const QUERY_FILTER_ENABLED = true

function normalizeSchoolId(schoolId) {
  return String(schoolId || '').trim()
}

function isMissingSchoolId(record) {
  return !record || !normalizeSchoolId(record.schoolId)
}

function legacyMissingSchoolIdPolicy(schoolId) {
  const applies = false
  return {
    applies,
    mode: 'reject',
    description: '缺失 schoolId 的记录不属于任何学校。'
  }
}

function getSchoolQueryPolicy(app) {
  const current = schoolContext.get(app)
  const schoolId = normalizeSchoolId(current && current.id)
  const legacyMissing = legacyMissingSchoolIdPolicy(schoolId)
  return {
    schoolId,
    queryFilterEnabled: QUERY_FILTER_ENABLED,
    strictFilterEnabled: QUERY_FILTER_ENABLED,
    legacyMissingSchoolId: legacyMissing,
    matches: record => matchesSchoolRecord(record, schoolId, {
      strictFilterEnabled: QUERY_FILTER_ENABLED,
      allowLegacyMissing: legacyMissing.applies
    })
  }
}

function getSchoolQueryFilter(app, command) {
  const policy = getSchoolQueryPolicy(app)
  if (!policy.queryFilterEnabled) return null

  return { schoolId: policy.schoolId || '__unselected__' }
}

function withSchoolFilter(where, app, command) {
  const schoolFilter = getSchoolQueryFilter(app, command)
  if (!schoolFilter) return where || {}
  if (!where || (typeof where === 'object' && !Array.isArray(where) && Object.keys(where).length === 0)) {
    return schoolFilter
  }
  if (command && typeof command.and === 'function') return command.and([where, schoolFilter])
  // 仅作为无 command 的单元测试/降级兜底；真实云查询始终走 command.and。
  return Object.assign({}, where, schoolFilter)
}

// 管理软删除只改变状态，不移除原文档；所有公开帖子查询统一排除隐藏/删除状态。
function withPostVisibilityFilter(where, command) {
  const visibility = {
    status: command && typeof command.nin === 'function' ? command.nin(['hidden', 'deleted']) : undefined,
    moderationStatus: command && typeof command.nin === 'function' ? command.nin(['hidden', 'deleted']) : undefined
  }
  if (visibility.status === undefined) return where || {}
  if (command && typeof command.and === 'function') return command.and([where || {}, visibility])
  return Object.assign({}, where || {}, visibility)
}

// 独立 predicate 供迁移后的 service/云函数复用；显式传 false 可在回滚时保持旧查询结果。
function matchesSchoolRecord(record, schoolId, options = {}) {
  const strictFilterEnabled = options.strictFilterEnabled === undefined
    ? QUERY_FILTER_ENABLED
    : options.strictFilterEnabled === true
  if (!strictFilterEnabled) return true

  const targetSchoolId = normalizeSchoolId(schoolId)
  if (!targetSchoolId) return false
  if (record && normalizeSchoolId(record.schoolId) === targetSchoolId) return true
  return false
}

function matchesCurrentSchool(record, app) {
  return getSchoolQueryPolicy(app).matches(record)
}

module.exports = {
  QUERY_FILTER_ENABLED,
  getSchoolQueryPolicy,
  getSchoolQueryFilter,
  withSchoolFilter,
  withPostVisibilityFilter,
  matchesSchoolRecord,
  matchesCurrentSchool,
  isMissingSchoolId
}
