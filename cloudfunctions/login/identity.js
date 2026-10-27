const crypto = require('crypto')

function newUserId() {
  const buf = crypto.randomBytes(4)
  const num = buf.readUInt32BE(0)
  return String(10000000 + (num % 90000000))
}

function isUserId(value) {
  return typeof value === 'string' && (/^\d{8}$/.test(value) || /^usr_[0-9a-zA-Z_-]+$/.test(value))
}

// The document key only makes concurrent first visits by one WeChat account idempotent.
// It is never used as the permanent business userId.
function newUserDocumentId(openid) {
  return 'wx_' + crypto.createHash('sha256').update(openid).digest('hex')
}

async function reserveUserId(db, userDocumentId) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = newUserId()
    const existing = await db.collection('users').where({ userId: candidate }).limit(1).get()
    if (existing.data && existing.data.length) continue
    let result
    try {
      result = await db.runTransaction(async transaction => {
        const current = await transaction.collection('users').doc(userDocumentId).get()
        if (current.data.userId) return current.data.userId
        const now = Date.now()
        await transaction.collection('users').doc(userDocumentId).update({
          data: { userId: candidate, createdAt: current.data.createdAt || now, updatedAt: now }
        })
        return candidate
      })
    } catch (error) {
      const conflict = await db.collection('users').where({ userId: candidate }).limit(1).get()
      if (conflict.data && conflict.data.length) continue
      throw error
    }
    if (result) return result
  }
  throw new Error('USER_ID_GENERATION_FAILED')
}

module.exports = { newUserId, newUserDocumentId, reserveUserId, isUserId }
