function currentTerm(config, now) {
  const terms = config && config.system && config.system.contributionTerms
  if (!Array.isArray(terms)) return null
  const active = terms.filter(term => term && typeof term.id === 'string' &&
    typeof term.name === 'string' && Number.isSafeInteger(term.startAt) &&
    Number.isSafeInteger(term.endAt) && term.startAt < term.endAt &&
    term.startAt <= now && now < term.endAt)
  return active.length === 1 ? active[0] : null
}

async function schoolContribution(db, schoolId, now = Date.now()) {
  const system = await db.collection('system').doc('system01').get()
  const term = currentTerm(system.data, now)
  if (!term) return { configured: false, term: null, ranking: [], refreshedAt: now }
  const _ = db.command
  const $ = _.aggregate
  const current = await db.collection('host_referral_events').aggregate()
    .match({ schoolId, createdAt: _.and(_.gte(term.startAt), _.lt(term.endAt)) })
    .group({ _id: '$inviterUserId', count: $.sum(1) })
    .sort({ count: -1, _id: 1 }).limit(20).end()
  const rows = (current.list || []).filter(row => typeof row._id === 'string' && row._id)
  if (!rows.length) return { configured: true, term: { id: term.id, name: term.name }, ranking: [], refreshedAt: now }
  const ids = rows.map(row => row._id)
  const [users, lifetime] = await Promise.all([
    db.collection('users').where({ userId: _.in(ids), registrationCompleted: true }).limit(20).get(),
    db.collection('host_referral_events').aggregate()
      .match({ schoolId, inviterUserId: _.in(ids) })
      .group({ _id: '$inviterUserId', count: $.sum(1) }).end()
  ])
  const profiles = new Map((users.data || []).map(user => [user.userId, user.userinfo || {}]))
  const totals = new Map((lifetime.list || []).map(row => [row._id, row.count]))
  return {
    configured: true, term: { id: term.id, name: term.name }, refreshedAt: now,
    ranking: rows.filter(row => profiles.has(row._id)).map((row, index) => {
      const profile = profiles.get(row._id)
      return { rank: index + 1, username: String(profile.username || '校园同学').slice(0, 30),
        userphoto: String(profile.userphoto || '').slice(0, 500),
        count: row.count, lifetimeCount: totals.get(row._id) || row.count }
    })
  }
}

module.exports = { currentTerm, schoolContribution }
