const ERROR_MESSAGES = {
  UNAUTHENTICATED: '请先登录',
  PERMISSION_DENIED: '无权执行此操作',
  ALREADY_VOTED: '投过票啦',
  ALREADY_REPORTED: '已经举报过了',
  COMMENT_NOT_FOUND: '评论已不存在',
  REPLY_NOT_FOUND: '回复已不存在',
  USER_NOT_FOUND: '用户状态异常，请重新登录',
  SELF_POST: '自己的帖子无需马住',
  ORDER_ALREADY_TAKEN: '该派单已被接取',
  ACCOUNT_BANNED: '账号已被封禁',
  ACCOUNT_RESTRICTED: '当前账号暂时受到限制',
  SCHOOL_SCOPE_DENIED: '无权管理该学校',
  INVALID_ARGUMENT: '提交数据不完整',
  INVALID_COMMENT: '评论数据不完整',
  OPTION_MISMATCH: '投票选项已失效',
  INVALID_SCHOOL: '学校不存在或未启用',
  MASK_LIMIT_REACHED: '最多只能创建2个马甲',
  MASK_IDENTITY_FORBIDDEN: '派单必须使用真实身份',
  IDENTITY_NOT_FOUND: '马甲身份不存在',
  POST_NOT_FOUND: '帖子不存在或已被删除',
  SCHOOL_MISSING: '内容所属学校无法确定',
  SCHOOL_MISMATCH: '学校信息不一致',
  SCHOOL_CHANGE_REQUIRES_REVIEW: '修改常驻学校需提交人工审核',
  PARENT_COMMENT_NOT_FOUND: '被回复的评论已不存在',
  SCHOOL_PAUSED: '该校区已暂停运营，暂无法发布新内容',
  SCHOOL_PREPARING: '该校区正在筹备中，暂未开放公开讨论',
  ORDER_FORBIDDEN_IN_PREPARING: '筹备中学校暂未开放派单',
  SCHOOL_NOT_ACTIVE: '该校区尚未开放或已暂停运营',
  PROFILE_INCOMPLETE: '请先在个人信息页完善头像、昵称、学校和手机号'
}

function errorMessage(error, fallback) {
  const result = error && error.result
  const code = (result && (result.errCode || result.code)) || (error && (error.errCode || error.code))
  return ERROR_MESSAGES[code] || (error && (error.errMsg || error.message)) || fallback || '操作失败，请重试'
}

function callCloudFunction(name, data) {
  return wx.cloud.callFunction({ name, data }).then((response) => {
    const rawResult = response.result
    if (rawResult === false) {
      const error = new Error(response.errMsg || 'CLOUD_FUNCTION_FAILED')
      error.code = 'CLOUD_FUNCTION_FAILED'
      error.errCode = 'CLOUD_FUNCTION_FAILED'
      error.errMsg = response.errMsg || 'CLOUD_FUNCTION_FAILED'
      error.result = { success: false, errCode: 'CLOUD_FUNCTION_FAILED', errMsg: response.errMsg || 'CLOUD_FUNCTION_FAILED' }
      error.requestId = response.requestID || ''
      throw error
    }
    const result = rawResult || {}
    if (result.success === false || (result.success !== true && result.errCode !== undefined && result.errCode !== 0)) {
      const error = new Error(result.message || result.errMsg || result.errCode || result.code || 'CLOUD_FUNCTION_FAILED')
      error.code = result.code || result.errCode || 'CLOUD_FUNCTION_FAILED'
      error.errCode = result.errCode || result.code || 'CLOUD_FUNCTION_FAILED'
      error.errMsg = result.errMsg || result.message || error.message
      error.result = result
      error.requestId = response.requestID || result.requestId || ''
      throw error
    }
    const normalized = result && typeof result === 'object'
      ? (result.data && typeof result.data === 'object' ? Object.assign({}, result.data, result) : Object.assign({}, result))
      : result
    if (normalized && typeof normalized === 'object' && !normalized.requestId && response.requestID) {
      normalized.requestId = response.requestID
    }
    return normalized
  }).catch((err) => {
    if (err && typeof err === 'object') {
      if (err.errCode === undefined) {
        err.errCode = err.code || 'CLOUD_CALL_ERROR'
      }
      if (err.errMsg === undefined) {
        err.errMsg = err.message || 'CLOUD_CALL_ERROR'
      }
      if (err.result === undefined) {
        err.result = null
      }
    }
    throw err
  })
}

module.exports = { callCloudFunction, errorMessage }
