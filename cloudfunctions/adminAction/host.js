const base = require('./base')
const shared = require('./shared')
const managers = require('./managers')
const { getHostApplicationManager } = managers
const { ROLE_PAGE_SIZE, _, crypto, db, homePin, smallHostMonthly } = base
const { actionSchool, appendLog, ensureCollection, fail, getUser, hostPostView, isCollectionNotExistError, logData, ok, ordinaryHostPost, postSchoolId, readAllowedSchools, syncAuthorModerationState, targetAuthorId, text, v2Context, v2Permission, validV2Grant } = shared

async function schoolForPin(schoolId) {
  const collection = db.collection('schools')
  const direct = await collection.doc(schoolId).get().catch(error => {
    if (missingPinDocument(error)) return { data: null }
    throw error
  })
  if (direct && direct.data && (direct.data.id || direct.data.schoolId || direct.data._id) === schoolId)
    return direct.data
  for (const field of ['id', 'schoolId']) {
    const page = await collection.where({ [field]: schoolId }).limit(2).get()
    if (page.data && page.data.length === 1) return page.data[0]
    if (page.data && page.data.length > 1) return null
  }
  return null
}

function missingPinDocument(error) {
  if (!error) return false
  if (['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST'].includes(error.code)) return true
  const message = typeof error.message === 'string' ? error.message.toLowerCase() : ''
  return message.includes('document') && (message.includes('not found') || message.includes('not exist')) &&
    !message.includes('collection')
}

async function canCancelHostPin(pin, actor, actorRole, event = {}) {
  if (actorRole === 'hq_admin') return true
  if (actorRole === 'big_host' && (event.force === true || event.override === true || event.replace === true)) return true
  if (pin.pinnedByUserId) return pin.pinnedByUserId === actor.userId
  // 旧置顶位没有记录置顶人；仅以当次置顶的可信审计记录补足归属。
  try {
    const page = await db.collection('admin_logs').where({ schoolId: pin.schoolId,
      action: 'pinHostPost', 'target.postId': pin.postId,
      'result.expiresAt': pin.expiresAt }).limit(2).get()
    return page.data && page.data.length === 1 && page.data[0].actorId === actor.userId
  } catch (error) {
    return false
  }
}

