const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const smallHostMonthly = require('./small-host-monthly-metrics')
const { schoolContribution } = require('./school-contribution')
const homePin = require('./home-pin')
const { createHostApplicationManager } = require('./host-application')
const { createCommentGovernance } = require('./comment-governance')
const { createCampusAuthGovernance } = require('./campus-auth-governance')
const { bumpForDocumentId } = require('./lib/notification-signal')
const commentCount = require('./lib/comment-count')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command
const DEFAULT_SCHOOL_ID = 'tjarts'
const V2_ROLES = ['hq_admin', 'big_host', 'small_host']
const DISABLED_ELECTION_ACTIONS = ['createHostElection', 'castHostElectionVote', 'resolveHostElection', 'getPublicElection']
const V2_CONTEXT_PERMISSION = 'context.view'
const V2_CONTENT_ACTIONS = [
  'listHostPosts', 'getHostPost', 'hideHostPost', 'restoreHostPost', 'listHostPostLogs',
  'suggestHostPost', 'listHostSuggestions', 'resolveHostSuggestion', 'listMyHostSuggestions',
  'getHostPinStatus', 'pinHostPost', 'cancelHostPin', 'listHostPinHistory'
]
const HOST_PIN_ACTIONS = ['getHostPinStatus', 'pinHostPost', 'cancelHostPin', 'listHostPinHistory']
const ROLE_PAGE_SIZE = 100
const ROLE_PERMISSIONS = {
  hq_admin: [
    'dashboard', 'listUsers', 'getUser', 'listPendingPosts', 'reviewPost', 'hidePost',
    'softDeletePost', 'restorePost', 'listReports', 'resolveReport', 'restrictUser',
    'restoreRestriction', 'emergencyFreeze', 'createGlobalBanRequest',
    'approveGlobalBan', 'rejectGlobalBan', 'listGlobalBanRequests',
    'listUserRestrictions', 'listAppeals', 'processAppeal', 'listLogs', 'deleteComment'
  ],
  big_host: [
    'restrictUser', 'restoreRestriction', 'emergencyFreeze',
    'listUserRestrictions', 'createGlobalBanRequest',
    'listReports', 'resolveReport'
  ],
  small_host: []
}
const POST_COLLECTIONS = ['ss']

module.exports = { cloud, db, _, crypto, DEFAULT_SCHOOL_ID, V2_ROLES, DISABLED_ELECTION_ACTIONS, V2_CONTEXT_PERMISSION, V2_CONTENT_ACTIONS, HOST_PIN_ACTIONS, ROLE_PAGE_SIZE, ROLE_PERMISSIONS, POST_COLLECTIONS, smallHostMonthly, schoolContribution, homePin, createHostApplicationManager, createCommentGovernance, createCampusAuthGovernance, bumpForDocumentId, commentCount }
