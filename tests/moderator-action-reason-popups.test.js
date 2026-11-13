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

test('small host more menu exposes both normal report and whistle suggestion', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const plate2Wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  const modalWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-more-modal/post-more-modal.wxml'), 'utf8')
  for (const source of [plate2Wxml, modalWxml]) {
    const block = source.slice(source.indexOf("hostMenuAction === 'suggestionHostPost'"))
    const end = block.indexOf('</block>')
    const segment = block.slice(0, end)
    assert.ok(segment.includes('举报'), '小主持菜单应保留普通举报')
    assert.ok(segment.includes('吹哨建议'), '小主持菜单应提供吹哨建议入口')
  }
})
