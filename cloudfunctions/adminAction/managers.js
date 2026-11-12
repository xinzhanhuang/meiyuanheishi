const base = require('./base')
const shared = require('./shared')

const { db, _, createHostApplicationManager, createCampusAuthGovernance, createCommentGovernance } = base
const { text, fail, ok, readAllowedSchools, activeGlobalRestriction, v2Context, roleForSchool, scopeError, appendLog, logData, postSchoolId, actionSchool, notifyCommentAuthorModerated } = shared

// 由 index.js 在启动时注入 host 域函数，避免 managers <-> host 循环依赖
let domainDeps = {}
function configure(extra) {
  domainDeps = extra || {}
}

let hostApplicationManager = null
function getHostApplicationManager() {
  if (!hostApplicationManager) {
    hostApplicationManager = createHostApplicationManager(Object.assign({
      db, _, text, fail, ok, actionSchool, readAllowedSchools,
      activeGlobalRestriction, v2Context, appendLog, logData
    }, {
      activeHostGrants: domainDeps.activeHostGrants,
      applyHostGrantInTx: domainDeps.applyHostGrantInTx
    }))
  }
  return hostApplicationManager
}

let campusAuthGovernance = null
function getCampusAuthGovernance() {
  if (!campusAuthGovernance) {
    campusAuthGovernance = createCampusAuthGovernance({
      db, _, text, fail, ok, actionSchool, readAllowedSchools,
      v2Context, appendLog, logData
    })
  }
  return campusAuthGovernance
}

let commentGovernance = null
function getCommentGovernance() {
  if (!commentGovernance) {
    commentGovernance = createCommentGovernance({
      db, _, text, fail, ok, postSchoolId, actionSchool,
      readAllowedSchools, v2Context, roleForSchool, scopeError,
      appendLog, logData, notifyCommentAuthorModerated
    })
  }
  return commentGovernance
}

module.exports = { configure, getHostApplicationManager, getCampusAuthGovernance, getCommentGovernance }
