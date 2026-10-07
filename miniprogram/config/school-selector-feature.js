// 院校切换仅对开发版开放；跨院校隔离测试完成后再将开关切到 true。
const FORCE_ENABLED = true

function isEnabled() {
  if (FORCE_ENABLED) return true
  try {
    const account = wx.getAccountInfoSync()
    return !!(account && account.miniProgram && account.miniProgram.envVersion === 'develop')
  } catch (error) {
    return false
  }
}

module.exports = { FORCE_ENABLED, isEnabled }
