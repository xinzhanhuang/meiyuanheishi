const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('管理后台性能与运营大盘优化验证', async (t) => {
  const wxmlPath = path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml')
  const govDir = path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance')
  const js = ['admin-governance.js', 'governance-shared.js', 'governance-hq.js', 'governance-moderation.js', 'governance-team.js']
    .map(file => fs.readFileSync(path.join(govDir, file), 'utf8'))
    .join('\n')
  const wxml = fs.readFileSync(wxmlPath, 'utf8')

  await t.test('1. 彻底移除全屏阻断白屏：tab-pane 上不再有 !loading && currentTab', () => {
    assert.strictEqual(wxml.includes('!loading && currentTab'), false, '所有 tab-pane 必须移除 !loading 阻断白屏条件，实现瞬时秒开')
  })

  await t.test('2. 彻底移除小蓝条：hq-drilled-banner 结构已删除', () => {
    assert.strictEqual(wxml.includes('hq-drilled-banner'), false, '已完全删除旧下钻小蓝条')
    assert.strictEqual(wxml.includes('总部特权治理'), false, '已完全删除总部特权治理提示文案')
  })

  await t.test('3. 运营大盘已完整迁入 admin-school-home，治理页彻底下线 Tab 4 模板与死代码', () => {
    assert.strictEqual(wxml.includes('ops-view-container'), false, '治理页必须彻底切除已失效的 ops-view-container 模板')
    assert.strictEqual(wxml.includes('currentTab === 4'), false, '治理页必须移除 currentTab === 4 废弃视图')
    assert.ok(js.includes("String(this._options.tab) === '4'"), '治理页保留带 tab=4 参数时的自动重定向兼容')
    const schoolHomeWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
    assert.ok(schoolHomeWxml.includes('myGrowth'), '院校首页已承接个人与大盘运营数据')
  })

  await t.test('4. 团队与公告板块请求必须并发执行', () => {
    assert.ok(js.includes('Promise.all(tasks)'), 'Tab 3 必须使用 Promise.all 并发拉取人事与公告，消除串行瀑布流耗时')
  })

  await t.test('5. 院校首页承接转发与拉新指标', () => {
    const schoolHomeWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
    assert.ok(schoolHomeWxml.includes('sh-growth-item'), '院校首页必须包含成长与拉新卡片')
  })

  await t.test('6. 平台总览已迁到工作台，治理页不再渲染旧大盘', () => {
    assert.equal(wxml.includes('overview-todo-grid'), false, '治理页不再有旧 2x2 待办网格')
    assert.equal(wxml.includes('hq-tools-grid'), false, '治理页不再有旧工具箱')
    const workbench = fs.readFileSync(path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-workbench/admin-workbench.wxml'), 'utf8')
    assert.ok(workbench.includes('wb-metrics'), '工作台承接全平台核心数据')
    assert.ok(workbench.includes('wb-todo-list'), '工作台承接今日待办')
    assert.ok(js.includes('_getTabCache'), 'JS 仍保留轻量内存缓存 _getTabCache')
  })

  await t.test('7. 存为样本/恢复显示按钮对齐与违规样本半屏抽屉弹窗支持', () => {
    const wxssPath = path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxss')
    const wxss = fs.readFileSync(wxssPath, 'utf8')

    // 按钮对齐与样式统一
    assert.ok(wxss.includes('.action-right') && wxss.includes('display: inline-flex'), '操作按钮栏必须采用 inline-flex 水平居中对齐')
    assert.ok(wxss.includes('.btn-sample-v2') && wxss.includes('.btn-restore-v2'), '存为样本与恢复显示采用统一尺寸规范')

    // 半屏抽屉弹窗 (Bottom Sheet) 结构
    const sampleWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/admin-sample-sheet/admin-sample-sheet.wxml'), 'utf8')
    assert.ok(wxml.includes('<admin-sample-sheet'), '页面应使用样本半屏抽屉组件')
    assert.ok(sampleWxml.includes('sample-bottom-sheet'), '必须存在样本半屏抽屉组件 sample-bottom-sheet')
    assert.ok(sampleWxml.includes('category-chip-grid'), '必须提供违规类型分类选择')
    assert.ok(sampleWxml.includes('bindtap="onCategory"'), '支持点击选择违规类型')
    assert.ok(sampleWxml.includes('bindtap="submit"'), '支持半屏抽屉表单提交')

    // JS 状态与处理逻辑
    assert.ok(js.includes('showSampleModal'), 'JS 维护 showSampleModal 弹窗显隐状态')
    assert.ok(js.includes('handleMakeSpamSample'), 'JS 提供从帖子存为样本事件')
    assert.ok(js.includes('handleManualCreateSample'), 'JS 提供录入新样本事件')
    assert.ok(js.includes('selectSampleCategory'), 'JS 提供违规分类切换')
  })

  await t.test('8. 半屏抽屉按钮文字居中与学校未处理待办红点规则', () => {
    const wxssPath = path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxss')
    const wxss = fs.readFileSync(wxssPath, 'utf8')

    // 抽屉底部按钮文字 flex 垂直水平精确居中
    assert.ok(wxss.includes('.sheet-btn-cancel') && wxss.includes('align-items: center !important') && wxss.includes('justify-content: center !important'), '取消按钮必须 flex 居中')
    assert.ok(wxss.includes('.sheet-btn-confirm') && wxss.includes('align-items: center !important') && wxss.includes('justify-content: center !important'), '确认存库按钮必须 flex 居中')

    // 严格未处理待办口径：仅统计真正需要管理员人工处理的未决待办（吹哨建议 + 申诉复议 + 招募申请）
    // 严禁将内容整治(已下架历史帖子 hiddenPostsCount)计入学校红点数字！
    assert.ok(js.includes('s.unhandledCount = pSuggestions + pReports + pAppeals + pApplications + pCampusAuth'), '学校待办总数包含普通举报、吹哨、申诉、申请与学籍')
    const pickerWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/admin-school-picker-sheet/admin-school-picker-sheet.wxml'), 'utf8')
    assert.ok(pickerWxml.includes('wx:if="{{item.unhandledCount > 0}}"'), '抽屉仅当存在未处理工单时才展示红点')

    // 二级业务子板块待办红点规则：内容治理不亮红点；待办板块有数据才亮，空数据绝不虚假亮红点
    assert.ok(!wxml.includes('hiddenPostsCount > 0') || !wxml.includes('hiddenPosts.length > 0'), '内容治理已下架历史库不显示待办红点')
    assert.ok(wxml.includes('aiSuggestions.length + (reports.length || reportBadgeCount) > 0'), '举报 Tab 数字严格与真实待办数据绑定，杜绝空待办假数字')
    assert.ok(wxml.includes('appeals.length > 0'), '申诉复议小板块支持红点展示')
    assert.ok(wxml.includes('hostApplications.length ||'), '团队公告 Tab 支持待办数字展示')
  })
})
