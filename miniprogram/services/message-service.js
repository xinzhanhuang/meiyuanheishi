function records(value) {
  return Array.isArray(value) ? value : []
}

function filterMessages(value, app) {
  // 消息属于用户；按消息自身的内容学校跳转，不受当前浏览学校过滤。
  return records(value).filter(message => message && typeof message.schoolId === 'string' && message.schoolId.trim())
}

function isVisibleMessage(message, app) {
  return filterMessages([message], app).length === 1
}

function removeMessage(value, id, app) {
  return records(value).filter(message => !(message && message.id === id))
}

function clearMessages(value, app) {
  return records(value).filter(message => !isVisibleMessage(message, app))
}

function getVisibleUserMessages(user, app) {
  return {
    message: filterMessages(user && user.message, app),
    dzmessage: filterMessages(user && user.dzmessage, app)
  }
}

module.exports = { filterMessages, getVisibleUserMessages, removeMessage, clearMessages }
