const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const source = fs.readFileSync(path.join(__dirname, '../miniprogram/services/admin-service.js'), 'utf8')

test('login context is shared across pages and browsing schools; writes never use the cache', async () => {
  const calls = []
  let browsingSchool = 'A'
  const app = { userInfo: { userId: 'user-a' }, getCurrentSchoolId: () => browsingSchool }
  const module = { exports: {} }
  vm.runInNewContext(source, { module, Date, Map, Promise, getApp: () => app,
    require: name => name === '../utils/cloud-call' ? {
      callCloudFunction: async (name, event) => {
        calls.push([name, event.action, event.schoolId])
        return { role: 'big_host', v2: { schools: [{ schoolId: event.schoolId, role: 'big_host' }] } }
      }
    } : null })
  const service = module.exports
  await Promise.all([service.getContextCached(), service.getContextCached()])
  browsingSchool = 'B'
  await service.getContextCached()
  assert.equal(calls.filter(([, action]) => action === 'getContext').length, 1)
  assert.equal(calls[0][2], '')
  await service.getContextCached('B')
  assert.equal(calls.filter(([, action]) => action === 'getContext').length, 2)
  await service.adminAction('hideHostPost', { postId: 'post-a', schoolId: 'A' })
  assert.equal(calls.filter(([, action]) => action === 'hideHostPost').length, 1)
  app.userInfo.userId = 'user-b'
  await service.getContextCached()
  assert.equal(calls.filter(([, action]) => action === 'getContext').length, 3)
})
