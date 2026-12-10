const userService = require('./user-service')

// 核心订阅模板 ID 映射（兼容朵朵原版常量命名与集美Hi市 2.0 业务模板）
const SUBSCRIBE_ORDER = 'L9TfKlfq883sHctGGwwPo_XkCxpClCkV192Wc6_bEZ8'
const SUBSCRIBE_PAO_ORDER = SUBSCRIBE_ORDER
const SUBSCRIBE_MESSAGE = 'x618qUyiHurNjtnixS2OqLT_pIt1a5pq_R-Hkc9lKZ4'
const SUBSCRIBE_CHECK = 'bPS1fnwzH5YsUQ8mYF_SELy7f15mFwNQXvJ62V2EFBw'
const SUBSCRIBE_SCHOOL_OPEN = 'ebUHCFuOGkhmbttvJh65_tnczgOBli5UvSyns00tX_I'

const DEFAULT_MODAL_CONFIG = {
  title: '内容发布中',
  content: '未开启消息订阅，无法及时获取回复，前往“订阅消息”允许所有模板接受',
  cancelText: '放弃提醒',
  confirmText: '开启通知'
}

/**
 * 对应朵朵原版 x()：后台异步拉取微信 subscriptionsSetting 并更新本地 Storage 缓存
 */
function refreshSubscriptionsSetting() {
  if (typeof wx === 'undefined' || typeof wx.getSetting !== 'function') return
  try {
    wx.getSetting({
      withSubscriptions: true,
      success(res) {
        const setting = (res && res.subscriptionsSetting)
          ? Object.assign({}, res.subscriptionsSetting)
          : { mainSwitch: true, itemSettings: {} }
        setting.itemSettings = setting.itemSettings || {}
        if (setting.mainSwitch === undefined) setting.mainSwitch = true
        if (typeof wx.setStorageSync === 'function') {
          try { wx.setStorageSync('subscriptionsSetting', setting) } catch (_) {}
        }
      }
    })
  } catch (_) {}
}

/**
 * 对应朵朵原版 w()：优先读取本地 Storage 缓存并触发后台异步刷新；无缓存时调用 wx.getSetting
 */
function getSubscriptionsSetting() {
  return new Promise((resolve) => {
    let cached = null
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      try { cached = wx.getStorageSync('subscriptionsSetting') } catch (_) {}
    }
    if (cached && typeof cached === 'object') {
      cached.itemSettings = cached.itemSettings || {}
      if (cached.mainSwitch === undefined) cached.mainSwitch = true
      resolve(cached)
      refreshSubscriptionsSetting()
      return
    }
    if (typeof wx !== 'undefined' && typeof wx.getSetting === 'function') {
      try {
        wx.getSetting({
          withSubscriptions: true,
          success(res) {
            const setting = (res && res.subscriptionsSetting)
              ? Object.assign({}, res.subscriptionsSetting)
              : { mainSwitch: true, itemSettings: {} }
            setting.itemSettings = setting.itemSettings || {}
            if (setting.mainSwitch === undefined) setting.mainSwitch = true
            if (typeof wx.setStorageSync === 'function') {
              try { wx.setStorageSync('subscriptionsSetting', setting) } catch (_) {}
            }
            resolve(setting)
          },
          fail() {
            resolve({ mainSwitch: true, itemSettings: {} })
          }
        })
      } catch (_) {
        resolve({ mainSwitch: true, itemSettings: {} })
      }
    } else {
      resolve({ mainSwitch: true, itemSettings: {} })
    }
  })
}

/**
 * 同步用户订阅配额 msgnb 到全局 app.userInfo 与云端
 */
function syncUserSubscribeQuota(res, pageCtx) {
  if (!res || typeof res !== 'object') return
  try {
    const app = typeof getApp === 'function' ? getApp() : null
    const rawMsgnb = (app && app.userInfo && Array.isArray(app.userInfo.msgnb))
      ? app.userInfo.msgnb
      : (pageCtx && pageCtx.data && Array.isArray(pageCtx.data.msgnb) ? pageCtx.data.msgnb : [0, 0])
    const msgnb = [Number(rawMsgnb[0]) || 0, Number(rawMsgnb[1]) || 0]
    let changed = false

    if (res[SUBSCRIBE_ORDER] === 'accept') {
      msgnb[0]++
      changed = true
    }
    if (res[SUBSCRIBE_MESSAGE] === 'accept') {
      msgnb[1]++
      changed = true
    }

    if (changed) {
      if (app && app.userInfo) {
        app.userInfo.msgnb = msgnb.slice()
      }
      if (pageCtx && typeof pageCtx.setData === 'function') {
        try { pageCtx.setData({ msgnb: msgnb.slice() }) } catch (_) {}
      }
      if (userService && typeof userService.runUserAction === 'function') {
        userService.runUserAction('setMessageBadge', { msgnb }).catch(err => {
          console.error('保存订阅消息状态失败', err)
        })
      }
    }
  } catch (_) {}
}

/**
 * 1:1 复刻朵朵原版 util.promiseRequestSubscribe(tmplIds, subscribeBack, modalOptions)
 *
 * @param {string[]} tmplIds 订阅模板 ID 数组
 * @param {object} [subscribeBack] 页面挂载的 subscribe-back 组件实例（含 show/hide 方法）
 * @param {object} [modalOptions] 自定义引导 Modal 配置（支持 disable: true 静默模式）
 * @param {object} [pageCtx] 可选页面上下文，用于同步 msgnb
 * @returns {Promise<object>} 永远 resolve，绝不 reject 阻断主业务
 */
