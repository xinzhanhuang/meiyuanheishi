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

function publishComment(pinglunnr, pd, contentSchoolId) {
  const currentSchoolId = schoolIdOf(contentSchoolId) || schoolIdOf(pinglunnr && pinglunnr.schoolId)
  if (!currentSchoolId) return missingSchool()
  return callCloudFunction('fbpl', {
    schoolId: currentSchoolId,
    pinglunnr: Object.assign({}, pinglunnr, { schoolId: currentSchoolId }), pd
  })
}

function publishNearbyComment(pinglunnr, pd, contentSchoolId) {
  const currentSchoolId = schoolIdOf(contentSchoolId) || schoolIdOf(pinglunnr && pinglunnr.schoolId)
  if (!currentSchoolId) return missingSchool()
  return callCloudFunction('fbzbpj', {
    schoolId: currentSchoolId,
    pinglunnr: Object.assign({}, pinglunnr, { schoolId: currentSchoolId }), pd
  })
}

function rateNearbyPost(postId, rating, contentSchoolId) {
  const schoolId = schoolIdOf(contentSchoolId)
  if (!schoolId) return missingSchool()
  return callCloudFunction('fbzbpj', { action: 'ratePost', id: postId, rating, schoolId })
}

function deleteComment(data) {
  const schoolId = schoolIdOf(data && data.schoolId)
  if (!schoolId) return missingSchool()
  return callCloudFunction('delete', { _data: Object.assign({}, data, { schoolId }), type: 'ss' })
}

function toggleLike(data) {
  const schoolId = schoolIdOf(data && data.schoolId)
  if (!schoolId) return missingSchool()
  return callCloudFunction('dianzan', Object.assign({ type: 'sspinglun' }, data, { schoolId }))
}

function checkText(text) {
  return callCloudFunction('checkStr', { text }).then(result => result.errCode === 0)
}

function checkImage(media) {
  return wx.cloud.callFunction({ name: 'checkImg', data: { media } })
    .then(response => response.result && response.result.errCode)
}

module.exports = { publishComment, publishNearbyComment, rateNearbyPost, deleteComment, toggleLike, checkText, checkImage }
