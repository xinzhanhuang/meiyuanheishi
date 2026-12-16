const userService = require('./user-service')

const STORAGE_PREFIX = 'consciousness_codes_catalog_v5_'
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000
const MAX_SELECT_COUNT = 30

const memoryCache = {}
const inflightRequests = {}

const DIMENSION_ORDER = [
  '美学风格',
  '美学身份',
  '职业与创作实践',
  '哲学与观念',
  '人格类型与测试',
  '兴趣收藏与探索',
  '心理性别（可选模块）'
]

const DIMENSION_SHORT_LABEL = {
  '美学风格': '美学风格',
  '美学身份': '美学身份',
  '职业与创作实践': '职业创作',
  '哲学与观念': '哲学观念',
  '人格类型与测试': '人格测试',
  '兴趣收藏与探索': '兴趣探索',
  '心理性别（可选模块）': '心理性别'
}

function getStorageSafe(key) {
  if (typeof wx === 'undefined' || typeof wx.getStorageSync !== 'function') return null
  try { return wx.getStorageSync(key) } catch (_) { return null }
}

function setStorageSafe(key, val) {
  if (typeof wx === 'undefined' || typeof wx.setStorageSync !== 'function') return
  try { wx.setStorageSync(key, val) } catch (_) {}
}

function getEncyclopediaDesc(item) {
  if (!item) return ''
  if (item.desc && String(item.desc).trim()) return String(item.desc).trim()
  const sub = item.subCategory || item.dimension || '先锋文化'
  return `属于「${sub}」风格的个性表达。`
}

function getCachedCatalog(schoolId = '') {
  const cleanSchoolId = String(schoolId || '').trim()
  const cacheKey = cleanSchoolId || 'global'
  const now = Date.now()
  const mem = memoryCache[cacheKey]
  if (mem && Array.isArray(mem.items) && mem.items.length > 0 && (now - mem.cachedAt < CACHE_TTL_MS)) {
    return mem
  }
  const stored = getStorageSafe(STORAGE_PREFIX + cacheKey)
  if (stored && Array.isArray(stored.items) && stored.items.length > 0 && (now - (stored.cachedAt || 0) < CACHE_TTL_MS)) {
    memoryCache[cacheKey] = stored
    return stored
  }
  return null
}

async function getCatalog(schoolId = '', options = {}) {
  const cleanSchoolId = String(schoolId || '').trim()
  const cacheKey = cleanSchoolId || 'global'
  const now = Date.now()

  if (!options.forceRefresh) {
    const cached = getCachedCatalog(cleanSchoolId)
    if (cached) return cached
    if (inflightRequests[cacheKey]) {
      return inflightRequests[cacheKey]
    }
  }

  const reqPromise = (async () => {
    try {
      const res = await userService.runUserAction('getConsciousnessCodes', { schoolId: cleanSchoolId })
      if (res && res.success && Array.isArray(res.items)) {
        const payload = {
          version: res.version || '1',
          reviewMode: Boolean(res.reviewMode),
          schoolId: cleanSchoolId,
          items: res.items,
          cachedAt: Date.now()
        }
        memoryCache[cacheKey] = payload
        setStorageSafe(STORAGE_PREFIX + cacheKey, payload)
        return payload
      }
    } catch (err) {
      console.warn('[consciousness-code-service] 拉取云端词库失败，尝试使用本地缓存', err)
    }

    const fallbackStored = getStorageSafe(STORAGE_PREFIX + cacheKey)
    if (fallbackStored && Array.isArray(fallbackStored.items)) {
      return fallbackStored
    }
    return { version: '0', reviewMode: false, schoolId: cleanSchoolId, items: [], cachedAt: now }
  })()

  if (!options.forceRefresh) {
    inflightRequests[cacheKey] = reqPromise
  }
  try {
    return await reqPromise
  } finally {
    if (inflightRequests[cacheKey] === reqPromise) {
      delete inflightRequests[cacheKey]
    }
  }
}

function buildCodeMap(items) {
  const map = {}
  if (!Array.isArray(items)) return map
  for (const it of items) {
    if (it && it.codeId) map[it.codeId] = it
  }
  return map
}

function getUserCodeIds(user) {
  if (!user || typeof user !== 'object') return []
  const info = user.userinfo || {}
  const raw = Array.isArray(user.consciousnessCodes)
    ? user.consciousnessCodes
    : (Array.isArray(info.consciousnessCodes) ? info.consciousnessCodes : [])
  return raw.filter(id => typeof id === 'string' && id.trim()).slice(0, MAX_SELECT_COUNT)
}

function resolveCodes(codeIds, items) {
  if (!Array.isArray(codeIds) || codeIds.length === 0) return []
  const map = buildCodeMap(items)
  const list = []
  const seen = new Set()
  for (const cid of codeIds) {
    if (!cid || seen.has(cid)) continue
    seen.add(cid)
    const found = map[cid]
    if (found) {
      list.push(Object.assign({}, found, { fullDesc: getEncyclopediaDesc(found) }))
    }
  }
  return list
}

