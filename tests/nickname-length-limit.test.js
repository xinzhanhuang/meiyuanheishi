const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('主账号与马甲昵称长度限制专项：不能超过10个字', async (t) => {
  const root = path.resolve(__dirname, '..')

  await t.test('1. 前端模板 input maxlength 属性严格收敛为 10', () => {
    const postWxml = fs.readFileSync(path.join(root, 'miniprogram/package-post/pages/post/post.wxml'), 'utf8')
    const userHomeWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/user-home/user-home.wxml'), 'utf8')
    const plate2Wxml = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8')
    const setWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/my/set/set.wxml'), 'utf8')

    // 马甲输入框
    assert.ok(postWxml.includes('class="create-mask-input" maxlength="10"'), '发帖页马甲输入框 maxlength 必须为 10')
    assert.ok(userHomeWxml.includes('class="create-mask-input" maxlength="10"'), '个人主页马甲输入框 maxlength 必须为 10')
    assert.ok(plate2Wxml.includes('class="create-mask-input" maxlength="10"'), '详情页马甲输入框 maxlength 必须为 10')

    // 主账号设置资料输入框
    assert.ok(setWxml.includes('class="duo-nickname-input" type="text" value="{{nickname}}" bindinput="onNicknameDirectInput" bindblur="onNicknameBlur" bindconfirm="onNicknameBlur" placeholder="请设置昵称" maxlength="10"'), '主账号行内昵称输入框 maxlength 必须为 10')
    assert.ok(setWxml.includes('class="duo-modal-input" type="text" value="{{tempNickname}}" bindinput="onNicknameInput" placeholder="请输入自定义昵称" maxlength="10"'), '主账号弹窗昵称输入框 maxlength 必须为 10')
    assert.ok(setWxml.includes('{{tempNickname.length || 0}}/10'), '主账号弹窗计数器必须展示 /10')
  })

  await t.test('2. login 云函数对主账号与马甲昵称进行 10 字符截断与保护', async () => {
    const loginPath = path.resolve(__dirname, '../cloudfunctions/login/index.js')
    const loginSource = fs.readFileSync(loginPath, 'utf8')

    // 云函数源码审查
    assert.ok(loginSource.includes("profile.username.trim().slice(0, 10)"), 'updateProfile 必须将 username 截断为至多 10 个字符')
    assert.ok(loginSource.includes("event.nickname.trim().slice(0, 10)"), 'createMaskIdentity 必须将 nickname 截断为至多 10 个字符')
  })

  await t.test('3. set.js 前端脚本严格限制 10 字符输入', () => {
    const setJs = fs.readFileSync(path.join(root, 'miniprogram/pages/my/set/set.js'), 'utf8')
    assert.ok(setJs.includes('.slice(0, 10)'), 'set.js 必须使用 slice(0, 10)')
    assert.ok(!setJs.includes('.slice(0, 12)'), 'set.js 不应再存在 slice(0, 12)')
  })
})
