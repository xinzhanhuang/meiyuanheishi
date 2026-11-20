const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8')
const moderationJs = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-moderation.js'), 'utf8')
const hostJs = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/host.js'), 'utf8')
const userJs = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/user.js'), 'utf8')

test('内容治理与申诉列表提供搜索和筛选工具栏', () => {
  assert.ok(wxml.includes('<admin-search-bar'), '应存在统一搜索组件')
  assert.ok(wxml.includes('scope="content"'), '内容列表应支持关键词搜索')
  assert.equal(wxml.includes('selectContentPostType'), false, '内容列表不再提供类型筛选')
  assert.ok(wxml.includes('scope="appeal"'), '申诉列表应支持关键词搜索')
  assert.ok(wxml.includes('filter-chip'), '应提供筛选胶囊')
  const searchWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-search-bar/admin-search-bar.wxss'), 'utf8')
  assert.ok(searchWxss.includes('.asb-box'), '应定义搜索框样式')
  assert.ok(wxss.includes('.filter-chip.active'), '应定义筛选选中态样式')
})

test('搜索走防抖并透传到服务端', () => {
  assert.ok(moderationJs.includes('inputContentSearch('), '应实现内容搜索输入处理')
  assert.ok(moderationJs.includes('_contentSearchTimer'), '搜索应做防抖')
  assert.ok(moderationJs.includes('clearContentSearch('), '应支持清空内容搜索')
  assert.ok(moderationJs.includes('clearAppealSearch('), '应支持清空申诉搜索')
  assert.ok(hostJs.includes('event.keyword'), '服务端应接收内容关键词')
  assert.ok(hostJs.includes('postTypeFilter'), '服务端应支持普通帖/派单筛选')
  assert.ok(hostJs.includes('db.RegExp'), '服务端应按正文正则匹配关键词')
  assert.ok(userJs.includes('event.keyword'), '服务端应接收申诉关键词')
})

test('筛选结果为空时展示与筛选相关的提示', () => {
  assert.ok(wxml.includes("contentSearchKeyword ? '没有匹配的内容'"), '内容搜索为空应提示无匹配')
  assert.ok(wxml.includes("appealSearchKeyword ? '没有匹配的申诉'"), '申诉筛选为空应提示无匹配')
})

