// miniprogram/pages/my/appeal/appeal.js
const app = getApp()
const adminService = require('../../../services/admin-service')
const themeService = require('../../../utils/theme')
let communityRules = {}
try {
  communityRules = require('../../../utils/community-rules-map') || {}
} catch (_) {}
const getClausesByReason = typeof communityRules.getClausesByReason === 'function'
  ? communityRules.getClausesByReason
  : () => [
      { num: '1', ruleId: '1', text: '存在发布违反法律法规、校园准则或恶意扰乱秩序的行为' },
      { num: '2', ruleId: '2', text: '存在使用侮辱性、侵犯他人隐私或蓄意引发对立的言辞' },
      { num: '3', ruleId: '3', text: '存在高风险商业广告、违规第三方引流或未经授权的营销行为' }
    ]

function cleanViolationReason(rawReason) {
  const cleaned = String(rawReason || '')
    .trim()
    .replace(/^(?:【(?:严重违规关联冻结|内容违规关联处罚|违规关联冻结|违规关联禁言|校园管控|系统处罚)】\s*)+/g, '')
    .trim()
  return cleaned
}

function formatDateTime(val) {
  if (!val) return ''
  let d = null
  if (typeof val === 'number') {
    d = new Date(val > 1e11 ? val : val * 1000)
  } else if (typeof val === 'string') {
    const num = Number(val)
    if (!isNaN(num) && num > 0) {
      d = new Date(num > 1e11 ? num : num * 1000)
    } else {
      const parsed = Date.parse(val.replace(/-/g, '/'))
      if (!isNaN(parsed)) d = new Date(parsed)
      else d = new Date(val)
    }
  } else if (val instanceof Date) {
    d = val
  }
  if (!d || isNaN(d.getTime())) return String(val)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function buildPlatformAdvice(resData, noticeSnapshot) {
  const isRestored = Boolean(
    (noticeSnapshot && noticeSnapshot.mode === 'unban') ||
    (noticeSnapshot && noticeSnapshot.isCurrentRestored) ||
    !resData ||
    !resData.active
  )

  if (isRestored) {
    return [
      {
        num: '1',
        text: '权限状态：当前账号发帖、派单、评论及互动功能均可正常使用。'
      },
      {
        num: '2',
        text: '社区倡议：集美Hi市倡导真实、友善、可信的校园互助文化，请继续遵守校园社区规范。'
      }
    ]
  }

  const type = resData.type || ''
  if (type === 'comment') {
    return [
      { num: '1', text: '受限范围：当前校区内暂禁止发表评论与回复。' },
      { num: '2', text: '保留权利：您仍可正常浏览广场、点赞、收藏、发布帖子/派单及发起申诉。' },
      { num: '3', text: '申诉建议：如存在误判或已自查整改，请在下方如实填写申诉理由，复核通过后将立即恢复权限。' }
    ]
  }
  if (type === 'post') {
    return [
      { num: '1', text: '受限范围：当前校区内暂禁止发布新帖子与新派单。' },
      { num: '2', text: '保留权利：您仍可正常浏览内容、发表评论、点赞、收藏、接单及发起申诉。' },
      { num: '3', text: '申诉建议：如存在误判或已自查整改，请在下方如实填写申诉理由，复核通过后将立即恢复权限。' }
    ]
  }
  if (type === 'both') {
    return [
      { num: '1', text: '受限范围：当前校区内暂禁止发布帖子/派单及发表评论回复。' },
      { num: '2', text: '保留权利：您仍可正常浏览内容、点赞、收藏、投票、接单及发起申诉。' },
      { num: '3', text: '申诉建议：如存在误判或已自查整改，请在下方如实填写申诉理由，复核通过后将恢复正常使用。' }
    ]
  }
  if (type === 'emergency_freeze') {
    return [
      { num: '1', text: '受限范围：账号当前处于全平台紧急冻结期，已暂停发帖、评论、接单、点赞、收藏、投票与举报功能。' },
      { num: '2', text: '保留权利：冻结期间仍可正常查看本页违规明细、规则百科并提交人工申诉。' },
      { num: '3', text: '申诉建议：紧急冻结默认持续 24 小时，如有异议请在下方提交详细说明以便管理员核查。' }
    ]
  }
  if (type === 'global_ban') {
    return [
      { num: '1', text: '受限范围：账号当前处于全平台封禁状态，已全面限制发帖、评论、接单、点赞、收藏、投票与举报功能。' },
      { num: '2', text: '保留权利：您仍可进入本页面查看处置详情与历史记录，并提交账号申诉。' },
      { num: '3', text: '申诉建议：如认为判定有误或存在账号异常，请在下方如实陈述后提交总部人工复核。' }
    ]
  }

  return [
    { num: '1', text: '受限范围：当前账号存在生效中的社区管控限制，具体限制请以上方处置详情为准。' },
    { num: '2', text: '保留权利：受限期间您仍可正常查看处置明细、规则百科并提交人工申诉。' },
    { num: '3', text: '申诉建议：如因一时疏忽或误判受限，请在下方如实说明情况发起申诉，核实后将尽快恢复。' }
  ]
}

Page({
  data: {
    loading: true,
    submitting: false,

    // 用户主体信息
    user: {
      userId: '',
      nickname: '',
      avatar: '',
      schoolName: ''
    },

    // 当前账号限制状态
    restriction: {
      hasRecord: false,
      active: false,
      _id: '',
      type: '',
      typeText: '正常',
      scopeSchoolId: '*',
      scopeText: '全平台',
      reason: '',
      startsAt: null,
      expiresAt: null,
      formattedStartsAt: '',
      formattedExpiresAt: ''
    },

    // 关联的申诉记录
    appeal: {
      status: null, // null | 'pending' | 'approved' | 'rejected'
      userReason: '',
      processReason: '',
      createdAt: null,
      formattedCreatedAt: ''
    },

    // 申诉表单输入
    appealForm: {
      reason: ''
    },

    // 匹配的社区规范细分条款
    ruleClauses: [],

    // 用户违规被管控的内容 (用于快捷分流到 audit-detail)
    moderatedPosts: [],

    // 从通知点击跳转进入时的精准快照上下文
    noticeSnapshot: null,

    // 平台建议（动态融合受限范围、保留权利与申诉提示）
    platformAdviceList: buildPlatformAdvice(null, null)
  },

  async onLoad(options) {
    this._options = options || {}
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    this.initUserInfo()

    // 读取跳转携带的通知快照上下文（优先 URL query，保底 app 缓存）
    let snapshot = null
    const mode = options && options.noticeMode
    if (mode) {
      snapshot = {
        mode,
        reason: cleanViolationReason(options.noticeReason ? decodeURIComponent(options.noticeReason) : ''),
        scopeText: options.noticeScope ? decodeURIComponent(options.noticeScope) : '',
        durationText: options.noticeDuration ? decodeURIComponent(options.noticeDuration) : '',
        time: options.noticeTime ? Number(options.noticeTime) : null,
        formattedTime: options.noticeTime ? formatDateTime(Number(options.noticeTime)) : ''
      }
    } else {
      const appInstance = getApp()
      const ctx = appInstance && appInstance._currentAppealNoticeContext
      if (ctx && ctx.mode) {
        snapshot = {
          mode: ctx.mode,
          reason: cleanViolationReason(ctx.reason || ''),
          scopeText: ctx.scopeText || '',
          durationText: ctx.durationText || '',
          time: ctx.time ? Number(ctx.time) : null,
          formattedTime: ctx.time ? formatDateTime(Number(ctx.time)) : ''
        }
      }
    }
    if (snapshot) {
      this.setData({ noticeSnapshot: snapshot })
      try {
        if (typeof wx.setNavigationBarTitle === 'function') {
          const navTitle = snapshot.mode === 'unban' ? '账号解封通知详情' :
                           snapshot.mode === 'ban' ? '违规处罚记录详情' :
                           snapshot.mode === 'appeal_rejected' ? '申诉未通过通知' : '账号处罚与申诉'
          wx.setNavigationBarTitle({ title: navTitle })
        }
      } catch (_) {}
    }

    await this.loadData()
  },

  onShow() {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
  },

  onPullDownRefresh() {
    this.loadData().finally(() => {
      if (typeof wx.stopPullDownRefresh === 'function') {
        wx.stopPullDownRefresh()
      }
    })
  },

  initUserInfo() {
    const u = (app && app.userInfo) || {}
    this.setData({
      'user.userId': u.userId || u.id || '',
      'user.nickname': u.nickName || u.name || '校园同学',
      'user.avatar': u.avatarUrl || u.userphoto || '',
      'user.schoolName': u.schoolName || u.school || u.homeSchoolId || '本校'
    })
  },

  async loadData() {
    this.setData({ loading: true })
    try {
      const [restrictions, appeals, moderatedPosts] = await Promise.all([
        (typeof adminService.getMyRestrictions === 'function' ? adminService.getMyRestrictions() : Promise.resolve([])).catch(() => []),
        (typeof adminService.listMyAppeals === 'function' ? adminService.listMyAppeals() : Promise.resolve([])).catch(() => []),
        (typeof adminService.getMyModeratedPosts === 'function' ? adminService.getMyModeratedPosts() : Promise.resolve([])).catch(() => [])
      ])

      const rList = Array.isArray(restrictions) ? restrictions : []
      const aList = Array.isArray(appeals) ? appeals : []
      const pList = Array.isArray(moderatedPosts) ? moderatedPosts : []

      // 1. 查找当前限制记录：优先生效中的限制，若无生效则取最新一条历史处罚
      const activeRest = rList.find(r => r && r.active)
      const latestRest = activeRest || (rList.length > 0 ? rList[0] : null)

      let resData = {
        hasRecord: !!latestRest,
        active: !!(latestRest && latestRest.active),
        _id: latestRest ? latestRest._id : '',
        type: latestRest ? latestRest.type : '',
        typeText: '正常',
        scopeSchoolId: latestRest ? (latestRest.scopeSchoolId || '*') : '*',
        scopeText: (latestRest && latestRest.scopeSchoolId === '*') ? '全平台所有校园' : `${(latestRest && latestRest.scopeSchoolId) || '本校'}校区`,
        reason: latestRest ? (cleanViolationReason(latestRest.reason) || '因违反校园社区规范被采取限制') : '',
        startsAt: latestRest ? latestRest.startsAt : null,
        expiresAt: latestRest ? latestRest.expiresAt : null,
        formattedStartsAt: latestRest ? formatDateTime(latestRest.startsAt || latestRest.createdAt) : '',
        formattedExpiresAt: (latestRest && latestRest.expiresAt) ? formatDateTime(latestRest.expiresAt) : (latestRest ? '永久限制' : '')
      }

      if (latestRest) {
        if (latestRest.type === 'global_ban') resData.typeText = '全平台账号封禁'
        else if (latestRest.type === 'comment') resData.typeText = '校园评论与互动禁言'
        else if (latestRest.type === 'post') resData.typeText = '发帖与派单权限限制'
        else resData.typeText = '社区规范管控中'
      }

      // 2. 查找针对当前限制记录的专属申诉（必须严格匹配 restrictionId，防止历史旧申诉错乱）
      let matchedAppeal = null
      if (latestRest && latestRest._id) {
        matchedAppeal = aList.find(a => a && a.restrictionId === latestRest._id)
        // 兼容历史未写 restrictionId 的旧申诉数据：仅当申诉时间晚于等于当前限制创建时间时才予关联
        if (!matchedAppeal && latestRest.createdAt) {
          matchedAppeal = aList.find(a => a && !a.restrictionId && a.targetType !== 'post' && !a.postId && Number(a.createdAt) >= Number(latestRest.createdAt))
        }
      }

      let appealData = {
        status: matchedAppeal ? matchedAppeal.status : null,
        userReason: matchedAppeal ? (matchedAppeal.reason || '') : '',
        processReason: matchedAppeal ? (matchedAppeal.processReason || '') : '',
        createdAt: matchedAppeal ? matchedAppeal.createdAt : null,
        formattedCreatedAt: matchedAppeal ? formatDateTime(matchedAppeal.createdAt) : ''
      }

      // 检查当前账号是否处于解限/正常状态，更新快照的恢复标记
      let latestSnapshot = this.data.noticeSnapshot
      if (latestSnapshot) {
        latestSnapshot = Object.assign({}, latestSnapshot, {
          isCurrentRestored: !activeRest
        })
        this.setData({ noticeSnapshot: latestSnapshot })
      }

      this.setData({
        restriction: resData,
        appeal: appealData,
        moderatedPosts: pList,
        ruleClauses: getClausesByReason((latestSnapshot && latestSnapshot.reason) || resData.reason || '因违反校园社区规范被采取限制'),
        platformAdviceList: buildPlatformAdvice(resData, latestSnapshot),
        loading: false
      })
    } catch (err) {
      console.error('加载账号处罚与申诉数据失败:', err)
      this.setData({ loading: false })
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '加载数据失败', icon: 'none' })
      }
    }
  },

  onReasonInput(e) {
    const val = (e && e.detail && e.detail.value) || ''
    this.setData({ 'appealForm.reason': val })
  },

  reAppeal() {
    this.setData({
      'appeal.status': null,
      'appealForm.reason': this.data.appeal.userReason || ''
    })
  },

  async submitAppeal() {
    const reason = (this.data.appealForm.reason || '').trim()
    if (reason.length < 5) {
      wx.showToast({ title: '申诉理由不得少于5个字', icon: 'none' })
      return
    }

    const restrictionId = this.data.restriction._id
    this.setData({ submitting: true })
    try {
      if (typeof adminService.createAppeal === 'function') {
        await adminService.createAppeal(restrictionId, reason)
      }
      wx.showToast({ title: '申诉已提交', icon: 'success' })
      this.setData({
        'appealForm.reason': '',
        submitting: false
      })
      await this.loadData()
    } catch (err) {
      console.error('提交申诉失败:', err)
      const msg = (err && (err.message || (err.result && err.result.message))) || '提交失败，请重试'
      wx.showToast({ title: msg, icon: 'none' })
      this.setData({ submitting: false })
    }
  },

  navigateToCommunityGuidelines() {
    wx.navigateTo({
      url: '/pages/my/community-guidelines/community-guidelines'
    })
  },

  toggleRulesHelp() {
    this.navigateToCommunityGuidelines()
  },

  // 快捷分流到帖子审核详情
  goToPostAuditDetail() {
    const posts = this.data.moderatedPosts || []
    if (posts.length === 0) return
    const first = posts[0]
    const postId = first.postId || first.id || first._id
    const reason = first.reason || first.plnr || ''
    const action = first.action || 'hidden'
    const schoolId = first.schoolId || ''
    const time = first.time || ''
    const nr = first.nr || first.ywnr || first.zbtitle || ''

    wx.navigateTo({
      url: `/package-post/pages/post/audit-detail/audit-detail?postId=${encodeURIComponent(postId)}&reason=${encodeURIComponent(reason)}&action=${encodeURIComponent(action)}&schoolId=${encodeURIComponent(schoolId)}&time=${encodeURIComponent(time)}&nr=${encodeURIComponent(nr)}`
    })
  }
})
