const { callCloudFunction } = require('../utils/cloud-call')
const commentService = require('./comment-service')
const userService = require('./user-service')
const draftService = require('./post-draft-service')
let appConfig = null
try {
  appConfig = require('../config/app-config')
} catch (_) {}

function getDraftStorageKey(postType) {
  return draftService.getDraftStorageKey(postType)
}

function saveDraft(postType, draft) {
  return draftService.saveDraft(postType, draft)
}

function getDraft(postType) {
  return draftService.getDraft(postType)
}

function clearDraft(postType) {
  return draftService.clearDraft(postType)
}

function saveCommentDraft(postId, draft) {
  return draftService.saveCommentDraft(postId, draft)
}

function getCommentDraft(postId) {
  return draftService.getCommentDraft(postId)
}

function clearCommentDraft(postId) {
  return draftService.clearCommentDraft(postId)
}

const _viewedPostIds = new Set()

function getPost(collection, postId, schoolId, options = {}) {
  if (!postId || !schoolId) return Promise.resolve(null)
  const shouldCountView = Boolean(options && options.countView && collection === 'ss' && !_viewedPostIds.has(postId))
  if (shouldCountView) _viewedPostIds.add(postId)
  const payload = {
    action: 'detail', collection, contentId: postId, schoolId
  }
  if (shouldCountView) payload.countView = true
  return callCloudFunction('getPublicContent', payload).then(result => result.post || null)
}

function getEditablePost(collection, postId, schoolId) {
  if (!postId || !schoolId) return Promise.resolve(null)
  return callCloudFunction('getPublicContent', {
    action: 'edit', collection, contentId: postId, schoolId
  }).then(result => result.post || null)
}

function incrementView(postId, postType) {
  return callCloudFunction('look', { id: postId, type: postType, num: 1 })
}

function incrementDownload(postId) {
  return callCloudFunction('look', { action: 'incrementDownload', id: postId })
}

function incrementShare(postId, postType = 'ss') {
  if (!postId) return Promise.resolve(null)
  return callCloudFunction('look', { action: 'incrementShare', id: postId, type: postType })
}

function managePost(action, data) {
  if (!data || !data.schoolId) return Promise.reject(new Error('内容学校无法确定'))
  return callCloudFunction('delete', Object.assign({ action }, data))
}

function deletePost(postId, schoolId, postType = 'ss') {
  const collection = 'ss'
  return managePost('deletePost', { postId, schoolId, collection })
}

function reportPost(data) {
  if (!data || !data.schoolId) return Promise.reject(new Error('内容学校无法确定'))
  return callCloudFunction('jubao', data)
}

function bookmarkPost(postId, schoolId) {
  if (!schoolId) return Promise.reject(new Error('内容学校无法确定'))
  return callCloudFunction('dianzan', { type: 'mazhu', id: postId, schoolId }).then(res => {
    if (res && res.success && res.bookmarked !== undefined) {
      notifyPostState(postId, { bookmarked: res.bookmarked })
    }
    return res
  })
}

function toggleMazhu(data) {
  if (!data || !data.id) return Promise.reject(new Error('帖子ID未确定'))
  if (!data.schoolId) return Promise.reject(new Error('内容学校无法确定'))
  return callCloudFunction('dianzan', { type: 'mazhu', id: data.id, schoolId: data.schoolId }).then(res => {
    if (res && res.success && res.bookmarked !== undefined) {
      notifyPostState(data.id, { bookmarked: res.bookmarked })
    }
    return res
  })
}

const _postStateMap = new Map()

function notifyPostState(postId, patch) {
  if (!postId || !patch) return
  const current = _postStateMap.get(postId) || {}
  const normalizedPatch = Object.assign({}, patch)
  if (normalizedPatch.isMazhu !== undefined && normalizedPatch.bookmarked === undefined) {
    normalizedPatch.bookmarked = normalizedPatch.isMazhu
  }
  _postStateMap.set(postId, Object.assign({}, current, normalizedPatch, { _updatedAt: Date.now() }))
}

function getPostState(postId) {
  if (!postId) return null
  return _postStateMap.get(postId) || null
}

function clearPostState(postId) {
  if (postId) {
    _postStateMap.delete(postId)
  } else {
    _postStateMap.clear()
  }
}

const _previewPostMap = new Map()

