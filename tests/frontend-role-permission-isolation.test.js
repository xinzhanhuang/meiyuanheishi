const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const adminService = require('../miniprogram/services/admin-service')

test('1. hasSchoolPermission 按目标学校精确判定各角色前端权限，不跨校串权', () => {
  const mixedCtx = {
    role: 'big_host',
    permissions: ['restrictUser', 'emergencyFreeze'],
    v2: {
      isHqAdmin: false,
      schools: [
        { schoolId: 'A', role: 'big_host', permissions: ['hideHostPost', 'restoreHostPost'] },
        { schoolId: 'B', role: 'small_host', permissions: ['pinHostPost'] }
      ]
    }
  }

  // A 校大主持：有权处罚、冻结、隐藏
  assert.equal(adminService.hasSchoolPermission(mixedCtx, 'A', 'restrictUser'), true)
  assert.equal(adminService.hasSchoolPermission(mixedCtx, 'A', 'emergencyFreeze'), true)
  assert.equal(adminService.hasSchoolPermission(mixedCtx, 'A', 'hideHostPost'), true)

  // B 校小主持：仅有置顶与建议权，无禁言、冻结、隐藏权（不被 A 校 permissions 串权）
  assert.equal(adminService.hasSchoolPermission(mixedCtx, 'B', 'pinHostPost'), true)
  assert.equal(adminService.hasSchoolPermission(mixedCtx, 'B', 'suggestHostPost'), true)
  assert.equal(adminService.hasSchoolPermission(mixedCtx, 'B', 'restrictUser'), false)
  assert.equal(adminService.hasSchoolPermission(mixedCtx, 'B', 'emergencyFreeze'), false)
  assert.equal(adminService.hasSchoolPermission(mixedCtx, 'B', 'hideHostPost'), false)

  // 无授权的 C 校：全部返回 false
  assert.equal(adminService.hasSchoolPermission(mixedCtx, 'C', 'suggestHostPost'), false)
  assert.equal(adminService.hasSchoolPermission(mixedCtx, 'C', 'restrictUser'), false)

  // 总部管理员：任意学校都有权
  const hqCtx = { role: 'hq_admin', v2: { isHqAdmin: true, schools: [] } }
  assert.equal(adminService.hasSchoolPermission(hqCtx, 'C', 'restrictUser'), true)
  assert.equal(adminService.hasSchoolPermission(hqCtx, 'C', 'emergencyFreeze'), true)
})

test('2. isMaskPostRecord 统一识别新旧各类马甲字段', () => {
  assert.equal(adminService.isMaskPostRecord({ _id: 'p1', isMask: true }), true)
  assert.equal(adminService.isMaskPostRecord({ _id: 'p2', identityId: 'mask_1' }), true)
  assert.equal(adminService.isMaskPostRecord({ _id: 'p3', ss_xx: { identityId: 'mask_2' } }), true)
  assert.equal(adminService.isMaskPostRecord({ _id: 'p4', ss_xx: { niming1: true } }), true)
  assert.equal(adminService.isMaskPostRecord({ _id: 'p5', ss_xx: { nr: '普通实名帖' } }), false)
})

