const homeService = require('./home-service')
const adminService = require('./admin-service')

function currentSchool(app) {
  const schoolId = app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : ''
  const catalog = app && typeof app.getSchools === 'function' ? app.getSchools() : {}
  const school = schoolId && catalog && catalog[schoolId]
  return school && ['active', 'preparing', 'paused'].includes(school.status) ? school : null
}

function formatDate(ts) {
  if (!ts || !Number.isFinite(ts)) return ''
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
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
      adminService.listPublicHosts(school.id)
        .then(hosts => ({ hosts, known: true })).catch(() => ({ hosts: [], known: false })),
      typeof adminService.listPublicAnnouncements === 'function'
        ? adminService.listPublicAnnouncements(school.id).catch(() => null)
        : Promise.resolve(null)
    ]).then(([config, hostsResult, publicAnnounceRes]) => {
      const legacy = legacyOperations(config)
      let finalAnnouncements = []

      if (publicAnnounceRes && publicAnnounceRes.enabledV2 === true) {
        // 学校已启用新公告系统：仅展示 active 公告，若全下线则为空，绝不回退旧公告
        const rawList = Array.isArray(publicAnnounceRes.announcements) ? publicAnnounceRes.announcements : []
        finalAnnouncements = rawList.map(item => ({
          ...item,
          dateStr: formatDate(item.createdAt),
          publisherRoleTitle: item.publisherRole === 'hq_admin' ? '总部' : '本校大主持'
        }))
      } else {
        // 学校尚未启用新公告系统：兼容显示历史旧公告
        finalAnnouncements = legacy.announcements
      }

      return {
        school,
        announcements: finalAnnouncements,
        communityQrCode: legacy.communityQrCode,
        hosts: Array.isArray(hostsResult.hosts) ? hostsResult.hosts : [],
        hostsKnown: hostsResult.known,
        election: null
      }
    }).catch(() => ({ school, announcements: [], communityQrCode: '', hosts: [], hostsKnown: false, election: null }))
  })
}


module.exports = { currentSchool, legacyOperations, load }
