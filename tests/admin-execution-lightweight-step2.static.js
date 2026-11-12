const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const postMoreModalWxml = fs.readFileSync(
  path.resolve(__dirname, '../miniprogram/components/post-more-modal/post-more-modal.wxml'),
  'utf8'
)
const indexWxml = fs.readFileSync(
  path.resolve(__dirname, '../miniprogram/pages/index/index.wxml'),
  'utf8'
)
const plate2Wxml = fs.readFileSync(
  path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.wxml'),
  'utf8'
)
const moderationModalWxml = fs.readFileSync(
  path.resolve(__dirname, '../miniprogram/components/post-moderation-modal/post-moderation-modal.wxml'),
  'utf8'
)

test('1. 帖子更多菜单“内容修改 / 状态修改”仅发帖人本人可见，管理员不可见', () => {
  assert.match(postMoreModalWxml, /wx:if="\{\{isOwner\}\}"[^>]*bindtap="onEdit"/)
  assert.match(postMoreModalWxml, /wx:if="\{\{isOwner\}\}"[^>]*bindtap="onStatus"/)
  assert.doesNotMatch(postMoreModalWxml, /isOwner \|\| isAdmin/)

  // 首页已改用统一组件：只校验组件挂载与 is-owner 透传，卡片可见性由组件内部保证
  assert.match(indexWxml, /<post-more-modal\b/)
  assert.match(indexWxml, /is-owner="\{\{moreIsOwner\}\}"/)
  assert.doesNotMatch(indexWxml, /moreIsOwner \|\| moreIsAdmin/)

  assert.match(plate2Wxml, /wx:if="\{\{ss_xx\.isOwner \|\| isOwner \|\| ss_xx\.isMine\}\}"[^>]*bindtap="handleMenuEdit"/)
  assert.match(plate2Wxml, /wx:if="\{\{ss_xx\.isOwner \|\| isOwner \|\| ss_xx\.isMine\}\}"[^>]*bindtap="handleMenuStatus"/)
  assert.doesNotMatch(plate2Wxml, /hostModerationRole \|\| hostMenuAction \|\| isAdmin/)
})

test('2. 违规处置弹窗第二档文案精准描述为“下架帖子 + 禁言禁发”', () => {
  assert.match(moderationModalWxml, /下架帖子 \+ 禁言禁发/)
  assert.doesNotMatch(moderationModalWxml, /下架帖子 \+ 禁言作者/)
  assert.match(moderationModalWxml, /冻结发帖与评论 24 小时/)
})