async function hostPinAction(event, actor, roleRecords, requestId, action) {
  const schoolId = actionSchool(event)
  if (!schoolId || schoolId !== event.schoolId)
    return fail('INVALID_ARGUMENT', '请指定有效学校', requestId)
  const now = Date.now()
  const v2 = v2Context(roleRecords.filter(item => item && item.schemaVersion === 2), actor.userId, schoolId, now)
  if (!v2Permission(v2, action, schoolId)) return fail('SCHOOL_SCOPE_DENIED', '无该校置顶权限', requestId)
  const school = await schoolForPin(schoolId)
  if (!school || !['active', 'preparing'].includes(school.status)) return fail('INVALID_SCHOOL', '学校不存在或不可用', requestId)
  const actorRole = v2.isHqAdmin ? 'hq_admin' : v2.schools.find(item => item.schoolId === schoolId).role
  const grants = actorRole === 'hq_admin' ? [] : roleRecords.filter(item =>
    item.schoolId === schoolId && item.role === actorRole && validV2Grant(item, actor.userId, now))
  const hqGrants = actorRole === 'hq_admin' ? roleRecords.filter(item =>
    item.role === 'hq_admin' && validV2Grant(item, actor.userId, now)) : []
  if (actorRole !== 'hq_admin' && grants.length !== 1) return fail('SCHOOL_SCOPE_DENIED', '主持人授权状态异常', requestId)
  if (actorRole === 'hq_admin' && hqGrants.length !== 1) return fail('PERMISSION_DENIED', '总部授权状态异常', requestId)

  // 历史置顶记录查询与当前置顶状态（小主持查看自己，大主持/总部查看全校）
  if (action === 'listHostPinHistory') {
    const pinSeatId = homePin.pinSeatId(schoolId)
    const seatPage = await db.collection('admin_roles').where({ _id: pinSeatId }).limit(1).get()
    const seat = seatPage && Array.isArray(seatPage.data) ? seatPage.data[0] : null
    let currentPin = null
    if (seat && homePin.activePin(seat, now)) {
      const pRes = await db.collection('ss').doc(seat.postId).get().catch(() => ({ data: null }))
      const p = pRes && pRes.data
      if (p && postSchoolId(p) === schoolId) {
        const uRes = await db.collection('users').where({ userId: seat.pinnedByUserId }).limit(1).get().catch(() => ({ data: [] }))
        const u = uRes && uRes.data && uRes.data[0]
        const uInfo = u && (u.userinfo || u.userInfo) || {}
        currentPin = {
          postId: seat.postId,
          startedAt: seat.startedAt,
          expiresAt: seat.expiresAt,
          pinnedByUserId: seat.pinnedByUserId,
          pinnedByName: uInfo.username || uInfo.nickName || '校园主持人',
          pinnedByAvatar: uInfo.userphoto || uInfo.avatarUrl || '',
          postText: (p.ss_xx && p.ss_xx.nr) || p.nr || p.title || '',
          postImages: (p.ss_xx && p.ss_xx.tp) || p.tp || [],
          canCancel: actorRole === 'hq_admin' || actorRole === 'big_host' || seat.pinnedByUserId === actor.userId
        }
      }
    }

    const logQuery = {
      schoolId,
      action: 'pinHostPost'
    }
    // 小主持只看自己历史置顶；大主持和超管看全校
    if (actorRole === 'small_host') {
      logQuery.actorId = actor.userId
    }
    const logsRes = await db.collection('admin_logs').where(logQuery).orderBy('createdAt', 'desc').limit(50).get().catch(() => ({ data: [] }))
    const logs = logsRes.data || []

    const userIds = Array.from(new Set(logs.map(l => l.actorId).filter(Boolean)))
    const postIds = Array.from(new Set(logs.map(l => l.target && l.target.postId).filter(Boolean)))

    const usersMap = {}
    if (userIds.length) {
      try {
        const uList = await db.collection('users').where({ userId: _.in(userIds) }).limit(100).get()
        ;(uList.data || []).forEach(u => {
          const uInfo = u && (u.userinfo || u.userInfo) || {}
          usersMap[u.userId] = {
            name: uInfo.username || uInfo.nickName || '校园主持人',
            avatar: uInfo.userphoto || uInfo.avatarUrl || ''
          }
        })
      } catch (_) {}
    }

    const postsMap = {}
    if (postIds.length) {
      try {
        const pList = await db.collection('ss').where({ _id: _.in(postIds) }).limit(100).get()
        ;(pList.data || []).forEach(p => {
          postsMap[p._id] = {
            nr: (p.ss_xx && p.ss_xx.nr) || p.nr || p.title || '',
            tp: (p.ss_xx && p.ss_xx.tp) || p.tp || []
          }
        })
      } catch (_) {}
    }

    const history = logs.map(l => {
      const pid = l.target && l.target.postId
      const uInfo = usersMap[l.actorId] || {}
      const pInfo = postsMap[pid] || {}
      const resData = l.result || {}
      const expAt = resData.expiresAt || (l.createdAt + (resData.hours || 24) * 3600000)
      const isActive = currentPin && currentPin.postId === pid && now < expAt
      return {
        _id: l._id,
        postId: pid,
        actorId: l.actorId,
        actorRole: (l.actorRole && l.actorRole.role) || 'small_host',
        actorName: uInfo.name || '校园主持人',
        actorAvatar: uInfo.avatar || '',
        createdAt: l.createdAt,
        expiresAt: expAt,
        hours: resData.hours || 24,
        postText: pInfo.nr || '原帖内容',
        postImages: pInfo.tp || [],
        status: isActive ? 'active' : (now >= expAt ? 'expired' : 'ended')
      }
    })

    const limit = homePin.weeklyLimit(actorRole)
    const grant = grants[0]
    const used = grant ? homePin.usedThisWeek(grant, now) : 0
    const remaining = limit == null ? null : Math.max(0, limit - used)
    return ok({ currentPin, history, actorRole, weeklyLimit: limit, weeklyUsed: used, weeklyRemaining: remaining }, requestId)
  }

  const postId = text(event.postId, 128)
  if (!postId) return fail('INVALID_ARGUMENT', '请指定帖子', requestId)

  const grant = grants[0]
  const postResult = await db.collection('ss').doc(postId).get().catch(error => {
    if (missingPinDocument(error)) return { data: null }
    throw error
  })
  const post = postResult && postResult.data
  if (!post || postSchoolId(post) !== schoolId || !homePin.visibleOrdinaryPost(post))
    return fail('POST_NOT_AVAILABLE', '帖子不可置顶', requestId)
  const limit = homePin.weeklyLimit(actorRole)
  const used = homePin.usedThisWeek(grant, now)
  const pinSeatId = homePin.pinSeatId(schoolId)
  const seatPage = await db.collection('admin_roles').where({ _id: pinSeatId }).limit(1).get()
  const seat = seatPage && Array.isArray(seatPage.data) ? seatPage.data[0] : null
  if (seat && (seat.recordType !== 'home_pin_school_seat' || seat.schoolId !== schoolId))
    return fail('PIN_SEAT_CONFLICT', '置顶位配置异常', requestId)
  const rawActivePins = homePin.activePins(seat, now)
  const validPins = []
  for (const item of rawActivePins) {
    const current = item.postId === postId
      ? { data: post }
      : await db.collection('ss').doc(item.postId).get().catch(error => {
        if (missingPinDocument(error)) return { data: null }
        throw error
      })
    if (current && current.data && postSchoolId(current.data) === schoolId &&
        homePin.visibleOrdinaryPost(current.data)) {
      validPins.push(item)
    }
  }
  const targetPin = validPins.find(item => item.postId === postId) || null
  const isFull = validPins.length >= homePin.MAX_PINS
  const occupied = validPins.length > 0
  const canCancel = action !== 'pinHostPost' && Boolean(targetPin) &&
    await canCancelHostPin(Object.assign({}, seat, targetPin), actor, actorRole, event)
  if (action === 'getHostPinStatus') return ok({ schoolId, postId, role: actorRole,
    weeklyLimit: limit, weeklyUsed: used, weeklyRemaining: limit == null ? null : Math.max(0, limit - used),
    occupiedUntil: targetPin ? targetPin.expiresAt : (isFull ? validPins[0].expiresAt : null),
    currentPostId: targetPin ? targetPin.postId : (validPins[0] ? validPins[0].postId : null),
    activePostIds: validPins.map(item => item.postId),
    occupiedCount: validPins.length,
    maxPins: homePin.MAX_PINS,
    canCancel: !!canCancel }, requestId)

  if (action === 'cancelHostPin') {
    if (!targetPin) return fail('PIN_NOT_ACTIVE', '该帖当前未置顶', requestId)
    if (!canCancel) return fail('PIN_CANCEL_DENIED', '仅置顶人、大主持或总部可取消', requestId)
    let canceled
    try {
      await db.runTransaction(async transaction => {
        const seatRef = transaction.collection('admin_roles').doc(pinSeatId)
        const currentSeat = (await seatRef.get()).data
        if (!currentSeat || currentSeat.recordType !== 'home_pin_school_seat' ||
            currentSeat.schoolId !== schoolId)
          throw new Error('PIN_STATE_CHANGED')
        const currentPins = homePin.activePins(currentSeat, now)
        const matched = currentPins.find(item => item.postId === postId)
        if (!matched || matched.expiresAt !== targetPin.expiresAt)
          throw new Error('PIN_STATE_CHANGED')
        if (matched.pinnedByUserId && actorRole !== 'hq_admin' &&
            !(actorRole === 'big_host' && (event.force === true || event.override === true || event.replace === true)) &&
            matched.pinnedByUserId !== actor.userId) throw new Error('PIN_CANCEL_DENIED')
        const roleRef = transaction.collection('admin_roles').doc(actorRole === 'hq_admin' ? hqGrants[0]._id : grant._id)
        const currentGrant = (await roleRef.get()).data
        if (!validV2Grant(currentGrant, actor.userId, now) ||
            currentGrant.role !== actorRole ||
            (actorRole !== 'hq_admin' && currentGrant.schoolId !== schoolId))
          throw new Error('PIN_PERMISSION_CHANGED')
        const postRef = transaction.collection('ss').doc(postId)
        const currentPost = (await postRef.get()).data
        if (!currentPost || postSchoolId(currentPost) !== schoolId || !homePin.visibleOrdinaryPost(currentPost))
          throw new Error('PIN_POST_CHANGED')
        const remainingPins = currentPins.filter(item => item.postId !== postId)
        await roleRef.update({ data: { pinLastActionAt: now } })
        await seatRef.set({
          data: homePin.buildSeatData(schoolId, remainingPins, now, {
            canceledAt: now,
            canceledByUserId: actor.userId
          })
        })
        await postRef.update({ data: { homePinExpiresAt: now } })
        canceled = { postId, schoolId, canceledAt: now, weeklyRemaining: limit == null ? null : Math.max(0, limit - used) }
        await appendLog(transaction, logData(actor, { role: actorRole }, 'cancelHostPin', requestId,
          { postId }, currentSeat, { expiresAt: now, canceledAt: now, remainingCount: remainingPins.length }, schoolId, canceled))
      })
    } catch (error) {
      if (error && error.message === 'PIN_STATE_CHANGED') return fail('PIN_STATE_CHANGED', '置顶状态已变化，请刷新后重试', requestId)
      if (error && error.message === 'PIN_CANCEL_DENIED') return fail('PIN_CANCEL_DENIED', '仅置顶人、大主持或总部可取消', requestId)
      if (error && error.message === 'PIN_PERMISSION_CHANGED') return fail('SCHOOL_SCOPE_DENIED', '管理权限已变化', requestId)
      if (error && error.message === 'PIN_POST_CHANGED') return fail('PIN_STATE_CHANGED', '帖子状态已变化，请刷新后重试', requestId)
      throw error
    }
    return ok(canceled, requestId)
  }

  const hours = event.hours
  if (!Number.isInteger(hours) || !homePin.HOURS.includes(hours))
    return fail('INVALID_DURATION', '请选择有效的置顶时长', requestId)
  let result
  try {
    await db.runTransaction(async transaction => {
      const schoolInTx = (await transaction.collection('schools').doc(school._id).get()).data
      const postRef = transaction.collection('ss').doc(postId)
      const postInTx = (await postRef.get()).data
      if (!schoolInTx || (schoolInTx.id || schoolInTx.schoolId || schoolInTx._id) !== schoolId ||
          !['active', 'preparing'].includes(schoolInTx.status)) throw new Error('PIN_SCHOOL_CHANGED')
      if (!postInTx || postSchoolId(postInTx) !== schoolId || !homePin.visibleOrdinaryPost(postInTx))
        throw new Error('PIN_POST_CHANGED')
      const seatRef = transaction.collection('admin_roles').doc(pinSeatId)
      const pin = (await seatRef.get().catch(error => {
        if (missingPinDocument(error)) return { data: null }
        throw error
      })).data
      if (pin && (pin.recordType !== 'home_pin_school_seat' || pin.schoolId !== schoolId))
        throw new Error('PIN_SEAT_CONFLICT')

      const currentPins = homePin.activePins(pin, now)
      const existingValidPins = []
      for (const item of currentPins) {
        if (item.postId === postId) {
          result = { postId, schoolId, expiresAt: item.expiresAt, duplicate: true }
          return
        }
        const pinned = (await transaction.collection('ss').doc(item.postId).get().catch(error => {
          if (missingPinDocument(error)) return { data: null }
          throw error
        })).data
        if (pinned && postSchoolId(pinned) === schoolId && homePin.visibleOrdinaryPost(pinned)) {
          existingValidPins.push(item)
        }
      }

      let nextPins = existingValidPins.slice()
      if (nextPins.length >= homePin.MAX_PINS) {
        // 满 3 条时：大主持或总部有权替换最早过期的那 1 条
        if ((actorRole === 'big_host' || actorRole === 'hq_admin') && (event.replaceExisting === true || event.replace === true)) {
          nextPins.sort((a, b) => (a.expiresAt || 0) - (b.expiresAt || 0))
          const evicted = nextPins.shift()
          if (evicted && evicted.postId) {
            await transaction.collection('ss').doc(evicted.postId).update({ data: { homePinExpiresAt: now } }).catch(() => {})
          }
        } else {
          throw new Error('PIN_OCCUPIED')
        }
      }

      let roleRef = null
      let remaining = null
      if (grant) {
        roleRef = transaction.collection('admin_roles').doc(grant._id)
        const currentGrant = (await roleRef.get()).data
        if (!validV2Grant(currentGrant, actor.userId, now) || currentGrant.schoolId !== schoolId ||
            currentGrant.role !== actorRole) throw new Error('PIN_PERMISSION_CHANGED')
        const currentUsed = homePin.usedThisWeek(currentGrant, now)
        if (currentUsed >= limit) throw new Error('PIN_WEEKLY_LIMIT')
        await roleRef.update({ data: { pinWeekStartAt: homePin.weekStartAt(now), pinWeekUsed: currentUsed + 1 } })
        remaining = limit - currentUsed - 1
      } else {
        roleRef = transaction.collection('admin_roles').doc(hqGrants[0]._id)
        const currentGrant = (await roleRef.get()).data
        if (!validV2Grant(currentGrant, actor.userId, now) || currentGrant.role !== 'hq_admin')
          throw new Error('PIN_PERMISSION_CHANGED')
        await roleRef.update({ data: { pinLastActionAt: now } })
      }
      const expiresAt = now + hours * 60 * 60 * 1000
      const newEntry = { postId, pinnedByUserId: actor.userId, startedAt: now, expiresAt }
      const mergedPins = [newEntry].concat(nextPins).slice(0, homePin.MAX_PINS)
      await seatRef.set({ data: homePin.buildSeatData(schoolId, mergedPins, now) })
      await postRef.update({ data: { homePinStartedAt: now, homePinExpiresAt: expiresAt } })
      result = { postId, schoolId, expiresAt, hours, weeklyRemaining: remaining, activePinCount: mergedPins.length }
      await appendLog(transaction, logData(actor, { role: actorRole }, 'pinHostPost', requestId,
        { postId }, pin || null, { expiresAt, activePinCount: mergedPins.length }, schoolId, result))
    })
  } catch (error) {
    if (error && error.message === 'PIN_OCCUPIED') return fail('PIN_OCCUPIED', `本校置顶位已满（最多${homePin.MAX_PINS}条），请等待到期`, requestId)
    if (error && error.message === 'PIN_SEAT_CONFLICT') return fail('PIN_SEAT_CONFLICT', '置顶位配置异常', requestId)
    if (error && error.message === 'PIN_WEEKLY_LIMIT') return fail('PIN_WEEKLY_LIMIT', '本周置顶次数已用完', requestId)
    if (error && error.message === 'PIN_PERMISSION_CHANGED') return fail('SCHOOL_SCOPE_DENIED', '管理权限已变化', requestId)
    if (error && ['PIN_SCHOOL_CHANGED', 'PIN_POST_CHANGED'].includes(error.message))
      return fail('PIN_STATE_CHANGED', '学校或帖子状态已变化，请刷新后重试', requestId)
    throw error
  }
  return ok(result, requestId)
}

