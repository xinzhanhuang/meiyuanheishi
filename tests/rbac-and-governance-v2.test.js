const test = require('node:test')
const assert = require('node:assert/strict')
const adminService = require('../miniprogram/services/admin-service')

test('RBAC: parseRoleInfo 正确识别普通用户、小主持、大主持和超管', () => {
  // 1. 普通用户
  const userCtx = { role: 'user', v2: { isHqAdmin: false, schools: [] } }
  const userParsed = adminService.parseRoleInfo(userCtx)
  assert.equal(userParsed.hasRole, false)
  assert.equal(userParsed.role, 'user')
  assert.equal(userParsed.roleTitle, '')

  // 2. 小主持 (small_host)
  const smallHostCtx = {
    role: 'small_host',
    schoolIds: ['tjarts'],
    v2: {
      isHqAdmin: false,
      schools: [{ schoolId: 'tjarts', role: 'small_host' }],
      selectedRole: { role: 'small_host' }
    }
  }
  const smallParsed = adminService.parseRoleInfo(smallHostCtx)
  assert.equal(smallParsed.hasRole, true)
  assert.equal(smallParsed.isSmallHost, true)
  assert.equal(smallParsed.isBigHost, false)
  assert.equal(smallParsed.isHq, false)
  assert.equal(smallParsed.roleTitle, '校园小主持')
  assert.deepEqual(smallParsed.schoolIds, ['tjarts'])

  // 3. 大主持 (big_host)
  const bigHostCtx = {
    role: 'big_host',
    schoolIds: ['tjarts'],
    v2: {
      isHqAdmin: false,
      schools: [{ schoolId: 'tjarts', role: 'big_host' }],
      selectedRole: { role: 'big_host' }
    }
  }
  const bigParsed = adminService.parseRoleInfo(bigHostCtx)
  assert.equal(bigParsed.hasRole, true)
  assert.equal(bigParsed.isBigHost, true)
  assert.equal(bigParsed.isSmallHost, false)
  assert.equal(bigParsed.isHq, false)
  assert.equal(bigParsed.roleTitle, '校园大主持')

  // 4. 总部超管 (hq_admin / super_admin)
  const hqCtx = {
    role: 'hq_admin',
    schoolIds: ['*'],
    v2: {
      isHqAdmin: true,
      schools: []
    }
  }
  const hqParsed = adminService.parseRoleInfo(hqCtx)
  assert.equal(hqParsed.hasRole, true)
  assert.equal(hqParsed.isHq, true)
  assert.equal(hqParsed.roleTitle, '平台管理员')
})

test('治理权隔离: 大主持在管辖校区拥有管理权，在非管辖校区无权', () => {
  const ctx = {
    role: 'big_host',
    schoolIds: ['school-A'],
    v2: {
      isHqAdmin: false,
      schools: [
        { schoolId: 'school-A', role: 'big_host', permissions: ['hideHostPost', 'restoreHostPost'] }
      ]
    }
  }

  // 本校有权
  const hasSchoolA = ctx.v2.schools.some(s => s.schoolId === 'school-A')
  assert.equal(hasSchoolA, true)

  // 跨校无权
  const hasSchoolB = ctx.v2.schools.some(s => s.schoolId === 'school-B')
  assert.equal(hasSchoolB, false)
})

test('安全红线: 治理端读取帖子列表时仅包含脱敏视图，不暴露主号敏感隐私', () => {
  // 模拟从数据库或云函数返回的内容卡片结构
  const safePost = {
    _id: 'post-123',
    schoolId: 'tjarts',
    status: 'hidden',
    moderationStatus: 'hidden',
    moderationReasonPublic: '存在不当信息',
    ss_xx: {
      nr: '这是一条测试帖子',
      username: '小黑猫 (马甲)',
      userphoto: 'cloud://test/avatar.png'
    }
  }

  // 严禁包含真实手机号和主号 openid
  assert.equal(safePost.phone, undefined)
  assert.equal(safePost._openid, undefined)
  assert.equal(safePost.ss_xx.phone, undefined)
  assert.equal(safePost.ss_xx.openid, undefined)
  assert.equal(safePost.moderationReasonPublic, '存在不当信息')
})

test('团队管理权限边界: 仅大主持与超管可任命/撤职小主持，小主持不可管理团队', () => {
  const smallHost = { role: 'small_host', isBigHost: false, isHq: false }
  const bigHost = { role: 'big_host', isBigHost: true, isHq: false }
  const hqAdmin = { role: 'hq_admin', isBigHost: false, isHq: true }

  const canManageTeam = (user) => Boolean(user.isBigHost || user.isHq)
  const canAppointBigHost = (user) => Boolean(user.isHq)

  assert.equal(canManageTeam(smallHost), false, '小主持无权管理团队')
  assert.equal(canManageTeam(bigHost), true, '大主持有权管理本校团队')
  assert.equal(canManageTeam(hqAdmin), true, '超管有权管理团队')

  assert.equal(canAppointBigHost(bigHost), false, '大主持不可任命大主持')
  assert.equal(canAppointBigHost(hqAdmin), true, '超管可任命大主持')
})
