const { callCloudFunction } = require('../utils/cloud-call')
const commentService = require('./comment-service')
const userService = require('./user-service')
const DRAFT_STORAGE_KEY = 'postDraft'

function getDraftStorageKey(postType) {
  const app = getApp()
  const userId = app.userInfo && app.userInfo._id || 'anonymous'
  const schoolId = app.getCurrentSchoolId ? app.getCurrentSchoolId() : 'default'
  return `${DRAFT_STORAGE_KEY}:${postType || 'ss'}:${schoolId}:${userId}`
}

function saveDraft(postType, draft) {
  try {
    wx.setStorageSync(getDraftStorageKey(postType), Object.assign({}, draft, {
      postType: postType || 'ss',
      savedAt: Date.now()
    }))
  } catch (error) {
    console.warn('保存发帖草稿失败', error)
  }
}

function getDraft(postType) {
  try {
    return wx.getStorageSync(getDraftStorageKey(postType)) || null
  } catch (error) {
    console.warn('读取发帖草稿失败', error)
    return null
  }
}

function clearDraft(postType) {
  try {
    wx.removeStorageSync(getDraftStorageKey(postType))
  } catch (error) {
    console.warn('清理发帖草稿失败', error)
  }
}

function getPost(collection, postId, schoolId) {
  if (!postId || !schoolId) return Promise.resolve(null)
  return callCloudFunction('getPublicContent', {
    action: 'detail', collection, contentId: postId, schoolId
  }).then(result => result.post || null)
}

function getEditablePost(collection, postId, schoolId) {
  if (!postId || !schoolId) return Promise.resolve(null)
  return callCloudFunction('getPublicContent', {
    action: 'edit', collection, contentId: postId, schoolId
  }).then(result => result.post || null)
}

function getPendingPosts(limit = 20) {
  const app = getApp()
  return callCloudFunction('getworkmessage', {
    action: 'listPendingPosts', limit, schoolId: app.getCurrentSchoolId()
  }).then(result => result.list || [])
}

function incrementView(postId, postType) {
  return callCloudFunction('look', { id: postId, type: postType, num: 1 })
}

function incrementDownload(postId) {
  return callCloudFunction('look', { action: 'incrementDownload', id: postId })
}

function managePost(action, data) {
  const app = getApp()
  return callCloudFunction('delete', Object.assign({ action, schoolId: app.getCurrentSchoolId() }, data))
}

function reportPost(data) {
  const app = getApp()
  return callCloudFunction('jubao', Object.assign({ schoolId: app.getCurrentSchoolId() }, data))
}

function moderatePost(data) {
  const app = getApp()
  return callCloudFunction('jubaoplus', Object.assign({ schoolId: app.getCurrentSchoolId() }, data))
}

function bookmarkPost(postId, schoolId) {
  const app = getApp()
  return callCloudFunction('dianzan', { type: 'mazhu', id: postId, schoolId: schoolId || app.getCurrentSchoolId() })
}

function toggleLike(data) {
  const app = getApp()
  return callCloudFunction('dianzan', Object.assign({ type: 'ss', schoolId: app.getCurrentSchoolId() }, data))
}

function takeOrder(data) {
  const app = getApp()
  return callCloudFunction('ordernotice', Object.assign({ schoolId: app.getCurrentSchoolId() }, data))
}

function publishPost(data) {
  const payload = Object.assign({}, data)
  if (!payload.schoolId) return Promise.reject(new Error('发布学校未确定'))
  return callCloudFunction('publishPost', payload).catch(error => {
    // 旧会话可能对应新云环境中尚未创建的 users 记录；只补建后重试一次。
    const result = error && error.result
    const codes = [
      error && error.code,
      error && error.errCode,
      result && result.errCode,
      result && result.code,
      result && result.data && result.data.errCode,
      result && result.data && result.data.code
    ]
    const message = String(error && (error.message || error.errMsg) || result && (result.errMsg || result.message) || '')
    if (!codes.includes('USER_NOT_FOUND') && message !== 'User not found') throw error
    return userService.ensureUser().then(user => {
      if (!user) {
        const recoveryError = new Error('User not found')
        recoveryError.code = 'USER_NOT_FOUND'
        recoveryError.result = { errCode: 'USER_NOT_FOUND' }
        throw recoveryError
      }
      if (typeof app.applyCurrentUser === 'function') app.applyCurrentUser(user)
      return callCloudFunction('publishPost', payload)
    })
  })
}