async function hostContentAction(event, actor, roleRecords, requestId, action) {
  const requestedSchoolId = actionSchool(event)
  const allowedSchools = await readAllowedSchools()
  const v2 = v2Context(roleRecords.filter(item => item && item.schemaVersion === 2 &&
    (item.role === 'hq_admin' || allowedSchools.has(item.schoolId))), actor.userId, requestedSchoolId)
  if (action === 'listHostPosts' || action === 'listHostPostLogs') {
    if (!requestedSchoolId || requestedSchoolId !== event.schoolId || !allowedSchools.has(requestedSchoolId))
      return fail('INVALID_SCHOOL', '请指定有效学校', requestId)
    if (!v2Permission(v2, action, requestedSchoolId)) return fail('SCHOOL_SCOPE_DENIED', '无该校管理权限', requestId)
    if (action === 'listHostPostLogs') {
      const page = await db.collection('admin_logs').where({ schoolId: requestedSchoolId,
        action: _.in(['hideHostPost', 'restoreHostPost']) }).orderBy('createdAt', 'desc').limit(30).get()
      return ok({ logs: (page.data || []).map(item => ({ action: item.action, createdAt: item.createdAt,
        postId: item.target && item.target.postId, actorRole: item.actorRole })) }, requestId)
    }
    const limit = Number.isInteger(event.limit) ? event.limit : 20
    const skip = Number.isInteger(event.skip) ? event.skip : 0
    if (limit < 1 || limit > 50 || skip < 0) return fail('INVALID_ARGUMENT', '分页参数无效', requestId)
    const keyword = text(event.keyword, 50).trim()
    const postTypeFilter = event.postType === 'order' || event.postType === 'post' ? event.postType : ''
    const rows = []
    let offset = skip
    let exhausted = false
    // Query only hidden content; the report-count branch also covers old posts without a status field.
    const hiddenConditions = [{ schoolId: requestedSchoolId }, _.or([
      { status: 'hidden' }, { moderationStatus: 'hidden' }, { 'ss_xx.jubao.1': _.gt(9) }
    ])]
    if (keyword) {
      const regexp = '.*' + keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '.*'
      hiddenConditions.push({ 'ss_xx.nr': db.RegExp({ regexp, options: 'i' }) })
    }
    const hiddenWhere = _.and(hiddenConditions)
    // Scan bounded pages so orders never enter the host response, including old rows without postType.
    while (rows.length < limit && !exhausted && offset - skip < 500) {
      const page = await db.collection('ss').where(hiddenWhere)
        .orderBy('time', 'desc').skip(offset).limit(50)
        .field({ _id: true, schoolId: true, postType: true, time: true, status: true,
          moderationStatus: true, moderationReasonPublic: true, moderatedAt: true, hostHiddenByRole: true, 'ss_xx.jubao': true,
          'ss_xx.schoolId': true, 'ss_xx.nr': true, 'ss_xx.tp': true,
          'ss_xx.username': true, 'ss_xx.userphoto': true, 'ss_xx.checked': true,
          'ss_xx.orderdetail.openlocationtitle': true }).get()
      const items = page.data || []
      for (const item of items) {
        offset++
        const isOrder = item.postType === 'order'
        if (postTypeFilter === 'order' && !isOrder) continue
        if (postTypeFilter === 'post' && isOrder) continue
        const hiddenItem = item.status === 'hidden' || item.moderationStatus === 'hidden'
        // 普通帖按原规则；被举报/下架的派单也要进入违规内容，避免两处都查不到
        if (ordinaryHostPost(item) || hiddenItem) rows.push({ ...hostPostView(item),
          canRestore: (v2.isHqAdmin || item.hostHiddenByRole === 'big_host' || !item.hostHiddenByRole) &&
            item.status === 'hidden' && item.moderationStatus === 'hidden' })
        if (rows.length >= limit) break
      }
      exhausted = items.length < 50
    }
    return ok({ posts: rows, schoolId: requestedSchoolId, nextSkip: offset, hasMore: !exhausted }, requestId)
  }
  if (action === 'listHostSuggestions') {
    if (!requestedSchoolId || requestedSchoolId !== event.schoolId || !allowedSchools.has(requestedSchoolId))
      return fail('INVALID_SCHOOL', '请指定有效学校', requestId)
    if (!v2Permission(v2, 'listHostSuggestions', requestedSchoolId))
      return fail('SCHOOL_SCOPE_DENIED', '无该校大主持人权限', requestId)
    const limit = Number.isInteger(event.limit) ? event.limit : 20
    const skip = Number.isInteger(event.skip) ? event.skip : 0
    if (limit < 1 || limit > 50 || skip < 0) return fail('INVALID_ARGUMENT', '分页参数无效', requestId)
    const status = text(event.status, 32) || 'pending'
    const where = { schoolId: requestedSchoolId }
    if (status !== 'all') where.status = status
    let page = null
    try {
      page = await db.collection('moderation_suggestions').where(where)
        .orderBy('createdAt', 'desc').skip(skip).limit(limit).get()
    } catch (err) {
      if (isCollectionNotExistError(err)) {
        await ensureCollection(db, 'moderation_suggestions')
        return ok({ suggestions: [], schoolId: requestedSchoolId, nextSkip: skip, hasMore: false }, requestId)
      }
      throw err
    }
    const items = (page && page.data) || []
    return ok({ suggestions: items, schoolId: requestedSchoolId, nextSkip: skip + items.length, hasMore: items.length === limit }, requestId)
  }
  if (action === 'listMyHostSuggestions') {
    const where = { suggestedByUserId: actor.userId }
    if (requestedSchoolId && allowedSchools.has(requestedSchoolId)) where.schoolId = requestedSchoolId
    try {
      const page = await db.collection('moderation_suggestions').where(where)
        .orderBy('createdAt', 'desc').limit(50).get()
      return ok({ suggestions: (page && page.data) || [] }, requestId)
    } catch (err) {
      if (isCollectionNotExistError(err)) {
        await ensureCollection(db, 'moderation_suggestions')
        return ok({ suggestions: [] }, requestId)
      }
      throw err
    }
  }
  if (action === 'resolveHostSuggestion') {
    const suggestionId = text(event.suggestionId, 128)
    if (!suggestionId) return fail('INVALID_ARGUMENT', '缺少建议 ID', requestId)
    const decision = text(event.decision, 32)
    if (!['adopt', 'ignore'].includes(decision)) return fail('INVALID_ARGUMENT', '裁决类型无效', requestId)

    const sugResult = await db.collection('moderation_suggestions').doc(suggestionId).get().catch(error => {
      if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
      throw error
    })
    const suggestion = sugResult && sugResult.data
    if (!suggestion) return fail('SUGGESTION_NOT_FOUND', '建议记录不存在', requestId)
    const realSchoolId = suggestion.schoolId
    if (!realSchoolId || !allowedSchools.has(realSchoolId)) return fail('INVALID_SCHOOL', '建议学校无效', requestId)
    if (requestedSchoolId && requestedSchoolId !== realSchoolId) return fail('SCHOOL_SCOPE_DENIED', '建议学校不匹配', requestId)
    if (!v2Permission(v2, 'resolveHostSuggestion', realSchoolId)) return fail('SCHOOL_SCOPE_DENIED', '无权裁决该校建议', requestId)

    if (suggestion.status !== 'pending') {
      if (suggestion.decision === decision) {
        return ok({ suggestionId, decision, status: suggestion.status, duplicate: true }, requestId)
      }
      return fail('ALREADY_RESOLVED', '该建议已被处理', requestId)
    }

    const reviewReason = text(event.reviewReason || event.reason, 500) || (decision === 'adopt' ? suggestion.reason : '')
    if (decision === 'adopt' && !reviewReason) return fail('INVALID_ARGUMENT', '采纳建议需填写处理原因', requestId)

    const now = Date.now()
    const actorRole = { role: v2.isHqAdmin ? 'hq_admin' : 'big_host' }

    if (decision === 'adopt') {
      const postRes = await db.collection('ss').doc(suggestion.postId).get().catch(error => {
        if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
        throw error
      })
      const targetPost = postRes && postRes.data
      if (targetPost && ordinaryHostPost(targetPost)) {
        const isAlreadyHidden = targetPost.status === 'hidden' && targetPost.moderationStatus === 'hidden'
        if (!isAlreadyHidden) {
          const hideUpdate = {
            status: 'hidden', moderationStatus: 'hidden',
            hostHiddenByRole: actorRole.role,
            hostHiddenByUserId: actor.userId,
            moderationSource: suggestion.sourceType || 'small_host_suggestion',
            moderationReasonPublic: reviewReason,
            moderatedAt: now,
            'ss_xx.reportStatus': 'resolved',
            'ss_xx.reportResolvedAt': Date.now(),
            updatedAt: now
          }
          try {
            await db.runTransaction(async transaction => {
              await transaction.collection('ss').doc(suggestion.postId).update({ data: hideUpdate })
              await appendLog(transaction, logData(actor, actorRole, 'hideHostPost', requestId,
                { postId: suggestion.postId }, { moderationStatus: targetPost.moderationStatus }, { moderationStatus: 'hidden' }, realSchoolId, { postId: suggestion.postId, schoolId: realSchoolId, moderationStatus: 'hidden', reason: reviewReason }))
            })
            await syncAuthorModerationState(db, _, {
              postId: suggestion.postId,
              authorId: targetAuthorId(targetPost),
              action: 'resolveHostSuggestion',
              decision: 'adopt',
              reason: reviewReason,
              schoolId: realSchoolId,
              now
            })
          } catch (txError) {
            console.error('采纳隐藏帖子事务失败', txError)
          }
        }
      }
    }

    const update = {
      status: decision === 'adopt' ? 'adopted' : 'ignored',
      decision,
      reviewReason: reviewReason || (decision === 'ignore' ? '核实无需处理' : ''),
      reviewedByUserId: actor.userId,
      reviewedByRole: actorRole.role,
      reviewedAt: now,
      updatedAt: now
    }
    await db.collection('moderation_suggestions').doc(suggestionId).update({ data: update })
    await appendLog(db, logData(actor, actorRole, 'resolveHostSuggestion', requestId,
      { suggestionId, postId: suggestion.postId, decision },
      { status: suggestion.status },
      { status: update.status, decision },
      realSchoolId,
      { success: true }))

    return ok({ suggestionId, decision, status: update.status, postId: suggestion.postId }, requestId)
  }
  const postId = text(event.postId, 128)
  if (!postId) return fail('INVALID_ARGUMENT', '缺少帖子 ID', requestId)
  const postResult = await db.collection('ss').doc(postId).get().catch(error => {
    if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
    throw error
  })
  const post = postResult.data
  if (!post || !ordinaryHostPost(post)) return fail('POST_NOT_FOUND', '普通帖子不存在', requestId)
  const realSchoolId = postSchoolId(post)
  if (!realSchoolId || !allowedSchools.has(realSchoolId)) return fail('INVALID_SCHOOL', '帖子学校无效', requestId)
  if (requestedSchoolId && requestedSchoolId !== realSchoolId) return fail('SCHOOL_SCOPE_DENIED', '帖子学校不匹配', requestId)
  if (!v2Permission(v2, action, realSchoolId)) return fail('SCHOOL_SCOPE_DENIED', '无该校管理权限', requestId)
  if (action === 'suggestHostPost') {
    if (['hidden', 'deleted'].includes(post.status) || ['hidden', 'deleted'].includes(post.moderationStatus) ||
        Number(post.ss_xx && Array.isArray(post.ss_xx.jubao) && post.ss_xx.jubao[1]) >= 10) {
      return fail('INVALID_STATE', '帖子已隐藏或删除', requestId)
    }
    const reason = text(event.reason, 500)
    if (!reason) return fail('INVALID_ARGUMENT', '请填写建议处理原因', requestId)

    let existing = null
    try {
      existing = await db.collection('moderation_suggestions')
        .where({ postId, suggestedByUserId: actor.userId, status: 'pending' }).limit(1).get()
    } catch (err) {
      if (isCollectionNotExistError(err)) {
        await ensureCollection(db, 'moderation_suggestions')
        existing = { data: [] }
      } else {
        throw err
      }
    }
    if (existing && existing.data && existing.data.length > 0) {
      return ok({ suggestionId: existing.data[0]._id, postId, schoolId: realSchoolId, duplicate: true, message: '已有待处理建议' }, requestId)
    }

    const now = Date.now()
    const detail = post.ss_xx || {}
    const actorRole = v2.isHqAdmin ? { role: 'hq_admin' } : (v2.schools.find(s => s.schoolId === realSchoolId) || { role: 'small_host' })
    const suggestionData = {
      postId,
      schoolId: realSchoolId,
      sourceType: 'small_host_suggestion',
      suggestedByUserId: actor.userId,
      suggestedByName: text(actor.nickName || actor.username || '小主持人', 50),
      reason,
      status: 'pending',
      postSummary: {
        nr: text(detail.nr, 140),
        tp: Array.isArray(detail.tp) ? detail.tp.slice(0, 3) : [],
        authorName: text(detail.username, 40),
        authorPhoto: text(detail.userphoto, 512),
        time: post.time
      },
      createdAt: now,
      updatedAt: now
    }
    let inserted = null
    try {
      inserted = await db.collection('moderation_suggestions').add({ data: suggestionData })
    } catch (err) {
      if (isCollectionNotExistError(err)) {
        await ensureCollection(db, 'moderation_suggestions')
        inserted = await db.collection('moderation_suggestions').add({ data: suggestionData })
      } else {
        throw err
      }
    }
    await appendLog(db, logData(actor, actorRole, 'suggestHostPost', requestId,
      { postId, suggestionId: inserted._id }, null, { status: 'pending', reason }, realSchoolId, { success: true }))

    return ok({ suggestionId: inserted._id, postId, schoolId: realSchoolId, status: 'pending' }, requestId)
  }
  if (action === 'getHostPost') {
    const canManage = v2Permission(v2, 'hideHostPost', realSchoolId)
    const hasReportThreshold = Number(post.ss_xx && Array.isArray(post.ss_xx.jubao) && post.ss_xx.jubao[1]) >= 10
    return ok({ post: hostPostView(post),
      canHide: canManage && !hasReportThreshold &&
        !['hidden', 'deleted'].includes(post.moderationStatus) &&
        !['hidden', 'deleted'].includes(post.status),
      canRestore: canManage && post.moderationStatus === 'hidden' && post.status === 'hidden' &&
        (v2.isHqAdmin || post.hostHiddenByRole !== 'hq_admin') }, requestId)
  }
  if (action === 'restoreHostPost' && (post.moderationStatus !== 'hidden' || post.status !== 'hidden'))
    return fail('INVALID_STATE', '仅可恢复隐藏帖子', requestId)
  if (action === 'restoreHostPost' && !v2.isHqAdmin && post.hostHiddenByRole === 'hq_admin')
    return fail('PERMISSION_DENIED', '总部管理员隐藏的帖子须由总部恢复', requestId)
  if (action === 'hideHostPost' && (['hidden', 'deleted'].includes(post.moderationStatus) ||
      ['hidden', 'deleted'].includes(post.status) ||
      Number(post.ss_xx && Array.isArray(post.ss_xx.jubao) && post.ss_xx.jubao[1]) >= 10))
    return fail('INVALID_STATE', '帖子已隐藏或删除', requestId)
  const reason = text(event.reason, 1000)
  if (!reason) return fail('INVALID_ARGUMENT', '请填写处理原因', requestId)
  const now = Date.now()
  const update = action === 'hideHostPost'
    ? { status: 'hidden', moderationStatus: 'hidden', hostHiddenByRole: v2.isHqAdmin ? 'hq_admin' : 'big_host',
      hostHiddenByUserId: actor.userId,
      moderationSource: 'host_action', moderationReasonPublic: reason, moderatedAt: now,
      'ss_xx.reportStatus': 'resolved', 'ss_xx.reportResolvedAt': now,
      updatedAt: now }
    : { status: 'active', moderationStatus: 'active', hostHiddenByRole: null, hostHiddenByUserId: null,
      moderationSource: null, moderationReasonPublic: null, restoredAt: now, updatedAt: now,
      'ss_xx.isModeratedHidden': false, 'ss_xx.moderationNotice': '' }
  const result = { postId, schoolId: realSchoolId, moderationStatus: update.moderationStatus, reason }
  const actorRole = { role: v2.isHqAdmin ? 'hq_admin' : 'big_host' }
  try {
    await db.runTransaction(async transaction => {
      const current = await transaction.collection('ss').doc(postId).get()
      if (!current.data || postSchoolId(current.data) !== realSchoolId || !ordinaryHostPost(current.data) ||
          current.data.status !== post.status ||
          current.data.moderationStatus !== post.moderationStatus ||
          current.data.hostHiddenByRole !== post.hostHiddenByRole) throw new Error('POST_STATE_CHANGED')
      await transaction.collection('ss').doc(postId).update({ data: update })
      await appendLog(transaction, logData(actor, actorRole, action, requestId,
        { postId }, { moderationStatus: post.moderationStatus }, { moderationStatus: update.moderationStatus }, realSchoolId, result))
    })
    if (action === 'restoreHostPost') {
      try {
        const pendingAppealsRes = await db.collection('appeals').where({ postId, status: 'pending' }).limit(10).get()
        const pendingAppeals = (pendingAppealsRes && pendingAppealsRes.data) || []
        for (const ap of pendingAppeals) {
          await db.collection('appeals').doc(ap._id).update({
            data: {
              status: 'approved',
              processedBy: actor.userId,
              processedByRole: actorRole.role,
              processedAt: now,
              processReason: reason || '管理员已恢复该帖子展示'
            }
          }).catch(() => {})
        }
      } catch (_) {}
    }
    await syncAuthorModerationState(db, _, {
      postId,
      authorId: targetAuthorId(post),
      action,
      reason,
      schoolId: realSchoolId,
      now,
      content: (post && post.ss_xx && post.ss_xx.nr) || (post && post.title) || ''
    })
  } catch (error) {
    if (error && error.message === 'POST_STATE_CHANGED')
      return fail('POST_STATE_CHANGED', '帖子状态已变化，请刷新后重试', requestId)
    throw error
  }
  return ok(result, requestId)
}

