// Kept in each deployable cloud-function package; the matching worker copy is
// checked by local tests so both entry points apply the same eligibility rule.
const HOUR = 3600000
const MIN_POSTS = 5
const MIN_COMMENTS = 5
const PAGE_SIZE = 100
const MAX_SCAN = 5000

function monthKeyAt(timestamp) {
  const date = new Date(timestamp + 8 * HOUR)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function monthRange(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) throw new Error('INVALID_MONTH')
  const [year, number] = month.split('-').map(Number)
  return {
    start: Date.UTC(year, number - 1, 1) - 8 * HOUR,
    end: Date.UTC(year, number, 1) - 8 * HOUR
  }
}

function previousMonth(month) {
  return monthKeyAt(monthRange(month).start - 1)
}

function isEligiblePost(post) {
  const detail = post && post.ss_xx || {}
  const count = Array.isArray(detail.jubao) ? Number(detail.jubao[1]) || 0 : 0
  return !!(post && post._id && post.status === 'active' &&
    ['post', 'vote', 'poll'].includes(post.postType) &&
    !['hidden', 'deleted', 'rejected'].includes(post.moderationStatus) &&
    detail.checked !== 2 && !post.deletedAt && count < 10)
}

function isEligibleComment(comment) {
  return !!(comment && comment._id && comment.postId &&
    (comment.level === 1 || comment.level === 2) &&
    comment.status === 'normal' && !comment.deletedAt &&
    typeof comment.content === 'string' && comment.content.trim())
}

async function scanMonth(db, collection, query, predicate) {
  let counted = 0
  const seen = new Set()
  const recent = new Map()
  for (let offset = 0; offset < MAX_SCAN; offset += PAGE_SIZE) {
    const result = await db.collection(collection).where(query)
      .orderBy('_id', 'asc').skip(offset).limit(PAGE_SIZE).get()
    const rows = Array.isArray(result.data) ? result.data : []
    for (const row of rows) {
      if (!predicate(row) || seen.has(row._id)) continue
      seen.add(row._id)
      // Ignore rapid exact duplicates, while allowing distinct discussion.
      const body = collection === 'ss'
        ? `${row.ss_xx && (row.ss_xx.nr || row.ss_xx.zbtitle) || ''}|${JSON.stringify(row.ss_xx && row.ss_xx.tp || [])}|${JSON.stringify(row.voteOption || [])}`
        : row.content.trim()
      const target = collection === 'ss' ? 'post' : 'comment'
      const key = `${target}|${body}`
      const createdAt = Number(row.createdAt)
      const previous = recent.get(key)
      if (body && Number.isFinite(createdAt) && previous != null &&
          Math.abs(createdAt - previous) < 5 * 60000) continue
      if (body && Number.isFinite(createdAt)) recent.set(key, createdAt)
      counted++
    }
    if (rows.length < PAGE_SIZE) return { count: counted, capped: false }
  }
  const overflow = await db.collection(collection).where(query)
    .orderBy('_id', 'asc').skip(MAX_SCAN).limit(1).get()
  return { count: counted, capped: Array.isArray(overflow.data) && overflow.data.length > 0 }
}

async function countMonthlyContent(db, userId, schoolId, month) {
  const { start, end } = monthRange(month)
  const _ = db.command
  const createdAt = _.and(_.gte(start), _.lt(end))
  const [posts, comments] = await Promise.all([
    scanMonth(db, 'ss', { authorId: userId, schoolId, createdAt }, isEligiblePost),
    scanMonth(db, 'post_comments', { authorUserId: userId, schoolId, createdAt }, isEligibleComment)
  ])
  return { posts: posts.count, comments: comments.count,
    capped: posts.capped || comments.capped }
}

function assess(month, appointedAt, metrics, previous, role = 'small_host') {
  if (!['small_host', 'big_host'].includes(role)) throw new Error('INVALID_HOST_ROLE')
  if (monthKeyAt(appointedAt) === month) return { status: 'exempt', consecutiveFailures: 0 }
  if (metrics.posts >= MIN_POSTS && metrics.comments >= MIN_COMMENTS)
    return { status: 'passed', consecutiveFailures: 0 }
  const streak = previous && previous.appointedAt === appointedAt &&
    ['warning', 'pending_adjustment', 'challenge_open'].includes(previous.status)
    ? Math.max(0, Number(previous.consecutiveFailures) || 0) : 0
  const consecutiveFailures = streak + 1
  return { status: consecutiveFailures >= 2
    ? (role === 'small_host' ? 'revoked' : 'challenge_open') : 'warning', consecutiveFailures }
}

module.exports = { MIN_POSTS, MIN_COMMENTS, MAX_SCAN, monthKeyAt, monthRange,
  previousMonth, isEligiblePost, isEligibleComment, countMonthlyContent, assess }
