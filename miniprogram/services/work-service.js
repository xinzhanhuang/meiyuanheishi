const db = wx.cloud.database()
const { callCloudFunction } = require('../utils/cloud-call')

function getQueue(limit = 20) {
  const app = getApp()
  return callCloudFunction('getworkmessage', {
    action: 'listQueue', limit, schoolId: app.getCurrentSchoolId()
  }).then(result => result.list || [])
}

function generate(data) {
  const app = getApp()
  return callCloudFunction('getworkmessage', Object.assign({}, data, {
    schoolId: data.schoolId || (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
  })).then(result => {
    if (result.success !== true) throw new Error(result.msg || result.error || '执行失败')
    return result
  })
}

function deleteQueue(id) {
  return generate({ action: 'deleteQueue', id, schoolId: getApp().getCurrentSchoolId() })
}

function approvePost(id) {
  return generate({ action: 'approvePost', id, schoolId: getApp().getCurrentSchoolId() })
}

function deletePost(id) {
  return generate({ action: 'deletePost', id, schoolId: getApp().getCurrentSchoolId() })
}

module.exports = { getQueue, generate, deleteQueue, approvePost, deletePost }
