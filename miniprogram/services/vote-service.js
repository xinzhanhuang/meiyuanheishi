const { callCloudFunction } = require('../utils/cloud-call')

function missingSchool() {
  const error = new Error('内容学校无法确定')
  error.code = 'SCHOOL_MISSING'
  error.errMsg = error.message
  return Promise.reject(error)
}

function schoolIdOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function getVoteState(postId, schoolId) {
  const contentSchoolId = schoolIdOf(schoolId)
  if (!contentSchoolId) return missingSchool()
  return callCloudFunction('VoteOption', { action: 'getVoteState', itemid: postId, schoolId: contentSchoolId })
}

function submitVote(data) {
  const schoolId = schoolIdOf(data && data.schoolId)
  if (!schoolId) return missingSchool()
  return callCloudFunction('VoteOption', Object.assign({ actionVersion: 2 }, data, { schoolId }))
}

module.exports = { getVoteState, submitVote }
