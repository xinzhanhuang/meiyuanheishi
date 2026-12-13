const { callCloudFunction } = require('../utils/cloud-call')

const STORAGE_KEY_ACTIVE_IDENTITY = 'HEISHI_ACTIVE_IDENTITY_ID'

const EMOJI_LIST = ['😄', '🐱', '🐶', '🦊', '🐼', '🐰', '🐯', '🐨', '🐮', '🐸', '🦁', '🐥', '🦉', '🐙', '🐬', '🦄', '🐳', '🌸']
const BG_COLORS = ['#FFEDD5', '#E0F2FE', '#DCFCE7', '#FCE7F3', '#F3E8FF', '#FEF3C7', '#E0E7FF', '#F1F5F9']

function stringToUtf8ArrayBuffer(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).buffer
  }
  const encoded = unescape(encodeURIComponent(str))
  const bytes = new Uint8Array(encoded.length)
  for (let i = 0; i < encoded.length; i++) {
    bytes[i] = encoded.charCodeAt(i)
  }
  return bytes.buffer
}

function generateEmojiAvatar(emoji, bg = '#FFEDD5') {
  const targetEmoji = emoji || '😄'
  const targetBg = bg || '#FFEDD5'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
    <rect width="128" height="128" fill="${targetBg}"/>
    <text x="64" y="96" font-size="70" text-anchor="middle" font-family="-apple-system, system-ui, 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif">${targetEmoji}</text>
  </svg>`
  let base64 = ''
  if (typeof Buffer !== 'undefined') {
    base64 = Buffer.from(svg, 'utf8').toString('base64')
  } else if (typeof btoa === 'function') {
    base64 = btoa(unescape(encodeURIComponent(svg)))
  } else if (typeof wx !== 'undefined' && wx.arrayBufferToBase64) {
    base64 = wx.arrayBufferToBase64(stringToUtf8ArrayBuffer(svg))
  }
  return base64 ? `data:image/svg+xml;base64,${base64}` : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function getRandomEmojiSetup() {
  const emoji = EMOJI_LIST[Math.floor(Math.random() * EMOJI_LIST.length)]
  const bg = BG_COLORS[Math.floor(Math.random() * BG_COLORS.length)]
  const code = Math.random().toString(36).slice(2, 6).toUpperCase()
  const nickname = `萌新${code}`
  const avatar = generateEmojiAvatar(emoji, bg)
  return { emoji, bg, nickname, avatar }
}

function getAppUser() {
  const app = typeof getApp === 'function' ? getApp() : null
  return app && app.userInfo || null
}

function getActiveIdentityId() {
  try {
    return wx.getStorageSync(STORAGE_KEY_ACTIVE_IDENTITY) || ''
  } catch (e) {
    return ''
  }
}

function setActiveIdentityId(identityId) {
  try {
    wx.setStorageSync(STORAGE_KEY_ACTIVE_IDENTITY, identityId || '')
  } catch (e) {}
}

function buildIdentities(user) {
  if (!user) return { primary: null, masks: [], all: [] }
  const primary = {
    identityId: user.userId || user._id,
    nickname: user.userinfo && user.userinfo.username || '校园用户',
    avatar: user.userinfo && user.userinfo.userphoto || '/images/message/touxiang1.png',
    isPrimary: true,
    postCount: Array.isArray(user.wenzhang) ? user.wenzhang.length : 0,
    commentCount: Array.isArray(user.pinglunguode) ? user.pinglunguode.length : 0
  }
  const masks = (Array.isArray(user.masks) ? user.masks : []).map(m => ({
    identityId: m.identityId,
    nickname: m.nickname || '马甲用户',
    avatar: m.avatar || '/images/message/touxiang1.png',
    isPrimary: false,
    createdAt: m.createdAt
  }))
  return {
    primary,
    masks,
    all: [primary, ...masks]
  }
}

function getActiveIdentity(userOverride) {
  const user = userOverride || getAppUser()
  const { primary, masks, all } = buildIdentities(user)
  if (!primary) return null
  const currentId = getActiveIdentityId()
  const matched = all.find(item => item.identityId === currentId)
  return matched || primary
}

let _lastFetchTime = 0
let _inFlightFetchPromise = null
let _cachedUserId = ''
const IDENTITY_CACHE_TTL = 15 * 60 * 1000 // 15 分钟缓存有效期（本机增删马甲时立即失效）

function clearIdentityCache() {
  _lastFetchTime = 0
  _inFlightFetchPromise = null
  _cachedUserId = ''
}

function resetUserIdentities() {
  clearIdentityCache()
  setActiveIdentityId('')
}

async function fetchMyIdentities(force = false) {
  const now = Date.now()
  const app = typeof getApp === 'function' ? getApp() : null
  const currentUserId = (app && app.userInfo && app.userInfo.userId) || ''

  // 若用户发生变更，清除旧缓存，避免跨用户串号
  if (_cachedUserId && currentUserId && _cachedUserId !== currentUserId) {
    clearIdentityCache()
  }

  const currentMasks = app && app.userInfo && Array.isArray(app.userInfo.masks) ? app.userInfo.masks : null

  if (!force && currentMasks && (now - _lastFetchTime < IDENTITY_CACHE_TTL)) {
    return { success: true, masks: currentMasks, cached: true }
  }

  if (_inFlightFetchPromise) {
    return _inFlightFetchPromise
  }

  _inFlightFetchPromise = (async () => {
    try {
      const res = await callCloudFunction('login', { action: 'getMyIdentities' })
      const liveApp = typeof getApp === 'function' ? getApp() : null
      if (liveApp && liveApp.userInfo) {
        liveApp.userInfo.masks = res.masks || []
      }
      _lastFetchTime = Date.now()
      _cachedUserId = currentUserId
      return res
    } finally {
      _inFlightFetchPromise = null
    }
  })()

  return _inFlightFetchPromise
}

function preloadIdentities() {
  const app = typeof getApp === 'function' ? getApp() : null
  const userId = app && app.userInfo && app.userInfo.userId
  if (!userId) return Promise.resolve(null)
  return fetchMyIdentities(false).catch(err => {
    console.warn('[identity-service] 预加载马甲列表失败（静默降级）:', err)
    return null
  })
}

async function createMask(nickname, avatar) {
  _lastFetchTime = 0
  const res = await callCloudFunction('login', {
    action: 'createMaskIdentity',
    nickname,
    avatar
  })
  const app = typeof getApp === 'function' ? getApp() : null
  if (app && app.userInfo) {
    app.userInfo.masks = res.masks || []
    _cachedUserId = app.userInfo.userId || ''
  }
  if (res.mask && res.mask.identityId) {
    setActiveIdentityId(res.mask.identityId)
  }
  _lastFetchTime = Date.now()
  return res
}

async function deleteMask(identityId) {
  _lastFetchTime = 0
  const res = await callCloudFunction('login', {
    action: 'deleteMaskIdentity',
    identityId
  })
  const app = typeof getApp === 'function' ? getApp() : null
  if (app && app.userInfo) {
    app.userInfo.masks = res.masks || []
    _cachedUserId = app.userInfo.userId || ''
  }
  if (getActiveIdentityId() === identityId) {
    setActiveIdentityId('')
  }
  _lastFetchTime = Date.now()
  return res
}

module.exports = {
  EMOJI_LIST,
  BG_COLORS,
  generateEmojiAvatar,
  getRandomEmojiSetup,
  getActiveIdentityId,
  setActiveIdentityId,
  buildIdentities,
  getActiveIdentity,
  fetchMyIdentities,
  clearIdentityCache,
  resetUserIdentities,
  preloadIdentities,
  createMask,
  deleteMask
}

