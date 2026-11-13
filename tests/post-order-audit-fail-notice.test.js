const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const messageService = require('../miniprogram/services/message-service')
const indexJsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.js'), 'utf8')
const xiaoxiJsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')
const xiaoxiWxmlSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml'), 'utf8')
const postJsSource = [
  '../miniprogram/package-post/pages/post/post.js',
  '../miniprogram/package-post/utils/post-submit-flow.js',
  '../miniprogram/package-post/utils/post-image-flow.js'
].map(rel => fs.readFileSync(path.join(__dirname, rel), 'utf8')).join('\n')

test('发帖与派单失败通知纳入系统通知链路测试', async (t) => {
  await t.test('1. messageService.categorizeMessages 正确将 post_audit_fail 与 post_network_retry 分类为系统通知', () => {
    const messages = [
      { id: 'f1', type: 'post_audit_fail', name: '发帖审核未通过', isorder: false, time: 1000 },
      { id: 'f2', type: 'post_audit_fail', name: '派单发布未通过', isorder: true, time: 2000 },
      { id: 'f3', type: 'post_network_retry', name: '发帖未完成提示', isorder: false, time: 3000 }
    ]
    const categorized = messageService.categorizeMessages(messages, [])
    assert.equal(categorized.system.length, 3, '发帖/派单失败及网络未完成提示均归入 system')
    assert.equal(categorized.unreadCounts.system, 3)
    assert.equal(categorized.comment_reply.length, 0)
    assert.equal(categorized.order.length, 0)
  })

  await t.test('2. post.js 中包含针对发帖与派单失败生成系统通知的逻辑', () => {
    assert.match(postJsSource, /let noticeType = isReviewFailed \? ['"]post_audit_fail['"] : ['"]post_network_retry['"]/, 'post.js 须根据失败原因区分 post_audit_fail 与 post_network_retry')
    assert.match(postJsSource, /type:\s*noticeType/, 'post.js 必须在失败通知中传入 noticeType')
    assert.match(postJsSource, /app\.addAuditFailNotice/, 'post.js 必须调用 app.addAuditFailNotice 持久化系统通知')
    assert.match(postJsSource, /isOrder\s*\?\s*['"]派单发布未通过['"]\s*:\s*['"]发帖审核未通过['"]/, '必须区分派单与普通发帖标题')
  })

  await t.test('3. xiaoxi 页面正确渲染发帖/派单未完成系统卡片并支持一键恢复草稿编辑', () => {
    assert.match(xiaoxiWxmlSource, /item0\.type==='post_audit_fail'\|\|item0\.type==='post_network_retry'/, 'xiaoxi.wxml 必须包含 post_audit_fail/post_network_retry 合并分支')
    assert.match(xiaoxiWxmlSource, /派单未完成提示/, 'xiaoxi.wxml 必须包含派单未完成提示文案')
    assert.match(xiaoxiWxmlSource, /发帖未完成提示/, 'xiaoxi.wxml 必须包含发帖未完成提示文案')

    // 模拟点击 post_audit_fail 通知跳转
    let navigatedUrl = ''
    const page = {}
    vm.runInNewContext(xiaoxiJsSource, {
      Page: def => Object.assign(page, def),
      getApp: () => ({ userInfo: { message: [] } }),
      require: name => {
        if (name.endsWith('message-service')) return messageService
        if (name.endsWith('cloud-call')) return { callCloudFunction: async () => ({}) }
        return {}
      },
      wx: {
        navigateTo: opt => { navigatedUrl = opt.url },
        showToast() {}
      },
      console: { log() {}, warn() {}, error() {} }
    })

    page.data = { message: [] }
    page.setData = update => Object.assign(page.data, update)

    // A. 普通发帖失败：点击跳转到 /pages/post/post
    page.chakan({
      currentTarget: {
        dataset: {
          id: 'post_fail_1',
          type: 'post_audit_fail',
          isorder: false,
          item: { id: 'post_fail_1', type: 'post_audit_fail', isorder: false }
        }
      }
    })
    assert.equal(navigatedUrl, '/package-post/pages/post/post')

    // B. 派单发布失败：点击跳转到 /package-post/pages/post/post?neworder=true
    page.chakan({
      currentTarget: {
        dataset: {
          id: 'post_fail_2',
          type: 'post_audit_fail',
          isorder: true,
          item: { id: 'post_fail_2', type: 'post_audit_fail', isorder: true }
        }
      }
    })
    assert.equal(navigatedUrl, '/package-post/pages/post/post?neworder=true')
  })

  await t.test('4. index 消息主页中正确识别 post_audit_fail 并提供点击直达', () => {
    assert.match(indexJsSource, /['"]post_audit_fail['"]/, 'index.js 必须包含 post_audit_fail 类型')
    let navigatedUrl = ''
    const indexPage = {}
    vm.runInNewContext(indexJsSource, {
      Page: def => Object.assign(indexPage, def),
      getApp: () => ({ userInfo: { message: [] } }),
      require: name => {
        if (name.endsWith('message-service')) return messageService
        if (name.endsWith('cloud-call')) return { callCloudFunction: async () => ({}) }
        return {}
      },
      wx: {
        navigateTo: opt => { navigatedUrl = opt.url },
        showToast() {}
      },
      console: { log() {}, warn() {}, error() {} }
    })

    indexPage.data = {}
    indexPage.setData = update => Object.assign(indexPage.data, update)

    indexPage.onMessageItemTap({
      currentTarget: {
        dataset: {
          item: { id: 'f_post', type: 'post_audit_fail', isorder: false }
        }
      }
    })
    assert.equal(navigatedUrl, '/package-post/pages/post/post')

    indexPage.onMessageItemTap({
      currentTarget: {
        dataset: {
          item: { id: 'f_order', type: 'post_audit_fail', isorder: true }
        }
      }
    })
    assert.equal(navigatedUrl, '/package-post/pages/post/post?neworder=true')
  })
})
