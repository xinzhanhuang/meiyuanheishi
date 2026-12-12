const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('用户资料保存、主页展示及校园认证综合测试', async (t) => {
  await t.test('1. 云函数 publicUserView 与 userUpdatesView 必须包含 hometown 与 consciousnessCodes 白名单', () => {
    const loginFilePath = path.join(__dirname, '../cloudfunctions/login/index.js')
    const content = fs.readFileSync(loginFilePath, 'utf8')

    // 检查 publicUserView 中的白名单
    assert.match(content, /'hometown',\s*'consciousnessCodes'/, 'publicUserView 必须包含 hometown 与 consciousnessCodes')
    // 检查 updateProfile 的返回值，确保不是隐式 undefined
    assert.match(content, /return\s*\{\s*success:\s*true,\s*action:\s*event\.action/s, 'updateProfile 必须显式 return success: true')
  })

  await t.test('2. ID 生成规则固定为 8 位数', () => {
    const identityFilePath = path.join(__dirname, '../cloudfunctions/login/identity.js')
    const content = fs.readFileSync(identityFilePath, 'utf8')

    // 10000000 + (num % 90000000)
    assert.match(content, /10000000\s*\+\s*\(.*90000000\)/, 'ID 生成区间必须为 10000000~99999999')
    assert.ok(content.includes('/^\\d{8}$/'), 'ID 正则校验必须是 8 位数字')
  })

  await t.test('3. 主页 user-home.wxml 支持按需展示学院及在读/毕业胶囊', () => {
    const userHomeWxml = path.join(__dirname, '../miniprogram/pages/user-home/user-home.wxml')
    const content = fs.readFileSync(userHomeWxml, 'utf8')

    assert.match(content, /class="school-capsule"/, 'user-home.wxml 昵称下方展示学院与学籍状态胶囊')
  })

  await t.test('4. 校园认证页底部按钮左右拉满并上下居中', () => {
    const authWxml = path.join(__dirname, '../miniprogram/pages/my/campus-auth/campus-auth.wxml')
    const authWxss = path.join(__dirname, '../miniprogram/pages/my/campus-auth/campus-auth.wxss')
    const wxmlContent = fs.readFileSync(authWxml, 'utf8')
    const wxssContent = fs.readFileSync(authWxss, 'utf8')

    // 验证按钮改用 view 彻底摆脱微信原生 button 184px 限制
    assert.match(wxmlContent, /<view class="primary-capsule-btn" bindtap="toStep2">下一步<\/view>/, '下一步按钮应为 view.primary-capsule-btn')
    assert.match(wxmlContent, /<view class="primary-capsule-btn" bindtap="toStep3">同意，下一步<\/view>/, '同意下一步按钮应为 view.primary-capsule-btn')
    assert.match(wxmlContent, /<view class="primary-capsule-btn [^"]*" bindtap="onFinishAuth">/, '完成认证按钮应为 view.primary-capsule-btn')

    // 验证样式 100% 拉满与上下居中
    assert.match(wxssContent, /width:\s*100%\s*!important;/, 'primary-capsule-btn 必须设置 100% 宽度拉满')
    assert.match(wxssContent, /align-items:\s*center\s*!important;/, 'primary-capsule-btn 必须居中')
    assert.match(wxssContent, /justify-content:\s*center\s*!important;/, 'primary-capsule-btn 必须居中')
  })

  await t.test('5. 个人资料页通过独立「个人意识代码」页保存性别、家乡与意识代码', () => {
    const setWxml = path.join(__dirname, '../miniprogram/pages/my/set/set.wxml')
    const ccJs = path.join(__dirname, '../miniprogram/pages/my/consciousness-code/consciousness-code.js')
    const wxmlContent = fs.readFileSync(setWxml, 'utf8')
    const ccJsContent = fs.readFileSync(ccJs, 'utf8')

    assert.match(wxmlContent, /bindtap="openConsciousnessCodePage"/, 'set.wxml 入口跳转个人意识代码独立页')
    assert.match(ccJsContent, /async onSave\(\)\s*\{/, 'consciousness-code.js 必须实现 onSave')
  })

  await t.test('6. 昵称旁去除性格标签，性格与家乡标签群仅在个人主页展示', () => {
    const wdWxml = path.join(__dirname, '../miniprogram/pages/my/wd/wd.wxml')
    const wdContent = fs.readFileSync(wdWxml, 'utf8')
    assert.doesNotMatch(wdContent, /class="wd-mbti-pill"/, '我的页面不得展示 MBTI')
    assert.doesNotMatch(wdContent, /class="wd-hometown-pill"/, '我的页面不得展示家乡')

    const userHomeWxml = path.join(__dirname, '../miniprogram/pages/user-home/user-home.wxml')
    const userHomeContent = fs.readFileSync(userHomeWxml, 'utf8')
    assert.doesNotMatch(userHomeContent, /class="name-mbti-badge"/, '个人主页昵称旁去除 MBTI 徽章')
    assert.match(userHomeContent, /class="cc-profile-card"/, '个人主页必须展示独立个人意识代码卡片')
    assert.match(userHomeContent, /class="profile-hometown-pill"/, '个人主页必须展示家乡标签')
  })
})