test('管理端样式收敛为统一 token，卡片与状态色不再散落魔法值', () => {
  assert.ok(wxss.includes('--admin-radius:'), '应定义统一卡片圆角 token')
  assert.ok(wxss.includes('--admin-surface:'), '应定义统一卡片底色 token')
  assert.ok(wxss.includes('--admin-danger:'), '应定义危险色 token')
  assert.ok(wxss.includes('--admin-warn-strong:'), '应定义警示文本次色 token')
  const cardWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-card/admin-card.wxss'), 'utf8')
  assert.ok(/\.ac-card\s*\{[^}]*var\(--admin-surface/.test(cardWxss), '卡片组件应使用统一底色 token')
  assert.ok(/\.ac-card\s*\{[^}]*var\(--admin-card-radius/.test(cardWxss), '卡片组件应使用统一圆角 token')
  assert.ok(/\.todo-card-v2\s*\{[^}]*var\(--admin-surface\)/.test(wxss), '待办卡片应使用统一底色 token')
  assert.ok(/\.appeal-card-v2\s*\{[^}]*var\(--admin-surface\)/.test(wxss), '申诉卡片应使用统一底色 token')
  assert.ok(wxss.includes('var(--admin-warn-soft)'), '警示徽标应使用统一色 token')
  assert.ok(wxss.includes('var(--admin-danger-text)'), '危险文本应使用统一色 token')
})

test('管理端空状态收敛为统一模板', () => {
  assert.ok(wxml.includes('<template name="adminEmptyState">'), '应定义统一空状态模板')
  const calls = (wxml.match(/is="adminEmptyState"/g) || []).length
  assert.ok(calls >= 5, '主要空状态应复用统一模板，实际 ' + calls + ' 处')
  assert.ok(wxml.indexOf('<template name="adminEmptyState">') < wxml.indexOf('is="adminEmptyState"'), '模板定义应先于使用')
  assert.ok(wxss.includes('.empty-state'), '空状态样式仍由页面样式提供')
})

test('举报页同时提供吹哨举报与普通举报双入口', () => {
  const service = fs.readFileSync(path.join(__dirname, '../miniprogram/services/admin-service.js'), 'utf8')
  const hq = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-hq.js'), 'utf8')
  const jubao = fs.readFileSync(path.join(__dirname, '../cloudfunctions/jubao/index.js'), 'utf8')

  const shared = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-shared.js'), 'utf8')
  assert.ok(wxml.includes('<admin-sub-tabs'), '举报页应使用统一子段组件')
  assert.ok(shared.includes("label: '吹哨举报'"), '第一个入口为吹哨举报')
  assert.ok(shared.includes("label: '普通举报'"), '第二个入口为普通举报')
  assert.equal(wxml.includes("data-tab=\"reported\""), false, '内容治理不再承载普通举报')
  assert.ok(wxml.includes('当前校区暂无吹哨举报'), '吹哨入口保留原建议列表')
  assert.ok(service.includes("adminAction('listReports'"), '服务层为普通举报提供 listReports')
  assert.ok(hq.includes('s.unhandledCount = pSuggestions + pReports + pAppeals + pApplications + pCampusAuth'),
    '院校未处理数包含普通举报')
  assert.ok(jubao.includes("moderationSource: 'report_threshold'"), '普通举报仍由 10 次阈值自动隐藏')
})

test('举报页支持总部只读的普通举报列表', () => {
  const moderation = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-moderation.js'), 'utf8')
  const router = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/router.js'), 'utf8')
  assert.ok(wxml.includes('reportSubTab'), '举报页应维护双入口状态')
  assert.ok(wxml.includes('reportSearchKeyword'), '普通举报应支持搜索')
  assert.ok(moderation.includes('loadReportedPosts'), '页面应加载普通举报')
  assert.ok(router.includes('isHqReportReader'), '服务端应允许总部跨校读取举报')
})

test('举报页双入口显示各自数量，并自动落到有内容的一类', () => {
  const pageJs = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js'), 'utf8')
  const shared = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-shared.js'), 'utf8')
  assert.ok(wxml.includes('admin-sub-tabs'), '双入口应使用统一子段组件')
  assert.ok(shared.includes('aiSuggestions'), '吹哨入口应显示吹哨数量')
  assert.ok(shared.includes('reportBadgeCount'), '普通举报入口应在列表未加载时用汇总数量兜底')
  assert.ok(pageJs.includes('_reportSubTabPinned'), '手动切换后应记住用户选择')
  assert.ok(pageJs.includes("autoSubTab"), '进入举报页应自动落到有内容的一类')
})

test('管理员决策统一使用原因标签弹窗，不再弹输入框', () => {
  const shared = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-shared.js'), 'utf8')
  const pageJs = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js'), 'utf8')
  assert.equal(shared.includes('editable: true'), false, '决策理由不应再使用可编辑输入弹窗')
  assert.ok(fs.existsSync(path.join(__dirname, '../miniprogram/components/admin-reason-sheet/admin-reason-sheet.wxml')), '决策弹窗应组件化')
  assert.ok(wxml.includes('bind:confirm="handleReasonConfirm"'), '决策弹窗应有确认事件')
  assert.ok(pageJs.includes('...sharedActions'), '页面应接入统一决策弹窗方法')
  assert.ok(shared.includes('REASON_PRESETS'), '应有分类原因标签库')
  assert.ok(shared.includes('批准申诉'), '申诉通过应有专属标签')
  assert.ok(shared.includes('(封禁|冻结)'), '封禁驳回应有专属标签')
})

test('举报页卡片与内容治理卡片统一结构', () => {
  const moderation = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-moderation.js'), 'utf8')
  const whistle = wxml.slice(wxml.indexOf('<admin-card'), wxml.indexOf('<admin-card') + 3000)
  assert.ok(whistle.includes('post-header-v2'), '吹哨卡片应复用内容卡片头部')
  assert.ok(whistle.includes('reason-strip-v2'), '吹哨卡片应有理由条')
  assert.ok(whistle.includes('admin-action-bar'), '吹哨卡片应有统一操作区')
  assert.ok(whistle.includes('action-left') && whistle.includes('action-right'), '按钮应左详情右操作')
  const report = wxml.slice(wxml.lastIndexOf('<admin-card'))
  assert.ok(report.includes('post-header-v2') && report.includes('admin-action-bar'), '普通举报卡片应复用同一结构')
  assert.equal(report.includes('handleHideReportedPost'), false, '普通举报仅作信息展示，无下架操作')
  assert.equal(report.includes('handleIgnoreReportedPost'), false, '普通举报仅作信息展示，无忽略操作')
  assert.equal(moderation.includes('handleHideReportedPost'), false, '已彻底清理普通举报操作死代码')
})

test('大主持不能复核自己做出的处罚，申诉标记为待总部复核', () => {
  const moderation = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-moderation.js'), 'utf8')
  assert.ok(moderation.includes('selfReview'), '申诉列表应标记本人处理的申诉')
  assert.ok(wxml.includes('appeal-self-review-note'), '本人处理的申诉应显示只读提示')
  assert.ok(wxml.includes('需由总部复核'), '应明确提示转交总部')
  assert.ok(wxml.includes('wx:if="{{!item.selfReview}}"'), '本人处理的申诉不应显示审批按钮')
})

test('主持人申请支持人才库与联系方式复制', () => {
  const team = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-team.js'), 'utf8')
  const schoolWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/school-home/school-home.wxml'), 'utf8')
  assert.ok(wxml.includes('备选'), '管理端应支持把申请人加入人才库')
  assert.ok(wxml.includes('data-filter="talent"'), '管理端应能筛选人才库')
  assert.ok(wxml.includes('copyApplicationContact'), '管理端应能复制联系方式')
  assert.ok(team.includes("resolveHostApplication(appId, 'talent'"), '人才库动作应调用后端 talent 决策')
  assert.ok(schoolWxml.includes('申请加入'), '学校主页应以招募人才为入口文案')
})

test('团队与公告拆分为团队考核、申请认证、校园公告三个子段', () => {
  const team = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-team.js'), 'utf8')
  assert.ok(wxml.includes('teamDrillTab'), '团队页应维护三个子段状态')
  const shared = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-shared.js'), 'utf8')
  assert.ok(shared.includes("label: '团队与考核'"), '应有团队与考核子段')
  assert.ok(shared.includes("label: '申请与认证'"), '应有申请与认证子段')
  assert.ok(shared.includes("label: '校园公告'"), '应有校园公告子段')
  assert.ok(team.includes('switchTeamDrillTab'), '应支持切换子段')
  assert.ok(team.includes('loadTeamDrillTab'), '应按子段懒加载数据')
  assert.ok(team.includes("tab === 'review'"), '申请与认证只在对应子段加载')
  assert.ok(team.includes("tab === 'announcements'"), '公告只在对应子段加载')
})

test('团队三个子段角标进入页面即可显示', () => {
  const team = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-team.js'), 'utf8')
  const shared = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-shared.js'), 'utf8')
  assert.ok(shared.includes('pendingApplications'), '申请角标应使用院校汇总数立即显示')
  assert.ok(shared.includes('pendingCampusAuth'), '学籍角标应使用院校汇总数立即显示')
  assert.ok(shared.includes('adminAnnouncementsTotal'), '公告角标应在预取后显示')
  assert.ok(team.includes('_announcementBadgeSchool'), '进入团队页应预取公告角标')
})

test('管理端按钮与卡片收敛到统一视觉层', () => {
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8')
  assert.ok(wxss.includes('管理端视觉统一层'), '应有统一视觉层')
  assert.ok(/\.btn-primary,[\s\S]*?background: var\(--admin-accent\)/.test(wxss), '主按钮应使用管理端强调蓝')
  assert.ok(wxss.includes('.btn-text-danger'), '应提供文字型危险操作')
  assert.ok(/border-radius: var\(--admin-card-radius\) !important/.test(wxss), '卡片应统一圆角')
  assert.ok(wxml.includes('btn-text-danger'), '申请卡片的驳回应为文字按钮，减少色块')
})

test('工作台化：顶部重复统计收敛到二级 Tab 数字', () => {
  assert.ok(wxml.includes("'工作台'"), '平台总览应更名为工作台')
  assert.equal(wxml.includes('data-tab="11"'), false, '小主持吹哨已迁到院校首页，不再保留重复 Tab')
  assert.ok(wxml.includes('chip-count'), '待办数字应显示在二级 Tab 上')
  assert.ok(wxml.includes('aiSuggestions.length + (reports.length || reportBadgeCount) > 0'), '举报 Tab 数字与列表一致')
})

test('置顶管理从内容治理移到院校首页', () => {
  const shared = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-shared.js'), 'utf8')
  const home = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.js'), 'utf8')
  assert.equal(shared.includes("key: 'pins'"), false, '内容治理不再提供置顶子段')
  assert.ok(home.includes('listHostPinHistory'), '院校首页应加载置顶数据')
  assert.ok(home.includes('cancelHostPin'), '院校首页应支持结束置顶')
  const hqPinChip = /data-tab="10"[^>]*bindtap="switchTab"/.test(wxml)
  assert.equal(hqPinChip, false, '小主持置顶统一在院校首页，不再保留重复 Tab')
})

test('搜索位置统一且卡片按钮不会被文字挤压', () => {
  const samplesStart = wxml.indexOf('视图 B：全网 AI 垃圾样本库')
  const samplesBlock = wxml.slice(samplesStart, wxml.indexOf('</block>', samplesStart))
  const searchIndex = samplesBlock.indexOf('<admin-search-bar')
  const sectionIndex = samplesBlock.indexOf('class="section-container"')
  assert.ok(searchIndex > -1 && searchIndex < sectionIndex, '样本库搜索应在标题与列表之前')

  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8')
  assert.ok(wxss.includes('.action-right'), '操作区应固定右侧')
  assert.ok(/white-space: nowrap/.test(wxss), '按钮文字不应换行')
  assert.ok(/\.card-actions,[\s\S]*?flex-wrap: wrap/.test(wxss), '多按钮操作区应允许换行')
  assert.ok(wxml.includes('恢复上架') && wxml.includes('维持下架'), '申诉按钮应精简文案')
  assert.ok(wxml.includes('采纳</button>') && wxml.includes('驳回</button>'), '举报按钮应精简文案')
})

test('运营大盘已由院校首页/运营端承接，治理页不再残留冗余大盘', () => {
  const schoolHomeJs = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.js'), 'utf8')
  assert.ok(schoolHomeJs.includes('governanceStats'), '院校首页承接治理与风控统计')
  assert.equal(wxml.includes('ops-view-container'), false, '治理页不再冗余渲染旧大盘')
})

test('系统通知统一为账号/帖子治理卡片布局', () => {
  const xiaoxi = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml'), 'utf8')
  const messageService = fs.readFileSync(path.join(__dirname, '../miniprogram/services/message-service.js'), 'utf8')
  for (const type of ['announcement', 'host_grant', 'host_assessment', 'campus_auth']) {
    assert.ok(xiaoxi.includes(`item0.type==='${type}'`), `${type} 应进入统一系统卡片`)
  }
  assert.ok(xiaoxi.includes('system-notice-text'), '系统通知内容应支持多行展示')
  assert.ok(messageService.includes("'campus_auth'"), '学籍认证通知应归入系统通知分类')
})

test('大主持可查看并处理本校普通举报，但不显示举报人', () => {
  const base = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/base.js'), 'utf8')
  const router = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/router.js'), 'utf8')
  const moderation = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-moderation.js'), 'utf8')
  assert.ok(base.includes("'listReports', 'resolveReport'"), '大主持应具备举报查看与处理权限')
  assert.ok(router.includes('isHqReportReader ? { reporterUserId'), '非总部举报列表不得返回举报人')
  assert.ok(wxml.includes('isHq || isBigHost'), '大主持应看到吹哨/普通双入口')
  assert.ok(wxml.includes("(isHq || isBigHost) && reportSubTab === 'ordinary'"), '大主持可见普通举报列表')
  assert.equal(wxml.includes('handleIgnoreReportedPost'), false, '普通举报仅作只读信息展示，不再提供忽略操作')
  assert.equal(wxml.includes('handleHideReportedPost'), false, '普通举报仅作只读信息展示，不再提供下架操作')
  assert.equal(moderation.includes('handleIgnoreReportedPost'), false, '已清理忽略处理死代码')
})

test('考核与学籍通知提供安全的下一步跳转', () => {
  const xiaoxi = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')
  const index = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.js'), 'utf8')
  for (const source of [xiaoxi, index]) {
    assert.ok(source.includes("assessmentStatus === 'revoked'"), '撤权考核通知不应再跳管理端')
    assert.ok(source.includes("'/package-admin/pages/admin-governance/admin-governance?tab=4'"), '在职考核通知应跳运营大盘')
    assert.ok(source.includes("'/pages/my/campus-auth/campus-auth'"), '学籍认证通知应跳认证页')
  }
})

test('管理端搜索与决策弹窗已组件化', () => {
  const json = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.json'), 'utf8')
  assert.ok(json.includes('admin-search-bar'), '应注册统一搜索组件')
  assert.ok(json.includes('admin-reason-sheet'), '应注册原因选择组件')
  assert.ok((wxml.match(/<admin-search-bar/g) || []).length >= 6, '所有列表使用搜索组件')
  assert.equal(wxml.includes('toggleReasonTag'), false, '页面不再保留原因标签内部逻辑')
  assert.ok(wxml.includes('<admin-reason-sheet'), '页面使用原因选择组件')
})

test('管理端 P1 五个基础组件全部落地并被页面使用', () => {
  const components = ['admin-search-bar', 'admin-reason-sheet', 'admin-sub-tabs', 'admin-card', 'admin-action-bar']
  for (const name of components) {
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      assert.ok(fs.existsSync(path.join(__dirname, `../miniprogram/components/${name}/${name}.${ext}`)), `${name}.${ext} 应存在`)
    }
    assert.ok(wxml.includes(`<${name}`), `${name} 应在页面使用`)
  }
  const json = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.json'), 'utf8')
  for (const name of components) assert.ok(json.includes(`"${name}"`), `${name} 应注册到页面`)
})

test('消息二级页与首页共用实时通知刷新', () => {
  const xiaoxi = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')
  assert.ok(xiaoxi.includes('subscribeUserWatcher'), '二级页应订阅通知信号')
  assert.ok(xiaoxi.includes('bindRealtimeMessages'), '应有订阅绑定方法')
  assert.ok(xiaoxi.includes('unbindRealtimeMessages'), '应有退订方法')
  assert.ok(xiaoxi.includes('onHide()') && xiaoxi.includes('onUnload()'), '隐藏/卸载时应退订')
})

test('管理端性能：请求并行、总览缓存、角标防抖', () => {
  const pageJs = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js'), 'utf8')
  const shared = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-shared.js'), 'utf8')
  const hq = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-hq.js'), 'utf8')
  assert.ok(pageJs.includes('Promise.all(['), '独立请求应并行')
  assert.ok(pageJs.includes('_hqHomeAt'), '总览数据应有短时缓存')
  assert.ok(hq.includes('_hqHomeAt = Date.now()'), '总览刷新后应记录时间')
  assert.ok(shared.includes('_adminBadgeTimer'), '角标刷新应防抖')
  assert.ok(pageJs.includes('onUnload()'), '页面卸载应清理定时器')
})

test('置顶管理展示在院校首页，内容治理不再渲染置顶面板', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
  const homeWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  assert.equal(wxml.includes("contentSubTab === 'pins'"), false, '内容治理不再有置顶子段')
  assert.ok(homeWxml.includes('sh-pin-section'), '院校首页应展示置顶管理')
  assert.ok(homeWxml.includes('bindtap="cancelPin"'), '院校首页应提供结束置顶')
})

