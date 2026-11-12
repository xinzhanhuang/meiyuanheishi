const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const auth = require('../scripts/cloud-shared/auth')

const ROOT = path.resolve(__dirname, '..')
const NOW = 1_700_000_000_000
const V2_BASE = {
  userId: 'usr_a',
  role: 'big_host',
  schoolId: 'S1',
  active: true,
  schemaVersion: 2,
  subjectIdType: 'userId'
}

function grant(patch) {
  return Object.assign({}, V2_BASE, patch)
}

function createDb(records) {
  return {
    collection() {
      return {
        where() {
          return {
            limit() {
              return {
                get: async () => ({ data: records })
              }
            }
          }
        }
      }
    }
  }
}

test('grantIsActive：v2 授权的时间与撤销字段全部生效', () => {
  assert.equal(auth.grantIsActive(grant(), 'usr_a', NOW), true, '正常 v2 授权应通过')
  assert.equal(auth.grantIsActive(grant({ active: false }), 'usr_a', NOW), false, 'active=false 必须拒绝')
  assert.equal(auth.grantIsActive(grant({ revokedAt: NOW - 1 }), 'usr_a', NOW), false, '已撤销必须拒绝')
  assert.equal(auth.grantIsActive(grant({ expiresAt: NOW - 1 }), 'usr_a', NOW), false, '已过期必须拒绝')
  assert.equal(auth.grantIsActive(grant({ expiresAt: NOW + 1 }), 'usr_a', NOW), true, '未过期应通过')
  assert.equal(auth.grantIsActive(grant({ startsAt: NOW + 1 }), 'usr_a', NOW), false, '未生效必须拒绝')
  assert.equal(auth.grantIsActive(grant({ expiresAt: 'oops' }), 'usr_a', NOW), false, '非法时间必须拒绝')
})

test('grantIsActive：v2 记录必须使用 userId 主键且不得使用 schoolIds', () => {
  assert.equal(auth.grantIsActive(grant({ subjectIdType: '_id' }), 'usr_a', NOW), false)
  assert.equal(auth.grantIsActive(grant({ schoolIds: ['S1'] }), 'usr_a', NOW), false)
  assert.equal(auth.grantIsActive(grant({ role: 'super_admin' }), 'usr_a', NOW), false, '未知角色必须拒绝')
  assert.equal(auth.grantIsActive(grant(), 'usr_b', NOW), false, 'userId 不匹配必须拒绝')
})

test('grantIsActive：legacy 记录（无 schemaVersion）保持兼容但同样校验过期/撤销', () => {
  const legacy = { userId: 'usr_a', role: 'big_host', schoolId: 'S1', active: true }
  assert.equal(auth.grantIsActive(legacy, 'usr_a', NOW), true)
  assert.equal(auth.grantIsActive(Object.assign({}, legacy, { expiresAt: NOW - 1 }), 'usr_a', NOW), false)
  assert.equal(auth.grantIsActive(Object.assign({}, legacy, { revokedAt: NOW - 1 }), 'usr_a', NOW), false)
})

test('grantCoversSchool：总部覆盖全校，其它角色只覆盖本校', () => {
  assert.equal(auth.grantCoversSchool(grant({ role: 'hq_admin', schoolId: '*' }), 'S9'), true)
  assert.equal(auth.grantCoversSchool(grant({ role: 'hq_admin', schoolId: 'S1' }), 'S1'), true)
  assert.equal(auth.grantCoversSchool(grant({ role: 'hq_admin', schoolId: 'S1' }), 'S2'), false)
  assert.equal(auth.grantCoversSchool(grant(), 'S1'), true)
  assert.equal(auth.grantCoversSchool(grant(), 'S2'), false)
  assert.equal(auth.grantCoversSchool(grant(), ''), false)
})

test('grantCoversSchool：legacy scopeSchoolId 兼容，v2 记录忽略该字段', () => {
  const legacy = { userId: 'usr_a', role: 'small_host', schoolId: 'S1', active: true, scopeSchoolId: '*' }
  assert.equal(auth.grantCoversSchool(legacy, 'S2'), true, 'legacy scopeSchoolId=* 保持历史行为')
  const v2 = grant({ scopeSchoolId: '*' })
  assert.equal(auth.grantCoversSchool(v2, 'S2'), false, 'v2 记录不得靠 scopeSchoolId 越权')
})

