// tests/post-feed-interaction-and-more-modal.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('信息流组件化与跨页面交互复用验证', async (t) => {
  const root = path.resolve(__dirname, '..')

  await t.test('1. 验证 post-more-modal 通用组件的结构完整性与视觉规范', () => {
    const jsonPath = path.join(root, 'miniprogram/components/post-more-modal/post-more-modal.json')
    const wxmlPath = path.join(root, 'miniprogram/components/post-more-modal/post-more-modal.wxml')
    const wxssPath = path.join(root, 'miniprogram/components/post-more-modal/post-more-modal.wxss')
    const jsPath = path.join(root, 'miniprogram/components/post-more-modal/post-more-modal.js')

    assert.ok(fs.existsSync(jsonPath), 'post-more-modal.json 必须存在')
    assert.ok(fs.existsSync(wxmlPath), 'post-more-modal.wxml 必须存在')
    assert.ok(fs.existsSync(wxssPath), 'post-more-modal.wxss 必须存在')
    assert.ok(fs.existsSync(jsPath), 'post-more-modal.js 必须存在')

    const wxml = fs.readFileSync(wxmlPath, 'utf8')
    const wxss = fs.readFileSync(wxssPath, 'utf8')
    const js = fs.readFileSync(jsPath, 'utf8')

    // 结构验证
    assert.match(wxml, /class="more-operate-panel/, '必须包含一级更多操作半屏面板')
    assert.match(wxml, /class="report-dialog-panel/, '必须包含二级举报抽屉面板')
    assert.match(wxml, /open-type="share"/, '必须包含微信转发给好友按钮')
    assert.match(wxml, /bindtap="onShareTimeline"/, '必须包含转发到朋友圈')
    assert.match(wxml, /bindtap="onEdit"/, '必须包含内容修改按钮')
    assert.match(wxml, /bindtap="onStatus"/, '必须包含状态修改按钮')
    assert.match(wxml, /bindtap="onOpenReport"/, '必须包含举报入口')
    assert.match(wxml, /bindtap="onHostPin"/, '必须包含置顶管理入口')
    assert.match(wxml, /bindtap="onSubmitReport"/, '必须包含举报提交按钮')

    // 样式规范验证
    assert.match(wxss, /\.more-operate-panel/, '必须包含 .more-operate-panel 样式')
    assert.match(wxss, /\.report-dialog-panel/, '必须包含 .report-dialog-panel 样式')
    assert.match(wxss, /\.more-operate-grid/, '必须包含网格布局')
    assert.match(wxss, /safe-area-inset-bottom/, '必须支持底部安全区适配')

    // JS 接口验证
    assert.match(js, /properties:/, '必须定义标准组件 properties')
    assert.match(js, /show:\s*\{/, '必须接收 show 属性')
    assert.match(js, /post:\s*\{/, '必须接收 post 属性')
    assert.match(js, /triggerEvent\('close'\)/, '必须支持 close 事件')
    assert.match(js, /triggerEvent\('sharefriend'/, '必须支持 sharefriend 事件')
    assert.match(js, /triggerEvent\('submitreport'/, '必须支持 submitreport 事件')
  })

  await t.test('2. 验证 utils/post-feed-interaction.js 通用交互逻辑', () => {
    const feedInteraction = require('../miniprogram/utils/post-feed-interaction')
    assert.equal(typeof feedInteraction.getFeedInitialData, 'function', '必须导出 getFeedInitialData 方法')
    assert.equal(typeof feedInteraction.createFeedInteraction, 'function', '必须导出 createFeedInteraction 方法')

    const initialData = feedInteraction.getFeedInitialData()
    assert.equal(initialData.showMoreModal, false, 'showMoreModal 初始为 false')
    assert.equal(initialData.showReportDialog, false, 'showReportDialog 初始为 false')
    assert.ok(Array.isArray(initialData.reportReasons), 'reportReasons 必须为数组')
    assert.ok(initialData.reportReasons.length >= 5, '至少包含 5 种违规原因')

    const methods = feedInteraction.createFeedInteraction({ listKey: 'posts' })
    assert.equal(typeof methods.onPostLike, 'function', '必须生成 onPostLike')
    assert.equal(typeof methods.onPostFavorite, 'function', '必须生成 onPostFavorite')
    assert.equal(typeof methods.onPostMazhu, 'function', '必须生成 onPostMazhu')
    assert.equal(typeof methods.onPostMore, 'function', '必须生成 onPostMore')
    assert.equal(typeof methods.submitReport, 'function', '必须生成 submitReport')
    assert.equal(typeof methods.executeDeletePost, 'function', '必须生成 executeDeletePost')
    assert.equal(typeof methods.handleHostPinAction, 'function', '必须生成 handleHostPinAction')
  })

  await t.test('3. 验证 user-home, search-result, plate1 成功接入组件与通用交互能力', () => {
    // 1. user-home
    const userHomeJson = fs.readFileSync(path.join(root, 'miniprogram/pages/user-home/user-home.json'), 'utf8')
    const userHomeWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/user-home/user-home.wxml'), 'utf8')
    const userHomeJs = fs.readFileSync(path.join(root, 'miniprogram/pages/user-home/user-home.js'), 'utf8')

    assert.match(userHomeJson, /"post-more-modal":\s*"\/?components\/post-more-modal\/post-more-modal"/, 'user-home 必须注册 post-more-modal 组件')
    assert.match(userHomeWxml, /<post-more-modal/, 'user-home.wxml 必须挂载 post-more-modal')
    assert.match(userHomeWxml, /bind:more="onPostMore"/, 'user-home post-item 必须绑定 onPostMore')
    assert.match(userHomeWxml, /bind:favorite="onPostFavorite"/, 'user-home post-item 必须绑定 onPostFavorite')
    assert.match(userHomeWxml, /bind:mazhu="onPostMazhu"/, 'user-home post-item 必须绑定 onPostMazhu')
    assert.match(userHomeJs, /feedInteraction\.createFeedInteraction/, 'user-home.js 必须混入通用交互能力')

    // 2. search-result
    const searchJson = fs.readFileSync(path.join(root, 'miniprogram/pages/search-result/search-result.json'), 'utf8')
    const searchWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/search-result/search-result.wxml'), 'utf8')
    const searchJs = fs.readFileSync(path.join(root, 'miniprogram/pages/search-result/search-result.js'), 'utf8')

    assert.match(searchJson, /"post-more-modal":\s*"\/?components\/post-more-modal\/post-more-modal"/, 'search-result 必须注册 post-more-modal 组件')
    assert.match(searchWxml, /<post-more-modal/, 'search-result.wxml 必须挂载 post-more-modal')
    assert.match(searchWxml, /bind:more="onPostMore"/, 'search-result post-item 必须绑定 onPostMore')
    assert.match(searchWxml, /bind:favorite="onPostFavorite"/, 'search-result post-item 必须绑定 onPostFavorite')
    assert.match(searchWxml, /bind:mazhu="onPostMazhu"/, 'search-result post-item 必须绑定 onPostMazhu')
    assert.match(searchJs, /feedInteraction\.createFeedInteraction/, 'search-result.js 必须混入通用交互能力')

    // 3. plate1
    const plate1Json = fs.readFileSync(path.join(root, 'miniprogram/pages/plate1/plate1.json'), 'utf8')
    const plate1Wxml = fs.readFileSync(path.join(root, 'miniprogram/pages/plate1/plate1.wxml'), 'utf8')
    const plate1Js = fs.readFileSync(path.join(root, 'miniprogram/pages/plate1/plate1.js'), 'utf8')

    assert.match(plate1Json, /"post-more-modal":\s*"\/?components\/post-more-modal\/post-more-modal"/, 'plate1 必须注册 post-more-modal 组件')
    assert.match(plate1Wxml, /<post-more-modal/, 'plate1.wxml 必须挂载 post-more-modal')
    assert.match(plate1Wxml, /bind:more="onPostMore"/, 'plate1 post-item 必须绑定 onPostMore')
    assert.match(plate1Wxml, /bind:favorite="onPostFavorite"/, 'plate1 post-item 必须绑定 onPostFavorite')
    assert.match(plate1Js, /feedInteraction\.createFeedInteraction/, 'plate1.js 必须混入通用交互能力')
  })

  await t.test('4. 验证内容修改跳转详情页 autoEdit=1、状态切换与删除帖子闭环', async () => {
    const feedInteraction = require('../miniprogram/utils/post-feed-interaction')
    const postService = require('../miniprogram/services/post-service')
    const methods = feedInteraction.createFeedInteraction({ listKey: 'posts' })

    // A. 验证 handleMenuEdit 对齐首页规范：必须跳转详情页并传递 autoEdit=1，绝不跳转发帖页
    let navigatedUrl = null
    global.wx = global.wx || {}
    global.wx.showLoading = () => {}
    global.wx.hideLoading = () => {}
    global.wx.showToast = () => {}
    global.wx.showModal = ({ success }) => { if (success) success({ confirm: true }) }
    global.wx.navigateTo = ({ url }) => { navigatedUrl = url }

    const mockCtx = {
      data: {
        moreActivePost: {
          _id: 'post_edit_test',
          schoolId: 'tjarts',
          postType: 'ss',
          ss_xx: { nr: '原帖子内容' }
        },
        moreActiveIndex: 0,
        posts: [
          {
            _id: 'post_edit_test',
            schoolId: 'tjarts',
            ss_xx: { nr: '原帖子内容', isover: false }
          }
        ]
      },
      setData: function (patch) {
        Object.assign(this.data, patch)
      },
      closeAllPopups: () => {}
    }

    methods.handleMenuEdit.call(mockCtx)
    assert.ok(navigatedUrl, '内容修改必须执行页面跳转')
    assert.match(navigatedUrl, /autoEdit=1/, '必须传递 autoEdit=1 唤起详情页编辑弹窗')
    assert.ok(!navigatedUrl.includes('/pages/post/post'), '绝不能跳转发帖页面 /pages/post/post')

    // B. 验证 executeTogglePostStatus 活动状态切换
    let manageActionCalled = null
    let managePayloadCalled = null
    const origManagePost = postService.managePost
    postService.managePost = async (action, payload) => {
      manageActionCalled = action
      managePayloadCalled = payload
      if (action === 'toggleActivity') return { success: true, isover: true }
      if (action === 'toggleOrder') return { success: true, takeorder: true }
      if (action === 'deletePost') return { success: true }
      return { success: true }
    }

    await methods.executeTogglePostStatus.call(mockCtx, mockCtx.data.posts[0], false, true)
    assert.equal(manageActionCalled, 'toggleActivity', '活动切换必须调用 toggleActivity')
    assert.equal(managePayloadCalled.postId, 'post_edit_test')
    assert.equal(managePayloadCalled.isover, true)
    assert.equal(mockCtx.data['posts[0].ss_xx.isover'], true, '列表项状态应原地更新')

    // C. 验证 executeDeletePost 删除帖子
    methods.executeDeletePost.call(mockCtx, mockCtx.data.posts[0])
    await new Promise(r => setTimeout(r, 20))
    assert.equal(manageActionCalled, 'deletePost', '删除必须调用 deletePost')
    assert.equal(managePayloadCalled.postId, 'post_edit_test')
    assert.equal(mockCtx.data.posts.length, 0, '删除后本地列表项必须被移除')

    postService.managePost = origManagePost
  })
})