test('管理端弹窗完成组件化', () => {
  const names = ['admin-announcement-sheet', 'admin-assessment-rules', 'admin-sample-sheet']
  for (const name of names) {
    assert.ok(fs.existsSync(path.join(__dirname, `../miniprogram/components/${name}/${name}.wxml`)), `${name} 应存在`)
    assert.ok(wxml.includes(`<${name}`), `${name} 应在治理页使用`)
  }
  const schoolsWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-schools/admin-schools.wxml'), 'utf8')
  assert.ok(schoolsWxml.includes('<admin-school-sheet'), '校区弹窗应只在校区管理中心使用')
})

test('弹窗组件使用自身属性名且 WXML 标签闭合', () => {
  const cases = [
    ['admin-sample-sheet', ['form.', 'categories', 'show'], ['sampleForm', 'sampleCategories', 'showSampleModal']],
    ['admin-announcement-sheet', ['modal.'], ['announcementModal']],
    ['admin-school-sheet', ['modal.'], ['schoolModal']]
  ]
  for (const [name, required, forbidden] of cases) {
    const src = fs.readFileSync(path.join(__dirname, `../miniprogram/components/${name}/${name}.wxml`), 'utf8')
    for (const token of required) assert.ok(src.includes(token), `${name} 应使用属性 ${token}`)
    for (const token of forbidden) assert.equal(src.includes(token), false, `${name} 不应引用页面状态 ${token}`)
    const opens = (src.match(/<view\b/g) || []).length
    const closes = (src.match(/<\/view>/g) || []).length
    assert.equal(opens, closes, `${name} 的 view 标签应闭合`)
  }
})

