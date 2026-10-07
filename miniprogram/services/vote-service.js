const { callCloudFunction } = require('../utils/cloud-call')

function currentSchoolId() {
  const app = getApp()
  return app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : 'tjarts'
}

function getVoteState(postId) {
  return callCloudFunction('VoteOption', { action: 'getVoteState', itemid: postId, schoolId: currentSchoolId() })
}

function submitVote(data) {
  return callCloudFunction('VoteOption', Object.assign({ actionVersion: 2 }, data, { schoolId: currentSchoolId() }))
}

module.exports = { getVoteState, submitVote }
