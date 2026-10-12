const homeService = require('./home-service')
const adminService = require('./admin-service')

function currentSchool(app) {
  const schoolId = app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : ''
  const catalog = app && typeof app.getSchools === 'function' ? app.getSchools() : {}
  const school = schoolId && catalog && catalog[schoolId]
  return school && ['active', 'preparing'].includes(school.status) ? school : null
}

function legacyOperations(config) {
  const banners = config && Array.isArray(config.lunbotu) ? config.lunbotu : []
  return {
    announcements: banners.slice(4).map(item => String(item && item.gonggao || '').trim()).filter(Boolean),
    // 旧首页把学校轮播的第 5 项作为本校群二维码，不读取全局 system 广告。
    communityQrCode: String(banners[4] && banners[4].cover || '').trim()
  }
}

function load(app) {
  const refresh = app && app.schoolConfigReady !== true && typeof app.refreshSchoolConfig === 'function'
    ? Promise.resolve().then(() => app.refreshSchoolConfig()) : Promise.resolve()
  return refresh.then(() => {
    const school = currentSchool(app)
    if (!school) return { school: null, announcements: [], communityQrCode: '', hosts: [], election: null }
    return Promise.all([
      homeService.getBannerConfig(school.name).catch(() => null),
      adminService.listPublicHosts(school.id).catch(() => []),
      adminService.getPublicElection(school.id).catch(() => ({ election: null }))
    ]).then(([config, hosts, electionRes]) => ({
      school,
      ...legacyOperations(config),
      hosts: Array.isArray(hosts) ? hosts : [],
      election: electionRes && electionRes.election ? electionRes.election : null
    })).catch(() => ({ school, announcements: [], communityQrCode: '', hosts: [], election: null }))
  })
}

module.exports = { currentSchool, legacyOperations, load }
