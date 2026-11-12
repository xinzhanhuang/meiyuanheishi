const test = require('node:test')
const assert = require('node:assert/strict')

const { newNotificationId, buildNotification, pushNotification, pushNotificationByOpenId } = require('../scripts/cloud-shared/notification-write')

function fakeDb() {
  const calls = []
  const command = {
    push: (value) => ({ $push: value })
  }
  const makeDoc = (id) => ({
    update: async ({ data }) => { calls.push({ kind: 'doc', id, data }) }
  })
  const db = {
    command,
    collection: (name) => ({
      doc: (id) => makeDoc(id),
      where: (query) => ({ update: async ({ data }) => { calls.push({ kind: 'where', query, data }) } })
    })
  }
  return { db, calls }
}

test('buildNotification 只在缺失时补齐 id / time，已提供时保持原值', () => {
  const withValues = buildNotification({ id: 'fixed', time: 123, type: 'dianzan' })
  assert.deepEqual(withValues, { id: 'fixed', time: 123, type: 'dianzan' })

  const generated = buildNotification({ type: 'dianzan' })
  assert.equal(typeof generated.id, 'string')
  assert.ok(generated.id.length > 0)
  assert.ok(Number.isFinite(generated.time))
})

test('newNotificationId 生成不重复的字符串 ID', () => {
  const ids = new Set(Array.from({ length: 200 }, () => newNotificationId()))
  assert.equal(ids.size, 200)
})

test('pushNotification 按字段 push 到指定用户文档', async () => {
  const { db, calls } = fakeDb()
  const ok = await pushNotification(db.collection, 'user_doc_1', 'dzmessage', { id: 'n1' }, db.command)
  assert.equal(ok, true)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0], { kind: 'doc', id: 'user_doc_1', data: { dzmessage: { $push: { each: [{ id: 'n1' }], slice: -99 } } } })
})

test('pushNotificationByOpenId 通过 _openid 定位用户', async () => {
  const { db, calls } = fakeDb()
  const ok = await pushNotificationByOpenId(db, 'openid_1', 'message', { id: 'n2' }, db.command)
  assert.equal(ok, true)
  assert.equal(calls[0].kind, 'where')
  assert.deepEqual(calls[0].query, { _openid: 'openid_1' })
  assert.deepEqual(calls[0].data, { message: { $push: { each: [{ id: 'n2' }], slice: -99 } } })
})

test('缺少必要参数时返回 false 且不写库', async () => {
  const { db, calls } = fakeDb()
  assert.equal(await pushNotification(db.collection, '', 'message', { id: 'x' }, db.command), false)
  assert.equal(await pushNotificationByOpenId(db, '', 'message', { id: 'x' }, db.command), false)
  assert.equal(calls.length, 0)
})
