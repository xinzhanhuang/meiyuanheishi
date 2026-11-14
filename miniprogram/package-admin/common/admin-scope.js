const STORAGE_KEY = 'admin_last_school'

function readLastSchool() {
  try {
    const value = wx.getStorageSync(STORAGE_KEY)
    return value && typeof value === 'object' ? value : null
  } catch (_) {
    return null
  }
}

function rememberSchool(school) {
  if (!school || !school.schoolId) return
  try {
    wx.setStorageSync(STORAGE_KEY, {
      schoolId: school.schoolId,
      name: school.name || school.schoolName || school.schoolId
    })
  } catch (_) {}
}

function resolve(options, roleInfo) {
  const querySchoolId = (options && (options.schoolId || options.schoolid)) || ''
  const last = readLastSchool()
  const schools = (roleInfo && roleInfo.schoolIds) || []
  const isHq = Boolean(roleInfo && roleInfo.role === 'hq_admin')
  const schoolId = querySchoolId || (last && last.schoolId) || (schools[0] || '')
  if (!schoolId) return null
  if (!isHq && schools.length && !schools.includes(schoolId)) return null
  return { schoolId, name: (last && last.schoolId === schoolId && last.name) || schoolId }
}

function buildUrl(path, schoolId, extra) {
  const params = []
  if (schoolId) params.push(`schoolId=${encodeURIComponent(schoolId)}`)
  Object.keys(extra || {}).forEach(key => {
    if (extra[key] !== undefined && extra[key] !== null && extra[key] !== '') {
      params.push(`${key}=${encodeURIComponent(extra[key])}`)
    }
  })
  return path + (params.length ? `?${params.join('&')}` : '')
}

module.exports = { readLastSchool, rememberSchool, resolve, buildUrl }
