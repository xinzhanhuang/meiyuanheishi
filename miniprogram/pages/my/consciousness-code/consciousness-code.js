const app = getApp()
const themeService = require('../../../utils/theme')
const userService = require('../../../services/user-service')
const ccService = require('../../../services/consciousness-code-service')

const GENDER_ITEMS = [
  { label: '♂', value: '男生♂' },
  { label: '♀', value: '女生♀' },
  { label: '⚣', value: '男生⚣' },
  { label: '⚢', value: '女生⚢' },
  { label: '保密', value: '保密' }
]

function formatGenderSymbol(raw) {
  const s = String(raw || '').trim()
  if (s === '男生♂' || s === '男' || s === '♂') return '♂'
  if (s === '女生♀' || s === '女' || s === '♀') return '♀'
  if (s === '男生⚣' || s === '⚣') return '⚣'
  if (s === '女生⚢' || s === '⚢') return '⚢'
  return '保密'
}

Page({
  data: {
    themeStyle: '',
    loading: true,
    saving: false,
    maxCount: ccService.MAX_SELECT_COUNT,

    // 基础资料
    gender: '保密',
    genderDisplay: '保密',
    hometown: '',
    regionValue: [],

    // 意识代码词库与状态
    allItems: [],
    tabs: [],
    activeTab: '',
    displayGroups: [],
    collapsedMap: {},

    selectedIds: [],
    selectedMap: {},
    selectedItems: [],

    lastPickedItem: null,
    encyclopediaItem: null,
    showSelectedSheet: false
  },

  onLoad() {
    if (themeService && typeof themeService.applyThemeToPage === 'function') {
      themeService.applyThemeToPage(this)
    }
    this._initUserData()
    this._loadCatalog()
  },

  _initUserData() {
    const user = (app && app.userInfo) || {}
    const info = user.userinfo || {}
    const gender = info.gender || user.gender || '保密'
    const hometown = info.hometown || user.hometown || ''
    const selectedIds = ccService.getUserCodeIds(user)
    const selectedMap = {}
    selectedIds.forEach(id => { selectedMap[id] = true })

    this.setData({
      gender,
      genderDisplay: formatGenderSymbol(gender),
      hometown,
      regionValue: hometown ? hometown.split(' ').filter(Boolean) : [],
      selectedIds,
      selectedMap
    })
  },

  async _loadCatalog() {
    this.setData({ loading: true })
    const user = (app && app.userInfo) || {}
    const schoolId = user.homeSchoolId || user.schoolId || (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '') || ''

    try {
      const catalog = await ccService.getCatalog(schoolId)
      const allItems = Array.isArray(catalog.items) ? catalog.items : []
      const tabs = ccService.buildTabs(allItems)
      const activeTab = tabs.length > 0 ? tabs[0].key : ''
      const tabItems = activeTab ? ccService.getItemsForTab(allItems, activeTab) : []
      const displayGroups = ccService.groupItemsBySubCategory(tabItems)
      const selectedItems = ccService.resolveCodes(this.data.selectedIds, allItems)

      this.setData({
        loading: false,
        allItems,
        tabs,
        activeTab,
        displayGroups,
        collapsedMap: {},
        selectedItems
      })
    } catch (err) {
      console.error('[consciousness-code] 加载词库失败', err)
      this.setData({ loading: false })
      wx.showToast({ title: '词库加载失败', icon: 'none' })
    }
  },

  onChooseGender() {
    wx.showActionSheet({
      itemList: GENDER_ITEMS.map(it => it.label),
      success: (res) => {
        const picked = GENDER_ITEMS[res.tapIndex]
        if (picked) {
          this.setData({
            gender: picked.value,
            genderDisplay: formatGenderSymbol(picked.value)
          })
        }
      }
    })
  },

  onRegionChange(e) {
    const val = (e && e.detail && e.detail.value) || []
    if (!Array.isArray(val) || val.length === 0) return
    const province = val[0] || ''
    const city = val[1] || ''
    const hometown = (province === city || !city) ? province : `${province} ${city}`
    this.setData({
      regionValue: val,
      hometown: hometown.trim()
    })
  },

  onClearHometown() {
    this.setData({
      hometown: '',
      regionValue: []
    })
  },

  onSelectTab(e) {
    const key = e.currentTarget.dataset.key
    if (!key) return
    const tabItems = ccService.getItemsForTab(this.data.allItems, key)
    const displayGroups = ccService.groupItemsBySubCategory(tabItems)
    this.setData({
      activeTab: key,
      displayGroups,
      collapsedMap: {}
    })
  },

  onToggleGroupFold(e) {
    const sub = e.currentTarget.dataset.sub
    if (!sub) return
    const next = Object.assign({}, this.data.collapsedMap)
    next[sub] = !next[sub]
    this.setData({ collapsedMap: next })
  },

  onToggleCode(e) {
    const codeId = e.currentTarget.dataset.id
    if (!codeId) return
    this._toggleCodeById(codeId, true)
  },

  _toggleCodeById(codeId, showInlineTip) {
    const curIds = this.data.selectedIds.slice()
    const idx = curIds.indexOf(codeId)
    let pickedItem = null

    if (idx >= 0) {
      curIds.splice(idx, 1)
    } else {
      if (curIds.length >= this.data.maxCount) {
        wx.showToast({ title: `最多选择 ${this.data.maxCount} 个意识代码`, icon: 'none' })
        return
      }
      curIds.push(codeId)
      const found = this.data.allItems.find(it => it.codeId === codeId)
      if (found) {
        pickedItem = Object.assign({}, found, { fullDesc: ccService.getEncyclopediaDesc(found) })
      }
    }

    const nextMap = {}
    curIds.forEach(id => { nextMap[id] = true })
    const selectedItems = ccService.resolveCodes(curIds, this.data.allItems)

    const updates = {
      selectedIds: curIds,
      selectedMap: nextMap,
      selectedItems
    }
    if (showInlineTip && pickedItem) {
      updates.lastPickedItem = pickedItem
    }
    this.setData(updates)
  },

  onOpenEncyclopedia(e) {
    const codeId = e.currentTarget.dataset.id
    if (!codeId) return
    const found = this.data.allItems.find(it => it.codeId === codeId)
    if (!found) return
    this.setData({
      encyclopediaItem: Object.assign({}, found, { fullDesc: ccService.getEncyclopediaDesc(found) })
    })
  },

  onOpenLastPickedEncyclopedia() {
    if (!this.data.lastPickedItem) return
    this.setData({ encyclopediaItem: this.data.lastPickedItem })
  },

  onCloseEncyclopedia() {
    this.setData({ encyclopediaItem: null })
  },

  onOpenSelectedSheet() {
    this.setData({ showSelectedSheet: true })
  },

  onCloseSelectedSheet() {
    this.setData({ showSelectedSheet: false })
  },

  noop() {},

  onToggleFromEncyclopedia(e) {
    const codeId = (e && e.detail && e.detail.codeId) || (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id)
    if (!codeId) return
    this._toggleCodeById(codeId, false)
  },

  async onSave() {
    if (this.data.saving) return
    this.setData({ saving: true })
    wx.showLoading({ title: '保存中...', mask: true })

    try {
      const profilePayload = {
        gender: this.data.gender || '保密',
        hometown: this.data.hometown || '',
        consciousnessCodes: this.data.selectedIds
      }
      const res = await userService.runUserAction('updateProfile', { profile: profilePayload })
      wx.hideLoading()
      this.setData({ saving: false })

      if (!res || !res.success) {
        wx.showToast({ title: (res && res.errMsg) || '保存失败，请重试', icon: 'none' })
        return
      }

      if (res.user && app) {
        const mergedUser = Object.assign({}, app.userInfo || {}, res.user)
        if (typeof app.applyCurrentUser === 'function') {
          app.applyCurrentUser(mergedUser)
        } else {
          app.userInfo = mergedUser
          try { wx.setStorageSync('cached_user_profile', mergedUser) } catch (_) {}
        }
      }

      wx.showToast({ title: '已保存', icon: 'success', duration: 1000 })
      setTimeout(() => {
        wx.navigateBack({ delta: 1 })
      }, 600)
    } catch (err) {
      wx.hideLoading()
      this.setData({ saving: false })
      console.error('[consciousness-code] 保存失败', err)
      wx.showToast({ title: '网络异常，请重试', icon: 'none' })
    }
  }
})
