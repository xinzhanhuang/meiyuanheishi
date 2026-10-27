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

function castVote(data) {
  const schoolId = schoolIdOf(data && data.schoolId)
  if (!schoolId) return missingSchool()
  const postId = data && (data.postId || data.itemid)
  const voteValue = Array.isArray(data && data.voteValue) ? data.voteValue : []
  return callCloudFunction('VoteOption', {
    action: 'castVote',
    actionVersion: 2,
    itemid: postId,
    schoolId,
    voteValue
  }).then(res => {
    try {
      const postService = require('./post-service')
      if (postService && typeof postService.notifyPostState === 'function' && res && res.success) {
        postService.notifyPostState(postId, {
          vote: res.voteDetail,
          voteResult: res.voteResult || voteValue,
          voteExpired: Boolean(res.voteExpired)
        })
      }
    } catch (_) {}
    return res
  })
}

module.exports = { getVoteState, submitVote, castVote }

