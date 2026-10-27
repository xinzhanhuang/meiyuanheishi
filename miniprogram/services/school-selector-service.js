const schoolContext = require('./school-context-service')

function normalizeQuery(value) {
  return String(value || '').trim().toLowerCase()
}

function availableSchools(app) {
  const catalog = schoolContext.list(app)
  return Object.keys(catalog || {})
    .map(id => catalog[id])
    .filter(school => school && ['active', 'preparing', 'paused'].includes(school.status))
}

function matches(school, query) {
  if (!query) return true
  return [school.id, school.name, school.shortName, school.city]
    .some(value => normalizeQuery(value).includes(query))
}

function getActiveSchools(app, keyword) {
  const query = normalizeQuery(keyword)
  return availableSchools(app).filter(school => matches(school, query))
}

function validateSchoolSelection(app, schoolId) {
  const requestedId = String(schoolId || '').trim()
  const school = availableSchools(app).find(item => item.id === requestedId)
  if (!school) {
    return { valid: false, schoolId: requestedId, reason: '学校不存在或未启用' }
  }
  return { valid: true, schoolId: school.id, school }
}

function invalidSelection(result) {
  const error = new Error(result.reason)
  error.code = 'INVALID_SCHOOL_SELECTION'
  error.schoolId = result.schoolId
  return error
}

function selectBrowseSchool(app, schoolId) {
  const result = validateSchoolSelection(app, schoolId)
  if (!result.valid) throw invalidSelection(result)
  // schoolContext.set is the sole browse-context transition and clears school caches.
  return schoolContext.set(app, result.school.id, { reason: 'school-selector' })
}

function selectMainSchool(app, schoolId) {
  const result = validateSchoolSelection(app, schoolId)
  if (!result.valid) throw invalidSelection(result)
  if (result.school && result.school.status === 'paused') {
    const error = new Error('该学校已暂停运营，暂不支持绑定为主学校')
    error.code = 'SCHOOL_PAUSED'
    throw error
  }
  if (!app || typeof app.setMainSchoolId !== 'function') {
    const error = new Error('设置主学校失败：app.setMainSchoolId 不可用')
    error.code = 'MAIN_SCHOOL_API_UNAVAILABLE'
    throw error
  }
  // The main-school API owns persistence; selecting a main school never changes browsing context.
  return app.setMainSchoolId(result.school.id)
}

module.exports = {
  getActiveSchools,
  searchSchools: getActiveSchools,
  validateSchoolSelection,
  selectBrowseSchool,
  selectMainSchool
}