test('3. post-moderation-modal 马甲帖统一处罚主账号，4 个宿主页面均透传 canRestrict', async () => {
  const modalWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-moderation-modal/post-moderation-modal.wxml'), 'utf8')
  assert.match(modalWxml, /wx:if="\{\{canRestrict \|\| canFreeze\}\}"/, '第 2 档禁言在管理员有任一处置能力时展示')
  assert.match(modalWxml, /wx:if="\{\{canFreeze\}\}"/, '第 3 档紧急冻结需校验 canFreeze')
  const feed = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/post-feed-interaction.js'), 'utf8')
  assert.ok(feed.includes("hasPerm('restrictUser') || canFreezeAuthor"), '有冻结权限时必须同时显示 3/7/30 天禁言档')

  for (const rel of [
    'miniprogram/pages/index/index.wxml',
    'miniprogram/pages/plate1/plate1.wxml',
    'miniprogram/pages/plate2/plate2.wxml',
    'miniprogram/pages/search-result/search-result.wxml'
  ]) {
    const content = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')
    assert.match(content, /canRestrict="\{\{canRestrictAuthor\}\}"/, `${rel} 必须透传 canRestrictAuthor`)
    assert.match(content, /canFreeze="\{\{canFreezeAuthor\}\}"/, `${rel} 必须透传 canFreezeAuthor`)
  }

  // 加载 Component 运行逻辑校验
  const origComponent = global.Component
  const origWx = global.wx
  const origModerate = adminService.moderatePostAndAuthor
  let compCfg = null
  let moderateCalled = false
  let lastPayload = null
  let lastToast = ''

  try {
    global.Component = (cfg) => { compCfg = cfg }
    global.wx = { showToast: (opt) => { lastToast = opt.title } }
    adminService.moderatePostAndAuthor = async (payload) => {
      moderateCalled = true
      lastPayload = payload
      return { success: true }
    }

    const modalJsPath = path.resolve(__dirname, '../miniprogram/components/post-moderation-modal/post-moderation-modal.js')
    delete require.cache[modalJsPath]
    require(modalJsPath)

    const createInstance = (props) => {
      const inst = {
        data: Object.assign({}, compCfg.data, {
          show: false,
          post: null,
          schoolId: 'A',
          canRestrict: false,
          canFreeze: false
        }, props),
        setData(updates) { Object.assign(this.data, updates) },
        triggerEvent() {}
      }
      Object.assign(inst, compCfg.methods)
      return inst
    }

    // 场景 A：马甲帖同样可以禁言，提交时携带 identityId 由后端反查主账号
    const maskInst = createInstance({ canRestrict: true, canFreeze: true })
    maskInst.parsePostDetails({ _id: 'post_mask', ss_xx: { isMask: true, identityId: 'mask_1', nr: '马甲测试' } })
    assert.equal(maskInst.data.isMaskPost, true)
    assert.equal(maskInst.data.selectedTier, 'hide_and_restrict')

    maskInst.data.post = { _id: 'post_mask', ss_xx: { isMask: true, identityId: 'mask_1' } }
    maskInst.onSelectTier({ currentTarget: { dataset: { tier: 'hide_and_restrict' } } })
    await maskInst.onSubmit()
    assert.equal(moderateCalled, true, '马甲帖应允许提交禁言')
    assert.equal(lastPayload.identityId, 'mask_1', '必须携带 identityId 供后端反查主账号')
    assert.equal(lastToast, '处置成功已生效')

    // 场景 B：普通帖且 canRestrict=true，正常默认选中 hide_and_restrict
    const normalInst = createInstance({ canRestrict: true, canFreeze: true })
    normalInst.parsePostDetails({ _id: 'post_normal', ss_xx: { lzid: 'u1', nr: '普通帖' } })
    assert.equal(normalInst.data.isMaskPost, false)
    assert.equal(normalInst.data.selectedTier, 'hide_and_restrict')
  } finally {
    global.Component = origComponent
    global.wx = origWx
    adminService.moderatePostAndAuthor = origModerate
  }
})

test('4. plate2.js 大小主持人看他人帖子时不能触发作者的内容修改或状态修改', async () => {
  const origGetContextCached = adminService.getContextCached
  const origGetContextSync = adminService.getContextSync
  const origPage = global.Page
  const origWx = global.wx
  const origApp = global.getApp

  try {
    adminService.getContextCached = async () => ({ v2: { isHqAdmin: false, schools: [{ schoolId: 'A', role: 'big_host' }] } })
    adminService.getContextSync = () => ({ v2: { isHqAdmin: false, schools: [{ schoolId: 'A', role: 'big_host' }] } })

    let registeredPageConfig = null
    let toastMsg = ''
    global.getApp = () => ({ userInfo: { userId: 'host_u1' } })
    global.Page = (cfg) => { registeredPageConfig = cfg }
    global.wx = { showToast: (opt) => { toastMsg = opt.title }, showActionSheet: () => { throw new Error('不应打开作者状态修改面板') } }

    const plate2File = path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.js')
    delete require.cache[plate2File]
    require(plate2File)

    for (const role of ['small_host', 'big_host']) {
      toastMsg = ''
      const pageInstance = Object.assign({}, registeredPageConfig, {
        data: {
          isAdmin: false,
          hostModerationRole: role,
          hostMenuAction: role === 'big_host' ? 'hideHostPost' : 'suggestionHostPost',
          isOwner: false,
          istrue: false,
          ss_xx: {
            ss_xx: {
              lzid: 'other_student',
              nr: '普通学生帖子',
              orderdetail: {}
            }
          }
        },
        show() {},
        setData(updates) { Object.assign(this.data, updates) }
      })

      await pageInstance.openchangeinformation()
      assert.equal(pageInstance.data.istrue, false, `${role} 不应能打开他人帖子内容编辑窗`)
      assert.equal(toastMsg, '不是你的帖子')

      toastMsg = ''
      pageInstance.deleteistrue()
      assert.equal(toastMsg, '无权修改', `${role} 不应能触发他人帖子状态修改/删除`)
    }
  } finally {
    adminService.getContextCached = origGetContextCached
    adminService.getContextSync = origGetContextSync
    global.Page = origPage
    global.wx = origWx
    global.getApp = origApp
  }
})
