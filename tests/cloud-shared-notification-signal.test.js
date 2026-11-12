const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const signal = require('../scripts/cloud-shared/notification-signal')

const ROOT = path.resolve(__dirname, '..')

function createDb(options = {}) {
  const state = {
    signalExists: options.signalExists !== false,
    userDoc: options.userDoc === undefined ? { _id: 'u-doc', userId: 'usr_a', _openid: 'openid_a' } : options.userDoc,
    updateResults: Array.isArray(options.updateResults) ? options.updateResults.slice() : null,
    updateResult: options.updateResult || { stats: { updated: 1 } }
  }
  const calls = { update: 0, docGet: 0, add: 0, usersDocGet: 0, usersWhere: 0 }

  const db = {
    command: { inc: value => ({ $inc: value }) },
    collection(name) {
      if (name === 'users') {
        return {
          doc: () => ({
            get: async () => {
              calls.usersDocGet += 1
              if (!state.userDoc) throw new Error('DOC_NOT_FOUND')
              return { data: state.userDoc }
            }
          }),
          where: () => ({
            limit: () => ({
              get: async () => {
                calls.usersWhere += 1
                return { data: state.userDoc ? [state.userDoc] : [] }
              }
            })
          })
        }
      }
      return {
        doc: id => ({
          get: async () => {
            calls.docGet += 1
            if (!state.signalExists) throw new Error('DOC_NOT_FOUND')
            return { data: { _id: id } }
          },
          update: async () => {
            calls.update += 1
            if (state.updateResults && state.updateResults.length) {
              const next = state.updateResults.shift()
              if (next instanceof Error) throw next
              return next
            }
            if (state.updateResult instanceof Error) throw state.updateResult
            return state.updateResult
          }
        }),
        add: async ({ data }) => {
          calls.add += 1
          if (options.addFails) throw new Error('DUPLICATE_KEY')
          state.signalExists = true
          return { _id: data._id }
        }
      }
    }
  }

  return { db, calls, state }
}

test('bumpForUser：正常路径只写一次，不额外读文档', async () => {
  const { db, calls } = createDb()
  assert.equal(await signal.bumpForUser(db, { userId: 'usr_a' }), true)
  assert.equal(calls.update, 1)
  assert.equal(calls.docGet, 0)
  assert.equal(calls.add, 0)
})

test('bumpForUser：SDK 明确返回 updated=0 时补建信号并重试（原 fbpl 行为）', async () => {
  const { db, calls } = createDb({ signalExists: false, updateResults: [{ stats: { updated: 0 } }, { stats: { updated: 1 } }] })
  assert.equal(await signal.bumpForUser(db, { userId: 'usr_a', _openid: 'openid_a' }), true)
  assert.equal(calls.add, 1, '缺失时应补建信号文档')
  assert.equal(calls.update, 2, '补建后应重试一次 update')
})

test('bumpForUser：update 抛错时补建信号并重试', async () => {
  const { db, calls } = createDb({ signalExists: true, updateResults: [new Error('TRANSIENT'), { stats: { updated: 1 } }] })
  assert.equal(await signal.bumpForUser(db, { userId: 'usr_a', _openid: 'openid_a' }), true)
  assert.equal(calls.update, 2)
  assert.equal(calls.docGet, 1, '重试前应确认信号文档存在')
})

test('bumpForUser：SDK 未返回 stats 时按成功处理（兼容旧行为与测试桩）', async () => {
  const { db, calls } = createDb({ updateResult: {} })
  assert.equal(await signal.bumpForUser(db, { userId: 'usr_a' }), true)
  assert.equal(calls.update, 1)
  assert.equal(calls.add, 0)
})

test('bumpForUser：无 userId 或 db 时安全返回 false', async () => {
  const { db } = createDb()
  assert.equal(await signal.bumpForUser(db, null), false)
  assert.equal(await signal.bumpForUser(db, {}), false)
  assert.equal(await signal.bumpForUser(null, { userId: 'usr_a' }), false)
})

test('bumpForDocumentId / bumpForOpenId：能解析用户并写入信号', async () => {
  const byDoc = createDb()
  assert.equal(await signal.bumpForDocumentId(byDoc.db, 'u-doc'), true)
  assert.equal(byDoc.calls.usersDocGet, 1)
  assert.equal(byDoc.calls.update, 1)

  const byOpenid = createDb()
  assert.equal(await signal.bumpForOpenId(byOpenid.db, 'openid_a'), true)
  assert.equal(byOpenid.calls.usersWhere, 1)
  assert.equal(byOpenid.calls.update, 1)

  assert.equal(await signal.bumpForOpenId(byOpenid.db, ''), false)
  assert.equal(await signal.bumpForDocumentId(byOpenid.db, ''), false)
})

test('bumpForOpenId：查不到用户时返回 false，不误写', async () => {
  const { db, calls } = createDb({ userDoc: null })
  assert.equal(await signal.bumpForOpenId(db, 'openid_missing'), false)
  assert.equal(calls.update, 0)
})

test('ensureSignal：缺 userId/_openid 时返回 false；并发重复创建时回退读取', async () => {
  const { db } = createDb()
  assert.equal(await signal.ensureSignal(db, { userId: 'usr_a' }), false)

  const concurrent = createDb({ signalExists: false, addFails: true })
  // add 失败后再次读取：仍不存在 -> false
  assert.equal(await signal.ensureSignal(concurrent.db, { userId: 'usr_a', _openid: 'openid_a' }), false)
})

test('6 个云函数 lib/notification-signal.js 必须与源文件完全一致', () => {
  const source = fs.readFileSync(path.join(ROOT, 'scripts/cloud-shared/notification-signal.js'), 'utf8')
  const targets = [
    'cloudfunctions/adminAction/lib/notification-signal.js',
    'cloudfunctions/dianzan/lib/notification-signal.js',
    'cloudfunctions/fbpl/lib/notification-signal.js',
    'cloudfunctions/jubao/lib/notification-signal.js',
    'cloudfunctions/login/lib/notification-signal.js',
    'cloudfunctions/ordernotice/lib/notification-signal.js'
  ]
  for (const rel of targets) {
    const file = path.join(ROOT, rel)
    assert.ok(fs.existsSync(file), `${rel} 缺失，请执行 node scripts/sync-cloud-shared.js`)
    assert.equal(fs.readFileSync(file, 'utf8'), source, `${rel} 与源文件不一致，请执行 node scripts/sync-cloud-shared.js`)
  }
})