function hostGrantSummary(record, now = Date.now()) {
  const status = record.revokedAt != null || record.active === false ? 'revoked'
    : Number.isFinite(record.expiresAt) && record.expiresAt <= now ? 'expired'
      : Number.isFinite(record.startsAt) && record.startsAt > now ? 'pending'
        : validV2Grant(record, record.userId, now) ? 'active' : 'invalid'
  return {
    grantId: record._id, userId: record.userId, schoolId: record.schoolId,
    role: record.role, status, createdAt: record.createdAt || null,
    startsAt: record.startsAt || null, expiresAt: record.expiresAt || null,
    revokedAt: record.revokedAt || null
  }
}

async function listHostGrants(event, actor, roleRecords, requestId) {
  const v2 = v2Context(roleRecords.filter(item => item && item.schemaVersion === 2), actor.userId, '')
  if (!v2.isHqAdmin) return fail('PERMISSION_DENIED', '仅总部可查询主持人授权', requestId)
  const schoolId = actionSchool(event)
  if (event.schoolId != null && (!schoolId || schoolId !== event.schoolId)) {
    return fail('INVALID_ARGUMENT', '学校参数无效', requestId)
  }
  const limit = Number.isInteger(event.limit) ? event.limit : 20
  const skip = Number.isInteger(event.skip) ? event.skip : 0
  if (limit < 1 || limit > 100 || skip < 0) return fail('INVALID_ARGUMENT', '分页参数无效', requestId)
  const status = event.status == null ? '' : text(event.status, 16)
  if (status && !['active', 'revoked', 'expired', 'pending', 'invalid'].includes(status)) return fail('INVALID_ARGUMENT', '授权状态无效', requestId)
  const where = { schemaVersion: 2, subjectIdType: 'userId', role: _.in(['big_host', 'small_host']) }
  if (schoolId) where.schoolId = schoolId
  if (status === 'revoked') where.active = false
  // Expiry is time-dependent, so collect filtered rows before applying the public offset.
  const matches = []
  for (let offset = 0; ; offset += ROLE_PAGE_SIZE) {
    const page = await db.collection('admin_roles').where(where).orderBy('_id', 'asc')
      .skip(offset).limit(ROLE_PAGE_SIZE).get()
    const rows = Array.isArray(page.data) ? page.data : []
    rows.forEach(row => {
      if (row.schoolIds != null || !row.schoolId || row.schoolId === '*' ||
          typeof row.userId !== 'string' || !row.userId.trim()) return
      const summary = hostGrantSummary(row)
      if (!status || summary.status === status) matches.push(summary)
    })
    if (rows.length < ROLE_PAGE_SIZE) break
  }
  return ok({ grants: matches.slice(skip, skip + limit), hasMore: matches.length > skip + limit,
    nextSkip: skip + Math.min(limit, Math.max(matches.length - skip, 0)) }, requestId)
}

