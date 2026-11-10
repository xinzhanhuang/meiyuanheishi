const { callCloudFunction } = require('../utils/cloud-call')

function currentSchoolId() {
  const app = typeof getApp === 'function' ? getApp() : null
  const current = app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : ''
  if (current) return current
  if (app && app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) {
    return app.userInfo.homeSchoolId || app.userInfo.schoolId
  }
  return 'tjarts'
}

function list(scope, options = {}) {
  const startedAt = Date.now()
  const targetSchoolId = options.schoolId || currentSchoolId()
  return callCloudFunction('getPublicContent', Object.assign({
    action: 'list', scope, schoolId: targetSchoolId
  }, options, { schoolId: targetSchoolId })).then(result => {
    const rows = Array.isArray(result.list) ? result.list : []
    rows.forEach(row => {
      const detail = row && row.ss_xx
      if (detail && Array.isArray(detail.tp) && !Array.isArray(detail.tp2)) {
        detail.tp2 = detail.tp.map(() => ({ loaded: false }))
      }
    })
    console.info('[content-list]', scope, '耗时', Date.now() - startedAt, 'ms', '条数', rows.length)
    return rows
  })
}

module.exports = { list }