test('管理端权限收口为角色预设与能力清单', () => {
  const caps = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/capabilities.js'), 'utf8')
  const router = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/router.js'), 'utf8')
  const shared = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/shared.js'), 'utf8')
  assert.ok(caps.includes("hq_admin: ['*']"), '总部应使用通配能力')
  assert.ok(caps.includes("'enforcement.restrict'"), '大主持应使用能力名')
  assert.ok(caps.includes('function authorize('), '应提供统一授权入口')
  assert.ok(shared.includes('return authorize(roleRecord, action, schoolId)'), 'scopeError 应收口到 authorize')
  assert.ok(router.includes('canRoleAction(role, action)'), '路由前置门应使用统一能力判断')
  assert.equal(router.includes('BIG_HOST_ALLOWED_LEGACY_ACTIONS'), false, '不应保留硬编码角色白名单')
})



test('全局封禁审核卡片展示账号申诉内容', () => {
  const router = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/router.js'), 'utf8')
  assert.ok(router.includes("db.collection('appeals')"), '封禁申请应关联申诉集合')
  assert.ok(router.includes('item.appeal = byRestriction || byUser || null'), '应优先按处罚关联、再按用户兜底')
  const banWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-ban-review-sheet/admin-ban-review-sheet.wxml'), 'utf8')
  assert.ok(banWxml.includes('brs-appeal'), '审核卡片应展示申诉卡片')
  assert.ok(banWxml.includes('item.appeal.reason'), '审核卡片应展示申诉理由')
  assert.ok(banWxml.includes('用户申诉'), '无申诉时应明确提示')
})

test('管理端 7 页拆分：工作台、审计、校区页已落地并共用外壳', () => {
  const app = JSON.parse(fs.readFileSync(path.join(__dirname, '../miniprogram/app.json'), 'utf8'))
  const admin = (app.subpackages || []).find(item => item.root === 'package-admin') || { pages: [] }
  for (const page of ['pages/admin-workbench/admin-workbench', 'pages/admin-audit/admin-audit', 'pages/admin-schools/admin-schools']) {
    assert.ok(admin.pages.includes(page), `${page} 应注册`)
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      assert.ok(fs.existsSync(path.join(__dirname, `../miniprogram/package-admin/${page}.${ext}`)), `${page}.${ext} 应存在`)
    }
  }
  const wd = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/my/wd/wd.wxml'), 'utf8')
  assert.ok(wd.includes('/package-admin/pages/admin-workbench/admin-workbench'), '管理中心入口应指向工作台')
})

test('工作台进入院校首页，院校首页进入治理与运营', () => {
  const workbench = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-workbench/admin-workbench.js'), 'utf8')
  const home = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.js'), 'utf8')
  assert.ok(workbench.includes('admin-school-home/admin-school-home'), '工作台应进入院校首页')
  assert.ok(home.includes('admin-governance/admin-governance'), '院校首页应进入院校治理')
  assert.ok(home.includes('admin-operation/admin-operation'), '院校首页应进入院校运营')
  for (const page of ['admin-school-home/admin-school-home', 'admin-operation/admin-operation']) {
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      assert.ok(fs.existsSync(path.join(__dirname, `../miniprogram/package-admin/pages/${page}.${ext}`)), `${page}.${ext} 应存在`)
    }
  }
})

test('院校运营页只保留团队与申请认证，并同步院校名称', () => {
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-operation/admin-operation.js'), 'utf8')
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-operation/admin-operation.wxml'), 'utf8')
  for (const token of ['appointHost', 'revokeHost', 'resolveHostApplication', 'reviewCampusAuth']) {
    assert.ok(js.includes(token), `运营页应接入 ${token}`)
  }
  assert.ok(js.includes("label: '团队'") && js.includes("label: '申请认证'"), '保留团队与申请认证')
  assert.equal(js.includes("label: '公告'"), false, '公告已移到院校首页')
  assert.equal(js.includes("label: '运营数据'"), false, '运营数据已移除')
  assert.ok(js.includes('setNavigationBarTitle'), '原生导航栏应同步院校名称')
  assert.ok(wxml.includes('admin-sub-tabs'), '运营页应使用统一子段组件')
})

test('工作台待办按类型进入对应院校与分类', () => {
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-workbench/admin-workbench.js'), 'utf8')
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-workbench/admin-workbench.wxml'), 'utf8')
  assert.ok(js.includes('openTodo(e)'), '工作台应提供分类待办跳转')
  assert.ok(wxml.includes('data-type="reports"'), '举报待办应带 reports 类型')
  assert.ok(js.includes('admin-operation/admin-operation') && js.includes('tab=review'), '申请认证应进入院校运营审核分类')
  assert.ok(wxml.includes('data-type="bans"') && wxml.includes('data-type="appeals"'), '封禁与申诉待办应带对应类型')
})