function computeSharedCodes(targetCodeIds, selfCodeIds, items) {
  const targetList = resolveCodes(targetCodeIds, items)
  const selfSet = new Set(Array.isArray(selfCodeIds) ? selfCodeIds : [])
  const sharedList = []
  const otherList = []

  for (const item of targetList) {
    const isShared = selfSet.has(item.codeId)
    const enriched = Object.assign({}, item, { isShared })
    if (isShared) sharedList.push(enriched)
    else otherList.push(enriched)
  }

  return {
    sharedCount: sharedList.length,
    sharedList,
    orderedList: sharedList.concat(otherList)
  }
}

function groupItemsBySubCategory(items) {
  const groups = []
  const idxMap = {}
  for (const it of items) {
    const sub = it.subCategory || it.dimension || '其他'
    if (idxMap[sub] === undefined) {
      idxMap[sub] = groups.length
      groups.push({
        subCategory: sub,
        items: []
      })
    }
    groups[idxMap[sub]].items.push(it)
  }
  return groups
}

function buildTabs(items) {
  const safeItems = Array.isArray(items) ? items : []
  const schoolItems = safeItems.filter(it => it.scope && it.scope !== 'global')
  const recommendedItems = safeItems.filter(it => it.recommended)

  const tabs = []
  if (recommendedItems.length > 0) {
    tabs.push({ key: '__recommended__', label: '推荐精选', count: recommendedItems.length })
  }
  if (schoolItems.length > 0) {
    tabs.push({ key: '__school__', label: '本校彩蛋', count: schoolItems.length })
  }

  const dimSet = new Set(safeItems.filter(it => !it.scope || it.scope === 'global').map(it => it.dimension))
  for (const dim of DIMENSION_ORDER) {
    if (!dimSet.has(dim)) continue
    const dimCount = safeItems.filter(it => it.dimension === dim && (!it.scope || it.scope === 'global')).length
    if (dimCount > 0) {
      tabs.push({
        key: dim,
        label: DIMENSION_SHORT_LABEL[dim] || dim,
        count: dimCount
      })
    }
  }
  return tabs
}

function getItemsForTab(items, tabKey) {
  const safeItems = Array.isArray(items) ? items : []
  if (tabKey === '__recommended__') {
    return safeItems.filter(it => it.recommended)
  }
  if (tabKey === '__school__') {
    return safeItems.filter(it => it.scope && it.scope !== 'global')
  }
  return safeItems.filter(it => it.dimension === tabKey && (!it.scope || it.scope === 'global'))
}

function hashPostId(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = typeof Math.imul === 'function' ? Math.imul(h, 16777619) : ((h * 16777619) >>> 0)
  }
  return h >>> 0
}

function pickPostWatermarkLabels(postId, codeIds, items, maxCount = 2) {
  const limit = maxCount || 2
  if (!Array.isArray(codeIds) || !codeIds.length || !Array.isArray(items) || !items.length) {
    return []
  }
  const map = buildCodeMap(items)
  const startIdx = hashPostId(String(postId || '')) % codeIds.length
  const picked = []
  const seen = {}
  for (let offset = 0; offset < codeIds.length && picked.length < limit; offset++) {
    const cid = codeIds[(startIdx + offset) % codeIds.length]
    const matched = map[cid]
    const text = matched && (matched.name || matched.label)
    const cleanText = text ? String(text).trim() : ''
    if (cleanText && !seen[cleanText]) {
      seen[cleanText] = true
      picked.push(cleanText)
    }
  }
  return picked
}

function resolvePostWatermarkLabels(post, options = {}) {
  const ss = post && post.ss_xx
  const maxCount = options.maxCount || 2
  if (!post || !ss || !post._id) return { syncLabels: [], pending: false }

  const isOrder = Boolean(ss.orderdetail && ss.orderdetail.openlocationtitle)
  const isOver = Boolean(ss.isover)
  const isMask = Boolean(post.isMask || ss.isMask)
  const isAnon = Boolean(ss.niming1)
  const rawCodes = Array.isArray(ss.authorConsciousnessCodes) ? ss.authorConsciousnessCodes : []
  const cleanCodes = rawCodes.filter(id => typeof id === 'string' && id.trim())
  if (isOrder || isOver || isMask || isAnon || !cleanCodes.length) {
    return { syncLabels: [], pending: false }
  }

  const postId = String(post._id)
  const schoolId = String(post.schoolId || ss.schoolId || ss.authorSchoolId || options.fallbackSchoolId || '').trim()
  const cached = getCachedCatalog(schoolId)
  if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
    return { syncLabels: pickPostWatermarkLabels(postId, cleanCodes, cached.items, maxCount), pending: false }
  }

  if (typeof options.onAsync === 'function') {
    getCatalog(schoolId).then((catalog) => {
      const labels = pickPostWatermarkLabels(postId, cleanCodes, catalog && catalog.items, maxCount)
      options.onAsync(labels, postId)
    }).catch(() => {})
    return { syncLabels: null, pending: true }
  }
  return { syncLabels: [], pending: false }
}

module.exports = {
  MAX_SELECT_COUNT,
  getCachedCatalog,
  getCatalog,
  getEncyclopediaDesc,
  getUserCodeIds,
  buildCodeMap,
  resolveCodes,
  computeSharedCodes,
  groupItemsBySubCategory,
  buildTabs,
  getItemsForTab,
  pickPostWatermarkLabels,
  resolvePostWatermarkLabels
}