function setPreviewPost(post, schoolId, currentUserId) {
  if (!post || !post._id) return null
  const detail = post.ss_xx || {}
  const order = detail.orderdetail || {}
  const targetSchoolId = String(schoolId || post.schoolId || detail.schoolId || '').trim()
  const authorSchoolId = String(post.authorSchoolId || detail.authorSchoolId || '').trim()

  const safePreview = {
    _id: post._id,
    schoolId: targetSchoolId,
    authorSchoolId,
    postType: post.postType || 'ss',
    time: Number(post.time) || 0,
    isMask: post.isMask === true || detail.isMask === true,
    maskId: post.maskId || detail.maskId || '',
    userId: post.userId || detail.lzid || '',
    love: post.love === true,
    bookmarked: post.bookmarked === true,
    vote: post.vote ? JSON.parse(JSON.stringify(post.vote)) : null,
    voteResult: Array.isArray(post.voteResult) ? post.voteResult.slice() : [],
    voteExpired: post.voteExpired === true,
    votepeopleNumber: Number(post.votepeopleNumber || 0),
    isEnd: post.isEnd === true,
    ss_xx: {
      schoolId: targetSchoolId,
      authorSchoolId,
      nr: typeof detail.nr === 'string' ? detail.nr : '',
      tp: Array.isArray(detail.tp) ? detail.tp.slice() : [],
      tp2: Array.isArray(detail.tp2) ? detail.tp2.slice() : (Array.isArray(detail.tp) ? detail.tp.map(() => ({ loaded: false })) : []),
      tuswiper: detail.tuswiper === true,
      userphoto: detail.userphoto || '/images/message/touxiang1.png',
      username: detail.username || '梅院同学',
      gender: detail.gender || '',
      zhuanye: Array.isArray(detail.zhuanye) ? detail.zhuanye.slice() : [],
      niming1: detail.niming1 === true,
      firsttime: detail.firsttime || '',
      choosetitle: detail.choosetitle || '',
      isover: detail.isover === true,
      look: Number(detail.look || 0),
      dianzannb: Number(detail.dianzannb || 0),
      huifunb: Number(detail.huifunb || 0),
      sharenb: Number(detail.sharenb || 0),
      lzid: detail.lzid || post.userId || '',
      location: detail.location || post.location || null,
      locationName: (detail.location && detail.location.name) || detail.locationName || (post.location && post.location.name) || '',
      huifunr: [], // 预览态不携带评论，必须等全量评论加载
      orderdetail: {
        openlocationtitle: order.openlocationtitle || '',
        ordertitle: order.ordertitle || '',
        jg: order.jg !== undefined ? order.jg : '',
        takeorder: order.takeorder === true
      }
    }
  }

  _previewPostMap.set(post._id, {
    data: safePreview,
    postId: post._id,
    schoolId: targetSchoolId,
    userId: String(currentUserId || ''),
    expiresAt: Date.now() + 15000 // 15秒安全有效期
  })

  return safePreview
}

function consumePreviewPost(postId, expectedSchoolId, currentUserId) {
  if (!postId || !_previewPostMap.has(postId)) return null
  const entry = _previewPostMap.get(postId)
  _previewPostMap.delete(postId) // 一次性消费

  if (!entry) return null
  if (Date.now() > entry.expiresAt) return null
  if (entry.postId !== postId) return null
  if (expectedSchoolId && entry.schoolId && entry.schoolId !== expectedSchoolId) return null
  if (entry.userId !== String(currentUserId || '')) return null

  return entry.data
}

function clearPreviewPost() {
  _previewPostMap.clear()
}