function buildPublishRecord({ form, pageData, userInfo }) {
  const user = userInfo.userinfo
  return {
    choosetitle: pageData.choosetitle111,
    firsttime: new Date().getTime(),
    username: user.username,
    zhuanye: user.zhuanye,
    gender: user.gender,
    userphoto: user.userphoto,
    nr: form.wbnr,
    orderdetail: {
      takeorder: false,
      takeorderid: "",
      takeordername: "",
      takeorderphone: "",
      openlocationtitle: pageData.openlocationtitle,
      ordertitle: form.ordertitle,
      jg: form.jg,
      starPOINT: form.starPOINT,
      endPOINT: form.endPOINT,
      lianxi: form.lianxi,
      weixin: form.weixin
    },
    tp: [],
    huifunr: [],
    huifunb: 0,
    dianzanid: [],
    Mazhu: [],
    dianzannb: 0,
    jubao: [[], 0],
    look: 0,
    lzid: userInfo._id
  }
}

function readFile(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({ filePath, success: res => resolve(res.data), fail: reject })
  })
}

function reviewText(text) {
  return commentService.checkText(text).catch(error => {
    // checkText 的业务拒绝仍由发帖页显示“文字审核失败”，网络错误交给页面显示网络提示。
    if (error && error.result && error.result.errCode !== undefined) return false
    throw error
  })
}

async function reviewImages(filePaths, enabled) {
  if (!enabled) return true
  const results = await Promise.all(filePaths.map(filePath =>
    readFile(filePath).then(media => commentService.checkImage(media))
  ))
  return !results.some(code => code == 87014 || code == -604102)
}

function publishTaskError(message, code) {
  const error = new Error(message)
  error.code = code
  return error
}

function uploadImages(filePaths, { userId, format }) {
  return Promise.all(filePaths.map((filePath, index) => new Promise((resolve, reject) => {
    const time = new Date().getTime()
    const cloudPath = `ss_img1/${userId}-${time}-${index}.${format}`
    wx.cloud.uploadFile({
      cloudPath,
      filePath,
      success: res => resolve(res.fileID),
      fail: reject
    })
  })))
}

async function runPublishTask(snapshot, onProgress) {
  const report = (phase, progress, message) => {
    if (typeof onProgress === 'function') onProgress({ phase, progress, message })
  }
  const form = snapshot.form || {}
  const pageData = snapshot.pageData || {}
  const imgs = Array.isArray(snapshot.imgs) ? snapshot.imgs : []
  const text = (form.wbnr || '') + (pageData.choosetitle111 || '')

  report('checking', 25, '准备发送...')
  const [checkOk, imgOk] = await Promise.all([
    text.length > 0 ? reviewText(text) : Promise.resolve(true),
    reviewImages(imgs, snapshot.imageCheckEnabled)
  ])
  if (!checkOk) throw publishTaskError('文字审核失败', 'TEXT_REVIEW_FAILED')
  if (!imgOk) throw publishTaskError('图片审核失败', 'IMAGE_REVIEW_FAILED')

  const ss_xx = buildPublishRecord({ form, pageData, userInfo: snapshot.userInfo })
  if (imgs.length > 0) {
    report('uploading', 55, '就快好了...')
    ss_xx.tp = await uploadImages(imgs, {
      userId: snapshot.userInfo._id,
      format: snapshot.format || 'png'
    })
  }

  report('publishing', 90, '即将完成...')
  return publishPost({
    schoolId: snapshot.schoolId,
    ss_xx,
    voteNumberPerPerson: snapshot.voteNumberPerPerson,
    voteOption: snapshot.voteOption,
    requestId: snapshot.requestId
  })
}

module.exports = {
  getPost,
  getEditablePost,
  getPendingPosts,
  incrementView,
  incrementDownload,
  managePost,
  reportPost,
  moderatePost,
  bookmarkPost,
  toggleLike,
  takeOrder,
  publishPost,
  buildPublishRecord,
  saveDraft,
  getDraft,
  clearDraft,
  runPublishTask,
  reviewText,
  reviewImages,
  uploadImages
}
