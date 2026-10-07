const { callCloudFunction } = require('../utils/cloud-call')
const app = getApp()

function schoolId() {
  return app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : 'tjarts'
}

function publishComment(pinglunnr, pd, Mazhu, contentSchoolId) {
  const currentSchoolId = contentSchoolId || schoolId()
  return callCloudFunction('fbpl', {
    schoolId: currentSchoolId,
    pinglunnr: Object.assign({}, pinglunnr, { schoolId: currentSchoolId }), pd, Mazhu
  })
}

function publishNearbyComment(pinglunnr, pd, contentSchoolId) {
  const currentSchoolId = contentSchoolId || schoolId()
  return callCloudFunction('fbzbpj', {
    schoolId: currentSchoolId,
    pinglunnr: Object.assign({}, pinglunnr, { schoolId: currentSchoolId }), pd
  })
}

function rateNearbyPost(postId, rating, contentSchoolId) {
  return callCloudFunction('fbzbpj', { action: 'ratePost', id: postId, rating, schoolId: contentSchoolId || schoolId() })
}

function deleteComment(data) {
  return callCloudFunction('delete', { _data: Object.assign({ schoolId: schoolId() }, data), type: 'ss' })
}

function toggleLike(data) {
  return callCloudFunction('dianzan', Object.assign({ type: 'sspinglun', schoolId: schoolId() }, data))
}

function checkText(text) {
  return callCloudFunction('checkStr', { text }).then(result => result.errCode === 0)
}

function checkImage(media) {
  return wx.cloud.callFunction({ name: 'checkImg', data: { media } })
    .then(response => response.result && response.result.errCode)
}

module.exports = { publishComment, publishNearbyComment, rateNearbyPost, deleteComment, toggleLike, checkText, checkImage }