function hostSeatId(userId, schoolId) {
  return `host_v2_${crypto.createHash('sha256').update(JSON.stringify([userId, schoolId])).digest('hex')}`
}

function bigHostSchoolSeatId(schoolId) {
  return `big_host_school_${crypto.createHash('sha256').update(schoolId).digest('hex')}`
}

async function activeBigHosts(schoolId) {
  const result = await db.collection('admin_roles').where({ schemaVersion: 2,
    subjectIdType: 'userId', role: 'big_host', schoolId, active: true }).limit(3).get()
  return (result.data || []).filter(item => validV2Grant(item, item.userId, Date.now()))
}

async function activeHostGrants(userId, schoolId) {
  const rows = []
  for (let offset = 0; ; offset += ROLE_PAGE_SIZE) {
    const page = await db.collection('admin_roles').where({ userId, schoolId, schemaVersion: 2,
      subjectIdType: 'userId', active: true, role: _.in(['big_host', 'small_host']) })
      .orderBy('_id', 'asc').skip(offset).limit(ROLE_PAGE_SIZE).get()
    const items = page.data || []
    rows.push(...items)
    if (items.length < ROLE_PAGE_SIZE) return rows
  }
}

async function applyHostGrantInTx(transaction, { userId, schoolId, roleName, actor, actorRole, requestId, now }) {
  const seatId = hostSeatId(userId, schoolId)
  const seatRef = transaction.collection('admin_roles').doc(seatId)
  const currentResult = await seatRef.get().catch(error => {
    if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
    throw error
  })
  const current = currentResult && currentResult.data
  if (current && (current.schemaVersion !== 2 || current.subjectIdType !== 'userId' ||
      current.userId !== userId || current.schoolId !== schoolId ||
      !['big_host', 'small_host'].includes(current.role))) throw new Error('HOST_SEAT_CONFLICT')
  if (current && current.active === true && current.revokedAt == null) {
    if (current.role !== roleName) return { conflict: true }
    return { grantId: seatId, userId, schoolId, role: roleName, active: true,
      appointedAt: current.appointedAt, alreadyAppointed: true }
  }
  const data = {
    schemaVersion: 2, subjectIdType: 'userId', userId, schoolId,
    role: roleName, active: true, createdAt: (current && current.createdAt) || now,
    appointedAt: now,
    updatedAt: now, createdBy: (current && current.createdBy) || actor.userId,
    updatedBy: actor.userId, revokedAt: null, revokedBy: null, revokeReason: null,
    challengeOpen: false, challengeElectionId: null, challengeOpenedAt: null,
    // Reappointment or role change must not reset the current week's pin allowance.
    pinWeekStartAt: current && current.pinWeekStartAt || null,
    pinWeekUsed: current && current.pinWeekUsed || 0
  }
  await seatRef.set({ data })
  const result = { grantId: seatId, userId, schoolId, role: roleName, active: true, appointedAt: now }
  await appendLog(transaction, logData(actor, actorRole, 'appointHost', requestId,
    { userId, schoolId, grantId: seatId }, current && { role: current.role, active: current.active },
    { role: roleName, active: true }, schoolId, result))
  return result
}