test('7 页管理端旧链接兼容与通知链路不变', () => {
  const governance = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js'), 'utf8')
  assert.ok(governance.includes("incoming.tab === '5'"), '旧工作台链接应转到新工作台')
  assert.ok(governance.includes("String(incoming.tab) === '3'"), '旧团队链接应转到院校运营')
  assert.ok(governance.includes("this._options.tab) === '4'") && governance.includes("admin-school-home/admin-school-home?schoolId"), '旧 HQ 运营链接应转到院校首页')
  const message = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')
  assert.ok(message.includes("assessmentStatus === 'revoked'"), '考核通知跳转保护仍保留')
  assert.ok(message.includes('/pages/my/campus-auth/campus-auth'), '学籍认证通知跳转仍保留')
})

test('工作台把全平台封禁收进今日待办弹窗，不再提供自助提交入口', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-workbench/admin-workbench.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-workbench/admin-workbench.js'), 'utf8')
  const service = fs.readFileSync(path.join(__dirname, '../miniprogram/services/admin-service.js'), 'utf8')
  assert.ok(wxml.includes('data-type="bans"'), '今日待办保留封禁一行')
  assert.ok(wxml.includes('<admin-ban-review-sheet'), '点击后使用封禁审核弹窗')
  assert.equal(wxml.includes('wb-ban-card'), false, '工作台不再内联卡片')
  assert.equal(wxml.includes('submitBanForm'), false, '不提供自助提交表单')
  assert.equal(js.includes('submitBanForm'), false, '不保留提交逻辑')
  assert.equal(service.includes('function createGlobalBanRequest'), false, '移除未使用的提交包装')
})

test('全平台封禁审核卡片展示用户头像、关联帖子与协调按钮', () => {
  const router = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/router.js'), 'utf8')
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-ban-review-sheet/admin-ban-review-sheet.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-ban-review-sheet/admin-ban-review-sheet.wxss'), 'utf8')
  assert.ok(router.includes('evidencePosts'), '接口应补充关联帖子')
  assert.ok(wxml.includes('brs-avatar'), '卡片应展示头像')
  assert.ok(wxml.includes('item.evidencePosts'), '卡片应展示关联帖子')
  assert.ok(wxml.includes('item.appeal'), '卡片应展示账号申诉')
  assert.ok(wxml.includes('brs-btn-approve') && wxml.includes('brs-btn-reject'), '审核按钮应使用独立样式')
  assert.ok(/\.brs-btn-approve[^}]*font-size: 24rpx/.test(wxss), '批准按钮字号应为 24rpx')
  assert.ok(/\.brs-btn-reject[^}]*font-size: 24rpx/.test(wxss), '驳回按钮字号应为 24rpx')
})

test('全平台封禁审核弹窗使用项目半屏样式与现有卡片结构', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-ban-review-sheet/admin-ban-review-sheet.wxml'), 'utf8')
  const json = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-workbench/admin-workbench.json'), 'utf8')
  assert.ok(wxml.includes('ui-sheet-mask') && wxml.includes('ui-sheet'), '应复用项目半屏抽屉样式')
  assert.ok(wxml.includes('scroll-view'), '多张卡片应可滚动')
  assert.ok(json.includes('admin-ban-review-sheet'), '工作台应注册审核弹窗')
})

test('工作台封禁审核点击后直接执行，不再要求填写理由', () => {
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-workbench/admin-workbench.js'), 'utf8')
  const start = js.indexOf('async approveBan')
  const end = js.indexOf('viewUser(e)')
  const section = js.slice(start, end)
  assert.ok(section.includes('approveGlobalBan(id'), '批准应直接调用接口')
  assert.ok(section.includes('rejectGlobalBan(id'), '驳回应直接调用接口')
  assert.equal(section.includes('showModal'), false, '审批不再弹理由输入框')
  assert.ok(section.includes('_banBusy'), '审批应有防重复提交')
})

test('封禁审核弹窗去掉标题、关闭按钮与数量文案，保持约三分之二高度', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-ban-review-sheet/admin-ban-review-sheet.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-ban-review-sheet/admin-ban-review-sheet.wxss'), 'utf8')
  assert.equal(wxml.includes('brs-summary'), false, '去掉待处理数量文案')
  assert.equal(wxml.includes('ui-sheet-header'), false, '去掉顶部标题栏')
  assert.equal(wxml.includes('ui-sheet-close'), false, '去掉右侧关闭按钮')
  assert.ok(wxml.includes('scroll-view'), '多卡片时可滚动')
  assert.ok(/\.brs-sheet[^}]*height: 66vh/.test(wxss), '弹窗高度约为屏幕三分之二')
  assert.ok(/\.brs-sheet[^}]*max-height: 84vh/.test(wxss), '内容过多时限制最大高度')
})

test('工作台底部平台工具保留三列卡片样式', () => {
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-workbench/admin-workbench.wxss'), 'utf8')
  assert.ok(/\.wb-tools[^}]*grid-template-columns: repeat\(3, 1fr\)/.test(wxss), '平台工具应为三列网格')
  assert.ok(/\.wb-tool\s*\{[^}]*border-radius: 18rpx/.test(wxss), '平台工具卡片应有统一圆角')
  assert.ok(/\.wb-tool-name[^}]*font-size: 21rpx/.test(wxss), '平台工具文字应使用统一字号')
})

test('院校首页去掉页面内顶部栏，只用原生导航栏显示学校名称', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.js'), 'utf8')
  assert.ok(wxml.includes('show-header="{{false}}"'), '页面内顶部栏应隐藏')
  assert.equal(wxml.includes('返回工作台'), false, '不再显示页面内返回工作台')
  assert.ok(js.includes('setNavigationBarTitle'), '由原生导航栏同步学校名称')
})

test('院校治理页标题、Tab 与内容列表已按规范收敛', () => {
  const page = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js'), 'utf8')
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8')
  assert.ok(page.includes('syncNavigationTitle'), '院校治理页应同步原生导航栏学校名称')
  assert.ok(/\.sub-tab-chip[^}]*height: 64rpx/.test(wxss), '一级 Tab 高度应统一为 64rpx')
  assert.ok(/\.sub-tab-chip[^}]*border-radius: 10rpx/.test(wxss), '一级 Tab 圆角应统一为轻微圆角')
  assert.equal(wxml.includes('selectContentPostType'), false, '内容列表不再显示普通帖/派单筛选')
  assert.ok(wxml.includes("contentSearchKeyword ? '没有匹配的内容'"), '空状态只保留搜索提示')
  assert.ok(page.includes("tab === 'pins' && !this.data.currentSchoolId"), '置顶管理缺少院校时应安全拦截')
})