function applyPostState(list) {
  if (!Array.isArray(list) || list.length === 0) return { changed: false, list }
  let changed = false
  const updatedList = list.map(item => {
    if (!item || !item._id) return item
    const state = getPostState(item._id)
    if (!state) return item

    let itemChanged = false
    const cloned = Object.assign({}, item)
    if (state.isFavorite !== undefined && cloned.isFavorite !== state.isFavorite) {
      cloned.isFavorite = state.isFavorite
      itemChanged = true
    }
    if (state.bookmarked !== undefined && (cloned.bookmarked !== state.bookmarked || cloned.isMazhu !== state.bookmarked)) {
      cloned.bookmarked = state.bookmarked
      cloned.isMazhu = state.bookmarked
      itemChanged = true
    }
    if (state.love !== undefined && cloned.love !== state.love) {
      cloned.love = state.love
      itemChanged = true
    }
    if (state.dianzannb !== undefined && cloned.ss_xx && cloned.ss_xx.dianzannb !== state.dianzannb) {
      cloned.ss_xx = Object.assign({}, cloned.ss_xx, { dianzannb: state.dianzannb })
      itemChanged = true
    }
    if (state.sharenb !== undefined && cloned.ss_xx && cloned.ss_xx.sharenb !== state.sharenb) {
      cloned.ss_xx = Object.assign({}, cloned.ss_xx, { sharenb: state.sharenb })
      itemChanged = true
    }
    if (state.huifunb !== undefined && cloned.ss_xx && cloned.ss_xx.huifunb !== state.huifunb) {
      cloned.ss_xx = Object.assign({}, cloned.ss_xx, { huifunb: state.huifunb })
      itemChanged = true
    }
    if (state.look !== undefined && cloned.ss_xx && cloned.ss_xx.look !== state.look) {
      cloned.ss_xx = Object.assign({}, cloned.ss_xx, { look: state.look })
      itemChanged = true
    }
    if (Array.isArray(state.latestComments) && cloned.ss_xx) {
      cloned.ss_xx = Object.assign({}, cloned.ss_xx, { huifunr: state.latestComments.slice(0, 3) })
      itemChanged = true
    }
    if (state.vote !== undefined) {
      cloned.vote = JSON.parse(JSON.stringify(state.vote))
      itemChanged = true
    }
    if (state.voteResult !== undefined) {
      cloned.voteResult = Array.isArray(state.voteResult) ? state.voteResult.slice() : []
      itemChanged = true
    }
    if (state.voteExpired !== undefined && cloned.voteExpired !== state.voteExpired) {
      cloned.voteExpired = state.voteExpired
      itemChanged = true
    }
    if (itemChanged) {
      changed = true
      return cloned
    }
    return item
  })
  return { changed, list: updatedList }
}


function toggleFavorite(data) {
  if (!data || !data.id) return Promise.reject(new Error('帖子ID未确定'))
  if (!data.schoolId) return Promise.reject(new Error('内容学校无法确定'))
  return callCloudFunction('dianzan', {
    type: 'favorite',
    id: data.id,
    schoolId: data.schoolId,
    postType: data.postType || 'ss'
  }).then(res => {
    if (res && res.success && res.isFavorite !== undefined) {
      notifyPostState(data.id, { isFavorite: res.isFavorite })
    }
    return res
  })
}

function toggleLike(data) {
  if (!data || !data.schoolId) return Promise.reject(new Error('内容学校无法确定'))
  return callCloudFunction('dianzan', Object.assign({ type: 'ss' }, data)).then(res => {
    if (res && res.success && res.liked !== undefined) {
      notifyPostState(data.id, { love: res.liked })
    }
    return res
  })
}

function takeOrder(data) {
  if (!data || !data.schoolId) return Promise.reject(new Error('内容学校无法确定'))
  return callCloudFunction('ordernotice', data)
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
      const app = getApp()
      if (typeof app.applyCurrentUser === 'function') app.applyCurrentUser(user)
      return callCloudFunction('publishPost', payload)
    })
  })
}

function buildPublishRecord({ form, pageData, userInfo, schoolId, schoolName }) {
  const user = (userInfo && userInfo.userinfo) || {}
  const rawTags = pageData.tags || pageData.selectedTags || []
  const resolvedSchoolId = schoolId || (pageData && pageData.schoolId) || ''
  const resolvedSchoolName = schoolName || (pageData && pageData.schoolName) || ''
  const subTopic = (pageData && pageData.subTopic) || ''
  const location = (pageData && pageData.location && pageData.location.name) ? {
    name: String(pageData.location.name).trim(),
    address: String(pageData.location.address || pageData.location.name).trim(),
    latitude: Number(pageData.location.latitude) || 0,
    longitude: Number(pageData.location.longitude) || 0
  } : (pageData && pageData.locationName ? {
    name: String(pageData.locationName).trim(),
    address: String(pageData.receiver_address || pageData.locationName).trim(),
    latitude: Number(pageData.latitude) || 0,
    longitude: Number(pageData.longitude) || 0
  } : null)
  return {
    schoolId: resolvedSchoolId,
    schoolName: resolvedSchoolName,
    choosetitle: pageData.choosetitle111,
    subTopic: subTopic,
    location: location,
    locationName: location ? location.name : '',
    tags: Array.isArray(rawTags) ? rawTags : [],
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
    lzid: userInfo.userId
  }
}

