const cloud = require('wx-server-sdk')

// 初始化 cloud
cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

/**
 * 获取微信用户绑定的手机号（双轨支持新版 code 换取与云开发 cloudID 解密）
 */
exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID || event.openid
  let phone = ''

  // 1. 优先尝试微信新规范：通过 code 换取手机号
  const code = event.code || event.detailCode
  if (code && cloud.openapi && cloud.openapi.phonenumber && cloud.openapi.phonenumber.getPhoneNumber) {
    try {
      const res = await cloud.openapi.phonenumber.getPhoneNumber({ code })
      if (res && res.phoneInfo) {
        phone = res.phoneInfo.purePhoneNumber || res.phoneInfo.phoneNumber
      }
    } catch (e) {
      console.warn('openapi.phonenumber.getPhoneNumber 换取失败，尝试 cloudID 兜底', e)
    }
  }

  // 2. 尝试云开发 cloudID (event.id 或 event.cloudID) 解密
  const cloudId = event.id || event.cloudID
  if (!phone && cloudId && cloud.getOpenData) {
    try {
      const result = await cloud.getOpenData({
        list: [cloudId]
      })
      if (result && result.list && result.list[0] && result.list[0].data) {
        const data = result.list[0].data
        phone = data.purePhoneNumber || data.phoneNumber
      }
    } catch (e) {
      console.warn('cloud.getOpenData 解密手机号失败', e)
    }
  }

  // 3. 若均无法解密但传入了测试手机号或直传值
  if (!phone && typeof event.phone === 'string' && event.phone.length >= 11) {
    phone = event.phone
  }

  if (!phone) {
    return {
      success: false,
      errCode: 'PHONE_NOT_FOUND',
      errMsg: '未能解析获取手机号，请检查授权信息'
    }
  }

  // 4. 同步更新数据库 users 集合
  const db = cloud.database()
  const _ = db.command
  const now = Date.now()

  // 手机号黑名单：总部全平台封禁时拉黑，换微信号重新注册同样会被拦截
  try {
    const bannedRes = await db.collection('banned_phones').doc(String(phone)).get()
    const banned = bannedRes && bannedRes.data
    if (banned && banned.active === true) {
      let stillBanned = true
      if (banned.restrictionId) {
        const restrictionRes = await db.collection('user_restrictions')
          .doc(String(banned.restrictionId)).get().catch(() => ({ data: null }))
        const restriction = restrictionRes && restrictionRes.data
        const expired = restriction && Number(restriction.expiresAt) > 0 && Number(restriction.expiresAt) <= Date.now()
        stillBanned = Boolean(restriction && restriction.active === true && !expired)
        if (!stillBanned) {
          await db.collection('banned_phones').doc(String(phone))
            .update({ data: { active: false, releasedAt: Date.now() } })
            .catch(() => {})
        }
      }
      if (stillBanned) {
        return {
          success: false,
          errCode: 'PHONE_BANNED',
          errMsg: '该账号已被停用，如有疑问可在「我的-申诉」提交'
        }
      }
    }
  } catch (error) {
    // 集合尚未创建或读取失败时放行，不影响正常手机号绑定
  }

  try {
    if (openid) {
      // 兼容 _openid 或 openid
      await db.collection('users').where(_.or([
        { _openid: openid },
        { openid: openid }
      ])).update({
        data: {
          phone,
          phoneNumber: phone,
          isPhoneVerified: true,
          updatedAt: now
        }
      })
    }
  } catch (err) {
    console.warn('更新 users 集合手机号异常', err)
  }

  return {
    success: true,
    phone
  }
}