test('管理端操作栏命名 slot 必须开启 multipleSlots', () => {
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-action-bar/admin-action-bar.js'), 'utf8')
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-action-bar/admin-action-bar.wxml'), 'utf8')
  assert.ok(wxml.includes('name="left"') && wxml.includes('name="right"'), '应使用命名 slot')
  assert.ok(js.includes('multipleSlots: true'), '命名 slot 组件必须开启 multipleSlots')
})

test('院校首页顺序为入口、公告、置顶，历史置顶可进详情', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.js'), 'utf8')
  const entry = wxml.indexOf('bindtap="openGovernance"')
  const ann = wxml.indexOf('sh-ann-section')
  const pin = wxml.indexOf('sh-pin-section')
  assert.ok(entry > 0 && ann > entry && pin > ann, '公告应在入口后、置顶前')
  assert.ok(wxml.includes('sh-history-item') && wxml.includes('data-postid'), '历史置顶应可点击')
  assert.ok(js.includes('ds.postid ||'), '历史置顶应使用对应帖子 ID 跳转')
  assert.ok(js.includes('listSchoolAnnouncementsAdmin'), '院校首页应加载校园公告')
  assert.ok(js.includes('createSchoolAnnouncement'), '院校首页应支持发布公告')
})

test('院校首页公告与置顶历史使用可滚动弹窗', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.js'), 'utf8')
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxss'), 'utf8')
  assert.ok(wxml.includes('bindtap="openCreateAnnouncement"'), '发布公告应打开填写弹窗')
  assert.ok(wxml.includes('announcementHistoryShow') && wxml.includes('pinHistoryShow'), '应提供历史公告与历史置顶弹窗')
  assert.ok(wxml.includes('bindscrolltolower="loadMoreAnnouncementHistory"'), '历史公告应滚动加载')
  assert.ok(wxml.includes('bindscrolltolower="loadMorePinHistory"'), '历史置顶应滚动加载')
  assert.ok(js.includes('loadAnnouncementHistory') && js.includes('pinHistoryVisible'), '应维护分页状态')
  assert.ok(/\.sh-ann-create[^}]*justify-content: center/.test(wxss), '发布公告按钮文字应居中')
  assert.ok(/\.sh-ann-create[^}]*font-size: 20rpx/.test(wxss), '发布公告按钮字号应为 20rpx')
})

test('院校运营页去掉页面内顶部栏，仅保留原生导航栏院校名', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-operation/admin-operation.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-operation/admin-operation.js'), 'utf8')
  assert.ok(wxml.includes('show-header="{{false}}"'), '页面内顶部栏应隐藏')
  assert.equal(wxml.includes('backLabel="院校首页"'), false, '不再显示页面内返回院校首页')
  assert.ok(js.includes('setNavigationBarTitle'), '由原生导航栏同步院校名称')
  assert.ok(wxml.includes('op-top-gap'), '隐藏顶部栏后应保留顶部留白')
})

test('院校首页公告/置顶显示当前卡片，空状态为小灰字，历史弹窗无关闭按钮', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.js'), 'utf8')
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxss'), 'utf8')
  assert.ok(wxml.includes('currentAnnouncement') && wxml.includes('当前院校暂无置顶') === false, '应显示当前公告/置顶卡片')
  assert.ok(wxml.includes('暂无公告') && wxml.includes('暂无置顶'), '空状态应显示暂无公告/暂无置顶')
  assert.ok(js.includes("item.status === 'active'"), '应定位当前生效公告')
  assert.equal(wxml.includes('sh-history-close'), false, '历史弹窗去掉关闭按钮')
  assert.ok(/\.sh-ann-create[^}]*height: var\(--ui-btn-height-xs, 44rpx\)/.test(wxss), '发布公告按钮高度应为 44rpx')
  assert.ok(/\.sh-ann-create[^}]*font-size: 20rpx/.test(wxss), '发布公告按钮字号应为 20rpx')
})

test('发布公告弹窗使用全局半屏样式并包含标题正文表单', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-announcement-sheet/admin-announcement-sheet.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-announcement-sheet/admin-announcement-sheet.wxss'), 'utf8')
  assert.ok(wxml.includes('ui-sheet-mask') && wxml.includes('ui-sheet-body'), '应使用全局半屏抽屉样式')
  assert.ok(wxml.includes('data-field="title"') && wxml.includes('data-field="content"'), '应提供标题与正文输入')
  assert.ok(wxml.includes('ann-btn confirm'), '应提供发布按钮')
  const common = fs.readFileSync(path.join(__dirname, '../miniprogram/styles/common.wxss'), 'utf8')
  assert.ok(common.includes('.admin-form-input') && common.includes('.admin-form-textarea'), '应使用共享表单样式')
})

test('公告弹窗样式显式引入使用页面，避免组件样式未加载', () => {
  for (const page of ['admin-school-home', 'admin-governance']) {
    const wxss = fs.readFileSync(path.join(__dirname, `../miniprogram/package-admin/pages/${page}/${page}.wxss`), 'utf8')
    assert.ok(wxss.includes('components/admin-announcement-sheet/admin-announcement-sheet.wxss'), `${page} 应引入公告弹窗样式`)
  }
})

test('院校首页顶部操作按钮使用 view 触发布局，避免原生 button 行高导致文字偏移', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  assert.ok(/<view class="sh-ann-create"[^>]*bindtap="openCreateAnnouncement"/.test(wxml), '发布公告应使用 view')
  assert.ok(wxml.includes('<view class="sh-ann-history" bindtap="openAnnouncementHistory">'), '历史公告应使用 view')
  assert.ok(/<view class="sh-ann-history"[^>]*bindtap="openPinHistory"/.test(wxml), '历史置顶应使用 view')
  assert.equal(wxml.includes('<button class="sh-ann-create"'), false, '不再使用原生 button')
})

test('院校首页去掉范围提示文字和总部不限次说明', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  assert.equal(wxml.includes('院校范围已锁定'), false, '去掉院校范围提示')
  assert.equal(wxml.includes('本页所有操作只影响当前院校'), false, '去掉范围说明')
  assert.equal(wxml.includes('sh-scope-mark'), false, '不再显示底部院校图标')
  assert.equal(wxml.includes('总部不限次'), false, '去掉总部不限次文案')
})

test('院校运营页标题对 URL 编码的院校名做安全解码', () => {
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-operation/admin-operation.js'), 'utf8')
  assert.ok(js.includes('decodeURIComponent'), '应解码 URL 编码的院校名')
  assert.ok(js.includes('const displayName = decodeName'), '应先解码再设置标题')
  assert.ok(js.includes('this.applyTitle(displayName)'), '应使用解码后的名称设置原生标题')
})

