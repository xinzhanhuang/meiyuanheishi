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

function load(app) {
  const refresh = app && app.schoolConfigReady !== true && typeof app.refreshSchoolConfig === 'function'
    ? Promise.resolve().then(() => app.refreshSchoolConfig()) : Promise.resolve()
  return refresh.then(() => {
    const school = currentSchool(app)
    if (!school) return { school: null, announcements: [], communityQrCode: '', hosts: [], election: null }
    return Promise.all([
      adminService.listPublicHosts(school.id)
        .then(hosts => ({ hosts, known: true })).catch(() => ({ hosts: [], known: false })),
      typeof adminService.listPublicAnnouncements === 'function'
        ? adminService.listPublicAnnouncements(school.id).catch(() => null)
        : Promise.resolve(null)
    ]).then(([hostsResult, publicAnnounceRes]) => {
      let finalAnnouncements = []

      if (publicAnnounceRes && publicAnnounceRes.enabledV2 === true) {
        const rawList = Array.isArray(publicAnnounceRes.announcements) ? publicAnnounceRes.announcements : []
        finalAnnouncements = rawList.map(item => ({
          ...item,
          dateStr: formatDate(item.createdAt),
          publisherRoleTitle: item.publisherRole === 'hq_admin' ? '总部' : '本校大主持'
        }))
      }

      return {
        school,
        announcements: finalAnnouncements,
        communityQrCode: String(school.communityQrCode || school.imageUrl || school.image || school.qrCode || school.heishiweixin || '').trim(),
        hosts: Array.isArray(hostsResult.hosts) ? hostsResult.hosts : [],
        hostsKnown: hostsResult.known,
        election: null
      }
    }).catch(() => ({ school, announcements: [], communityQrCode: '', hosts: [], hostsKnown: false, election: null }))
  })
}


module.exports = { currentSchool, load }
