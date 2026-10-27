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
  return schoolId ? schoolCatalog[schoolId] || null : null
}

function normalizeSchool(record) {
  if (!record || typeof record !== 'object') return null
  const id = String(record.id || record.schoolId || record._id || '').trim()
  const name = String(record.name || '').trim()
  if (!id || !name || !['active', 'preparing', 'paused'].includes(record.status)) return null
  return {
    id,
    name,
    shortName: String(record.shortName || name).trim(),
    status: record.status,
    city: String(record.city || '').trim(),
    logo: String(record.logo || '').trim(),
    description: String(record.description || '').trim(),
    contact: typeof record.contact === 'string' ? record.contact.trim() : ''
  }
}

function setSchoolCatalog(records) {
  const next = {}
  ;(Array.isArray(records) ? records : []).map(normalizeSchool).filter(Boolean).forEach(school => {
    next[school.id] = Object.freeze(school)
  })
  schoolCatalog = Object.freeze(next)
  return schoolCatalog
}

module.exports = { DEFAULT_SCHOOL_ID, SCHOOLS, getSchools, getSchool, normalizeSchool, setSchoolCatalog }
