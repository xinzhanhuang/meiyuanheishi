const { DEFAULT_SCHOOL_ID, SCHOOLS, normalizeSchool, setSchoolCatalog, getSchool } = require('../config/schools')

const qrLocalCache = new Map()
const qrPendingTasks = new Map()
const QR_TEMP_URL_TTL_MS = 50 * 60 * 1000

function getCachedCommunityQrCode(schoolId, sourceUrl = '') {
  const sid = String(schoolId || '').trim()
  if (!sid) return ''
  const entry = qrLocalCache.get(sid)
  if (!entry || !entry.localPath) return ''
  if (entry.expiresAt && Date.now() > entry.expiresAt) {
    qrLocalCache.delete(sid)
    return ''
  }
  if (sourceUrl && entry.sourceUrl && entry.sourceUrl !== String(sourceUrl).trim()) return ''
  return entry.localPath
}

function warmImageCache(httpsUrl) {
  if (!httpsUrl || typeof wx === 'undefined' || typeof wx.getImageInfo !== 'function') return
  try {
    wx.getImageInfo({ src: httpsUrl, success: () => {}, fail: () => {} })
  } catch (_) {}
}

function downloadQrToLocal(sid, url) {
  const targetUrl = String(url || '').trim()
  if (!sid || !targetUrl) return Promise.resolve('')
  const cached = getCachedCommunityQrCode(sid, targetUrl)
  if (cached) return Promise.resolve(cached)
  if (!/^cloud:\/\//i.test(targetUrl)) {
    qrLocalCache.set(sid, { sourceUrl: targetUrl, localPath: targetUrl, expiresAt: 0 })
    warmImageCache(targetUrl)
    return Promise.resolve(targetUrl)
  }
  if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.getTempFileURL !== 'function') {
    return Promise.resolve(targetUrl)
  }
  return new Promise(resolve => {
    let settled = false
    const finish = (resolvedUrl) => {
      if (settled) return
      settled = true
      resolve(resolvedUrl || targetUrl)
    }
    const handleSuccess = (res) => {
      const item = res && Array.isArray(res.fileList) ? res.fileList[0] : null
      const tempUrl = (item && item.tempFileURL && String(item.tempFileURL).trim()) || ''
      if (tempUrl) {
        qrLocalCache.set(sid, {
          sourceUrl: targetUrl,
          localPath: tempUrl,
          expiresAt: Date.now() + QR_TEMP_URL_TTL_MS
        })
        warmImageCache(tempUrl)
        finish(tempUrl)
      } else {
        finish(targetUrl)
      }
    }
    try {
      const ret = wx.cloud.getTempFileURL({
        fileList: [targetUrl],
        success: handleSuccess,
        fail: () => finish(targetUrl)
      })
      if (ret && typeof ret.then === 'function') {
        ret.then(handleSuccess).catch(() => finish(targetUrl))
      }
    } catch (_) {
      finish(targetUrl)
    }
  })
}

function preloadCommunityQrCode(schoolId, sourceUrl = '') {
  const sid = String(schoolId || '').trim()
  if (!sid) return Promise.resolve('')
  const explicitUrl = String(sourceUrl || '').trim()
  const cached = getCachedCommunityQrCode(sid, explicitUrl)
  if (cached) return Promise.resolve(cached)
  const taskKey = `${sid}::${explicitUrl}`
  if (qrPendingTasks.has(taskKey)) return qrPendingTasks.get(taskKey)

  const task = Promise.resolve()
    .then(() => {
      if (explicitUrl) return explicitUrl
      const localSchool = getSchool(sid)
      if (localSchool && localSchool.communityQrCode) return localSchool.communityQrCode
      return getSchoolById(sid).then(school => (school && school.communityQrCode) || '')
    })
    .then(url => (url ? downloadQrToLocal(sid, url) : ''))
    .catch(() => explicitUrl || '')
    .finally(() => {
      qrPendingTasks.delete(taskKey)
    })

  qrPendingTasks.set(taskKey, task)
  return task
}

function localFallback(reason, error) {
  return {
    schools: SCHOOLS,
    currentSchoolId: '',
    source: 'local',
    reason: reason || 'cloud-unavailable',
    error: error || null
  }
}

function getDatabase() {
  if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.database !== 'function') return null
  try {
    return wx.cloud.database()
  } catch (error) {
    return null
  }
}

function loadSchoolCatalog() {
  const db = getDatabase()
  if (!db) return Promise.resolve(localFallback('cloud-unavailable'))
  let request
  try {
    request = db.collection('schools').where({ status: db.command.in(['active', 'preparing', 'paused']) }).get()
  } catch (error) {
    return Promise.resolve(localFallback('cloud-read-failed', error))
  }
  return Promise.resolve(request).then(result => {
    const records = (result && Array.isArray(result.data) ? result.data : []).map(normalizeSchool).filter(Boolean)
    if (!records.length) return localFallback('empty-or-invalid-cloud-config')
    return {
      schools: setSchoolCatalog(records),
      currentSchoolId: '',
      source: 'cloud',
      reason: ''
    }
  }).catch(error => localFallback('cloud-read-failed', error))
}

function extractSchoolQr(doc) {
  if (!doc || typeof doc !== 'object') return ''
  return String(
    doc.communityQrCode ||
    doc.communityQRCode ||
    doc.communityqrcode ||
    doc.imageUrl ||
    doc.image ||
    doc.img ||
    doc.qrCode ||
    doc.qrcode ||
    doc.heishiweixin ||
    ''
  ).trim()
}

function resolveSchoolDoc(doc, sid) {
  if (!doc) return null
  const normalized = normalizeSchool(doc)
  const qr = extractSchoolQr(doc)
  if (normalized) {
    if (qr && !normalized.communityQrCode) {
      normalized.communityQrCode = qr
    }
    setSchoolCatalog([normalized], true)
    return normalized
  }
  if (qr) {
    const fallbackSchool = {
      id: sid,
      name: doc.name || '校园社区',
      shortName: doc.shortName || doc.name || '校园',
      status: 'active',
      communityQrCode: qr
    }
    setSchoolCatalog([fallbackSchool], true)
    return fallbackSchool
  }
  return null
}

function getSchoolById(schoolId) {
  const sid = String(schoolId || '').trim()
  if (!sid) return Promise.resolve(null)
  const cached = getSchool(sid)
  if (cached && cached.communityQrCode) {
    return Promise.resolve(cached)
  }
  const db = getDatabase()
  if (!db) return Promise.resolve(cached || null)
  return db.collection('schools').doc(sid).get()
    .then(res => {
      const doc = res && res.data
      const resolved = resolveSchoolDoc(doc, sid)
      return resolved || cached || null
    })
    .catch(() => {
      // 容错：通过 schoolId、id 或 _id 多字段回退查询
      const _ = db.command
      const query = _ && typeof _.or === 'function'
        ? _.or([{ schoolId: sid }, { id: sid }])
        : { schoolId: sid }
      return db.collection('schools').where(query).limit(1).get()
        .then(res => {
          const doc = res && res.data && res.data[0]
          const resolved = resolveSchoolDoc(doc, sid)
          return resolved || cached || null
        })
        .catch(() => cached || null)
    })
}

module.exports = {
  loadSchoolCatalog,
  getSchoolById,
  localFallback,
  getCachedCommunityQrCode,
  preloadCommunityQrCode
}
