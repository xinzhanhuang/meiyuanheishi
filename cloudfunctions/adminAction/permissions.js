const base = require('./base')

const { V2_CONTENT_ACTIONS } = base

// 需要角色校验的操作（由原 index.js 中的超长 needRoleCheck 表达式等价迁移）
const ROLE_REQUIRED_ACTIONS = [
  'getContext',
  'getHqHome',
  'getOperationsDashboard',
  'sendTestAssessmentNotification',
  'listHostGrants',
  'appointHost',
  'revokeHost',
  'listAppeals',
  'processAppeal',
  'getSmallHostMonthlyProgress',
  'listSmallHostMonthlyResults',
  'getBigHostMonthlyProgress',
  'listBigHostMonthlyResults',
  'listSpamSamples',
  'createSpamSample',
  'toggleSpamSampleStatus',
  'deleteComment',
  'hideComment',
  'restoreComment',
  'listCampusAuthTodos',
  'reviewCampusAuth',
  'restrictUser',
  'restoreRestriction',
  'emergencyFreeze',
  'createGlobalBanRequest',
  'listUserRestrictions',
  'listSchoolsAdmin',
  'createSchool',
  'updateSchoolConfig',
  'setSchoolStatus',
  'listSchoolAnnouncementsAdmin',
  'createSchoolAnnouncement',
  'updateSchoolAnnouncement',
  'setSchoolAnnouncementStatus',
  'listHostApplicationsAdmin',
  'resolveHostApplication'
]

const ROLE_REQUIRED_SET = new Set(ROLE_REQUIRED_ACTIONS.concat(V2_CONTENT_ACTIONS))

function needsRoleCheck(action) {
  return ROLE_REQUIRED_SET.has(action)
}

module.exports = { ROLE_REQUIRED_ACTIONS, needsRoleCheck }
