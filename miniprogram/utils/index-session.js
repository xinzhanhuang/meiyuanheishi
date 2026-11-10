const app = getApp()

module.exports = {
  bindUserWatcher() {
    if (this.unsubscribeUserWatcher) {
      app.startUserWatcher()
      return
    }
    this.unsubscribeUserWatcher = app.subscribeUserWatcher(user => {
      if (typeof this.jiantingchuli === 'function') {
        this.jiantingchuli(user && user.message ? user.message : [])
      } else if (typeof this.checkred === 'function') {
        this.checkred()
      }
    })
    app.startUserWatcher()
  },

  unbindUserWatcher() {
    if (this.unsubscribeUserWatcher) this.unsubscribeUserWatcher()
    this.unsubscribeUserWatcher = null
  }
}
