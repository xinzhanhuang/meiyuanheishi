/**
 * 轻量权限层：角色预设 + 能力清单 + 单一授权入口。
 *
 * 页面仍可收到旧的 permissions 字段；服务端内部只通过 can/authorize 判断，
 * 避免每个 action 重复写角色条件。
 */

const ROLE_CAPABILITIES = {
  hq_admin: ['*'],
  big_host: [
    'enforcement.restrict',
    'enforcement.restore',
    'enforcement.freeze',
    'enforcement.global_ban_request',
    'enforcement.list',
    'report.read',
    'report.resolve'
  ],
  small_host: []
}

const ACTION_CAPABILITY = {
  restrictUser: 'enforcement.restrict',
  restoreRestriction: 'enforcement.restore',
  emergencyFreeze: 'enforcement.freeze',
  createGlobalBanRequest: 'enforcement.global_ban_request',
  listUserRestrictions: 'enforcement.list',
  listReports: 'report.read',
  resolveReport: 'report.resolve'
}

function capabilitiesForRole(role) {
  return (ROLE_CAPABILITIES[role] || []).slice()
}

function capabilityForAction(action) {
  return ACTION_CAPABILITY[action] || ''
}

function hasCapability(role, action) {
  const caps = ROLE_CAPABILITIES[role] || []
  if (caps.includes('*')) return true
  const capability = capabilityForAction(action)
  return Boolean(capability && caps.includes(capability))
}

function roleForSchool(roleRecord, schoolId) {
  if (!roleRecord) return null
  if (roleRecord.role === 'hq_admin') return roleRecord
  const list = Array.isArray(roleRecord.schoolRoles) ? roleRecord.schoolRoles : []
  const matched = list.find(item => item && item.schoolId === schoolId)
  return matched ? { userId: roleRecord.userId, role: matched.role, schoolId: matched.schoolId, active: true } : null
}

function authorize(roleRecord, action, schoolId) {
  if (!schoolId) return 'SCHOOL_MISSING'
  if (!roleRecord) return 'PERMISSION_DENIED'
  const schoolRole = roleForSchool(roleRecord, schoolId)
  if (!schoolRole) return 'SCHOOL_SCOPE_DENIED'
  if (!hasCapability(schoolRole.role, action)) return 'PERMISSION_DENIED'
  return ''
}

// 全局前置门：只看角色是否可能执行该动作，具体学校范围仍由 authorize 校验。
function canRoleAction(roleRecord, action) {
  if (!roleRecord) return false
  if (roleRecord.role === 'hq_admin') return true
  const schools = Array.isArray(roleRecord.schoolRoles) ? roleRecord.schoolRoles : []
  return schools.some(item => item && item.active !== false && hasCapability(item.role, action))
}

module.exports = {
  ROLE_CAPABILITIES,
  ACTION_CAPABILITY,
  capabilitiesForRole,
  capabilityForAction,
  hasCapability,
  roleForSchool,
  authorize,
  canRoleAction
}
