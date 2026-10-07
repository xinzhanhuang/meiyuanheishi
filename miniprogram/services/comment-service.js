const { callCloudFunction } = require('../utils/cloud-call')
const app = getApp()

function schoolId() {
  return app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : 'tjarts'
}

function publishComment(pinglunnr, pd, Mazhu) {
  const currentSchoolId = schoolId()
  return callCloudFunction('fbpl', {
    schoolId: currentSchoolId,
    pinglunnr: Object.assign({}, pinglunnr, { schoolId: currentSchoolId }), pd, Mazhu
  })
}

function publishNearbyComment(pinglunnr, pd) {
  const currentSchoolId = schoolId()
  return callCloudFunction('fbzbpj', {
    schoolId: currentSchoolId,
    pinglunnr: Object.assign({}, pinglunnr, { schoolId: currentSchoolId }), pd
  })
}

function rateNearbyPost(postId, rating) {
  return callCloudFunction('fbzbpj', { action: 'ratePost', id: postId, rating, schoolId: schoolId() })
}

function deleteComment(data) {
  return callCloudFunction('delete', { _data: Object.assign({}, data, { schoolId: schoolId() }), type: 'ss' })
}

function toggleLike(data) {
  return callCloudFunction('dianzan', Object.assign({}, data, { type: 'sspinglun', schoolId: schoolId() }))
}

function checkText(text) {
  return callCloudFunction('checkStr', { text }).then(result => result.errCode === 0)
}

function checkImage(media) {
  return wx.cloud.callFunction({ name: 'checkImg', data: { media } })
    .then(response => response.result && response.result.errCode)
}

module.exports = { publishComment, publishNearbyComment, rateNearbyPost, deleteComment, toggleLike, checkText, checkImage }
