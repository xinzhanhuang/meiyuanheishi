// miniprogram/package-admin/pages/admin-governance/governance-shared.js
// 治理工作台跨领域共享工具与通用交互封装

function formatTimeStr(val) {
  if (!val) return '近期'
  let d = null
  if (val instanceof Date) {
    d = val
  } else if (typeof val === 'number' || /^\d{10,13}$/.test(String(val).trim())) {
    d = new Date(Number(val))
  } else {
    const parsed = new Date(val)
    if (!isNaN(parsed.getTime())) {
      d = parsed
    }
  }
  if (d && !isNaN(d.getTime())) {
    const pad = n => (n < 10 ? '0' + n : n)
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  }
  const str = String(val).trim().replace('T', ' ')
  return str.length > 16 ? str.slice(0, 16) : str
}

function assessmentMonth() {
  const now = new Date(Date.now() + 8 * 3600000)
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
}

function errorText(error) {
  const code = error && error.result && error.result.code
  const mapped = {
    PERMISSION_DENIED: '权限已失效或不足',
    SCHOOL_SCOPE_DENIED: '无该校管理权限',
    INVALID_SCHOOL: '学校不可用',
    USER_NOT_FOUND: '用户不存在',
    ROLE_CHANGE_REQUIRED: '请先撤职，再任命另一角色',
    GRANT_CONFLICT: '授权记录冲突，需核查',
    REPORT_THRESHOLD_REVIEW_REQUIRED: '累计举报过多，需超管复核',
    SELF_REVIEW_FORBIDDEN: '不能复核自己做出的处罚，请转交总部处理',
    SELF_PUNISH_FORBIDDEN: '不能处罚自己的账号',
    TARGET_IS_ADMIN: '不能处罚管理员账号，请转交总部处理'
  }[code]
  if (mapped) return mapped
  const raw = String((error && (error.errMsg || error.message)) || '')
  if (raw.includes('-404012') || raw.includes('timeout') || raw.includes('polling exceed')) {
    return '云端响应稍有延迟，请稍后下拉刷新或点击重试'
  }
  return (error && error.message) || '操作失败'
}

const sharedActions = {
  // 管理端列表本地搜索：scope = sample / suggestion / team
  inputAdminListSearch(e) {
    const scope = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.scope) || ''
    if (!scope) return
    this.setData({ [scope + 'SearchKeyword']: (e && e.detail && e.detail.value) || '' })
  },

  clearAdminListSearch(e) {
    const scope = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.scope) || ''
    if (!scope) return
    this.setData({ [scope + 'SearchKeyword']: '' })
  },

  /**
   * 通用二次确认弹窗封装
   */
  confirmAction(title, content, options = {}) {
    return new Promise(resolve => {
      if (typeof wx.showModal !== 'function') return resolve(false)
      wx.showModal({
        title,
        content,
        confirmColor: options.confirmColor || '#ef4444',
        confirmText: options.confirmText || '确定',
        cancelText: options.cancelText || '取消',
        showCancel: options.showCancel !== false,
        success: res => resolve(Boolean(res && res.confirm)),
        fail: () => resolve(false)
      })
    })
  },

  /**
   * 通用单按钮提示弹窗封装
   */
  alertAction(title, content) {
    return this.confirmAction(title, content, { showCancel: false, confirmText: '知道了', confirmColor: '#0f172a' })
  },

  /**
   * 通用异步提交包装器（统一加载、状态保护、异常捕获与成功提示）
   */
  async runAsyncAction(options, asyncTask) {
    const { loadingTitle, successTitle, busyKey = 'busy' } = options || {}
    if (busyKey) this.setData({ [busyKey]: true })
    if (loadingTitle && typeof wx.showLoading === 'function') {
      wx.showLoading({ title: loadingTitle, mask: true })
    }
    try {
      const res = await asyncTask()
      if (loadingTitle && typeof wx.hideLoading === 'function') wx.hideLoading()
      if (successTitle && typeof wx.showToast === 'function') {
        wx.showToast({ title: successTitle, icon: 'success' })
      }
      return res
    } catch (err) {
      if (loadingTitle && typeof wx.hideLoading === 'function') wx.hideLoading()
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: errorText(err), icon: 'none' })
      }
      throw err
    } finally {
      if (busyKey) this.setData({ [busyKey]: false })
    }
  },

  /**
   * 通用理由输入弹窗与动作保护
   */
  promptAction(title, placeholder, actionFn) {
    if (this.data.busy) return Promise.resolve()
    return new Promise(resolve => {
      wx.showModal({
        title,
        editable: true,
        placeholderText: placeholder,
        success: async (res) => {
          if (!res.confirm) return resolve()
          const content = String(res.content || '').trim()
          if (!content) {
            if (typeof wx.showToast === 'function') {
              wx.showToast({ title: '请输入说明/理由', icon: 'none' })
            }
            return resolve()
          }
          this.setData({ busy: true })
          try {
            await actionFn(content)
          } catch (err) {
            if (typeof wx.showToast === 'function') {
              wx.showToast({ title: errorText(err), icon: 'none' })
            }
          } finally {
            this.setData({ busy: false })
            resolve()
          }
        }
      })
    })
  }
}

module.exports = {
  formatTimeStr,
  assessmentMonth,
  errorText,
  sharedActions
}