test('主持人申请卡片展示头像昵称并可进入主页，操作按钮更小且居中', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-operation/admin-operation.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-operation/admin-operation.js'), 'utf8')
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-operation/admin-operation.wxss'), 'utf8')
  assert.ok(wxml.includes('op-avatar') && wxml.includes('applicantAvatar'), '申请卡片应展示头像')
  assert.ok(wxml.includes('applicantName'), '申请卡片应展示昵称')
  assert.ok(wxml.includes('bindtap="viewApplicant"'), '点击申请人应进入主页')
  assert.ok(js.includes('/pages/user-home/user-home'), '应跳转用户主页')
  assert.ok(wxml.includes('op-action sub') && wxml.includes('op-action danger-text'), '只保留备选与驳回按钮')
  assert.equal(wxml.includes('data-decision="approved"'), false, '不再提供直接通过按钮')
  assert.ok(/\.op-action[^}]*height: 44rpx/.test(wxss), '按钮高度应为 44rpx')
  assert.ok(/\.op-action[^}]*font-size: 20rpx/.test(wxss), '按钮字号应为 20rpx')
  assert.ok(/\.op-action[^}]*justify-content: center/.test(wxss), '按钮文字应居中')
})

test('主持人申请联系方式支持点击复制', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-operation/admin-operation.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-operation/admin-operation.js'), 'utf8')
  assert.ok(wxml.includes('bindtap="copyApplicantContact"') && wxml.includes('data-contact'), '联系方式应可点击复制')
  assert.ok(js.includes('setClipboardData'), '应调用剪贴板接口')
  assert.ok(js.includes('copyApplicantContact'), '应提供复制处理方法')
})

test('主持人申请备选后通知用户可联系总部管理员', () => {
  const js = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/host-application.js'), 'utf8')
  assert.ok(js.includes('主持人申请已通过备选'), '通知标题应明确已通过备选')
  assert.ok(js.includes('可联系总部管理员'), '通知内容应提示联系总部管理员')
})

test('历史置顶卡片文字省略并隐藏滚动条', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxss'), 'utf8')
  assert.ok(wxml.includes('show-scrollbar="{{false}}"'), '历史弹窗应隐藏滚动条')
  assert.ok(/\.sh-history-item \.sh-pin-history-text[^}]*text-overflow: ellipsis/.test(wxss), '历史置顶文字应省略')
  assert.ok(/\.sh-history-item \.sh-pin-history-text[^}]*white-space: nowrap/.test(wxss), '历史置顶文字应单行')
})

test('治理页头部四角圆角，Tab 与按钮改为轻微圆角', () => {
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8')
  const tabs = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-sub-tabs/admin-sub-tabs.wxss'), 'utf8')
  assert.ok(/\.dashboard-header[^}]*margin: 20rpx 20rpx 0/.test(wxss), '顶部看板应保留上左右边距')
  assert.ok(/\.dashboard-header[^}]*border-radius: 20rpx/.test(wxss), '顶部看板应四角圆角')
  assert.equal(/\.dashboard-header[^}]*border-bottom-left-radius/.test(wxss), false, '不再只圆下角')
  assert.ok(/\.ast\s*\{[^}]*border-radius: 10rpx/.test(tabs), '内容子段应轻微圆角')
  assert.ok(/\.governance-page button[^}]*border-radius: 10rpx/.test(wxss), '页面按钮应轻微圆角')
})

test('管理端加载统一使用项目 loading2.gif 组件', () => {
  const app = JSON.parse(fs.readFileSync(path.join(__dirname, '../miniprogram/app.json'), 'utf8'))
  assert.equal(app.usingComponents['admin-loading'], '/components/admin-loading/admin-loading', '应全局注册 admin-loading')
  const pages = ['admin-workbench', 'admin-governance', 'admin-school-home', 'admin-schools', 'admin-audit', 'admin-operation', 'ai-operations']
  for (const name of pages) {
    const wxml = fs.readFileSync(path.join(__dirname, `../miniprogram/package-admin/pages/${name}/${name}.wxml`), 'utf8')
    assert.ok(wxml.includes('<admin-loading'), `${name} 应使用统一加载组件`)
  }
  const loading = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-loading/admin-loading.wxml'), 'utf8')
  assert.ok(loading.includes('/images/loading2.gif'), '加载动图应使用项目 loading2.gif')
})

test('工作台加载期间只显示加载图标，不渲染页面内容', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-workbench/admin-workbench.wxml'), 'utf8')
  const loadingIndex = wxml.indexOf('wb-page-loading')
  const shellIndex = wxml.indexOf('<admin-page-shell')
  assert.ok(loadingIndex > 0 && loadingIndex < shellIndex, '加载层应在页面外壳之前')
  assert.ok(wxml.includes('<view class="wb-page-loading" wx:if="{{loading}}">'), '加载时只渲染加载层')
  assert.ok(wxml.includes('<admin-page-shell wx:else'), '加载结束后才渲染工作台外壳')
})

test('管理端 WXSS 花括号成对，避免删除样式后残留语法错误', () => {
  const pages = ['admin-workbench', 'admin-governance', 'admin-school-home', 'admin-schools', 'admin-audit', 'admin-operation']
  for (const name of pages) {
    const wxss = fs.readFileSync(path.join(__dirname, `../miniprogram/package-admin/pages/${name}/${name}.wxss`), 'utf8')
    assert.equal((wxss.match(/\{/g) || []).length, (wxss.match(/\}/g) || []).length, `${name}.wxss 花括号应成对`)
  }
})

test('举报/申诉原因弹窗底部按钮文字垂直居中', () => {
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/components/admin-reason-sheet/admin-reason-sheet.wxss'), 'utf8')
  assert.ok(/\.ars-btn[^}]*display: flex/.test(wxss), '按钮应使用 flex 布局')
  assert.ok(/\.ars-btn[^}]*align-items: center/.test(wxss), '按钮文字应垂直居中')
  assert.ok(/\.ars-btn[^}]*justify-content: center/.test(wxss), '按钮文字应水平居中')
  assert.ok(/\.ars-btn[^}]*line-height: 1/.test(wxss), '不再依赖 height 行高居中')
})

test('全局审计去掉页内返回栏，加载时只显示加载图标', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-audit/admin-audit.wxml'), 'utf8')
  assert.equal(wxml.includes('back="{{true}}"'), false, '不再显示页面内返回栏')
  assert.ok(wxml.includes('show-header="{{false}}"'), '只保留原生导航栏')
  assert.ok(wxml.includes('wx:if="{{loading}}"') && wxml.includes('au-page-loading'), '加载层独立显示')
  assert.ok(wxml.indexOf('au-page-loading') < wxml.indexOf('<admin-page-shell'), '加载层应在页面外壳之前')
  assert.ok(wxml.includes('<admin-page-shell wx:else'), '加载结束后才挂载页面内容')
  assert.ok(wxml.includes('暂无操作日志'), '无数据时才显示暂无操作日志')
})

