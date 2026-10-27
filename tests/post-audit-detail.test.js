const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const appJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../miniprogram/app.json'), 'utf8'))
const pageJsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/post/audit-detail/audit-detail.js'), 'utf8')
const pageWxmlSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/post/audit-detail/audit-detail.wxml'), 'utf8')

test('1. Post audit detail page is properly registered in app.json and has Xiaohongshu structure', () => {
  assert.ok(appJson.pages.includes('pages/post/audit-detail/audit-detail'), 'Page must be in app.json pages')

  // 1. 顶部提示条（小红书同款浅蓝通栏，已申诉时展示）
  assert.ok(pageWxmlSource.includes('xhs-top-banner'), 'Must contain xhs-top-banner')
  assert.ok(pageWxmlSource.includes('当前帖子已申诉，此页面仅展示历史违规记录'), 'Must render banner text')

  // 2. 原帖卡片（左图右文结构，3行溢出省略，规范发布时间，点击跳转原帖）
  assert.ok(pageWxmlSource.includes('xhs-post-card'), 'Must contain xhs-post-card')
  assert.ok(pageWxmlSource.includes('post-title-text'), 'Must render post-title-text for 3-line clamp')
  assert.ok(pageWxmlSource.includes('post-publish-time'), 'Must render post-publish-time')
  assert.ok(pageWxmlSource.includes('navigateToPostDetail'), 'Must bind navigateToPostDetail')

  // 3. 处置结果与说明
  assert.ok(pageWxmlSource.includes('xhs-result-card'), 'Must contain xhs-result-card')
  assert.ok(pageWxmlSource.includes('处置结果'), 'Must contain moderation title')
  assert.ok(pageWxmlSource.includes('xhs-result-text'), 'Must render moderation text')

  // 4. 存在问题与规则百科
  assert.ok(pageWxmlSource.includes('xhs-problem-card'), 'Must contain xhs-problem-card')
  assert.ok(pageWxmlSource.includes('规则百科'), 'Must contain rules wiki link')

  // 5. 平台建议
  assert.ok(pageWxmlSource.includes('xhs-advice-card'), 'Must contain xhs-advice-card')
  assert.ok(pageWxmlSource.includes('平台建议'), 'Must contain advice title')

  // 6. 用户申诉区域
  assert.ok(pageWxmlSource.includes('xhs-appeal-card'), 'Must contain xhs-appeal-card')
  assert.ok(pageWxmlSource.includes('appeal-textarea'), 'Must contain appeal-textarea')
  assert.ok(pageWxmlSource.includes('submitAppeal'), 'Must bind submitAppeal')
})

test('2. Post audit detail page loads initial params instantly and fetches moderated post & appeals', async () => {
  let createdAppeal = null
  const mockAdminService = {
    getMyModeratedPosts: async () => [
      {
        postId: 'post-100',
        nr: '这是被封禁的违规帖子完整长文内容',
        tp: ['cloud://img1.png', 'cloud://img2.png'],
        reason: '涉嫌发布虚假兼职与外部违规引流',
        schoolId: 'S1',
        time: '2026-10-25 12:00'
      }
    ],
    listMyAppeals: async () => [],
    createPostAppeal: async (postId, reason, schoolId) => {
      createdAppeal = { postId, reason, schoolId }
      return { success: true }
    }
  }

  let page
  const toasts = []
  vm.runInNewContext(pageJsSource, {
    Page: def => { page = def },
    getApp: () => ({
      getCurrentSchoolId: () => 'S1'
    }),
    require: name => {
      if (name.endsWith('admin-service')) return mockAdminService
      if (name.endsWith('cloud-call')) return { callCloudFunction: async () => ({}) }
      return {}
    },
    wx: {
      showToast: opt => toasts.push(opt),
      previewImage: () => {},
      stopPullDownRefresh: () => {}
    },
    console: { log() {}, warn() {}, error() {} }
  })

  page.data = { ...page.data }
  page.setData = update => {
    // 简易深层键合并
    for (const k of Object.keys(update)) {
      if (k.includes('.')) {
        const parts = k.split('.')
        page.data[parts[0]] = page.data[parts[0]] || {}
        page.data[parts[0]][parts[1]] = update[k]
      } else {
        page.data[k] = update[k]
      }
    }
  }

  // 模拟从系统通知点击进入
  await page.onLoad({
    postId: 'post-100',
    reason: encodeURIComponent('涉嫌违规宣传'),
    action: encodeURIComponent('hidden'),
    schoolId: 'S1',
    time: encodeURIComponent('2026-10-25 12:00'),
    nr: encodeURIComponent('被封禁帖子简要')
  })

  // 验证原帖信息已补全
  assert.equal(page.data.postId, 'post-100')
  assert.equal(page.data.post.nr, '这是被封禁的违规帖子完整长文内容')
  assert.equal(page.data.post.tp.length, 2)
  assert.equal(page.data.moderation.reason, '涉嫌发布虚假兼职与外部违规引流')
  assert.equal(page.data.appeal.status, null, 'Initial status is not appealed')

  // 模拟用户输入理由
  page.onReasonInput({ detail: { value: '我是校内学生本人，内容为校内合法社团招募，绝非虚假兼职，请复核' } })
  assert.equal(page.data.appealForm.reason.length > 5, true)

  // 提交申诉
  await page.submitAppeal()
  assert.ok(createdAppeal, 'createPostAppeal must be called')
  assert.equal(createdAppeal.postId, 'post-100')
  assert.equal(createdAppeal.schoolId, 'S1')
  assert.equal(page.data.appeal.status, 'pending', 'Status changes to pending instantly')
  assert.equal(page.data.appeal.statusText, '申诉复核中')
  assert.ok(toasts.some(t => t.title === '申诉已提交'))
})

test('3. Rules wiki click triggers half-screen bottom sheet with detailed community guidelines', () => {
  assert.ok(pageWxmlSource.includes('rules-sheet-container'), 'WXML must contain rules-sheet-container')
  assert.ok(pageWxmlSource.includes('rules-sheet-mask'), 'WXML must contain rules-sheet-mask')
  assert.ok(pageWxmlSource.includes('rules-sheet-dialog'), 'WXML must contain rules-sheet-dialog')
  assert.ok(pageWxmlSource.includes('社区规则指引百科'), 'WXML must render title')
  assert.ok(pageWxmlSource.includes('禁止非规范引流与私下交易'), 'WXML must render guideline 1')
  assert.ok(pageWxmlSource.includes('真实互助与当面交付准则'), 'WXML must render guideline 2')
  assert.ok(pageWxmlSource.includes('友善交流与个人隐私保护'), 'WXML must render guideline 3')
  assert.ok(pageWxmlSource.includes('申诉与快速人工复核'), 'WXML must render guideline 4')
  assert.ok(pageWxmlSource.includes('closeRulesHelp'), 'WXML must bind closeRulesHelp')

  let page
  vm.runInNewContext(pageJsSource, {
    Page: def => { page = def },
    getApp: () => ({ getCurrentSchoolId: () => 'S1' }),
    require: () => ({}),
    wx: {}
  })

  page.data = { ...page.data }
  page.setData = update => Object.assign(page.data, update)

  // 初始状态弹窗关闭
  assert.equal(page.data.rulesHelpOpen, false)

  // 点击规则百科打开半屏弹窗
  page.toggleRulesHelp()
  assert.equal(page.data.rulesHelpOpen, true)

  // 点击遮罩或关闭按钮关闭弹窗
  page.closeRulesHelp()
  assert.equal(page.data.rulesHelpOpen, false)
})
