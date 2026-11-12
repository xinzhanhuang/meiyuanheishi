const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

function loadGetPhone({ bannedPhone, restriction, phone = '13800138000' }) {
  const updates = []
  const db = {
    command: { or: (list) => list },
    serverDate: () => new Date(),
    collection(name) {
      if (name === 'banned_phones') {
        return {
          doc: (id) => ({
            get: async () => {
              if (!bannedPhone || String(id) !== phone) {
                const err = new Error('document does not exist')
                err.errCode = -1
                throw err
              }
              return { data: Object.assign({ phone, active: true }, bannedPhone) }
            },
            update: async ({ data }) => { updates.push({ name, id, data }) }
          })
        }
      }
      if (name === 'user_restrictions') {
        return {
          doc: (id) => ({
            get: async () => {
              if (!restriction || String(id) !== String(restriction._id)) {
                const err = new Error('document does not exist')
                err.errCode = -1
                throw err
              }
              return { data: restriction }
            }
          })
        }
      }
      if (name === 'users') {
        return {
          where: () => ({ update: async ({ data }) => { updates.push({ name: 'users', data }) } })
        }
      }
      throw new Error('unexpected collection: ' + name)
    }
  }
  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => db,
    getWXContext: () => ({ OPENID: 'openid_1' }),
    openapi: {
      phonenumber: {
        getPhoneNumber: async () => ({ phoneInfo: { purePhoneNumber: phone } })
      }
    }
  }
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloud
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    const fnPath = path.resolve(__dirname, '../cloudfunctions/getphone/index.js')
    delete require.cache[fnPath]
    return { mod: require(fnPath), updates }
  } finally {
    Module._load = originalLoad
  }
}

test('被封禁手机号重新注册时拒绝绑定并提示停用', async () => {
  const { mod, updates } = loadGetPhone({
    bannedPhone: { restrictionId: 'r_global' },
    restriction: { _id: 'r_global', active: true, type: 'global_ban', expiresAt: null }
  })
  const res = await mod.main({ code: 'code_1' })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'PHONE_BANNED')
  assert.match(res.errMsg, /已被停用/)
  assert.equal(updates.filter(item => item.name === 'users').length, 0, '被封手机号不得写入 users')
})

test('关联的全平台封禁已解除时允许绑定并释放手机号黑名单', async () => {
  const { mod, updates } = loadGetPhone({
    bannedPhone: { restrictionId: 'r_global' },
    restriction: { _id: 'r_global', active: false, type: 'global_ban', expiresAt: null }
  })
  const res = await mod.main({ code: 'code_1' })
  assert.equal(res.success, true)
  assert.equal(updates.some(item => item.name === 'banned_phones' && item.data.active === false), true)
  assert.equal(updates.some(item => item.name === 'users'), true)
})

test('未命中黑名单的手机号正常绑定', async () => {
  const { mod, updates } = loadGetPhone({ bannedPhone: null })
  const res = await mod.main({ code: 'code_1' })
  assert.equal(res.success, true)
  assert.equal(res.phone, '13800138000')
  assert.equal(updates.some(item => item.name === 'users'), true)
})
