// 云函数模板
// 部署：在 cloud-functions/login 文件夹右击选择 “上传并部署”

const cloud = require('wx-server-sdk')

// 初始化 cloud
cloud.init({
  // API 调用都保持和云函数当前所在环境一致
  env: cloud.DYNAMIC_CURRENT_ENV
})

/**
 * 这个示例将经自动鉴权过的小程序用户 openid 返回给小程序端
 * 
 * event 参数包含小程序端调用传入的 data
 * 
 */
exports.main = async (event, context) => {
  try {
    const cleanStr = String((event && event.text) || '').replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '').trim()
    if (!cleanStr) {
      return { errCode: 0, errMsg: 'openapi.security.msgSecCheck:ok' }
    }
    const res = await cloud.openapi.security.msgSecCheck({
      content: cleanStr,
    })
    return res
  } catch (err) {
    const errCode = err && (err.errCode !== undefined ? err.errCode : err.errcode)
    if (errCode === 87014 || errCode === '87014') {
      return err
    }
    console.warn('[checkStr warning] msgSecCheck interface error, fallback pass:', err)
    return { errCode: 0, errMsg: 'openapi.security.msgSecCheck:ok' }
  }
}