function readFile(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({ filePath, success: res => resolve(res.data), fail: reject })
  })
}

function reviewText(text) {
  return commentService.checkText(text).catch(error => {
    // [FEATURE_FLAG: STRICT_PROFILE_CHECK]
    // 免费/个人开发版在未开通或未配置 security.msgSecCheck 权限时降级放行，保证测试畅通
    if (appConfig && appConfig.ENABLE_STRICT_CONTENT_SECURITY === false) {
      console.warn('[DEV_SECURITY_BYPASS] 微信文字安全审核失败或无权限，开发测试模式自动放行:', (error && error.message) || error)
      return true
    }
    // checkText 的业务拒绝仍由发帖页显示“文字审核失败”，网络错误交给页面显示网络提示。
    if (error && error.result && error.result.errCode !== undefined) return false
    throw error
  })
}

async function reviewImages(filePaths, enabled) {
  if (!enabled) return true
  // [FEATURE_FLAG: STRICT_PROFILE_CHECK]
  if (appConfig && appConfig.ENABLE_STRICT_CONTENT_SECURITY === false) {
    return true
  }
  const results = await Promise.all(filePaths.map(filePath =>
    readFile(filePath).then(media => commentService.checkImage(media)).catch(err => {
      console.warn('[DEV_SECURITY_BYPASS] 微信图片安全审核接口调用异常，已容错放行:', err)
      return 0
    })
  ))
  return !results.some(code => code == 87014 || code == -604102)
}

function publishTaskError(message, code) {
  const error = new Error(message)
  error.code = code
  return error
}

function resolveImageExt(filePath, fallbackFormat) {
  if (typeof filePath === 'string') {
    const clean = filePath.split('?')[0].split('#')[0]
    const dotIdx = clean.lastIndexOf('.')
    if (dotIdx !== -1) {
      const ext = clean.substring(dotIdx + 1).toLowerCase()
      if (/^(gif|jpg|jpeg|png|webp)$/.test(ext)) {
        return ext
      }
    }
  }
  return fallbackFormat || 'png'
}