function promiseRequestSubscribe(tmplIds, subscribeBack, modalOptions = {}, pageCtx = null) {
  const list = Array.isArray(tmplIds) ? tmplIds.filter(Boolean) : []
  if (list.length === 0) {
    return Promise.resolve({})
  }

  let timer = 0
  const modalConfig = Object.assign({}, DEFAULT_MODAL_CONFIG, modalOptions || {})

  // 强引导拦截弹窗：点“放弃提醒”继续提交；点“开启通知”等 openSetting 返回后交还控制权给调用方，避免后台偷发
  const showGuideModal = (done) => {
    if (modalConfig.disable) {
      if (typeof done === 'function') done({ openedSetting: false, enabled: false })
      return
    }
    if (typeof wx !== 'undefined' && typeof wx.showModal === 'function') {
      try { if (typeof wx.hideLoading === 'function') wx.hideLoading() } catch (_) {}
      wx.showModal(Object.assign({}, modalConfig, {
        success(res) {
          if (res && res.confirm && typeof wx.openSetting === 'function') {
            wx.openSetting({
              withSubscriptions: true,
              complete(settingRes) {
                let enabled = false
                try {
                  const subSetting = settingRes && settingRes.subscriptionsSetting
                  if (subSetting && typeof subSetting === 'object') {
                    const normalized = Object.assign({}, subSetting, {
                      itemSettings: subSetting.itemSettings || {}
                    })
                    if (normalized.mainSwitch === undefined) normalized.mainSwitch = true
                    if (typeof wx.setStorageSync === 'function') {
                      try { wx.setStorageSync('subscriptionsSetting', normalized) } catch (_) {}
                    }
                    const items = normalized.itemSettings || {}
                    enabled = Boolean(normalized.mainSwitch) && !list.some(id => items[id] === 'reject')
                  } else {
                    refreshSubscriptionsSetting()
                  }
                } catch (_) {
                  refreshSubscriptionsSetting()
                }
                if (typeof done === 'function') done({ openedSetting: true, enabled })
              }
            })
            return
          }
          if (typeof done === 'function') done({ openedSetting: false, enabled: false })
        },
        fail() {
          if (typeof done === 'function') done({ openedSetting: false, enabled: false })
        }
      }))
    } else {
      if (typeof done === 'function') done({ openedSetting: false, enabled: false })
    }
  }

  return new Promise(async (resolve) => {
    try {
      const setting = await getSubscriptionsSetting()

      // 1. 总开关关闭拦截（mainSwitch === false）
      if (!setting.mainSwitch) {
        showGuideModal((guideRes) => {
          resolve(Object.assign({ stop: true, error: 'mainSwitch is off' }, guideRes || {}))
        })
        return
      }

      // 2. 检查请求的所有模板是否均已存在于 itemSettings（即用户已勾选“总是保持以上选择”）
      const itemSettings = setting.itemSettings || {}
      let allInItemSettings = true
      for (let i = 0; i < list.length; i++) {
        if (!(list[i] in itemSettings)) {
          allInItemSettings = false
          break
        }
      }

      // 3. 若存在未勾选“总是保持”的模板，微信会弹出系统授权框；延迟 500ms 浮现 subscribeBack 引导遮罩
      if (!allInItemSettings) {
        timer = setTimeout(() => {
          clearTimeout(timer)
          if (subscribeBack && typeof subscribeBack.show === 'function') {
            subscribeBack.show()
          }
        }, 500)
      }

      // 4. 调用微信官方订阅 API
      if (typeof wx === 'undefined' || typeof wx.requestSubscribeMessage !== 'function') {
        clearTimeout(timer)
        if (subscribeBack && typeof subscribeBack.hide === 'function') subscribeBack.hide()
        resolve({ stop: true, error: 'requestSubscribeMessage unavailable' })
        return
      }

      wx.requestSubscribeMessage({
        tmplIds: list,
        success(res) {
          clearTimeout(timer)

          const finish = (guideRes) => {
            if (subscribeBack && typeof subscribeBack.hide === 'function') {
              subscribeBack.hide()
            }
            const payload = guideRes ? Object.assign({}, res, guideRes) : res
            resolve(payload)
            syncUserSubscribeQuota(res, pageCtx)
            if (!guideRes || !guideRes.openedSetting) {
              refreshSubscriptionsSetting()
            }
          }

          // 若任一模板被用户拒绝（reject），弹出强引导 Modal
          const hasRejected = list.some(id => res && res[id] === 'reject')
          if (hasRejected) {
            showGuideModal(finish)
          } else {
            finish()
          }
        },
        fail(err) {
          clearTimeout(timer)
          if (subscribeBack && typeof subscribeBack.hide === 'function') {
            subscribeBack.hide()
          }
          refreshSubscriptionsSetting()
          resolve({ stop: true, error: err })
        }
      })
    } catch (err) {
      if (timer !== 0) {
        clearTimeout(timer)
        if (subscribeBack && typeof subscribeBack.hide === 'function') {
          subscribeBack.hide()
        }
      }
      resolve({ stop: true, error: err })
    }
  })
}

module.exports = {
  SUBSCRIBE_ORDER,
  SUBSCRIBE_PAO_ORDER,
  SUBSCRIBE_MESSAGE,
  SUBSCRIBE_CHECK,
  SUBSCRIBE_SCHOOL_OPEN,
  DEFAULT_MODAL_CONFIG,
  refreshSubscriptionsSetting,
  getSubscriptionsSetting,
  syncUserSubscribeQuota,
  promiseRequestSubscribe
}
