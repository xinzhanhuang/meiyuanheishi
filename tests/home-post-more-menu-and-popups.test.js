const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')

// 提供全局微信环境 Mock
let mockAppInstance = {
  userInfo: { userId: 'user_author_1', _id: 'user_doc_1', userinfo: { login: true }, ban: false },
  currentSchool: { id: 'tjarts' },
  getCurrentSchoolId: () => 'tjarts'
}
global.getApp = () => mockAppInstance

let toastMsg = ''
let navUrl = ''
global.wx = {
  showToast: ({ title }) => { toastMsg = title },
  showLoading: () => {},
  hideLoading: () => {},
  showModal: ({ success }) => { if (typeof success === 'function') success({ confirm: true }) },
  showActionSheet: ({ success }) => { if (typeof success === 'function') success({ tapIndex: 0 }) },
  navigateTo: ({ url }) => { navUrl = url },
  getWindowInfo: () => ({ windowHeight: 800 }),
  getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
  onKeyboardHeightChange: () => {},
  cloud: {
    callFunction: async () => ({ result: { success: true } })
  }
}

test('首页帖子右上角「更多」操作菜单与弹窗对齐专项测试', async (t) => {
  // 1. post-item 组件静态结构与样式
  await t.test('1. post-item 组件右上角包含更多按钮并派发 more 事件', () => {
    const itemWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxml'), 'utf8')
    const itemWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxss'), 'utf8')
    const itemJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.js'), 'utf8')

    // WXML 包含右上角更多按钮且在非派单帖展示，使用 catchtap 阻止冒泡
    assert.match(itemWxml, /wx:if=['"]\{\{!item\.ss_xx\.orderdetail\.openlocationtitle\}\}['"]\s+class=['"]post-top-more-btn['"]/, 'post-item 更多按钮仅在非派单帖子显示')
    assert.match(itemWxml, /catchtap=['"]onMoreTap['"]/, '更多按钮必须使用 catchtap="onMoreTap" 避免触发整个卡片跳转')
    assert.match(itemWxml, /class=['"]post-top-more-dots['"]>···<\/text>/, '按钮文字必须为朵朵原版规范的 ···')

    // 去除活动结束印章图片与红色小字，改为非派单帖子活动结束时的浅灰色背景大字水印「活动结束」
    const plate2Wxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
    const plate2Wxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.wxss'), 'utf8')
    assert.doesNotMatch(itemWxml, /activity-over-img|帖子活动结束\(公章\)|·活动结束/, 'post-item 必须移除活动结束图片印章与小字')
    assert.match(itemWxml, /wx:if=['"]\{\{item\.ss_xx\.isover\s*&&\s*!item\.ss_xx\.orderdetail\.openlocationtitle\}\}['"]\s+class=['"]activity-over-watermark['"]>活动结束<\/view>/, 'post-item 非派单帖子活动结束时必须显示浅灰背景水印「活动结束」')
    assert.match(plate2Wxml, /wx:if=['"]\{\{ss_xx\.ss_xx\.isover\s*&&\s*!ss_xx\.ss_xx\.orderdetail\.openlocationtitle\}\}['"]\s+class=['"]activity-over-watermark['"]>活动结束<\/view>/, '详情页 plate2 非派单帖子活动结束时必须显示浅灰背景水印「活动结束」')

    // WXSS 样式与详情页对齐，且未接单/已接单标签紧贴卡片右侧
    assert.match(itemWxss, /\.post-top-more-btn\s*\{/, '必须声明 .post-top-more-btn 样式')
    assert.match(itemWxss, /\.post-top-more-dots\s*\{/, '必须声明 .post-top-more-dots 样式')
    assert.match(itemWxss, /letter-spacing:\s*2rpx/, '必须保持规范字间距')
    assert.match(itemWxss, /\.activity-over-watermark\s*\{[\s\S]*?color:\s*rgba\(0,\s*0,\s*0,\s*0\.0/, 'post-item 必须声明浅灰色背景大字水印 .activity-over-watermark 样式')
    assert.match(plate2Wxss, /\.activity-over-watermark\s*\{[\s\S]*?color:\s*rgba\(0,\s*0,\s*0,\s*0\.0/, 'plate2 必须声明浅灰色背景大字水印 .activity-over-watermark 样式')
    assert.match(itemWxss, /\.order-status-untaken,\s*\.order-status-taken\s*\{[\s\S]*?margin-right:\s*-24rpx/, '未接单/已接单标签必须使用负右边距紧贴帖子卡片右侧')

    // JS 派发 more 事件
    assert.match(itemJs, /onMoreTap:\s*function/, 'post-item.js 必须实现 onMoreTap 方法')
    assert.match(itemJs, /this\.triggerEvent\(['"]more['"]/, 'onMoreTap 必须向父级派发 more 事件')
  })

  // 2. 首页使用统一的 post-more-modal 组件（与板块页/主页/搜索页一致）
  await t.test('2. 首页通过 post-more-modal 组件提供一级菜单与二级举报抽屉', () => {
    const indexWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/index/index.wxml'), 'utf8')
    const indexJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/index/index.json'), 'utf8'))
    const compWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-more-modal/post-more-modal.wxml'), 'utf8')
    const compWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-more-modal/post-more-modal.wxss'), 'utf8')

    // 组件注册与挂载
    assert.equal(indexJson.usingComponents['post-more-modal'], '/components/post-more-modal/post-more-modal',
      '首页必须在 index.json 注册 post-more-modal')
    assert.match(indexWxml, /bind:more=['"]onPostMore['"]/, '首页 post-item 必须绑定 bind:more="onPostMore"')
    assert.match(indexWxml, /<post-more-modal\b/, '首页必须挂载 post-more-modal 组件')

    // 关键 props 透传（保持首页既有数据字段）
    for (const prop of [
      'show="{{showMoreModal}}"',
      'post="{{moreActivePost}}"',
      'index="{{moreActiveIndex}}"',
      'is-owner="{{moreIsOwner}}"',
      'is-admin="{{moreIsAdmin}}"',
      'host-menu-action="{{hostMenuAction}}"',
      'show-report="{{showReportDialog}}"',
      'report-reasons="{{reportReasons}}"',
      'checked-report-map="{{checkedReportMap}}"'
    ]) {
      assert.ok(indexWxml.includes(prop), `首页必须透传 ${prop}`)
    }

    // 关键事件绑定到首页既有 handler
    for (const binding of [
      'bind:close="closeAllPopups"',
      'bind:sharefriend="handleMenuShareFriend"',
      'bind:sharetimeline="handleMenuShareTimeline"',
      'bind:edit="handleMenuEdit"',
      'bind:status="handleMenuStatus"',
      'bind:hostaction="handleMenuHostAction"',
      'bind:hostpin="handleHostPinAction"',
      'bind:openreport="openReportPopup"',
      'bind:closereport="closeReportDialog"',
      'bind:togglereport="toggleReportReason"',
      'bind:submitreport="submitReport"'
    ]) {
      assert.ok(indexWxml.includes(binding), `首页必须绑定 ${binding}`)
    }

    // 组件自身结构与样式仍完整
    assert.match(compWxml, /转发给好友/, '组件必须包含转发给好友')
    assert.match(compWxml, /open-type=['"]share['"]/, '转发给好友必须使用 open-type="share"')
    assert.match(compWxml, /转发到朋友圈/, '组件必须包含转发到朋友圈')
    assert.match(compWxss, /\.more-operate-panel/, '组件样式必须包含 .more-operate-panel')
    assert.match(compWxss, /\.report-dialog-panel/, '组件样式必须包含 .report-dialog-panel')
    assert.match(compWxss, /\.more-operate-grid/, '组件样式必须包含网格布局 .more-operate-grid')
    assert.match(compWxss, /\.btn-reset/, '组件样式必须包含 .btn-reset')

    // 首页不再保留第二套内联弹窗
    assert.doesNotMatch(indexWxml, /class=['"]more-operate-panel/, '首页不应再有内联一级弹窗')
    assert.doesNotMatch(indexWxml, /class=['"]report-dialog-panel/, '首页不应再有内联举报抽屉')
  })

  // 3. 首页 index-more.js 业务逻辑完整闭环
  await t.test('3. index-more.js 正确处理点击弹窗、权限区分、多选举报、状态切换与删除', async () => {
    const indexMore = require('../miniprogram/utils/index-more')
    const postService = require('../miniprogram/services/post-service')
    const adminService = require('../miniprogram/services/admin-service')

    // Mock 全局环境
    const mockPost = {
      _id: 'post_home_test_1',
      schoolId: 'tjarts',
      ss_xx: {
        lzid: 'user_author_1',
        nr: '这是一条首页测试帖子',
        orderdetail: {
          openlocationtitle: '梅园食堂',
          takeorder: false
        }
      }
    }

    let pageData = {
      showMoreModal: false,
      showReportDialog: false,
      moreActivePost: null,
      moreActiveIndex: 0,
      moreIsOwner: false,
      moreIsAdmin: false,
      hostMenuAction: '',
      hostModerationRole: '',
      hostCanPin: false,
      hostPinMenuMode: 'loading',
      reportReasons: ['违反法律或校规', '低俗、色情或暴力', '侮辱谩骂或引战', '商业牟利或营销引流', '侵犯隐私或人肉搜索'],
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false,
      ss_xx: [mockPost],
      homePinPost: null
    }

    const mockCtx = {
      data: pageData,
      setData(patch, cb) {
        Object.assign(pageData, patch)
        if (typeof cb === 'function') cb()
      },
      ...indexMore
    }

    // A. 模拟作者点击更多
    mockAppInstance.userInfo = { userId: 'user_author_1', _id: 'user_doc_1', userinfo: { login: true }, ban: false }

    const origGetContextCached = adminService.getContextCached
    adminService.getContextCached = async () => ({
      v2: { isHqAdmin: false, schools: [] }
    })

    mockCtx.onPostMore({ detail: { item: mockPost, index: 0 } })
    assert.equal(mockCtx.data.showMoreModal, true, '点击更多后一级弹窗必须展开')
    assert.equal(mockCtx.data.moreIsOwner, true, '发帖人自身查看必须判断为作者')

    // 等待异步权限加载微任务
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(mockCtx.data.moreIsAdmin, false, '普通作者不能获得管理员角色')

    // B. 打开二级举报弹窗
    mockCtx.openReportPopup()
    assert.equal(mockCtx.data.showMoreModal, false, '打开二级举报弹窗时一级弹窗应关闭')
    assert.equal(mockCtx.data.showReportDialog, true, '二级举报弹窗必须展示')

    // C. 多选举报原因切换
    mockCtx.toggleReportReason({ currentTarget: { dataset: { index: 1 } } })
    mockCtx.toggleReportReason({ currentTarget: { dataset: { index: 3 } } })
    assert.deepEqual(mockCtx.data.selectedReportIndices, [1, 3], '多选索引必须为 [1, 3]')

    // C2. 组件事件形态：post-more-modal 通过 e.detail.index 传参，必须同样生效
    mockCtx.toggleReportReason({ detail: { index: 0 } })
    assert.deepEqual(mockCtx.data.selectedReportIndices, [0, 1, 3], '组件事件（detail.index）必须能勾选')
    mockCtx.toggleReportReason({ detail: { index: 0 } })
    assert.deepEqual(mockCtx.data.selectedReportIndices, [1, 3], '组件事件再次点击必须能取消勾选')
    mockCtx.toggleReportReason({ detail: {} })
    assert.deepEqual(mockCtx.data.selectedReportIndices, [1, 3], '缺少 index 时不得改动选择')

    // D. 提交举报
    let reportedPayload = null
    const origReportPost = postService.reportPost
    postService.reportPost = async (payload) => {
      reportedPayload = payload
      return { success: true }
    }

    await mockCtx.submitReport()
    assert.ok(reportedPayload, '必须调用 reportPost')
    assert.equal(reportedPayload.id, 'post_home_test_1')
    assert.match(reportedPayload.reason, /低俗、色情或暴力/)
    assert.match(reportedPayload.reason, /商业牟利或营销引流/)
    assert.equal(mockCtx.data.showReportDialog, false, '提交举报后弹窗必须关闭')
    assert.equal(toastMsg, '举报成功', '提交举报后应提示成功')

    // 验证本地帖子被标记为 reported
    assert.equal(mockCtx.data.ss_xx[0].reported, true, '举报成功后本地条目应标记已举报')

    // E. 派单状态切换（恢复/结束）
    let managePostAction = ''
    let managePostPayload = null
    const origManagePost = postService.managePost
    postService.managePost = async (action, payload) => {
      managePostAction = action
      managePostPayload = payload
      if (action === 'toggleOrder') return { takeorder: true }
      if (action === 'deletePost') return { success: true }
      return {}
    }

    mockCtx.executeTogglePostStatus(mockPost, true, true)
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(managePostAction, 'toggleOrder')
    assert.equal(mockCtx.data.ss_xx[0].ss_xx.orderdetail.takeorder, true, '派单接单状态应原地更新')

    // F. 删除帖子并从 Feed 列表中移除
    mockCtx.executeDeletePost(mockPost)
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(managePostAction, 'deletePost')
    assert.equal(mockCtx.data.ss_xx.length, 0, '删除成功后该条目必须从 Feed 列表中立即移除')
    assert.equal(toastMsg, '已删除', '删除成功后提示已删除')

    // G. 详情页 autoEdit 唤起修改支持验证
    mockCtx.setData({ moreActivePost: mockPost })
    mockCtx.handleMenuEdit()
    assert.match(navUrl, /autoEdit=1/, '内容修改必须跳转详情页并传递 autoEdit=1')

    // H. 转发给好友与转发到朋友圈行为验证
    mockCtx.setData({ showMoreModal: true, moreActivePost: mockPost })
    mockCtx.handleMenuShareFriend()
    assert.equal(mockCtx.data.showMoreModal, false, '点击转发给好友应自动收起一级弹窗')
    assert.equal(mockCtx._lastSharePostId, 'post_home_test_1', '点击转发给好友应记录当前分享帖子 ID')

    mockCtx.setData({ showMoreModal: true, moreActivePost: mockPost })
    mockCtx.handleMenuShareTimeline()
    assert.equal(mockCtx.data.showMoreModal, false, '点击转发到朋友圈应自动收起一级弹窗')
    assert.match(toastMsg, /朋友圈/, '点击转发到朋友圈应提示分享到朋友圈引导')

    // 恢复 mock
    adminService.getContextCached = origGetContextCached
    postService.reportPost = origReportPost
    postService.managePost = origManagePost
  })

  // 4. 详情页 plate2 支持 autoEdit 自动打开修改框验证
  await t.test('4. plate2-lifecycle 和 plate2-data 正确处理 autoEdit 参数', async () => {
    const plate2Data = require('../miniprogram/utils/plate2-data')
    const postService = require('../miniprogram/services/post-service')

    let openChangeCalled = false
    const mockPlate2Ctx = {
      _autoEdit: true,
      data: { ss_xx: {}, dianzan: -1, ku: 'ss', liuyan: false, schoolId: 'tjarts' },
      setData(updates, cb) {
        Object.assign(this.data, updates)
        if (typeof cb === 'function') cb()
      },
      addlookhistory: () => {},
      openchangeinformation() {
        openChangeCalled = true
      }
    }

    const origGetPost = postService.getPost
    postService.getPost = async () => ({
      _id: 'post_123',
      schoolId: 'tjarts',
      ss_xx: { nr: '测试帖子', tp: [] }
    })

    plate2Data.jiazai.call(mockPlate2Ctx, 'post_123')
    await new Promise(resolve => setTimeout(resolve, 50))

    assert.equal(openChangeCalled, true, '详情加载完毕后应自动调用 openchangeinformation')
    assert.equal(mockPlate2Ctx._autoEdit, false, '_autoEdit 消费后应置为 false')
    postService.getPost = origGetPost
  })
})
