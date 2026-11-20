const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const plate2Source = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-management.js'), 'utf8')

function setupPlate2Env(initialData = {}, adminServiceMocks = {}) {
  const calls = []
  const toasts = []
  const navBacks = []
  const adminService = {
    suggestHostPost: async (postId, schoolId, reason) => {
      calls.push(['suggestHostPost', { postId, schoolId, reason }])
      return { success: true }
    },
    adminAction: async (action, data) => {
      calls.push([action, data])
      return { success: true }
    },
    ...adminServiceMocks
  }

  const wx = {
    showToast: value => toasts.push(value.title || value),
    showModal: value => value.success && value.success({ confirm: true, content: '测试原因' }),
    navigateBack: () => navBacks.push(true),
    hideKeyboard: () => {}
  }

  const module = { exports: {} }
  const app = {
    userInfo: { userinfo: { login: true }, userId: 'test-user-1' },
    shuaxin: false
  }

  vm.runInNewContext(plate2Source, {
    module,
    getApp: () => app,
    wx,
    require: name => {
      if (name === '../services/admin-service') return adminService
      if (name === './cloud-call') return { errorMessage: () => '' }
      if (name === '../services/post-service') return { reportPost: async () => ({ success: true }) }
      if (name === '../services/comment-service') return {}
      throw Error(name)
    }
  })

  const page = {
    ...module.exports,
    data: {
      id: 'post-100',
      schoolId: 'school-a',
      show: true,
      showReportDialog: false,
      reportDialogMode: 'report',
      reportReasons: [
        '违反法律或校规',
        '低俗、色情或暴力',
        '侮辱谩骂或引战',
        '商业牟利或营销引流',
        '侵犯隐私或人肉搜索'
      ],
      checkedReportIndex: -1,
      selectedReportIndices: [],
      checkedReportMap: {},
      isSubmittingReport: false,
      hostMenuAction: '',
      ...initialData
    },
    setData(update) {
      Object.assign(this.data, update)
    },
    checkFullLogin() {
      return true
    }
  }

  return { page, calls, toasts, navBacks }
}

test('small host clicks suggestionHostPost triggers unified reason popup with custom copy', () => {
  const { page } = setupPlate2Env({ hostMenuAction: 'suggestionHostPost' })
  page.handleMenuHostAction()

  assert.equal(page.data.show, false)
  assert.equal(page.data.showReportDialog, true)
  assert.equal(page.data.reportDialogMode, 'suggestionHostPost')
  assert.equal(page.data.reportDialogTitle, '建议封禁原因')
  assert.equal(page.data.reportDialogSubtitle, '请选择建议封禁原因（可多选，提交大主持复核）')
  assert.equal(page.data.reportSubmitBtnText, '提交建议')
})

test('small host submits multi-selected reasons through unified dialog', async () => {
  const { page, calls, toasts } = setupPlate2Env({
    hostMenuAction: 'suggestionHostPost',
    showReportDialog: true,
    reportDialogMode: 'suggestionHostPost',
    selectedReportIndices: [1, 3] // '低俗、色情或暴力', '商业牟利或营销引流'
  })

  await page.submitReport()

  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'suggestHostPost')
  assert.equal(calls[0][1].postId, 'post-100')
  assert.equal(calls[0][1].schoolId, 'school-a')
  assert.equal(calls[0][1].reason, '低俗、色情或暴力；商业牟利或营销引流')
  assert.equal(page.data.showReportDialog, false)
  assert.ok(toasts.includes('建议已提交'))
})

test('big host clicks hideHostPost triggers unified reason popup with custom copy', () => {
  const { page } = setupPlate2Env({ hostMenuAction: 'hideHostPost' })
  page.handleMenuHostAction()

  assert.equal(page.data.show, false)
  assert.equal(page.data.showReportDialog, true)
  assert.equal(page.data.reportDialogMode, 'hideHostPost')
  assert.equal(page.data.reportDialogTitle, '封禁帖子原因')
  assert.equal(page.data.reportDialogSubtitle, '请选择封禁违规原因（可多选，封禁后全校不可见）')
  assert.equal(page.data.reportSubmitBtnText, '确认封禁')
})

test('big host submits multi-selected reasons through unified dialog to ban post', async () => {
  const { page, calls, toasts, navBacks } = setupPlate2Env({
    hostMenuAction: 'hideHostPost',
    showReportDialog: true,
    reportDialogMode: 'hideHostPost',
    selectedReportIndices: [0, 2] // '违反法律或校规', '侮辱谩骂或引战'
  })

  await page.submitReport()

  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'hideHostPost')
  assert.equal(calls[0][1].postId, 'post-100')
  assert.equal(calls[0][1].schoolId, 'school-a')
  assert.equal(calls[0][1].reason, '违反法律或校规；侮辱谩骂或引战')
  assert.equal(page.data.showReportDialog, false)
  assert.ok(toasts.includes('已隐藏'))
  assert.equal(navBacks.length, 1)
})

test('all host roles keep normal report alongside their governance actions', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const plate2Wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  const modalWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-more-modal/post-more-modal.wxml'), 'utf8')
  
  // plate2 已统一复用 post-more-modal 组件
  assert.ok(plate2Wxml.includes('<post-more-modal'), 'plate2 应引入 post-more-modal 统一组件')

  // 治理权限卡片与吹哨建议统一在 post-more-modal 中校验
  for (const source of [modalWxml]) {
    // 小主持：吹哨建议存在
    const whistle = source.slice(source.indexOf("hostMenuAction === 'suggestionHostPost'"))
    assert.ok(whistle.slice(0, whistle.indexOf('</block>')).includes('吹哨建议'), '小主持应有吹哨建议')
    // 举报卡不在任何角色分支内，所有角色都能看到
    const reportIndex = Math.max(source.lastIndexOf('onOpenReport'), source.lastIndexOf('openReportPopup'))
    assert.ok(reportIndex > 0, '举报入口应存在')
    const governanceStart = source.indexOf("hostMenuAction === 'restoreHostPost'")
    const reportPos = source.indexOf('举报</text>', governanceStart)
    assert.ok(reportPos > 0, '举报应出现在治理按钮之后且不受角色分支限制')
    // 发帖人专属按钮仍只对本人可见
    assert.match(source, /wx:if="\{\{[^"]*isOwner[^"]*\}\}"[^>]*class="more-operate-card"/,
      '内容修改/状态修改必须保持 isOwner 限制')
  }
})
