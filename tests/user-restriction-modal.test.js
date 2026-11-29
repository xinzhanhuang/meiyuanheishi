const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('user-restriction-modal 半屏处罚抽屉组件规范', async (t) => {
  const modalWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/user-restriction-modal/user-restriction-modal.wxml'), 'utf8')
  const modalJs = fs.readFileSync(path.join(__dirname, '../miniprogram/components/user-restriction-modal/user-restriction-modal.js'), 'utf8')
  const modalWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/components/user-restriction-modal/user-restriction-modal.wxss'), 'utf8')
  const userHomeWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  const userHomeJs = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/user-home/user-home.js'), 'utf8')

  await t.test('1. 组件结构必须包含目标用户简略信息、最近历史、处罚选项网格与快捷理由标签', () => {
    assert.match(modalWxml, /target-user-card/, '展示目标用户简略卡片')
    assert.match(modalWxml, /target-avatar/, '展示目标用户头像')
    assert.match(modalWxml, /recent-history-box/, '支持展示最近 3 条处罚历史')
    assert.match(modalWxml, /action-type-grid/, '展示处罚措施网格')
    assert.match(modalWxml, /reason-tag/, '展示快捷原因标签')
    assert.match(modalWxml, /confirm-btn/, '包含一键生效按钮')
  })

  await t.test('2. 逻辑层必须包含拉取已有状态、处置设置与解除、防重复提交', () => {
    assert.match(modalJs, /listUserRestrictions/, '拉取用户当前限制状态')
    assert.match(modalJs, /setUserRestriction/, '设置用户限制（禁言/禁发帖）')
    assert.match(modalJs, /restoreRestriction/, '解除用户限制')
    assert.match(modalJs, /emergencyFreeze/, '紧急冻结账号')
    assert.match(modalJs, /isSubmitting/, '防止重复提交防抖/防重机制')
  })

  await t.test('3. 样式层符合朵朵半屏抽屉与黑暗模式规范', () => {
    assert.match(modalWxss, /var\(--color-card/, '卡片背景适配系统主题')
    assert.match(modalWxss, /env\(safe-area-inset-bottom\)/, '适配底部安全区')
    assert.match(modalWxss, /border-radius:\s*36rpx\s*36rpx/, '朵朵规范圆角半屏抽屉')
    assert.match(modalWxss, /\.recent-history-box/, '包含最近处罚记录样式')
    assert.match(modalWxss, /\.confirm-btn\.btn-restore/, '包含解除模式绿色按钮样式')
  })

  await t.test('4. 个人主页传参修正且保留 AI 账号管理处罚入口', () => {
    assert.match(userHomeWxml, /<user-restriction-modal[\s\S]*?userId="{{restrictionTargetUserId \|\| userId}}"/, 'user-home 必须正确传递 userId 属性给抽屉组件')
    assert.doesNotMatch(userHomeWxml, /!profile\.isAi[^"]*openRestrictionModal|openRestrictionModal[^>]*!profile\.isAi/, '应保留 AI 账号个人主页的管理处罚按钮')
    assert.doesNotMatch(userHomeJs, /isAiProfile/, 'JS 层不应屏蔽 AI 账号的管理处罚权限校验')
  })

  await t.test('5. 运行时行为验证：真实统计历史违规次数、最近3条与解除模式智能切理由', async () => {
    let compDef = null
    const originalComponent = global.Component
    global.Component = (def) => { compDef = def }

    const adminService = require('../miniprogram/services/admin-service')
    const originalList = adminService.listUserRestrictions
    adminService.listUserRestrictions = async () => ([
      { _id: 'r1', type: 'comment', active: true, reason: '恶意刷屏灌水', createdAt: 1700000003000 },
      { _id: 'r2', type: 'post', active: false, reason: '低俗违规广告', createdAt: 1700000002000 },
      { _id: 'r3', type: 'comment', active: false, reason: '人身攻击辱骂', createdAt: 1700000001000 },
      { _id: 'r4', type: 'post', active: false, reason: '更早记录', createdAt: 1700000000000 }
    ])

    delete require.cache[require.resolve('../miniprogram/components/user-restriction-modal/user-restriction-modal.js')]
    require('../miniprogram/components/user-restriction-modal/user-restriction-modal.js')
    global.Component = originalComponent

    const state = {
      ...compDef.data,
      userId: 'u_test_123',
      show: true
    }
    const inst = {
      data: state,
      setData(update) { Object.assign(this.data, update) },
      triggerEvent() {},
      ...compDef.methods
    }

    inst.loadTargetRestrictions()
    await new Promise(r => setTimeout(r, 20))

    assert.equal(inst.data.violationCount, 4, '应统计真实全部历史违规次数 4 次')
    assert.equal(inst.data.recentHistory.length, 3, '应仅截取展示最近 3 条历史记录')
    assert.equal(inst.data.recentHistory[0].statusLabel, '生效中')
    assert.equal(inst.data.hasCommentRestriction, true, '识别到当前禁言生效中')

    // 因默认选中 comment 且当前已被禁言，应自动进入解除模式并预设解除说明
    assert.equal(inst.data.isRestoreMode, true, '自动进入解除模式')
    assert.equal(inst.data.reason, '人工复核恢复', '自动预填解除说明')
    assert.ok(inst.data.activePresetReasons.includes('申诉通过解除'), '快捷标签切换为解除标签')

    // 切换到 post（当前未封禁发帖），应切回处罚模式并清空解除说明
    inst.onSelectType({ currentTarget: { dataset: { type: 'post' } } })
    assert.equal(inst.data.isRestoreMode, false, '切换到未受限维度应回到处罚模式')
    assert.equal(inst.data.reason, '', '处罚模式不应保留解除预设文案')
    assert.ok(inst.data.activePresetReasons.includes('低俗违规广告'), '快捷标签切回违规原因标签')

    adminService.listUserRestrictions = originalList
  })
})