test('isAdminForSchool / isHqAdmin：走数据库时同样拒绝过期授权', async () => {
  const activeDb = createDb([grant()])
  assert.equal(await auth.isAdminForSchool(activeDb, 'usr_a', 'S1', { now: NOW }), true)
  assert.equal(await auth.isAdminForSchool(activeDb, 'usr_a', 'S2', { now: NOW }), false)

  const expiredDb = createDb([grant({ expiresAt: NOW - 1 })])
  assert.equal(await auth.isAdminForSchool(expiredDb, 'usr_a', 'S1', { now: NOW }), false)

  const emptyDb = createDb([])
  assert.equal(await auth.isAdminForSchool(emptyDb, 'usr_a', 'S1', { now: NOW }), false)
  assert.equal(await auth.isAdminForSchool(emptyDb, '', 'S1', { now: NOW }), false)

  const v2HqDb = createDb([grant({ role: 'hq_admin', schoolId: '*' })])
  assert.equal(await auth.isHqAdmin(v2HqDb, 'usr_a', { now: NOW }), true)

  const malformedV2HqDb = createDb([grant({ role: 'hq_admin', schoolId: 'S1' })])
  assert.equal(await auth.isHqAdmin(malformedV2HqDb, 'usr_a', { now: NOW }), false, 'v2 总部授权必须 schoolId=*')

  const legacyHqDb = createDb([{ userId: 'usr_a', role: 'hq_admin', schoolId: 'S1', active: true }])
  assert.equal(await auth.isHqAdmin(legacyHqDb, 'usr_a', { now: NOW }), true, 'legacy 总部授权保持兼容')
})

test('isAdminForSchool：roles 过滤与 requireV2 严格模式', async () => {
  const bigHostDb = createDb([grant({ role: 'big_host', schoolId: 'S1' })])
  assert.equal(await auth.isAdminForSchool(bigHostDb, 'usr_a', 'S1', { now: NOW }), true)
  assert.equal(await auth.isAdminForSchool(bigHostDb, 'usr_a', 'S1', { now: NOW, roles: ['big_host'] }), true)
  assert.equal(await auth.isAdminForSchool(bigHostDb, 'usr_a', 'S1', { now: NOW, roles: ['hq_admin'] }), false)

  const legacyDb = createDb([{ userId: 'usr_a', role: 'big_host', schoolId: 'S1', active: true }])
  assert.equal(await auth.isAdminForSchool(legacyDb, 'usr_a', 'S1', { now: NOW }), true, '默认兼容 legacy')
  assert.equal(await auth.isAdminForSchool(legacyDb, 'usr_a', 'S1', { now: NOW, requireV2: true }), false, 'requireV2 必须拒绝 legacy')

  // 带具体 schoolId 的 v2 hq 属于脏数据，requireV2 下不得被当作全局管理员
  const dirtyHqDb = createDb([grant({ role: 'hq_admin', schoolId: 'S1' })])
  assert.equal(await auth.isAdminForSchool(dirtyHqDb, 'usr_a', 'S1', { now: NOW, requireV2: true }), false)
})

test('isHqAdmin：exactlyOne 口径与重复授权 fail closed', async () => {
  const single = createDb([grant({ role: 'hq_admin', schoolId: '*' })])
  assert.equal(await auth.isHqAdmin(single, 'usr_a', { now: NOW, exactlyOne: true }), true)

  const duplicated = createDb([
    grant({ role: 'hq_admin', schoolId: '*' }),
    grant({ role: 'hq_admin', schoolId: '*' })
  ])
  assert.equal(await auth.isHqAdmin(duplicated, 'usr_a', { now: NOW }), true)
  assert.equal(await auth.isHqAdmin(duplicated, 'usr_a', { now: NOW, exactlyOne: true }), false, '重复总部授权必须失败关闭')

  const legacyOnly = createDb([{ userId: 'usr_a', role: 'hq_admin', schoolId: 'S1', active: true }])
  assert.equal(await auth.isHqAdmin(legacyOnly, 'usr_a', { now: NOW, requireV2: true }), false, 'requireV2 必须是 v2 记录')
})

test('数据库读取失败时按无权限处理，不抛异常', async () => {
  const brokenDb = { collection() { throw new Error('db down') } }
  assert.deepEqual(await auth.loadGrants(brokenDb, 'usr_a'), [])
  assert.equal(await auth.isAdminForSchool(brokenDb, 'usr_a', 'S1'), false)
  assert.equal(await auth.isHqAdmin(brokenDb, 'usr_a'), false)
})

test('各云函数 lib/auth.js 副本必须与 scripts/cloud-shared/auth.js 完全一致', () => {
  const source = fs.readFileSync(path.join(ROOT, 'scripts/cloud-shared/auth.js'), 'utf8')
  const targets = [
    'cloudfunctions/getComments/lib/auth.js',
    'cloudfunctions/getPublicContent/lib/auth.js',
    'cloudfunctions/delete/lib/auth.js',
    'cloudfunctions/publishPost/lib/auth.js',
    'cloudfunctions/getworkmessage/lib/auth.js',
    'cloudfunctions/aiAutoPost/lib/auth.js'
  ]
  for (const rel of targets) {
    const file = path.join(ROOT, rel)
    assert.ok(fs.existsSync(file), `${rel} 缺失，请执行 node scripts/sync-cloud-shared.js`)
    assert.equal(fs.readFileSync(file, 'utf8'), source, `${rel} 与源文件不一致，请执行 node scripts/sync-cloud-shared.js`)
  }
})
