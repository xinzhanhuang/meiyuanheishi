const DEFAULT_SCHOOL_ID = ''

const SCHOOLS = Object.freeze({})

let schoolCatalog = SCHOOLS

function getSchools() {
  return schoolCatalog
}

function getSchool(schoolId) {
  if (!schoolId) return null
  return schoolCatalog[schoolId] || null
}

function normalizeHomeBanners(raw) {
  if (!Array.isArray(raw)) return []
  return raw.map(item => {
    if (typeof item === 'string') {
      const img = item.trim()
      return img ? { image: img, title: '', targetUrl: '', postId: '', appId: '', type: '' } : null
    }
    if (item && typeof item === 'object') {
      const img = String(item.image || item.cover || item.img || item.src || '').trim()
      if (!img) return null
      return {
        image: img,
        title: String(item.title || '').trim(),
        targetUrl: String(item.targetUrl || item.url || '').trim(),
        postId: String(item.postId || '').trim(),
        appId: String(item.appId || item.Appid || '').trim(),
        type: String(item.type || '').trim()
      }
    }
    return null
  }).filter(Boolean)
}

function normalizeSchool(record) {
  if (!record || typeof record !== 'object') return null
  const id = String(record.id || record.schoolId || record._id || '').trim()
  const name = String(record.name || '').trim()
  const shortName = String(record.shortName || '').trim()
  if (!id || !name || !['active', 'preparing', 'paused'].includes(record.status)) return null
  return {
    id,
    name,
    shortName: shortName || name,
    status: record.status,
    city: String(record.city || '').trim(),
    logo: String(record.logo || '').trim(),
    description: String(record.description || '').trim(),
    contact: typeof record.contact === 'string' ? record.contact.trim() : '',
    communityQrCode: (typeof record.communityQrCode === 'string' && record.communityQrCode.trim())
      ? record.communityQrCode.trim()
      : (typeof record.imageUrl === 'string' ? record.imageUrl.trim() : (typeof record.image === 'string' ? record.image.trim() : '')),
    homeBanners: normalizeHomeBanners(record.homeBanners),
    enabledTopics: Array.isArray(record.enabledTopics) ? record.enabledTopics.map(String) : []
  }
}

function setSchoolCatalog(records, merge = false) {
  const next = merge ? { ...schoolCatalog } : {}
  ;(Array.isArray(records) ? records : []).map(normalizeSchool).filter(Boolean).forEach(school => {
    next[school.id] = Object.freeze(school)
  })
  schoolCatalog = Object.freeze(next)
  return schoolCatalog
}

module.exports = { DEFAULT_SCHOOL_ID, SCHOOLS, getSchools, getSchool, normalizeSchool, setSchoolCatalog }
