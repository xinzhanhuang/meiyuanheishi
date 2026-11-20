const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')

test('半屏抽屉右上角关闭按钮清理与底部保留全链路测试', async (t) => {
  const rootDir = path.resolve(__dirname, '..')

  await t.test('1. 主持人月度考核细则抽屉已移除右上角关闭按钮，保留底部“我知道了”', () => {
    const wxml = fs.readFileSync(path.join(rootDir, 'miniprogram/components/admin-assessment-rules/admin-assessment-rules.wxml'), 'utf8')
    assert.strictEqual(wxml.includes('ui-sheet-close'), false, '不可再包含右上角 ui-sheet-close')
    assert.ok(wxml.includes('我知道了'), '底部“我知道了”按钮必须完好保留')
  })

  await t.test('2. 校园公告发布/编辑抽屉已移除右上角关闭按钮，保留底部提交按钮', () => {
    const wxml = fs.readFileSync(path.join(rootDir, 'miniprogram/components/admin-announcement-sheet/admin-announcement-sheet.wxml'), 'utf8')
    assert.strictEqual(wxml.includes('ui-sheet-close'), false, '不可再包含右上角 ui-sheet-close')
    assert.ok(wxml.includes('bindtap="submit"'), '底部提交按钮必须完好保留')
  })

  await t.test('3. 违规样本录入抽屉已移除右上角关闭按钮，保留底部取消与确认', () => {
    const wxml = fs.readFileSync(path.join(rootDir, 'miniprogram/components/admin-sample-sheet/admin-sample-sheet.wxml'), 'utf8')
    assert.strictEqual(wxml.includes('sheet-close-btn'), false, '不可再包含右上角 sheet-close-btn')
    assert.ok(wxml.includes('sheet-btn-cancel'), '底部取消按钮必须完好保留')
    assert.ok(wxml.includes('sheet-btn-confirm'), '底部确认按钮必须完好保留')
  })

  await t.test('4. 申请加入主持人抽屉已移除右上角关闭按钮，保留底部操作按钮', () => {
    const wxml = fs.readFileSync(path.join(rootDir, 'miniprogram/pages/school-home/school-home.wxml'), 'utf8')
    // 确认 apply-sheet-header 下不含关闭按钮
    assert.strictEqual(wxml.includes('apply-sheet-close'), false, '不可再包含 apply-sheet-close')
    assert.ok(wxml.includes('closeApplyModal'), '依然保留底部与遮罩的关闭交互')
  })

  await t.test('5. 校内公告查看抽屉已移除右上角关闭按钮，保留底部“我知道了”', () => {
    const wxml = fs.readFileSync(path.join(rootDir, 'miniprogram/pages/school-home/school-home.wxml'), 'utf8')
    assert.ok(wxml.includes('closeAnnouncementModal'), '依然保留底部“我知道了”与遮罩的关闭交互')
  })

  await t.test('6. 最近访客抽屉已移除右上角关闭按钮', () => {
    const wxml = fs.readFileSync(path.join(rootDir, 'miniprogram/pages/user-home/user-home.wxml'), 'utf8')
    assert.strictEqual(wxml.includes('visitor-sheet-close'), false, '不可再包含右上角 visitor-sheet-close')
    assert.ok(wxml.includes('closeVisitorSheet'), '遮罩层依然支持点击关闭')
  })

  await t.test('7. 外观主题切换抽屉已移除右上角关闭按钮', () => {
    const wxml = fs.readFileSync(path.join(rootDir, 'miniprogram/pages/my/settings/settings.wxml'), 'utf8')
    assert.strictEqual(wxml.includes('drawer-close'), false, '不可再包含右上角 drawer-close')
    assert.ok(wxml.includes('closeThemeDrawer'), '遮罩层依然支持点击关闭')
  })
})
