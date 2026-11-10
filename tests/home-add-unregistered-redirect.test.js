const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('首页发帖加号未注册直接跳转个人信息页面与发帖草稿保留测试', async (t) => {
  const indexJsPath = path.join(__dirname, '../miniprogram/pages/index/index.js')
  const indexJsContent = fs.readFileSync(indexJsPath, 'utf8')

  await t.test('1. index.js 必须引入 userService', () => {
    assert.match(indexJsContent, /const\s+userService\s*=\s*require\(['"]\.\.\/\.\.\/services\/user-service['"]\)/, 'index.js 必须引入 user-service')
  })

  await t.test('2. add() 点击加号时必须判断资料完整性，未完善直接 navigateTo 到 /pages/my/set/set', () => {
    assert.match(indexJsContent, /add\(\)\s*\{[\s\S]*?checkRequiredProfile/, 'add() 方法内必须调用 checkRequiredProfile 检查必填项')
    assert.match(indexJsContent, /wx\.navigateTo\s*\(\s*\{\s*url:\s*['"]\/pages\/my\/set\/set['"]\s*\}\s*\)/, '资料未完善时必须直接 navigateTo 到 /pages/my/set/set')
  })

  await t.test('3. addnews() 与 neworder() 也必须做防守校验，未注册统一跳转至个人信息页面', () => {
    assert.match(indexJsContent, /addnews\(\)\s*\{[\s\S]*?checkRequiredProfile/, 'addnews() 必须调用 checkRequiredProfile 校验')
    assert.match(indexJsContent, /neworder\(\)\s*\{[\s\S]*?checkRequiredProfile/, 'neworder() 必须调用 checkRequiredProfile 校验')
  })

  await t.test('4. post.js 发帖未完善资料拦截时必须自动保存草稿', () => {
    const postJsPath = path.join(__dirname, '../miniprogram/package-post/pages/post/post.js')
    const postJsContent = fs.readFileSync(postJsPath, 'utf8')
    assert.match(postJsContent, /postService\.saveDraft\('post'/, 'post.js 拦截资料未完善前必须自动暂存草稿')
  })

  await t.test('5. checkRequiredProfile 必须支持 hasPhone 或 registrationCompleted 脱敏识别已绑定手机用户', () => {
    const userService = require('../miniprogram/services/user-service')
    // 用户即使手机号被脱敏未传明文，但只要有 hasPhone 或 registrationCompleted，就不应报错“缺少电话”
    const userWithFlag = {
      userinfo: {
        userphoto: 'cloud://test/avatar.png',
        username: '真实用户'
      },
      schoolId: 'tjarts',
      hasPhone: true,
      registrationCompleted: true
    }
    const res = userService.checkRequiredProfile(userWithFlag)
    assert.equal(res.isComplete, true, '已完成注册或有 hasPhone 的用户必须判断完整')
    assert.equal(res.hasPhone, true, 'hasPhone 必须为 true')
    assert.equal(res.missing.length, 0, '不应有任何缺失项')
  })
})