async function changeHostGrant(event, actor, roleRecords, requestId, action) {
  const v2 = v2Context(roleRecords.filter(item => item && item.schemaVersion === 2), actor.userId, '')
  if (!v2.isHqAdmin) return fail('PERMISSION_DENIED', '仅总部可任免主持人', requestId)
  const userId = text(event.userId, 128)
  const schoolId = actionSchool(event)
  const reason = text(event.reason, 1000)
  if (!userId || !schoolId || schoolId !== event.schoolId || !reason) return fail('INVALID_ARGUMENT', '用户、学校和原因必填', requestId)
  const roleName = text(event.role, 32)
  if (action === 'appointHost' && !['big_host', 'small_host'].includes(roleName)) return fail('INVALID_ARGUMENT', '主持人角色无效', requestId)
  const allowedSchools = await readAllowedSchools()
  if (!allowedSchools.has(schoolId)) return fail('INVALID_SCHOOL', '学校不存在或状态不可用', requestId)
  const target = await getUser(userId)
  if (!target || target.userId !== userId) return fail('USER_NOT_FOUND', '用户不存在', requestId)
  if (action === 'appointHost' && target.registrationCompleted !== true) {
    return fail('REGISTRATION_REQUIRED', '目标用户尚未完成注册', requestId)
  }
  const seatId = hostSeatId(userId, schoolId)
  // Older non-seat v2 records cannot be silently overwritten. The deterministic seat
  // serializes every new appointment/revocation for the same user and school.
  const active = await activeHostGrants(userId, schoolId)
  if (active.some(item => item._id !== seatId)) return fail('GRANT_CONFLICT', '该校已有非标准主持人授权，需单独核查', requestId)
  if (action === 'appointHost' && roleName === 'big_host') {
    const existingBig = await activeBigHosts(schoolId)
    if (existingBig.some(item => item.userId !== userId) || existingBig.length > 1)
      return fail('BIG_HOST_OCCUPIED', '该校已有大主持人，请先处理现任身份', requestId)
  }
  const actorRole = { role: 'hq_admin' }
  let result
  try {
    await db.runTransaction(async transaction => {
    const seatRef = transaction.collection('admin_roles').doc(seatId)
    const currentResult = await seatRef.get().catch(error => {
      if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
      throw error
    })
    const current = currentResult && currentResult.data
    if (current && (current.schemaVersion !== 2 || current.subjectIdType !== 'userId' ||
        current.userId !== userId || current.schoolId !== schoolId ||
        !['big_host', 'small_host'].includes(current.role))) throw new Error('HOST_SEAT_CONFLICT')
    const bigSeatRef = transaction.collection('admin_roles').doc(bigHostSchoolSeatId(schoolId))
    let bigSeat = null
    if ((action === 'appointHost' && roleName === 'big_host') || (action === 'revokeHost' && current && current.role === 'big_host')) {
      const seatResult = await bigSeatRef.get().catch(error => {
        if (error && ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST'].includes(error.code)) return { data: null }
        throw error
      })
      bigSeat = seatResult && seatResult.data
      if (bigSeat && bigSeat.recordType !== 'big_host_school_seat') throw new Error('BIG_HOST_SEAT_CONFLICT')
    }
    if (action === 'appointHost') {
      if (roleName === 'big_host' && bigSeat && bigSeat.active === true && bigSeat.userId !== userId)
        throw new Error('BIG_HOST_OCCUPIED')
      const now = Date.now()
      result = await applyHostGrantInTx(transaction, {
        userId, schoolId, roleName, actor, actorRole, requestId, now
      })
      if (roleName === 'big_host' && result && !result.conflict)
        await bigSeatRef.set({ data: { recordType: 'big_host_school_seat', schoolId,
          userId, grantId: seatId, active: true, updatedAt: now } })
    } else {
      if (!current || current.active !== true || current.revokedAt != null) {
        result = { grantId: seatId, userId, schoolId, role: current && current.role,
          revokedAt: current && current.revokedAt, active: false, alreadyRevoked: true }
        return
      }
      const now = Date.now()
      await seatRef.update({ data: { active: false, revokedAt: now, revokedBy: actor.userId,
        revokeReason: reason, updatedAt: now, updatedBy: actor.userId } })
      if (current.role === 'big_host' && bigSeat && bigSeat.active === true && bigSeat.userId === userId)
        await bigSeatRef.set({ data: { recordType: 'big_host_school_seat', schoolId,
          userId, grantId: seatId, active: false, updatedAt: now } })
      result = { grantId: seatId, userId, schoolId, role: current.role, active: false, revokedAt: now }
      await appendLog(transaction, logData(actor, actorRole, action, requestId,
        { userId, schoolId, grantId: seatId }, { role: current.role, active: true },
        { role: current.role, active: false }, schoolId, result))
    }
    })
  } catch (error) {
    if (error && error.message === 'BIG_HOST_OCCUPIED')
      return fail('BIG_HOST_OCCUPIED', '该校已有大主持人，请先处理现任身份', requestId)
    throw error
  }
  if (result && result.conflict) return fail('ROLE_CHANGE_REQUIRED', '请先撤职，再任命另一角色', requestId)
  if (result && result.role && (result.appointedAt || result.revokedAt)) {
    try {
      await sendDirectHostGrantNotification(result, action)
      result.notificationDelivered = true
    } catch (error) {
      console.warn('主持人任免通知待重试:', error && error.message || error)
      result.notificationPending = true
    }
  }
  return ok(result, requestId)
}

async function handleHostMonthlyAction(event, actor, roleRecords, requestId, action) {
  const schoolId = actionSchool(event)
  if (!schoolId || schoolId !== event.schoolId) return fail('INVALID_ARGUMENT', '学校参数无效', requestId)
  const targetRole = action === 'getBigHostMonthlyProgress' || action === 'listBigHostMonthlyResults'
    ? 'big_host' : 'small_host'
  const recordType = targetRole === 'big_host' ? 'big_host_monthly_v1' : 'small_host_monthly_v2'
  const valid = (roleRecords || []).filter(item => validV2Grant(item, actor.userId, Date.now()))
  const context = v2Context(valid, actor.userId, schoolId)
  const schools = await readAllowedSchools()
  if (!schools.has(schoolId)) return fail('INVALID_SCHOOL', '学校不可用', requestId)
  if (action === 'getSmallHostMonthlyProgress' || action === 'getBigHostMonthlyProgress') {
    const grants = valid.filter(item => item.schoolId === schoolId && item.role === targetRole)
    if (grants.length !== 1 || !context.schools.some(item => item.schoolId === schoolId && item.role === targetRole))
      return fail('PERMISSION_DENIED', '无本校对应主持人身份', requestId)
    const grant = grants[0]
    const month = smallHostMonthly.monthKeyAt(Date.now())
    const metrics = await smallHostMonthly.countMonthlyContent(db, actor.userId, schoolId, month)
    const appointedAt = Number.isSafeInteger(grant.appointedAt) && grant.appointedAt > 0 ? grant.appointedAt : null
    const status = !appointedAt ? 'appointment_unknown'
      : smallHostMonthly.monthKeyAt(appointedAt) === month ? 'exempt'
        : metrics.capped ? 'verification_required'
          : metrics.posts >= 5 && metrics.comments >= 5 ? 'passed' : 'in_progress'
    const historyMonths = []
    let historyMonth = month
    for (let i = 0; i < 3; i++) {
      historyMonth = smallHostMonthly.previousMonth(historyMonth)
      historyMonths.push(historyMonth)
    }
    const history = appointedAt ? (await Promise.all(historyMonths.map(async key => {
      const id = `shm_${crypto.createHash('sha256').update(JSON.stringify([
        recordType, schoolId, actor.userId, key, appointedAt
      ])).digest('hex')}`
      const record = await db.collection('host_assessments').doc(id).get().catch(error => {
        if (error && ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST'].includes(error.code))
          return { data: null }
        throw error
      })
      const item = record && record.data
      return item && item.appointedAt === appointedAt ? {
        month: key, status: item.status, posts: item.metrics && item.metrics.posts || 0,
        comments: item.metrics && item.metrics.comments || 0,
        consecutiveFailures: item.consecutiveFailures || 0
      } : null
    }))).filter(Boolean) : []
    return ok({ month, schoolId, posts: metrics.posts, comments: metrics.comments,
      requiredPosts: 5, requiredComments: 5, remainingPosts: Math.max(0, 5 - metrics.posts),
      remainingComments: Math.max(0, 5 - metrics.comments), status,
      challengeOpen: targetRole === 'big_host' && grant.challengeOpen === true,
      consecutiveFailures: history[0] && history[0].month === historyMonths[0]
        ? history[0].consecutiveFailures : 0,
      history,
      nextMonth: status === 'exempt' ? smallHostMonthly.monthKeyAt(smallHostMonthly.monthRange(month).end) : null,
      metricsCapped: metrics.capped }, requestId)
  }
  const bigCanReadSmall = targetRole === 'small_host' && context.schools.some(item =>
    item.schoolId === schoolId && item.role === 'big_host')
  if (!context.isHqAdmin && !bigCanReadSmall)
    return fail('PERMISSION_DENIED', '无权查看该校考核结果', requestId)
  const month = event.month || smallHostMonthly.monthKeyAt(Date.now())
  try { smallHostMonthly.monthRange(month) } catch (_) { return fail('INVALID_MONTH', '月份参数无效', requestId) }
  const limit = Number.isInteger(event.limit) ? event.limit : 20
  const skip = Number.isInteger(event.skip) ? event.skip : 0
  if (limit < 1 || limit > 100 || skip < 0) return fail('INVALID_ARGUMENT', '分页参数无效', requestId)
  const currentMonth = smallHostMonthly.monthKeyAt(Date.now())
  if (month > currentMonth) return fail('INVALID_MONTH', '不能查询未来月份', requestId)
  if (month < currentMonth) {
    const result = await db.collection('host_assessments').where({
      recordType, schoolId, month
    }).orderBy('_id', 'asc').skip(skip).limit(limit + 1).get()
    const rows = result.data || []
    return ok({ month, schoolId, list: rows.slice(0, limit).map(item => ({
      userId: item.userId, schoolId: item.schoolId, role: targetRole,
      posts: item.metrics && item.metrics.posts || 0,
      comments: item.metrics && item.metrics.comments || 0,
      status: item.status, consecutiveFailures: item.consecutiveFailures || 0,
      settledAt: item.settledAt
    })), hasMore: rows.length > limit, nextSkip: skip + Math.min(limit, rows.length) }, requestId)
  }
  const grants = []
  for (let offset = 0; ; offset += ROLE_PAGE_SIZE) {
    const page = await db.collection('admin_roles').where({ schemaVersion: 2,
      subjectIdType: 'userId', role: targetRole, schoolId, active: true
    }).orderBy('_id', 'asc').skip(offset).limit(ROLE_PAGE_SIZE).get()
    const rows = page.data || []
    grants.push(...rows.filter(item => validV2Grant(item, item.userId, Date.now())))
    if (rows.length < ROLE_PAGE_SIZE) break
  }
  const counts = new Map()
  grants.forEach(item => counts.set(item.userId, (counts.get(item.userId) || 0) + 1))
  const rows = grants.filter(item => counts.get(item.userId) === 1).slice(skip, skip + limit)
  const list = []
  for (const grant of rows) {
    const count = await smallHostMonthly.countMonthlyContent(db, grant.userId, schoolId, month)
    const appointedAt = Number.isSafeInteger(grant.appointedAt) && grant.appointedAt > 0 ? grant.appointedAt : null
    const priorId = `shm_${crypto.createHash('sha256').update(JSON.stringify([
      recordType, schoolId, grant.userId, smallHostMonthly.previousMonth(month), appointedAt || null
    ])).digest('hex')}`
    const priorResult = await db.collection('host_assessments').doc(priorId).get().catch(error => {
      if (error && ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST'].includes(error.code)) return { data: null }
      throw error
    })
    const prior = priorResult && priorResult.data
    list.push({ userId: grant.userId, schoolId, role: targetRole, posts: count.posts,
      comments: count.comments, status: !appointedAt ? 'appointment_unknown'
        : smallHostMonthly.monthKeyAt(appointedAt) === month ? 'exempt'
          : count.capped ? 'verification_required'
            : count.posts >= 5 && count.comments >= 5 ? 'passed' : 'in_progress',
      challengeOpen: targetRole === 'big_host' && grant.challengeOpen === true,
      metricsCapped: count.capped, consecutiveFailures: prior && prior.appointedAt === appointedAt
        ? prior.consecutiveFailures || 0 : 0 })
  }
  const validTotal = grants.filter(item => counts.get(item.userId) === 1).length
  return ok({ month, schoolId, list, hasMore: validTotal > skip + limit,
    nextSkip: skip + rows.length }, requestId)
}

async function sendHostApplicationNotification(db, _, params) {
  return getHostApplicationManager().sendHostApplicationNotification(db, _, params)
}

async function sendDirectHostGrantNotification(grant, action) {
  const user = await getUser(grant.userId)
  if (!user || !user._id) throw new Error('NOTICE_TARGET_MISSING')
  const changedAt = action === 'appointHost' ? grant.appointedAt : grant.revokedAt
  const eventId = `host_direct:${grant.grantId}:${action}:${changedAt}`
  let isNew = false
  await db.runTransaction(async transaction => {
    const ref = transaction.collection('users').doc(user._id)
    const current = (await ref.get()).data
    if (!current || current.userId !== grant.userId) throw new Error('NOTICE_TARGET_CHANGED')
    const messages = Array.isArray(current.message) ? current.message.slice() : []
    if (messages.some(item => item && item.id === eventId)) return
    const appointed = action === 'appointHost'
    const roleName = grant.role === 'big_host' ? '大主持人' : '小主持人'
    messages.push({ id: eventId, type: 'host_grant', schoolId: grant.schoolId,
      role: grant.role, decision: appointed ? 'approved' : 'revoked', time: changedAt,
      name: appointed ? '主持人任命通知' : '主持人身份撤销通知',
      plnr: appointed ? `你已被总部任命为本校${roleName}。` : `你在本校的${roleName}身份已由总部撤销。` })
    await ref.update({ data: { message: messages.slice(-99) } })
    isNew = true
  })
  if (!isNew) return
  try {
    await db.collection('user_notification_signals').doc(grant.userId).update({
      data: { version: _.inc(1), updatedAt: Date.now() }
    })
  } catch (_) { /* existing message center still reads users.message */ }
}

async function submitHostApplication(event, actor, requestId) {
  return getHostApplicationManager().submitHostApplication(event, actor, requestId)
}

async function getMyHostApplication(event, actor, requestId) {
  return getHostApplicationManager().getMyHostApplication(event, actor, requestId)
}

async function listHostApplicationsAdmin(event, actor, roleRecords, requestId) {
  return getHostApplicationManager().listHostApplicationsAdmin(event, actor, roleRecords, requestId)
}

async function resolveHostApplication(event, actor, roleRecords, requestId) {
  return getHostApplicationManager().resolveHostApplication(event, actor, roleRecords, requestId)
}

async function listPublicHosts(event, requestId) {
  const schoolId = actionSchool(event)
  if (!schoolId) return fail('INVALID_ARGUMENT', '缺少学校参数', requestId)
  const base = { schemaVersion: 2, subjectIdType: 'userId', schoolId, active: true }
  const [bigRes, smallRes] = await Promise.all([
    db.collection('admin_roles').where({ ...base, role: 'big_host' }).limit(3).get(),
    db.collection('admin_roles').where({ ...base, role: 'small_host' }).limit(50).get()
  ])
  const grants = [...(bigRes.data || []), ...(smallRes.data || [])]
    .filter(item => validV2Grant(item, item.userId, Date.now()))
  if (!grants.length) {
    return ok({ hosts: [], schoolId }, requestId)
  }

  const hosts = await Promise.all(grants.map(async grant => {
    const uRes = await db.collection('users').where({ userId: grant.userId }).limit(1).get().catch(() => ({ data: [] }))
    const u = uRes.data && uRes.data[0]
    return {
      userId: grant.userId,
      role: grant.role,
      roleName: grant.role === 'big_host' ? '大主持人' : '小主持人',
      username: u && u.userinfo && u.userinfo.username || '校园主持人',
      userphoto: u && u.userinfo && u.userinfo.userphoto || '',
      schoolId
    }
  }))
  return ok({ hosts, schoolId }, requestId)
}

// HQ first screen reads a small page of school summaries. Counts use
// school-scoped queries; no historical post/user documents are sent to UI.

module.exports = { schoolForPin, missingPinDocument, canCancelHostPin, hostPinAction, hostContentAction, hostGrantSummary, listHostGrants, hostSeatId, bigHostSchoolSeatId, activeBigHosts, activeHostGrants, applyHostGrantInTx, changeHostGrant, handleHostMonthlyAction, sendHostApplicationNotification, sendDirectHostGrantNotification, submitHostApplication, getMyHostApplication, listHostApplicationsAdmin, resolveHostApplication, listPublicHosts }
