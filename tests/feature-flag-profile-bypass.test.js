const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('特性开关: 开发测试模式放开手机号/资料严格拦截与微信接口容错', async (t) => {
  const configPath = path.join(__dirname, '../miniprogram/config/app-config.js')
  const appConfig = require('../miniprogram/config/app-config')
  const userService = require('../miniprogram/services/user-service')

  await t.test('1. app-config.js 默认开启正式严格资料校验 (ENABLE_STRICT_PROFILE_CHECK === true)', () => {
    assert.equal(typeof appConfig, 'object', 'app-config 必须是对象')
    assert.equal(appConfig.ENABLE_STRICT_PROFILE_CHECK, true, '线上正式模式必须开启严格资料校验')
    assert.equal(appConfig.ENABLE_STRICT_CONTENT_SECURITY, false, '微信安全审核默认容错')
  })

  await t.test('2. userService.checkRequiredProfile 显式传入 strict: false 时对空用户直接返回 isComplete: true', () => {
    // 模拟一个新进来的空白用户（无头像、无自定义昵称、无电话）
    const blankUser = {
      userinfo: {
        username: '微信用户',
        userphoto: '/images/message/touxiang1.png'
      }
    }
    const res = userService.checkRequiredProfile(blankUser, '', { strict: false })
    assert.equal(res.isComplete, true, '显式免拦截模式下必须直接放行')
    assert.equal(res.isStrict, false, 'isStrict 必须标记为 false')
    assert.equal(res.strictComplete, false, '底层的严格完整度仍准确标记缺失')
    assert.ok(res.missing.length > 0, '缺失项列表仍可供展示参考')
  })

  await t.test('3. userService.checkRequiredProfile 显式指定 strict: true 时瞬间恢复严格拦截', () => {
    const blankUser = {}
    const res = userService.checkRequiredProfile(blankUser, '', { strict: true })
    assert.equal(res.isComplete, false, '严格模式下必须拦截')
    assert.equal(res.isStrict, true, 'isStrict 必须为 true')
    assert.ok(res.missing.includes('头像'))
    assert.ok(res.missing.includes('手机号'))
  })

  await t.test('4. set.js 必须具备 promptManualPhoneInput 手动输入手机号兜底', () => {
    const setJsPath = path.join(__dirname, '../miniprogram/pages/my/set/set.js')
    const content = fs.readFileSync(setJsPath, 'utf8')
    assert.ok(content.includes('promptManualPhoneInput'), '必须提供 promptManualPhoneInput 方法')
    assert.ok(content.includes('FEATURE_FLAG: STRICT_PROFILE_CHECK'), '必须具备特性开关标准注释')
  })

  await t.test('5. post-submit-flow.js 必须自动保全 snapshot.userInfo.userId 防止云存储路径异常', () => {
    const postSubmitPath = path.join(__dirname, '../miniprogram/package-post/utils/post-submit-flow.js')
    const content = fs.readFileSync(postSubmitPath, 'utf8')
    assert.ok(content.includes('resolvedUserId'), '必须具备 resolvedUserId 兜底')
    assert.ok(content.includes('userId:'), 'snapshot.userInfo 必须显式携带 userId')
  })
})
