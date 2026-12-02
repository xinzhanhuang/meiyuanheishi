function createCampusAuthGovernance(deps) {
  const {
    db, _, text, fail, ok, actionSchool, readAllowedSchools,
    v2Context, appendLog, logData
  } = deps

  async function sendAuthNotification(db, _, { userId, schoolId, decision, rejectReason, authId, now }) {
    if (!userId) return
    const userRes = await db.collection('users').where({ userId }).limit(1).get().catch(() => ({ data: [] }))
    const user = userRes.data && userRes.data[0]
    if (!user || !user._id) return
    const messages = Array.isArray(user.message) ? user.message.slice() : []
    const eventId = `campus_auth:${authId}:${decision}`
    const existingIdx = messages.findIndex(m => m && m.id === eventId)
    const isApproved = decision === 'approve'
    const notification = {
      id: eventId,
      type: 'campus_auth',
      schoolId: schoolId || '',
      time: now || Date.now(),
      name: isApproved ? '校园学籍认证已通过' : '校园学籍认证未通过',
      plnr: isApproved
        ? '恭喜！您的校园学籍认证已审核通过，已点亮官方认证标识并绑定所属院校。'
        : (rejectReason ? `很遗憾，您的校园学籍认证未通过审核。原因：${rejectReason}。请重新上传正确材料。` : '很遗憾，您的校园学籍认证未通过审核，请重新上传材料。'),
      decision,
      authId
    }
    if (existingIdx !== -1) {
      messages[existingIdx] = notification
    } else {
      messages.push(notification)
    }
    await db.collection('users').doc(user._id).update({ data: { message: messages.slice(-99) } })
    try {
      await db.collection('user_notification_signals').doc(userId).update({
        data: { version: _.inc(1), updatedAt: Date.now() }
      })
    } catch (_) {}
  }

  async function listCampusAuthTodos(event, actor, roleRecords, requestId) {
    const requestedSchoolId = actionSchool(event)
    const v2 = v2Context(roleRecords || [], actor.userId, requestedSchoolId)
    
    // RBAC 权限红线：所有校园学籍认证由总部官方统一审核，保护学生个人隐私，大小主持人均严格隔离
    const isHq = v2.isHqAdmin === true
    if (!isHq) {
      return fail('PERMISSION_DENIED', '校园学籍认证由总部官方统一审核，您暂无审核权限', requestId)
    }

    const query = { status: 'pending' }
    if (requestedSchoolId && requestedSchoolId !== '*' && requestedSchoolId !== 'all') {
      query.schoolId = requestedSchoolId
    }

    const limit = Math.min(Number(event.limit) || 20, 50)
    const skip = Math.max(Number(event.skip) || 0, 0)

    const listRes = await db.collection('campus_auth')
      .where(query)
      .orderBy('createdAt', 'asc')
      .skip(skip)
      .limit(limit)
      .get()
      .catch(() => ({ data: [] }))

    const countRes = await db.collection('campus_auth')
      .where(query)
      .count()
      .catch(() => ({ total: 0 }))

    const rawList = listRes.data || []
    const userIds = Array.from(new Set(rawList.map(item => item && item.userId).filter(Boolean)))
    const userMap = {}
    if (userIds.length > 0) {
      const usersRes = await db.collection('users')
        .where({ userId: _.in(userIds) })
        .field({ userId: true, username: true, phone: true, userinfo: true })
        .limit(50)
        .get()
        .catch(() => ({ data: [] }))
      ;(usersRes.data || []).forEach(u => {
        if (u && u.userId) userMap[u.userId] = u
      })
    }

    const todos = rawList.map(item => {
      const u = userMap[item.userId] || {}
      const info = u.userinfo || {}
      return {
        _id: item._id,
        authId: item._id,
        userId: item.userId,
        applicantName: info.username || u.username || item.realName || '',
        applicantAvatar: info.userphoto || '',
        applicantPhone: u.phone || '',
        realName: item.realName,
        studentId: item.studentId,
        schoolId: item.schoolId,
        schoolName: item.schoolName,
        department: item.department,
        educationLevel: item.educationLevel,
        idCardPhoto: item.idCardPhoto,
        status: item.status,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt
      }
    })

    return ok({
      todos,
      total: countRes.total || 0,
      hasMore: skip + todos.length < (countRes.total || 0),
      isHq,
      targetSchoolId: query.schoolId || ''
    }, requestId)
  }

  async function reviewCampusAuth(event, actor, roleRecords, requestId) {
    const authId = text(event.authId || event.id, 64)
    const decision = text(event.decision, 16) // 'approve' | 'reject'
    const rejectReason = text(event.rejectReason || event.reason, 300)

    if (!authId) return fail('INVALID_ARGUMENT', '认证记录 ID 不能为空', requestId)
    if (!['approve', 'reject'].includes(decision)) {
      return fail('INVALID_ARGUMENT', '审核决策无效（需为 approve 或 reject）', requestId)
    }
    if (decision === 'reject' && !rejectReason) {
      return fail('INVALID_ARGUMENT', '请填写驳回原因', requestId)
    }

    const authRes = await db.collection('campus_auth').doc(authId).get().catch(() => null)
    const authDoc = authRes && authRes.data
    if (!authDoc) return fail('NOT_FOUND', '未找到对应的认证申请记录', requestId)
    if (authDoc.status !== 'pending') {
      return fail('STATE_CONFLICT', `该申请已被处理（当前状态：${authDoc.status}）`, requestId)
    }

    const targetSchoolId = authDoc.schoolId
    const v2 = v2Context(roleRecords || [], actor.userId, targetSchoolId)
    const isHq = v2.isHqAdmin === true

    if (!isHq) {
      return fail('PERMISSION_DENIED', '校园学籍认证由总部官方统一审核，您暂无审核权限', requestId)
    }

    const reviewerRole = 'hq_admin'
    const now = Date.now()

    if (decision === 'approve') {
      await db.collection('campus_auth').doc(authId).update({
        data: {
          status: 'approved',
          reviewedBy: actor.userId,
          reviewerRole,
          reviewedAt: now,
          updatedAt: now
        }
      })

      // 更新用户资料
      const userRes = await db.collection('users').where({ userId: authDoc.userId }).limit(1).get().catch(() => ({ data: [] }))
      const targetUser = userRes.data && userRes.data[0]
      if (targetUser && targetUser._id) {
        const updateUserData = {
          isCampusVerified: true,
          campusAuthStatus: 'verified',
          campusAuthRejectReason: '',
          homeSchoolId: targetSchoolId,
          schoolId: targetSchoolId,
          'userinfo.homeSchoolId': targetSchoolId,
          'userinfo.schoolId': targetSchoolId,
          updatedAt: now
        }
        if (authDoc.schoolName) {
          updateUserData['userinfo.schoolName'] = authDoc.schoolName
          updateUserData.schoolName = authDoc.schoolName
        }
        if (authDoc.department || authDoc.educationLevel) {
          const zhuanye = [authDoc.department || '', authDoc.educationLevel || ''].filter(Boolean)
          if (zhuanye.length > 0) {
            updateUserData['userinfo.zhuanye'] = zhuanye
            updateUserData.zhuanye = zhuanye
          }
        }
        await db.collection('users').doc(targetUser._id).update({ data: updateUserData })
      }

      await sendAuthNotification(db, _, {
        userId: authDoc.userId,
        schoolId: targetSchoolId,
        decision: 'approve',
        authId,
        now
      })

      await appendLog(db, {
        action: 'reviewCampusAuth:approve',
        actorId: actor.userId,
        actorRole: reviewerRole,
        targetUserId: authDoc.userId,
        schoolId: targetSchoolId,
        requestId,
        metadata: {
          authId,
          schoolId: targetSchoolId,
          department: authDoc.department,
          educationLevel: authDoc.educationLevel,
          studentId: authDoc.studentId
        },
        createdAt: now
      })

      return ok({
        authId,
        decision: 'approve',
        status: 'approved',
        userId: authDoc.userId,
        schoolId: targetSchoolId
      }, requestId)
    }

    // decision === 'reject'
    await db.collection('campus_auth').doc(authId).update({
      data: {
        status: 'rejected',
        rejectReason,
        reviewedBy: actor.userId,
        reviewerRole,
        reviewedAt: now,
        updatedAt: now
      }
    })

    const userRes = await db.collection('users').where({ userId: authDoc.userId }).limit(1).get().catch(() => ({ data: [] }))
    const targetUser = userRes.data && userRes.data[0]
    if (targetUser && targetUser._id) {
      await db.collection('users').doc(targetUser._id).update({
        data: {
          campusAuthStatus: 'rejected',
          campusAuthRejectReason: rejectReason,
          updatedAt: now
        }
      })
    }

    await sendAuthNotification(db, _, {
      userId: authDoc.userId,
      schoolId: targetSchoolId,
      decision: 'reject',
      rejectReason,
      authId,
      now
    })

    await appendLog(db, {
      action: 'reviewCampusAuth:reject',
      actorId: actor.userId,
      actorRole: reviewerRole,
      targetUserId: authDoc.userId,
      schoolId: targetSchoolId,
      requestId,
      metadata: {
        authId,
        schoolId: targetSchoolId,
        rejectReason
      },
      createdAt: now
    })

    return ok({
      authId,
      decision: 'reject',
      status: 'rejected',
      rejectReason,
      userId: authDoc.userId,
      schoolId: targetSchoolId
    }, requestId)
  }

  return {
    listCampusAuthTodos,
    reviewCampusAuth
  }
}

module.exports = {
  createCampusAuthGovernance
}
