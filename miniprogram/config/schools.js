const DEFAULT_SCHOOL_ID = 'tjarts'

const SCHOOLS = Object.freeze({
  tjarts: Object.freeze({
    id: DEFAULT_SCHOOL_ID,
    name: '天津美术学院',
    shortName: '天美',
    status: 'active'
  })
})

let schoolCatalog = SCHOOLS

function getSchools() {
  return schoolCatalog
}

function getSchool(schoolId) {
  if (!schoolId) return null
  return schoolCatalog[schoolId] || (schoolId === DEFAULT_SCHOOL_ID ? SCHOOLS[DEFAULT_SCHOOL_ID] : null)
}

function normalizeSchool(record) {
  if (!record || typeof record !== 'object') return null
  const id = String(record.id || record.schoolId || record._id || '').trim()
  let name = String(record.name || '').trim()
  let shortName = String(record.shortName || '').trim()
  if (id === DEFAULT_SCHOOL_ID) {
    if (!name || name === '天美' || name === '天美术' || name.includes('天美')) {
      name = '天津美术学院'
    }
    shortName = '天美'
  }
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