function uploadImages(filePaths, { userId, format }) {
  return Promise.all(filePaths.map((filePath, index) => new Promise((resolve, reject) => {
    const time = new Date().getTime()
    const ext = resolveImageExt(filePath, format)
    const cloudPath = `ss_img1/${userId}-${time}-${index}.${ext}`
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
  const rawVote = snapshot.vote && Array.isArray(snapshot.vote.options) ? JSON.parse(JSON.stringify(snapshot.vote)) : null
  const voteTexts = rawVote
    ? rawVote.options.map(opt => (opt && opt.text) || '').filter(Boolean).join(' ')
    : ''
  const voteImgEntries = []
  if (rawVote) {
    rawVote.options.forEach((opt, idx) => {
      const localPath = opt && opt.image && typeof opt.image === 'object'
        ? (opt.image.path || '')
        : ''
      if (localPath) {
        voteImgEntries.push({ optionIndex: idx, path: localPath })
      }
    })
  }
  const allCheckImgs = imgs.concat(voteImgEntries.map(e => e.path))
  const text = (form.wbnr || '') + (pageData.choosetitle111 || '') + (voteTexts ? ' ' + voteTexts : '')

  const t_start = Date.now()
  const perfMetrics = {
    mode: pageData.mode || (form.ordertitle ? 'order' : 'post'),
    has_image: allCheckImgs.length > 0,
    image_count: allCheckImgs.length,
    has_text: text.length > 0,
    text_check_ms: 0,
    img_check_ms: 0,
    img_upload_ms: 0,
    publishPost_client_ms: 0,
    total_client_ms: 0
  }

  const printMetrics = (success) => {
    perfMetrics.total_client_ms = Date.now() - t_start
    console.log('[PERF_METRICS] post_publish:', {
      mode: perfMetrics.mode,
      has_image: perfMetrics.has_image,
      image_count: perfMetrics.image_count,
      has_text: perfMetrics.has_text,
      text_check_ms: perfMetrics.text_check_ms,
      img_check_ms: perfMetrics.img_check_ms,
      img_upload_ms: perfMetrics.img_upload_ms,
      publishPost_client_ms: perfMetrics.publishPost_client_ms,
      total_client_ms: perfMetrics.total_client_ms,
      success
    })
  }

  try {
    report('checking', 25, '准备发送...')
    const textCheckStart = Date.now()
    const textCheckPromise = text.length > 0
      ? reviewText(text).then(ok => {
          perfMetrics.text_check_ms = Date.now() - textCheckStart
          return ok
        })
      : Promise.resolve(true)

    const imgCheckStart = Date.now()
    const imgCheckPromise = reviewImages(allCheckImgs, snapshot.imageCheckEnabled).then(ok => {
      perfMetrics.img_check_ms = Date.now() - imgCheckStart
      return ok
    })

    const [checkOk, imgOk] = await Promise.all([textCheckPromise, imgCheckPromise])
    if (!checkOk) throw publishTaskError('文字审核失败', 'TEXT_REVIEW_FAILED')
    if (!imgOk) throw publishTaskError('图片审核失败', 'IMAGE_REVIEW_FAILED')

    const ss_xx = buildPublishRecord({
      form,
      pageData,
      userInfo: snapshot.userInfo,
      schoolId: snapshot.schoolId,
      schoolName: snapshot.schoolName
    })
    if (allCheckImgs.length > 0) {
      report('uploading', 55, '就快好了...')
      const uploadStart = Date.now()
      const uploadedIds = await uploadImages(allCheckImgs, {
        userId: snapshot.userInfo.userId,
        format: snapshot.format || 'png'
      })
      ss_xx.tp = uploadedIds.slice(0, imgs.length)
      if (rawVote && voteImgEntries.length > 0) {
        voteImgEntries.forEach((entry, idx) => {
          const uploadedUrl = uploadedIds[imgs.length + idx] || ''
          rawVote.options[entry.optionIndex].image = uploadedUrl
        })
      }
      perfMetrics.img_upload_ms = Date.now() - uploadStart
    }
    let finalVote = null
    if (rawVote) {
      finalVote = {
        type: Number(rawVote.type) === 2 ? 2 : 1,
        duration: Number(rawVote.duration || 86400),
        options: rawVote.options.map(opt => ({
          text: String((opt && opt.text) || '').trim(),
          image: typeof (opt && opt.image) === 'string'
            ? opt.image
            : String((opt && opt.image && opt.image.url) || '')
        }))
      }
    }

    report('publishing', 90, '即将完成...')
    const publishStart = Date.now()
    const publishPayload = {
      schoolId: snapshot.schoolId,
      schoolName: snapshot.schoolName || '',
      ss_xx,
      voteNumberPerPerson: snapshot.voteNumberPerPerson,
      identityId: pageData.mode === 'order' ? '' : (snapshot.identityId || ''),
      requestId: snapshot.requestId
    }
    if (finalVote) {
      publishPayload.vote = finalVote
    }
    if (snapshot.lottery && snapshot.lottery.enabled) {
      publishPayload.lottery = snapshot.lottery
      ss_xx.lottery = snapshot.lottery
    }
    const result = await publishPost(publishPayload)
    perfMetrics.publishPost_client_ms = Date.now() - publishStart

    if (result && typeof result === 'object') {
      result.perfMetrics = Object.assign({}, perfMetrics)
    }

    printMetrics(true)
    return result
  } catch (error) {
    printMetrics(false)
    throw error
  }
}

module.exports = {
  getPost,
  getEditablePost,
  incrementView,
  incrementDownload,
  incrementShare,
  managePost,
  deletePost,
  reportPost,
  bookmarkPost,
  toggleMazhu,
  toggleFavorite,
  toggleLike,
  notifyPostState,
  getPostState,
  clearPostState,
  applyPostState,
  takeOrder,
  publishPost,
  buildPublishRecord,
  saveDraft,
  getDraft,
  clearDraft,
  saveCommentDraft,
  getCommentDraft,
  clearCommentDraft,
  runPublishTask,
  reviewText,
  reviewImages,
  uploadImages,
  setPreviewPost,
  consumePreviewPost,
  clearPreviewPost
}
