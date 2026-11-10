const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('user-restriction-modal 半屏处罚抽屉组件规范', async (t) => {
  const modalWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/user-restriction-modal/user-restriction-modal.wxml'), 'utf8')
  const modalJs = fs.readFileSync(path.join(__dirname, '../miniprogram/components/user-restriction-modal/user-restriction-modal.js'), 'utf8')
  const modalWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/components/user-restriction-modal/user-restriction-modal.wxss'), 'utf8')

  await t.test('1. 组件结构必须包含目标用户简略信息、处罚选项网格与快捷理由标签', () => {
    assert.match(modalWxml, /target-user-card/, '展示目标用户简略卡片')
    assert.match(modalWxml, /target-avatar/, '展示目标用户头像')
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
  })
})
