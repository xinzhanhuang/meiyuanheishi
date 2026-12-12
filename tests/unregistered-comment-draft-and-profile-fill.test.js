const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('资料弹窗回填与新用户评论草稿保留综合测试', async (t) => {
  await t.test('1. 意识代码独立页与 set 页完整回填性别、家乡与意识代码摘要', () => {
    const setJsPath = path.join(__dirname, '../miniprogram/pages/my/set/set.js')
    const ccJsPath = path.join(__dirname, '../miniprogram/pages/my/consciousness-code/consciousness-code.js')
    const setContent = fs.readFileSync(setJsPath, 'utf8')
    const ccContent = fs.readFileSync(ccJsPath, 'utf8')

    assert.match(setContent, /openConsciousnessCodePage\(\)\s*\{/, 'set.js 必须定义 openConsciousnessCodePage')
    assert.match(setContent, /getProfileCardSummary/, 'set.js 必须计算个人意识代码摘要反显')
    assert.match(ccContent, /regionValue:/, 'consciousness-code.js 必须反显省市区联动 regionValue')
    assert.match(ccContent, /getUserCodeIds/, 'consciousness-code.js 必须统一通过 getUserCodeIds 提取已选意识代码')
  })

  await t.test('2. 评论发送前 checkFullLogin 检测未注册，暂停发送并暂存草稿，使用 navigateTo 引导至 /pages/my/set/set', () => {
    const plate2JsPath = path.join(__dirname, '../miniprogram/pages/plate2/plate2.js')
    const content = fs.readFileSync(plate2JsPath, 'utf8')

    assert.match(content, /checkFullLogin\(\)\s*\{/, '必须定义 checkFullLogin')
    assert.match(content, /wx\.setStorageSync\('comment_draft_/, '未注册暂停发送时必须暂存评论草稿')
    assert.match(content, /url:\s*['"]\/pages\/my\/set\/set['"]/, '必须使用 navigateTo 跳转到个人资料设置页')
    assert.match(content, /wx\.navigateTo\s*\(\s*\{\s*url:\s*['"]\/pages\/my\/set\/set['"]/, '必须使用 navigateTo 保留当前帖子页面栈')
  })

  await t.test('3. plate2 onShow 自动检查并恢复因注册流程暂存的草稿', () => {
    const lifecyclePath = path.join(__dirname, '../miniprogram/utils/plate2-lifecycle.js')
    const content = fs.readFileSync(lifecyclePath, 'utf8')

    assert.match(content, /comment_draft_/, 'onShow 必须支持恢复因注册流程暂存的草稿')
  })

  await t.test('4. 点击学校无弹窗，直接跳转 pages/school-selector/school-selector，选好后自动保存并返回个人信息页', () => {
    const setJsPath = path.join(__dirname, '../miniprogram/pages/my/set/set.js')
    const setWxmlPath = path.join(__dirname, '../miniprogram/pages/my/set/set.wxml')
    const selectorJsPath = path.join(__dirname, '../miniprogram/pages/school-selector/school-selector.js')
    const setJsContent = fs.readFileSync(setJsPath, 'utf8')
    const setWxmlContent = fs.readFileSync(setWxmlPath, 'utf8')
    const selectorJsContent = fs.readFileSync(selectorJsPath, 'utf8')

    // 1. set.wxml 不应有 showSchoolModal 弹窗
    assert.ok(!setWxmlContent.includes('showSchoolModal'), 'set.wxml 不应包含 showSchoolModal 弹窗')

    // 2. set.js 中 openSchoolOptions 无弹窗，直接 navigateTo school-selector
    assert.doesNotMatch(setJsContent, /常驻院校已绑定/, '不得存在常驻院校已绑定不可修改的阻断弹窗')
    assert.match(setJsContent, /url:\s*['"]\/pages\/school-selector\/school-selector\?from=set['"]/, 'openSchoolOptions 必须直接跳转 school-selector')

    // 3. school-selector.js 支持从个人资料页进入选择并返回个人信息页
    assert.match(selectorJsContent, /handleSelectForSetProfile/, 'school-selector 必须具备 handleSelectForSetProfile')
    assert.match(selectorJsContent, /fromSet/, 'school-selector 必须识别 fromSet 模式')
    assert.match(selectorJsContent, /navigateBack/, '选好后必须支持 navigateBack 返回个人信息页')
  })

  await t.test('5. set.wxml 头像、昵称、学校、手机号必须带有必填 * 号与样式', () => {
    const setWxmlPath = path.join(__dirname, '../miniprogram/pages/my/set/set.wxml')
    const setWxssPath = path.join(__dirname, '../miniprogram/pages/my/set/set.wxss')
    const wxml = fs.readFileSync(setWxmlPath, 'utf8')
    const wxss = fs.readFileSync(setWxssPath, 'utf8')

    // 必填项必须包含醒目星号
    assert.match(wxml, /头像<text class="duo-required-star">\*<\/text>/, '头像后必须有必填 * 号')
    assert.match(wxml, /昵称<text class="duo-required-star">\*<\/text>/, '昵称后必须有必填 * 号')
    assert.match(wxml, /学校<text class="duo-required-star">\*<\/text>/, '学校后必须有必填 * 号')
    assert.match(wxml, /手机号<text class="duo-required-star">\*<\/text>/, '手机号后必须有必填 * 号')

    // 样式校验
    assert.match(wxss, /\.duo-required-star/, '必须定义 duo-required-star 样式')
    assert.match(wxss, /color:\s*#ef4444/, '星号必须呈现警示红色')
  })

  await t.test('6. userService.checkRequiredProfile 校验必填项并在未完善时发帖拦截', () => {
    // 1. 测试 user-service 校验逻辑
    const userService = require('../miniprogram/services/user-service')
    assert.equal(typeof userService.checkRequiredProfile, 'function', 'userService 必须提供 checkRequiredProfile 方法')

    // 空资料测试：严格模式下必须拦截
    const emptyRes = userService.checkRequiredProfile({}, '', { strict: true })
    assert.equal(emptyRes.isComplete, false)
    assert.equal(emptyRes.strictComplete, false)
    assert.ok(emptyRes.missing.includes('头像'))
    assert.ok(emptyRes.missing.includes('昵称'))
    assert.ok(emptyRes.missing.includes('手机号'))
    assert.ok(emptyRes.missing.includes('学校'))

    // 默认正式上线严格模式：未指定 strict 时未完善资料必须拦截
    const defaultEmptyRes = userService.checkRequiredProfile({}, '')
    assert.equal(defaultEmptyRes.isComplete, false, '正式上线严格模式下未完善必填资料必须拦截')
    assert.equal(defaultEmptyRes.strictComplete, false, '底层的严格完整度状态仍准确记录')
    // 显式关闭严格模式时才放行
    const devBypassRes = userService.checkRequiredProfile({}, '', { strict: false })
    assert.equal(devBypassRes.isComplete, true, '显式传入 strict: false 时放行')

    // 完整资料测试
    const completeRes = userService.checkRequiredProfile({
      userinfo: {
        userphoto: 'cloud://test/photo.png',
        username: '梅院学子'
      },
      schoolId: 'tjarts'
    }, '13800138000')
    assert.equal(completeRes.isComplete, true)
    assert.equal(completeRes.missing.length, 0)

    // 2. 测试 post.js 发帖前拦截
    const postJsPath = path.join(__dirname, '../miniprogram/package-post/pages/post/post.js')
    const postContent = fs.readFileSync(postJsPath, 'utf8')
    assert.match(postContent, /checkRequiredProfile/, 'post.js 必须调用 checkRequiredProfile 检查必填项')
    assert.match(postContent, /url:\s*['"]\/pages\/my\/set\/set['"]/, '发帖未完善必填项时必须跳转至个人资料设置页')
  })

  await t.test('7. set.js 首屏自动填充已选学校，首页及相关页面在切换学校后自动刷新数据', () => {
    const setJsPath = path.join(__dirname, '../miniprogram/pages/my/set/set.js')
    const indexJsPath = path.join(__dirname, '../miniprogram/pages/index/index.js')
    const plate1JsPath = path.join(__dirname, '../miniprogram/pages/plate1/plate1.js')
    const setJs = fs.readFileSync(setJsPath, 'utf8')
    const indexJs = fs.readFileSync(indexJsPath, 'utf8')
    const plate1Js = fs.readFileSync(plate1JsPath, 'utf8')

    // 1. set.js onLoad 必须第一时间自动填充已选学校
    assert.match(setJs, /onLoad\(options\)\s*\{\s*\/\/ 立即自动填充已选学校/, 'set.js onLoad 必须第一时间填充学校')
    assert.match(setJs, /this\.syncSelectedSchool\(initialSchoolId,\s*initialSchoolName\)/, 'set.js 必须立即调用 syncSelectedSchool 同步回显')

    // 2. 首页 index.js 在 onShow 感知学校切换自动执行 shuaxin()
    assert.match(indexJs, /_lastLoadedSchoolId !== activeSchoolId/, '首页必须检测当前学校 ID 变更')
    assert.match(indexJs, /this\.shuaxin\(\)/, '首页检测到学校变更后必须触发 shuaxin() 刷新数据')

    // 3. 派单页 plate1.js 在 onShow 感知学校切换自动执行 shuaxin()
    assert.match(plate1Js, /_lastPlate1SchoolId !== activeSchoolId/, '派单页必须检测当前学校 ID 变更')
    assert.match(plate1Js, /this\.shuaxin\(\)/, '派单页检测到学校变更后必须触发 shuaxin() 刷新数据')
  })

  await t.test('8. 选校防回弹与校名权威规范化：tjarts 规范为天津美术学院，未认证学籍用户切换学校防华侨大学回弹', () => {
    const schoolsConfig = require('../miniprogram/config/schools')
    const loginFilePath = path.join(__dirname, '../cloudfunctions/login/index.js')
    const selectorJsPath = path.join(__dirname, '../miniprogram/pages/school-selector/school-selector.js')
    const setJsPath = path.join(__dirname, '../miniprogram/pages/my/set/set.js')

    const loginContent = fs.readFileSync(loginFilePath, 'utf8')
    const selectorJs = fs.readFileSync(selectorJsPath, 'utf8')
    const setJs = fs.readFileSync(setJsPath, 'utf8')

    // 1. schools.js 单一数据源规范：不写死静态假学校，原样保留云端校名与简称
    assert.equal(schoolsConfig.DEFAULT_SCHOOL_ID, '', '不应硬编码默认静态学校 ID')
    assert.deepEqual(schoolsConfig.SCHOOLS, {}, '不应硬编码静态假学校目录')
    const normalized = schoolsConfig.normalizeSchool({ id: 'artfzu', name: '厦门工艺美术学院', shortName: '厦工艺', status: 'active' })
    assert.equal(normalized.name, '厦门工艺美术学院', '云端全称必须原样保留')
    assert.equal(normalized.shortName, '厦工艺', '云端简称必须原样保留')

    // 2. school-selector.js 与 set.js 不再硬编码天津美术学院兜底
    assert.doesNotMatch(selectorJs, /if \(schoolId === DEFAULT_SCHOOL_ID\)/, 'school-selector 不再硬编码静态默认校')
    assert.doesNotMatch(setJs, /if \(targetId === DEFAULT_SCHOOL_ID\)/, 'set.js 不再硬编码静态默认校')

    // 3. login 云函数 isActiveSchool 兜底支持 DEFAULT_SCHOOL_ID
    assert.match(loginContent, /schoolId === DEFAULT_SCHOOL_ID/, 'isActiveSchool 必须将 DEFAULT_SCHOOL_ID 兜底为合法')

    // 4. login 云函数 updateProfile 必须保存 userinfo.schoolId 与 userinfo.schoolName
    assert.match(loginContent, /data\['userinfo\.schoolId'\]\s*=\s*targetSchoolId/, 'updateProfile 必须更新 userinfo.schoolId')
    assert.match(loginContent, /data\['userinfo\.schoolName'\]\s*=\s*targetSchoolName/, 'updateProfile 必须更新 userinfo.schoolName')

    // 5. set.js checkRegistrationStatus 必须包含防回弹安全屏障
    assert.match(setJs, /防回弹安全屏障/, 'set.js 必须实现防回弹安全屏障')
    assert.match(setJs, /userHomeSchoolId/, 'set.js 必须持久化记录 userHomeSchoolId')
  })

  await t.test('9. 选校朵朵同款倒计时确认弹窗与个人信息页底部提交保存按钮验证', () => {
    const selectorWxmlPath = path.join(__dirname, '../miniprogram/pages/school-selector/school-selector.wxml')
    const selectorJsPath = path.join(__dirname, '../miniprogram/pages/school-selector/school-selector.js')
    const setWxmlPath = path.join(__dirname, '../miniprogram/pages/my/set/set.wxml')

    const selectorWxml = fs.readFileSync(selectorWxmlPath, 'utf8')
    const selectorJs = fs.readFileSync(selectorJsPath, 'utf8')
    const setWxml = fs.readFileSync(setWxmlPath, 'utf8')

    // 1. 选校页弹窗文案与倒计时结构验证
    assert.match(selectorWxml, /请确认是本人就读的院校/, '必须包含标题：请确认是本人就读的院校')
    assert.match(selectorWxml, /绑定以后不可更改，院校决定您的身份标识、发帖归属及派单权限/, '必须包含绑定不可更改警示文案')
    assert.match(selectorWxml, /confirmCountdown/, '必须包含倒计时状态绑定')
    assert.match(selectorJs, /openSchoolConfirmModal/, 'school-selector.js 必须实现 openSchoolConfirmModal')
    assert.match(selectorJs, /confirmCountdown:\s*3/, '倒计时初始值应为 3 秒')

    // 2. 个人信息页底部提交保存按钮验证
    assert.match(setWxml, /提交保存/, '个人信息页底部必须包含提交保存按钮')
    assert.match(setWxml, /bindtap="tijiao"/, '提交保存按钮必须绑定 tijiao 方法')
  })

  await t.test('10. 个人信息页面院校锁定防重选与提交保存后自动返回上一页验证', () => {
    const setJsPath = path.join(__dirname, '../miniprogram/pages/my/set/set.js')
    const setJs = fs.readFileSync(setJsPath, 'utf8')

    // 1. 院校锁定状态管理与拦截
    assert.match(setJs, /isSchoolLocked:\s*(false|true)/, 'set.js 必须定义 isSchoolLocked 状态')
    assert.match(setJs, /openSchoolOptions\(\)\s*\{[\s\S]*?if\s*\(this\.data\.isSchoolLocked\)\s*\{[\s\S]*?wx\.showToast\(\{\s*title:\s*['"]已绑定['"]/, '锁定状态下点击学校必须提示已绑定并拦截')

    // 2. 提交保存成功后设置锁定状态并自动返回上一页
    assert.match(setJs, /isSchoolLocked:\s*true/, '提交保存成功后必须将 isSchoolLocked 设为 true')
    assert.match(setJs, /wx\.navigateBack\(\{\s*delta:\s*1\s*\}\)/, '提交保存成功后必须自动调用 wx.navigateBack 返回上一页')
  })
})