test('3. plate2 评论违规删除弹窗支持管理员可选“顺手禁言禁发”，并隔离马甲与无权角色', async () => {
  const adminServicePath = path.resolve(__dirname, '../miniprogram/services/admin-service.js')
  const plate2JsPath = path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.js')
  const managementJsPath = path.resolve(__dirname, '../miniprogram/utils/plate2-management.js')
  const commentsJsPath = path.resolve(__dirname, '../miniprogram/utils/plate2-comments.js')

  const adminService = require(adminServicePath)
  const origGetContextSync = adminService.getContextSync
  const origAdminAction = adminService.adminAction
  const origPage = global.Page
  const origApp = global.getApp
  const origWx = global.wx

  try {
    const adminCalls = []
    adminService.adminAction = async (action, payload) => {
      adminCalls.push({ action, payload })
      return { success: true }
    }

    global.getApp = () => ({ userInfo: { userId: 'hq_admin_1' } })
    global.wx = { showToast: () => {} }

    let capturedPlate2 = null
    global.Page = (cfg) => { capturedPlate2 = cfg }
    delete require.cache[plate2JsPath]
    require(plate2JsPath)
    delete require.cache[managementJsPath]
    const managementMethods = require(managementJsPath)
    delete require.cache[commentsJsPath]
    const commentMethods = require(commentsJsPath)

    // 3.1 总部管理员删除普通用户评论：允许顺手禁言，默认 0 天
    adminService.getContextSync = () => ({ v2: { isHqAdmin: true }, permissions: ['restrictUser'] })
    const hqPage = {
      data: {
        id: 'post_1',
        schoolId: 'tjarts',
        hostModerationRole: 'hq_admin',
        canRestrictAuthor: true,
        ss_xx: { ss_xx: { lzid: 'owner_1' } },
        reportReasons: ['侮辱谩骂或引战'],
        checkedReportMap: { 0: true },
        selectedReportIndices: [0]
      },
      setData(update) { Object.assign(this.data, update) },
      checkFullLogin() { return true },
      changanshanchu: capturedPlate2.changanshanchu,
      toggleReportReason: managementMethods.toggleReportReason,
      selectCommentDeleteRestrictDays: managementMethods.selectCommentDeleteRestrictDays,
      submitReport: managementMethods.submitReport,
      closeReportDialog: managementMethods.closeReportDialog
    }

    await hqPage.changanshanchu({
      currentTarget: {
        dataset: {
          id0: 'comment_author_2',
          authorUserId: 'comment_author_2',
          commentId: 'c_1',
          isMask: false,
          isAnonymous: false
        }
      }
    })

    assert.equal(hqPage.data.commentDeleteRestrictVisible, true)
    assert.equal(hqPage.data.commentDeleteRestrictDays, 0)
    assert.equal(hqPage.data.commentDeleteRestrictUserId, 'comment_author_2')

    // 选择原因与 +3天 后提交，应先删评再调用 restrictUser(both, 3天)
    hqPage.toggleReportReason({ currentTarget: { dataset: { index: 0 } } })
    let deleteExecuted = 0
    hqPage.executeModerateDeleteComment = async (dataset, reason) => {
      deleteExecuted += 1
      assert.equal(dataset.commentId, 'c_1')
      assert.equal(reason, '侮辱谩骂或引战')
      return true
    }
    hqPage.selectCommentDeleteRestrictDays({ currentTarget: { dataset: { days: '3' } } })
    assert.equal(hqPage.data.commentDeleteRestrictDays, 3)
    hqPage.selectCommentDeleteRestrictDays({ currentTarget: { dataset: { days: '30' } } })
    assert.equal(hqPage.data.commentDeleteRestrictDays, 30, '30 天档位必须可选')
    hqPage.selectCommentDeleteRestrictDays({ currentTarget: { dataset: { days: '3' } } })

    await hqPage.submitReport()
    assert.equal(deleteExecuted, 1)
    assert.equal(adminCalls.length, 1)
    assert.equal(adminCalls[0].action, 'restrictUser')
    assert.equal(adminCalls[0].payload.userId, 'comment_author_2')
    assert.equal(adminCalls[0].payload.restrictionType, 'both')
    assert.equal(adminCalls[0].payload.durationDays, 3)

    // 3.2 删评失败时（返回 false）绝不调用 restrictUser
    adminCalls.length = 0
    hqPage.setData({
      showReportDialog: true,
      reportDialogMode: 'moderate_delete_comment',
      reportingCommentDataset: { commentId: 'c_2', id0: 'comment_author_2' },
      checkedReportMap: { 0: true },
      selectedReportIndices: [0],
      commentDeleteRestrictVisible: true,
      commentDeleteRestrictDays: 7,
      commentDeleteRestrictUserId: 'comment_author_2'
    })
    hqPage.executeModerateDeleteComment = async () => false
    await hqPage.submitReport()
    assert.equal(adminCalls.length, 0)
    assert.equal(hqPage.data.showReportDialog, true)

    // 3.3 马甲评论：允许处罚，但目标是 identityId（服务端反查主账号），不是把马甲当 userId
    await hqPage.changanshanchu({
      currentTarget: {
        dataset: {
          id0: 'mask_id_99',
          identityId: 'mask_id_99',
          isMask: true,
          commentId: 'c_mask'
        }
      }
    })
    assert.equal(hqPage.data.commentDeleteRestrictVisible, true)
    assert.equal(hqPage.data.commentDeleteRestrictUserId, '')
    assert.equal(hqPage.data.commentDeleteRestrictIdentityId, 'mask_id_99')

    // 3.4 无 restrictUser 权限的大主持（第3步放权前）不展示开关
    adminService.getContextSync = () => ({ v2: { isHqAdmin: false, schools: [{ schoolId: 'tjarts', role: 'big_host' }] }, permissions: [] })
    const hostPage = {
      data: {
        id: 'post_1',
        schoolId: 'tjarts',
        hostModerationRole: 'big_host',
        canRestrictAuthor: false,
        ss_xx: { ss_xx: { lzid: 'owner_1' } }
      },
      setData(update) { Object.assign(this.data, update) },
      changanshanchu: capturedPlate2.changanshanchu
    }
    await hostPage.changanshanchu({
      currentTarget: {
        dataset: {
          id0: 'comment_author_3',
          authorUserId: 'comment_author_3',
          commentId: 'c_3'
        }
      }
    })
    assert.equal(hostPage.data.commentDeleteRestrictVisible, false)

    // 3.5 handleMenuDelete 会将 isMask/isAnonymous 传入 changanshanchu
    let receivedDataset = null
    const menuPage = {
      data: {
        selectedComment: {
          type: 'main',
          index0: 0,
          item: {
            _id: 'c_m',
            plrid: 'mask_123',
            identityId: 'mask_123',
            isMask: true,
            niming: false
          }
        }
      },
      changanshanchu(e) { receivedDataset = e.currentTarget.dataset },
      handleMenuDelete: commentMethods.handleMenuDelete
    }
    menuPage.handleMenuDelete()
    assert.equal(receivedDataset.isMask, true)
    assert.equal(receivedDataset.isAnonymous, false)
  } finally {
    adminService.getContextSync = origGetContextSync
    adminService.adminAction = origAdminAction
    global.Page = origPage
    global.getApp = origApp
    global.wx = origWx
  }
})
