const { DEFAULT_SCHOOL_ID, SCHOOLS, normalizeSchool, setSchoolCatalog, getSchool } = require('../config/schools')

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

module.exports = { loadSchoolCatalog, getSchoolById, localFallback }