test('历史公告编辑/上下线按钮小字居中，编辑读取历史列表不报 find 错误', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.js'), 'utf8')
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxss'), 'utf8')
  assert.ok(wxml.includes('sh-history-btn') && wxml.includes('bindtap="openEditAnnouncement"'), '历史公告应使用小按钮')
  assert.ok(wxml.includes('data-status="{{item.status === \'active\' ? \'offline\' : \'active\'}}"'), '上下线按钮应保留状态')
  assert.ok(js.includes('Array.isArray(this.data.announcementHistory)'), '编辑应安全读取历史公告列表')
  assert.ok(js.includes('announcementHistory') && js.includes('.find('), '编辑应从历史列表查找')
  assert.ok(/\.sh-history-btn[^}]*height: 44rpx/.test(wxss), '历史公告按钮高度应为 44rpx')
  assert.ok(/\.sh-history-btn[^}]*font-size: 20rpx/.test(wxss), '历史公告按钮字号应为 20rpx')
  assert.ok(/\.sh-history-btn[^}]*justify-content: center/.test(wxss), '历史公告按钮文字应居中')
})

test('院校首页待处理计数来自真实待办，并给治理/运营入口加红点', () => {
  const ops = fs.readFileSync(path.join(__dirname, '../cloudfunctions/adminAction/ops.js'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.js'), 'utf8')
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  assert.ok(ops.includes('pendingReports: (pendingPostReportsRes.total || 0) + (pendingCommentReportsRes.total || 0)'), '后端应返回待处理举报数')
  assert.ok(ops.includes('pendingAppeals: pendingAppealsRes.total || 0'), '后端应返回待复议申诉数')
  assert.ok(ops.includes('operationStats'), '后端应返回运营待办数')
  assert.ok(js.includes('governance.pendingReports') && js.includes('governance.pendingAppeals'), '前端应读取待办字段')
  assert.ok(wxml.includes('wx:if="{{governancePending > 0}}"') && wxml.includes('wx:if="{{operationPending > 0}}"'), '两个入口应按待办显示红点')
})

test('校区管理中心去掉页内返回栏，仅保留原生导航栏', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-schools/admin-schools.wxml'), 'utf8')
  assert.ok(wxml.includes('show-header="{{false}}"'), '页面内顶部栏应隐藏')
  assert.equal(wxml.includes('back="{{true}}"'), false, '不再显示页面内返回')
  assert.ok(wxml.includes('sc-top-gap'), '隐藏顶部栏后保留顶部留白')
  assert.ok(wxml.includes('共 {{schools.length}} 所院校'), '保留院校数量与新建入口')
})

test('校区管理中心加载失败有重试，并兼容不同院校列表返回结构', () => {
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-schools/admin-schools.js'), 'utf8')
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-schools/admin-schools.wxml'), 'utf8')
  assert.ok(js.includes('Array.isArray(res)'), '应兼容直接返回数组')
  assert.ok(js.includes('res.data && res.data.schools'), '应兼容 data.schools 结构')
  assert.ok(js.includes('getHqHome(0)'), '院校列表为空时应回退总部院校数据')
  assert.ok(wxml.includes('wx:if="{{error}}"') && wxml.includes('bindtap="retry"'), '加载失败应显示重试')
})

test('普通举报已纯粹只读展示，下架或忽略按钮及死代码已彻底清理', () => {
  const moderation = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-moderation.js'), 'utf8')
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
  assert.equal(moderation.includes('handleIgnoreReportedPost'), false, '已清理 handleIgnoreReportedPost')
  assert.equal(moderation.includes('handleHideReportedPost'), false, '已清理 handleHideReportedPost')
  assert.equal(moderation.includes('removeReportedPostFromList'), false, '已清理 removeReportedPostFromList')
  assert.equal(wxml.includes('handleIgnoreReportedPost'), false, 'wxml 已移除忽略按钮')
  assert.equal(wxml.includes('handleHideReportedPost'), false, 'wxml 已移除下架按钮')
})

test('校园治理中心支持上拉触底加载更多数据（内容治理/普通举报/待办申诉）', () => {
  const pageJs = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js'), 'utf8')
  const pageJson = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.json'), 'utf8')
  const moderation = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-moderation.js'), 'utf8')
  const service = fs.readFileSync(path.join(__dirname, '../miniprogram/services/admin-service.js'), 'utf8')

  assert.ok(pageJson.includes('"onReachBottomDistance": 150'), '页面配置应声明触底距离 150')
  assert.ok(pageJs.includes('onReachBottom()'), '主页面应声明 onReachBottom 钩子')
  assert.ok(moderation.includes('loadMorePosts()'), '应支持帖子触底加载更多')
  assert.ok(moderation.includes('loadMoreReports()'), '应支持普通举报触底加载更多')
  assert.ok(moderation.includes('loadMoreAppeals()'), '应支持申诉触底加载更多')
  assert.ok(service.includes('listReports(schoolId, options = {})'), 'adminService.listReports 支持分页参数')
  assert.ok(service.includes('listAppeals(schoolId, options = {})'), 'adminService.listAppeals 支持分页参数')
})

test('内容治理卡片时间统一格式化，不再直接显示原始字符串', () => {
  const page = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js'), 'utf8')
  const moderation = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/governance-moderation.js'), 'utf8')
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
  assert.ok(page.includes('timeText: formatTimeStr(item.time)'), '内容首屏时间应格式化')
  assert.ok(moderation.includes('timeText: formatTimeStr(item.time)'), '加载更多时间应格式化')
  assert.ok(wxml.includes('{{item.timeText || item.time || \'刚刚\'}}'), '卡片优先使用格式化时间')
})

test('大主持考核卡片已迁到院校首页，不再留在治理页', () => {
  const homeWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  const homeJs = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.js'), 'utf8')
  const governanceWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
  assert.ok(homeWxml.includes('<admin-host-assessment'), '院校首页应展示主持人考核卡片')
  assert.ok(homeJs.includes('getBigHostMonthlyProgress'), '院校首页应加载大主持考核')
  assert.ok(homeJs.includes('getSmallHostMonthlyProgress'), '院校首页应加载小主持考核')
  assert.equal(governanceWxml.includes('我的大主持考核'), false, '治理页不再渲染大主持考核')
  assert.equal(governanceWxml.includes('我的小主持考核'), false, '治理页不再渲染小主持考核')
})
