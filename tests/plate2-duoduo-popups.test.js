const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

let cloudCalls = []

// Provide global mocks for WeChat environment
global.getApp = () => ({ userInfo: { userId: 'test-user-1', _id: 'test-doc-1', ban: false } })
global.wx = {
  showToast: () => {},
  showModal: () => {},
  cloud: {
    callFunction: async ({ name, data }) => {
      cloudCalls.push({ name, data })
      return { result: { success: true, code: 'OK' } }
    }
  }
}

const plate2Wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
const plate2Wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxss'), 'utf8')
const managementMethods = require('../miniprogram/utils/plate2-management')

test('1. plate2.wxml contains duoduo style top-right dots trigger and two-level popups', () => {
  // Top right trigger
  assert.ok(plate2Wxml.includes('post-top-more-btn'), 'Should render top right more button')
  assert.ok(plate2Wxml.includes('post-top-more-dots'), 'Should display ··· dots icon')

  // Level 1 popup: Post operations
  assert.ok(plate2Wxml.includes('more-operate-mask'), 'Should render level 1 mask')
  assert.ok(plate2Wxml.includes('bindtap="closeAllPopups"'), 'Mask click should close level 1 popup')
  assert.ok(plate2Wxml.includes('more-operate-panel'), 'Should render level 1 panel')
  assert.ok(plate2Wxml.includes('catchtap="preventBubble"'), 'Panel must catchtap to prevent bubble closure')
  assert.ok(plate2Wxml.includes('帖子操作'), 'Level 1 title should be 帖子操作')
  assert.ok(!plate2Wxml.includes('more-operate-close'), 'Level 1 popup must NOT have close X icon')
  assert.ok(!plate2Wxml.includes('more-operate-cancel-btn'), 'Level 1 popup must NOT have cancel button')
  assert.ok(plate2Wxml.includes('more-operate-grid'), 'Should use 2-column grid layout')

  // First row: share to friend and share to timeline
  assert.ok(plate2Wxml.includes('转发给好友'), 'First row should provide 转发给好友 button')
  assert.ok(plate2Wxml.includes('open-type="share"'), '转发给好友 should use native button open-type="share"')
  assert.ok(plate2Wxml.includes('handleMenuShareFriend'), '转发给好友 should bind handleMenuShareFriend')
  assert.ok(plate2Wxml.includes('转发到朋友圈'), 'First row should provide 转发到朋友圈 button')
  assert.ok(plate2Wxml.includes('handleMenuShareTimeline'), '转发到朋友圈 should bind handleMenuShareTimeline')

  // Four business actions: edit, status, report, hide post
  assert.ok(plate2Wxml.includes('handleMenuEdit'), 'Should provide content edit action')
  assert.ok(plate2Wxml.includes('handleMenuStatus'), 'Should provide status edit action')
  assert.ok(plate2Wxml.includes('wx:if="{{ss_xx.isOwner || isOwner || ss_xx.isMine}}" class="more-operate-card" bindtap="handleMenuEdit"'), 'Edit card must be visible only to post owner')
  assert.ok(plate2Wxml.includes('wx:if="{{ss_xx.isOwner || isOwner || ss_xx.isMine}}" class="more-operate-card" bindtap="handleMenuStatus"'), 'Status card must be visible only to post owner')
  assert.ok(!plate2Wxml.includes('hostModerationRole || hostMenuAction || isAdmin'), 'Edit and status cards must not be exposed to non-owner hosts or admins')
  assert.ok(plate2Wxml.includes('openReportPopup'), 'Should provide report action')
  assert.ok(plate2Wxml.includes('handleMenuHostAction'), 'Should provide host moderation hide post action')
  assert.ok(!plate2Wxml.includes('handleMenuToggleFavorite'), 'Level 1 popup should not contain favorites toggle card')

  // Level 2 popup: Report reasons with header submit button and multi-select checkboxes
  assert.ok(plate2Wxml.includes('report-dialog-mask'), 'Should render level 2 report mask')
  assert.ok(plate2Wxml.includes('bindtap="closeReportDialog"'), 'Mask click should close report dialog')
  assert.ok(plate2Wxml.includes('report-dialog-panel'), 'Should render level 2 report panel')
  assert.ok(plate2Wxml.includes('举报原因'), 'Level 2 title should be 举报原因')
  assert.ok(plate2Wxml.includes('report-header-submit-btn'), 'Submit button should be placed in header')
  assert.ok(!plate2Wxml.includes('report-dialog-close'), 'Level 2 popup must NOT have close X icon')
  assert.ok(plate2Wxml.includes('report-reasons-list'), 'Should render report reasons list')
  assert.ok(plate2Wxml.includes('report-check-box'), 'Should render multi-select checkboxes')

  // Segmented control and bottom spacer
  assert.ok(plate2Wxml.includes('comment-sort-segmented'), 'Should use capsule segmented control for comment sort')
  assert.ok(plate2Wxml.includes('class="container1" wx:if="{{bannerList2}}"'), 'Bottom banner should be rendered with banner condition')
  assert.ok(plate2Wxml.includes('class="empty-footer"'), 'Empty footer placeholder should be maintained')
  assert.ok(plate2Wxml.includes('comment-bottom-spacer'), 'Should provide spacer for input-panel avoidance')
  assert.ok(plate2Wxml.indexOf('class="detail-comments-section"') < plate2Wxml.indexOf('class="footer-tip"'), 'Footer tip and banner should follow the comments area')
  assert.match(plate2Wxml, /class="detail-comments-section \{\{commentsLoading \|\| commentsLoadError \|\| .*detail-comments-section-empty/, 'Comments area should use a transparent background while loading, failed, or empty')
})

test('2. plate2.wxss styling specifications adhere to duoduo design, blur mask and safe avoidance', () => {
  assert.ok(plate2Wxss.includes('.more-operate-panel'), 'Should style more-operate-panel')
  assert.ok(plate2Wxss.includes('border-radius: 32rpx 32rpx 0 0'), 'Panel should use 32rpx top radius')
  assert.ok(plate2Wxss.includes('grid-template-columns: repeat(2, 1fr)'), 'Grid should use repeat(2, 1fr)')
  assert.ok(plate2Wxss.includes('env(safe-area-inset-bottom)'), 'Must adapt to iPhone safe area')
  assert.ok(plate2Wxss.includes('.report-dialog-panel'), 'Should style report-dialog-panel')

  // Mask and z-index specifications (no blur per user requirement)
  assert.ok(plate2Wxss.includes('z-index: 3000;'), 'Mask must have z-index 3000 to cover bottom input panel')
  assert.ok(plate2Wxss.includes('z-index: 3001;'), 'Panel must have z-index 3001')
  assert.ok(!plate2Wxss.includes('backdrop-filter: blur'), 'Mask should not use blur')
  assert.ok(plate2Wxss.includes('.input-panel.input-panel-obscured'), 'Should provide obscured rule for input-panel')

  // Segmented sort and spacer styles
  assert.ok(plate2Wxss.includes('.comment-sort-segmented'), 'Should style comment sort segmented control')
  assert.ok(plate2Wxss.includes('.sort-segment-item.segment-active'), 'Should style active segment item')
  assert.ok(plate2Wxss.includes('.comment-bottom-spacer'), 'Should style comment bottom spacer')
  assert.match(plate2Wxss, /\.A\s*\{[^}]*min-height:\s*100vh;[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s, 'Detail page content should fill the viewport as a vertical layout')
  assert.match(plate2Wxss, /\.detail-comments-section\s*\{[^}]*flex:\s*1 0 auto;/s, 'Comments area should absorb spare height and keep the footer at the bottom')
  assert.match(plate2Wxss, /\.detail-comments-section-empty\s*\{[^}]*background-color:\s*transparent;/s, 'Comments area should hide its background when no comments are available')
})

test('3. plate2-management popup logic: multi-select, combine string, failure retain and auto-close', async () => {
  cloudCalls = []

  // Create isolated mock page context
  const page = {
    data: {
      id: 'post-100',
      schoolId: 'school-main',
      show: true,
      showReportDialog: false,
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
      ss_xx: {
        _id: 'post-100',
        reported: false,
        ss_xx: {
          nr: '测试正文内容',
          jubao: [['user-old'], 1]
        }
      }
    },
    setData(update) {
      Object.assign(this.data, update)
    },
    checkFullLogin() {
      return true
    },
    ...managementMethods
  }

  // 1. Prevent bubble method exists
  assert.equal(typeof page.preventBubble, 'function', 'preventBubble should be defined')
  page.preventBubble()

  // 2. Open report popup from level 1: resets state
  page.setData({ selectedReportIndices: [0], checkedReportMap: { 0: true } })
  page.openReportPopup()
  assert.equal(page.data.show, false, 'Level 1 popup should close')
  assert.equal(page.data.showReportDialog, true, 'Level 2 report dialog should open')
  assert.deepEqual(page.data.selectedReportIndices, [], 'Initial report selection should be cleared')
  assert.deepEqual(page.data.checkedReportMap, {}, 'Initial map should be cleared')

  // 3. Multi-select reasons: select 1, select 3, unselect 1
  page.toggleReportReason({ currentTarget: { dataset: { index: 1 } } })
  assert.deepEqual(page.data.selectedReportIndices, [1], 'Index 1 should be selected')
  assert.equal(page.data.checkedReportMap[1], true)

  page.toggleReportReason({ currentTarget: { dataset: { index: 3 } } })
  assert.deepEqual(page.data.selectedReportIndices, [1, 3], 'Index 1 and 3 should be selected')

  page.toggleReportReason({ currentTarget: { dataset: { index: 1 } } })
  assert.deepEqual(page.data.selectedReportIndices, [3], 'Index 1 should be removed, leaving 3')

  // Re-add index 0 -> [0, 3]
  page.toggleReportReason({ currentTarget: { dataset: { index: 0 } } })
  assert.deepEqual(page.data.selectedReportIndices, [0, 3], 'Indices should be sorted [0, 3]')

  // 4. Test report failure: retain selections
  const originalCallFunction = global.wx.cloud.callFunction
  global.wx.cloud.callFunction = async () => {
    return { result: { success: false, message: '网络异常' } }
  }

  await page.submitReport()
  assert.deepEqual(page.data.selectedReportIndices, [0, 3], 'Failed report must retain selections')
  assert.equal(page.data.showReportDialog, true, 'Failed report must keep dialog open')
  assert.equal(page.data.isSubmittingReport, false, 'Submitting state should reset on failure')

  // 5. Restore callFunction and submit report successfully
  global.wx.cloud.callFunction = originalCallFunction
  await page.submitReport()

  const jubaoCall = cloudCalls.find(c => c.name === 'jubao')
  assert.ok(jubaoCall, 'Cloud function jubao should be called exactly once')
  assert.equal(jubaoCall.data.id, 'post-100', 'Reported post id must match')
  assert.equal(jubaoCall.data.schoolId, 'school-main', 'School id must match')
  // Reasons combined with semicolon
  assert.equal(jubaoCall.data.reason, '违反法律或校规；商业牟利或营销引流', 'Multiple reasons must combine into single separated string')
  assert.equal(jubaoCall.data.ywnr, '测试正文内容', 'Reported text must match post content')

  assert.equal(page.data.showReportDialog, false, 'Report dialog should close after success')
  assert.deepEqual(page.data.selectedReportIndices, [], 'Selection should reset after success')
  assert.equal(page.data.ss_xx.reported, true, 'Post should be marked as reported locally')
  assert.equal(page.data.ss_xx.ss_xx.jubao[1], 2, 'Local report counter should increment')

  // 6. Duplicate report prevention
  page.openReportPopup()
  assert.equal(page.data.showReportDialog, false, 'Should not reopen dialog when already reported')

  // 7. Close all popups resets state
  page.setData({ show: true, showReportDialog: true, selectedReportIndices: [2] })
  page.closeAllPopups()
  assert.equal(page.data.show, false)
  assert.equal(page.data.showReportDialog, false)
  assert.deepEqual(page.data.selectedReportIndices, [])

  // 8. Comment report reuses the same report reasons dialog
  const commentMethods = require('../miniprogram/utils/plate2-comments')
  Object.assign(page, commentMethods)
  cloudCalls = []
  page.setData({
    selectedComment: { item: { commentId: 'comm-202', wbnr: '不当评论' } }
  })
  page.handleMenuReport()
  assert.equal(page.data.showReportDialog, true, 'Comment report should open shared report dialog')
  assert.equal(page.data.reportTargetType, 'comment', 'Target type should be comment')
  assert.equal(page.data.reportingCommentId, 'comm-202', 'Reporting comment id should be recorded')

  page.toggleReportReason({ currentTarget: { dataset: { index: 2 } } })
  page.toggleReportReason({ currentTarget: { dataset: { index: 4 } } })
  await page.submitReport()

  const commentReportCall = cloudCalls.find(c => c.name === 'jubao' && c.data.targetType === 'comment')
  assert.ok(commentReportCall, 'Should call jubao for comment report')
  assert.equal(commentReportCall.data.commentId, 'comm-202')
  assert.equal(commentReportCall.data.postId, 'post-100')
  assert.equal(commentReportCall.data.schoolId, 'school-main')
  assert.equal(commentReportCall.data.reason, '侮辱谩骂或引战；侵犯隐私或人肉搜索')
  assert.equal(page.data.showReportDialog, false, 'Report dialog should close after comment report succeeds')
  assert.equal(page.data.reportTargetType, 'post', 'Target type should reset after comment report')
})

test('5. plate2 post action bar aligns left with post content (look counter alignment)', () => {
  // Check grid-container does not have 95rpx left padding causing misalignment with post content
  assert.ok(!plate2Wxss.includes('padding-left: 95rpx'), 'grid-container must not have legacy padding-left: 95rpx')
  assert.match(plate2Wxss, /\.grid-container\s*\{[^}]*padding-left:\s*0/, 'grid-container should have padding-left: 0 to align with post content')
  assert.match(plate2Wxss, /\.grid-item-look\s*\{[^}]*justify-content:\s*flex-start/, 'look item must align start')
})


