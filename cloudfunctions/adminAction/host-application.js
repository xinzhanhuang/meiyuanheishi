const crypto = require('crypto')

function createHostApplicationManager(deps) {
  const {
    db, _, text, fail, ok, actionSchool, readAllowedSchools,
    activeHostGrants, activeGlobalRestriction, v2Context,
    applyHostGrantInTx, appendLog, logData
  } = deps

  async function sendHostApplicationNotification(db, _, { userId, schoolId, role, decision, reviewReason, applicationId, now }) {
    if (!userId) return
    const userRes = await db.collection('users').where({ userId }).limit(1).get().catch(() => ({ data: [] }))
    const user = userRes.data && userRes.data[0]
    if (!user || !user._id) return
    const messages = Array.isArray(user.message) ? user.message.slice() : []
    const eventId = `host_app:${applicationId}:${decision}`
    const existingIdx = messages.findIndex(m => m && m.id === eventId)
    const isApproved = decision === 'approved'
    const isTalent = decision === 'talent'
    const roleNameZh = role === 'big_host' ? '校园大主持' : '校园小主持'
    const notification = {
      id: eventId,
      type: 'host_grant',
      schoolId: schoolId || '',
      time: now || Date.now(),
      name: isApproved ? '主持人申请已通过' : (isTalent ? '主持人申请已通过备选' : '主持人申请未通过'),
      plnr: isApproved
        ? (reviewReason || `恭喜您已成功成为本校${roleNameZh}！`)
        : (isTalent
          ? `您已通过本校主持人备选，可联系总部管理员了解后续安排。${reviewReason ? `备注：${reviewReason}` : ''}`
          : (reviewReason || '很遗憾，您的申请暂未通过审核。')),
      role,
      decision,
      applicationId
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
    } catch (sigErr) {
      // 容错降级
    }
  }

  async function submitHostApplication(event, actor, requestId) {
    if (actor.registrationCompleted !== true) {
      return fail('REGISTRATION_REQUIRED', '请先完成用户注册', requestId)
    }
    if (await activeGlobalRestriction(actor.userId)) {
      return fail('ACCOUNT_RESTRICTED', '账号受限，无法申请主持人', requestId)
    }
    const homeSchoolId = actor.homeSchoolId && typeof actor.homeSchoolId === 'string' ? actor.homeSchoolId.trim() : ''
    if (!homeSchoolId) {
      return fail('HOME_SCHOOL_REQUIRED', '请先绑定常驻主学校后再申请', requestId)
    }
    const schoolId = actionSchool(event)
    if (!schoolId || schoolId !== homeSchoolId) {
      return fail('SCHOOL_MISMATCH', '仅允许申请您绑定的常驻主学校', requestId)
    }
    const allowedSchools = await readAllowedSchools()
    if (!allowedSchools.has(schoolId)) {
      return fail('INVALID_SCHOOL', '目标学校不存在或暂不支持申请', requestId)
    }
    const appliedRole = event.appliedRole ? text(event.appliedRole, 32) : 'small_host'
    if (appliedRole !== 'small_host') {
      return fail('ROLE_NOT_ALLOWED', '当前仅支持在线申请小主持', requestId)
    }
    const reason = text(event.reason, 500)
    const contact = text(event.contact, 100)
    const commitment = text(event.commitment || event.reason, 500)
    if (!reason) return fail('INVALID_ARGUMENT', '请填写申请理由与说明', requestId)
    if (!contact) return fail('INVALID_ARGUMENT', '请填写联系方式', requestId)
    if (!commitment) return fail('INVALID_ARGUMENT', '请填写申请理由与说明', requestId)

    const active = await activeHostGrants(actor.userId, schoolId)
    if (active && active.length > 0) {
      return fail('ALREADY_HOST', '您已经是该校主持人，无需重复申请', requestId)
    }

    const lockId = `lock_${actor.userId}_${schoolId}`
    const now = Date.now()
    const appId = `app_${now}_${crypto.randomBytes(4).toString('hex')}`
    const applicationData = {
      id: appId,
      userId: actor.userId,
      applicantOpenid: actor.openid || '',
      applicantName: text(actor.username, 40) || '同学',
      applicantAvatar: text(actor.userphoto, 512) || '',
      schoolId,
      appliedRole: 'small_host',
      reason,
      contact,
      commitment,
      status: 'pending',
      createdAt: now,
      updatedAt: now
    }

    try {
      await db.runTransaction(async transaction => {
        const lockDoc = await transaction.collection('host_applications').doc(lockId).get().catch(err => {
          if (err && (
            err.code === 'DOCUMENT_NOT_FOUND' ||
            err.code === 'DATABASE_DOCUMENT_NOT_EXIST' ||
            (typeof err.message === 'string' && (err.message.includes('not found') || err.message.includes('not exist') || err.message.includes('NOT_EXIST')))
          )) return { data: null }
          throw err
        })
        if (lockDoc && lockDoc.data && ['pending', 'talent'].includes(lockDoc.data.status)) {
          const err = new Error(lockDoc.data.status === 'talent' ? 'ALREADY_IN_TALENT' : 'DUPLICATE_APPLICATION')
          err.code = lockDoc.data.status === 'talent' ? 'ALREADY_IN_TALENT' : 'DUPLICATE_APPLICATION'
          throw err
        }
        await transaction.collection('host_applications').doc(appId).set({ data: applicationData })
        await transaction.collection('host_applications').doc(lockId).set({
          data: {
            id: lockId,
            userId: actor.userId,
            schoolId,
            currentAppId: appId,
            status: 'pending',
            updatedAt: now
          }
        })
      })
    } catch (err) {
      if (err && (err.code === 'DUPLICATE_APPLICATION' || err.message === 'DUPLICATE_APPLICATION')) {
        return fail('DUPLICATE_APPLICATION', '您在该校已有待审核申请，请耐心等待', requestId)
      }
      if (err && (err.code === 'ALREADY_IN_TALENT' || err.message === 'ALREADY_IN_TALENT')) {
        return fail('ALREADY_IN_TALENT', '您已在本校主持人人才库，无需重复申请', requestId)
      }
      throw err
    }

    return ok({ applicationId: appId, status: 'pending' }, requestId)
  }

  async function getMyHostApplication(event, actor, requestId) {
    const schoolId = actionSchool(event) || actor.homeSchoolId
    if (!schoolId) return fail('INVALID_ARGUMENT', '缺少学校参数', requestId)
    const res = await db.collection('host_applications')
      .where({ userId: actor.userId, schoolId })
      .orderBy('createdAt', 'desc')
      .limit(10)
      .get()
      .catch(() => ({ data: [] }))
    const list = Array.isArray(res.data) ? res.data : []
    const valid = list.filter(item => item && item._id && !item._id.startsWith('lock_'))
    return ok({ application: valid[0] || null }, requestId)
  }

  async function listHostApplicationsAdmin(event, actor, roleRecords, requestId) {
    const v2Records = (roleRecords || []).filter(item => item && item.schemaVersion === 2)
    const v2 = v2Context(v2Records, actor.userId, '')
    const isHq = v2.isHqAdmin
    if (!isHq) return fail('PERMISSION_DENIED', '仅总部可查看主持人申请', requestId)
    const requestedSchoolId = actionSchool(event)

    const limit = Number.isInteger(event.limit) ? Math.min(Math.max(event.limit, 1), 100) : 20
    const skip = Number.isInteger(event.skip) ? Math.max(event.skip, 0) : 0
    const status = event.status ? text(event.status, 16) : ''

    const where = {}
    if (requestedSchoolId) where.schoolId = requestedSchoolId
    if (status) where.status = status

    const res = await db.collection('host_applications')
      .where(where)
      .orderBy('createdAt', 'desc')
      .skip(skip)
      .limit(limit + 10)
      .get()
      .catch(() => ({ data: [] }))

    const items = (res.data || []).filter(item => item && item._id && !item._id.startsWith('lock_')).slice(0, limit)
    return ok({ applications: items, total: items.length }, requestId)
  }

  async function resolveHostApplication(event, actor, roleRecords, requestId) {
    const isHq = v2Context(roleRecords || [], actor.userId, '').isHqAdmin
    if (!isHq) return fail('PERMISSION_DENIED', '仅总部可审批主持人申请', requestId)
    const applicationId = text(event.applicationId, 64)
    const decision = text(event.decision, 16)
    const reviewReason = text(event.reviewReason, 500)
    if (!applicationId || !['approved', 'rejected', 'talent'].includes(decision)) {
      return fail('INVALID_ARGUMENT', '审批参数无效', requestId)
    }
    if (decision === 'rejected' && !reviewReason) {
      return fail('INVALID_ARGUMENT', '驳回申请必须填写理由', requestId)
    }

    const appDoc = await db.collection('host_applications').doc(applicationId).get().catch(() => ({ data: null }))
    if (!appDoc || !appDoc.data || (appDoc.data._id && appDoc.data._id.startsWith('lock_'))) {
      return fail('APPLICATION_NOT_FOUND', '申请记录不存在', requestId)
    }
    const appData = appDoc.data

    const allowedFromStatuses = decision === 'talent' ? ['pending'] : ['pending', 'talent']
    if (!allowedFromStatuses.includes(appData.status)) {
      if (appData.status === decision) {
        return ok({ applicationId, status: decision, idempotent: true }, requestId)
      }
      return fail('INVALID_STATE', '申请已被处理，状态已改变', requestId)
    }

    const targetSchoolId = appData.schoolId
    const appliedRole = appData.appliedRole || 'small_host'

    if (appliedRole !== 'small_host')
      return fail('ROLE_NOT_ALLOWED', '该申请不能授予大主持人身份', requestId)
    const actorRoleName = 'hq_admin'
    const actorRole = { role: actorRoleName }
    const lockId = `lock_${appData.userId}_${targetSchoolId}`
    const now = Date.now()
    let appointResult = null

    try {
      await db.runTransaction(async transaction => {
        const currentApp = await transaction.collection('host_applications').doc(applicationId).get()
        const currentStatus = currentApp && currentApp.data && currentApp.data.status
        if (!currentApp || !currentApp.data || !allowedFromStatuses.includes(currentStatus)) {
          if (currentStatus === decision) {
            appointResult = { idempotent: true }
            return
          }
          throw new Error('APPLICATION_STATE_CHANGED')
        }

        await transaction.collection('host_applications').doc(applicationId).update({
          data: {
            status: decision,
            reviewerUserId: actor.userId,
            reviewerRole: actorRoleName,
            reviewedAt: now,
            reviewReason: reviewReason || (decision === 'approved' ? '审核通过' : (decision === 'talent' ? '加入人才库' : '审核未通过')),
            updatedAt: now
          }
        })

        await transaction.collection('host_applications').doc(lockId).update({
          data: {
            status: decision,
            updatedAt: now
          }
        }).catch(() => {})

        if (decision === 'approved') {
          appointResult = await applyHostGrantInTx(transaction, {
            userId: appData.userId,
            schoolId: targetSchoolId,
            roleName: appliedRole,
            actor,
            actorRole,
            requestId,
            now
          })
          if (appointResult && appointResult.conflict) {
            const err = new Error('ROLE_CHANGE_REQUIRED')
            err.code = 'ROLE_CHANGE_REQUIRED'
            throw err
          }
        }

        await appendLog(transaction, logData(actor, actorRole, 'resolveHostApplication', requestId,
          { applicationId, userId: appData.userId, schoolId: targetSchoolId, decision },
          { status: 'pending' },
          { status: decision },
          targetSchoolId,
          { decision, reviewReason: reviewReason || '' }
        ))
      })
    } catch (err) {
      if (err && (err.message === 'APPLICATION_STATE_CHANGED' || err.code === 'APPLICATION_STATE_CHANGED')) {
        return fail('INVALID_STATE', '申请状态已被更改，请刷新后重试', requestId)
      }
      if (err && (err.message === 'ROLE_CHANGE_REQUIRED' || err.code === 'ROLE_CHANGE_REQUIRED')) {
        return fail('ROLE_CHANGE_REQUIRED', '该用户已有其他主持人角色，需先撤职', requestId)
      }
      throw err
    }

    if (appointResult && appointResult.idempotent) {
      return ok({ applicationId, status: decision, idempotent: true }, requestId)
    }

    try {
      await sendHostApplicationNotification(db, _, {
        userId: appData.userId,
        schoolId: targetSchoolId,
        role: appliedRole,
        decision,
        reviewReason: reviewReason || '',
        applicationId,
        now
      })
    } catch (notifyErr) {
      console.warn('主持人申请审批通知发送降级:', notifyErr && notifyErr.message || notifyErr)
    }

    return ok({ applicationId, status: decision, appointResult }, requestId)
  }

  return {
    sendHostApplicationNotification,
    submitHostApplication,
    getMyHostApplication,
    listHostApplicationsAdmin,
    resolveHostApplication
  }
}

module.exports = { createHostApplicationManager }
