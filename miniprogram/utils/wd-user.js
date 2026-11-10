const app = getApp()
const utils = require('./util')

function userViewState(user) {
  var profile = user && user.userinfo || {}
  var message = user && Array.isArray(user.message) ? user.message : []
  var dzmessage = user && Array.isArray(user.dzmessage) ? user.dzmessage : []
  var mbti = (user && user.mbti) || profile.mbti || ''
  var hometown = (user && user.hometown) || profile.hometown || ''
  var mbtiBadgeStyle = utils.getMbtiBadgeStyle(mbti)
  return {
    userphoto: profile.userphoto || '/images/message/touxiang1.png',
    username: profile.username || '游客',
    anonymous: profile.anonymous || '',
    isVIP: profile.isVIP === true,
    login: profile.login === true,
    wenzhang: user && Array.isArray(user.wenzhang) ? user.wenzhang : [],
    message,
    dzmessage,
    zhuanye: profile.zhuanye || '',
    gender: profile.gender || '',
    mbti,
    hometown,
    mbtiBadgeStyle,
    LCU: profile.LCU === true,
    messagenumber: message.length || 0,
    dzmessagenumber: dzmessage.length || 0,
    isCampusVerified: user && user.isCampusVerified === true,
    campusAuthStatus: (user && user.campusAuthStatus) || (user && user.isCampusVerified ? 'verified' : 'unverified')
  }
}

module.exports = {
  applyUserState(user) {
    if (!user) return false
    this.setData(userViewState(user))
    return true
  },

  bindUserWatcher() {
    if (this.unsubscribeUserWatcher) {
      app.startUserWatcher()
      return
    }
    this.unsubscribeUserWatcher = app.subscribeUserWatcher(user => {
      this.applyUserState(user)
      this.jiantingchuli(user.message || [])
    })
    app.startUserWatcher()
  },

  unbindUserWatcher() {
    if (this.unsubscribeUserWatcher) this.unsubscribeUserWatcher()
    this.unsubscribeUserWatcher = null
  },

  refreshCurrentUser(showToast) {
    return app.ensureCurrentUser({ refresh: true }).then(user => {
      if (user) this.applyUserState(user)
      if (showToast && user) wx.showToast({ title: '刷新成功', icon: 'none', duration: 800 })
      return user
    })
  }
}
