const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const messageService = require('../miniprogram/services/message-service')
const xiaoxiSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8')
const indexSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/message/index/index.js'), 'utf8')
const wdWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/my/wd/wd.wxml'), 'utf8')
const appealWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/my/appeal/appeal.wxml'), 'utf8')
const appealJs = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/my/appeal/appeal.js'), 'utf8')

test('账号处罚通知点击直达专属申诉详情页面与申诉闭环测试', async (t) => {
  await t.test('申诉仅按 restrictionId 精确关联，不使用旧时间推断回退', () => {
    assert.match(appealJs, /a\.restrictionId === latestRest\._id/)
    assert.doesNotMatch(appealJs, /!a\.restrictionId/)
    assert.doesNotMatch(appealJs, /Number\(a\.createdAt\).*latestRest\.createdAt/)
  })

  await t.test('1. xiaoxi 页面点击 user_restriction 直接跳转 /pages/my/appeal/appeal', () => {
    let page
    const navigations = []
    const wx = {
      navigateTo: opt => navigations.push(opt.url),
      showToast() {},
      setNavigationBarTitle() {}
    }

    vm.runInNewContext(xiaoxiSource, {
      Page: value => { page = value },
      getApp: () => ({ userInfo: {} }),
      require: name => {
        if (name.endsWith('message-service')) return messageService
        if (name.endsWith('post-service')) return { getPost: async () => null }
        if (name.endsWith('util.js') || name.endsWith('util')) return { getPostTargetUrl: () => '/target' }
        if (name.endsWith('cloud-call')) return { callCloudFunction: async () => ({}) }
        if (name.endsWith('theme')) return { applyThemeToPage() {} }
        return {}
      },
      wx,
      console
    })

    page.data = { message: [{ id: 'ban_msg_1', type: 'user_restriction', plnr: '账号已被全平台封禁' }] }
    page.chakan({
      currentTarget: {
        dataset: {
          id: 'ban_msg_1',
          type: 'user_restriction'
        }
      }
    })

    assert.equal(navigations.length, 1, '点击账号处罚通知必须触发页面导航')
    assert.ok(navigations[0].startsWith('/pages/my/appeal/appeal'), '必须直达专属账号处罚与申诉详情界面')
  })

  await t.test('2. message/index 页面点击单条 user_restriction 同样直接跳转 /pages/my/appeal/appeal', () => {
    let page
    const navigations = []
    const wx = {
      navigateTo: opt => navigations.push(opt.url),
      showToast() {},
      setNavigationBarTitle() {}
    }

    vm.runInNewContext(indexSource, {
      Page: value => { page = value },
      getApp: () => ({ userInfo: {}, refreshMessageBadge() {} }),
      require: name => {
        if (name.endsWith('message-service')) return messageService
        if (name.endsWith('post-service')) return { getPost: async () => null }
        if (name.endsWith('util.js') || name.endsWith('util')) return { getPostTargetUrl: () => '/target' }
        if (name.endsWith('cloud-call')) return { callCloudFunction: async () => ({}) }
        if (name.endsWith('theme')) return { applyThemeToPage() {} }
        return {}
      },
      wx,
      console
    })

    page.updateMessageData = () => {}
    page.onMessageItemTap({
      currentTarget: {
        dataset: {
          item: {
            id: 'ban_msg_2',
            type: 'user_restriction',
            plnr: '账号因多次违规被禁言7天'
          }
        }
      }
    })

    assert.equal(navigations.length, 1)
    assert.ok(navigations[0].startsWith('/pages/my/appeal/appeal'))
  })

  await t.test('3. “我的”页面去除常驻【违规与申诉】入口，申诉统一由通知闭环直达', () => {
    assert.doesNotMatch(wdWxml, /url="\.\.\/appeal\/appeal"/, 'wd.wxml 不应包含常驻 appeal 页面导航')
    assert.doesNotMatch(wdWxml, /违规与申诉/, 'wd.wxml 菜单去除了违规与申诉')
  })

  await t.test('4. appeal 页面具备完整业界规范结构（主体卡片、处置结果、存在问题、直达规则百科、申诉输入与进度）', () => {
    assert.match(appealWxml, /user-account-card/, '必须包含账号主体卡片')
    assert.match(appealWxml, /xhs-result-card/, '必须包含处置结果明细卡')
    assert.match(appealWxml, /xhs-problem-card/, '必须包含存在问题与违规详情卡')
    assert.match(appealWxml, /rules-wiki-link/, '必须包含规则百科入口')
    assert.match(appealWxml, /appeal-textarea/, '必须包含申诉多行文本输入框')
    assert.match(appealWxml, /submit-appeal-btn/, '必须包含提交申诉按钮')
    assert.match(appealJs, /createAppeal/, 'JS 必须调用 adminService.createAppeal 提交申诉')
    assert.match(appealJs, /goToPostAuditDetail/, 'JS 必须包含分流至帖子审核详情方法')
  })

  await t.test('5. 再次受罚隔离测试：账号曾被处罚并解除后再次被管控，不得被历史 approved 申诉污染，必须显示申诉输入', async () => {
    let page
    const wx = {
      showToast() {},
      setNavigationBarTitle() {}
    }

    const mockAdminService = {
      getMyRestrictions: async () => [
        { _id: 'r_new', userId: 'u1', type: 'comment', active: true, reason: '再次违规禁言', createdAt: 20000 },
        { _id: 'r_old', userId: 'u1', type: 'comment', active: false, reason: '旧违规', createdAt: 10000, endedAt: 15000 }
      ],
      listMyAppeals: async () => [
        { _id: 'a_old', restrictionId: 'r_old', targetType: 'restriction', status: 'approved', reason: '误判解封', processReason: '已同意解封', createdAt: 12000 }
      ],
      getMyModeratedPosts: async () => []
    }

    vm.runInNewContext(appealJs, {
      Page: value => { page = value },
      getApp: () => ({ userInfo: { userId: 'u1', nickName: '测试用户' } }),
      require: name => {
        if (name.endsWith('admin-service')) return mockAdminService
        if (name.endsWith('theme')) return { applyThemeToPage() {} }
        if (name.endsWith('cloud-call')) return { callCloudFunction: async () => ({}) }
        if (name.endsWith('message-service')) return { markPostMessagesLocallyRead() {} }
        if (name.endsWith('community-rules-map')) return require('../miniprogram/utils/community-rules-map')
        return {}
      },
      wx,
      console
    })

    page.setData = function(update) {
      Object.assign(this.data, update)
    }

    await page.loadData()

    assert.equal(page.data.restriction.active, true, '当前限制必须生效中')
    assert.equal(page.data.restriction._id, 'r_new', '当前匹配必须是最新的 r_new 限制')
    assert.equal(page.data.appeal.status, null, '新限制尚未申诉，appeal.status 绝不能被旧的 approved 申诉污染')
  })

  await t.test('6. 规则百科直达社区规范测试：根据违规原因精准映射条款，点击规则百科直达《社区规范》', () => {
    const rulesHelper = require('../miniprogram/utils/community-rules-map')
    // 广告引流
    const adClauses = rulesHelper.getClausesByReason('广告引流、兼职刷单')
    assert.equal(adClauses.length, 3)
    assert.match(adClauses[0].text, /5\.7|5\.6|5\.1/)
    // 人身攻击
    const attackClauses = rulesHelper.getClausesByReason('人身攻击、造谣诽谤')
    assert.equal(attackClauses.length, 3)
    assert.match(attackClauses[0].text, /4\.6|4\.2|4\.4/)

    // 检查页面与模板
    assert.match(appealWxml, /rules-wiki-link.*bindtap="navigateToCommunityGuidelines"/s, 'appeal.wxml 规则百科按钮直接绑定直达社区规范')
    assert.match(appealJs, /navigateToCommunityGuidelines/, 'appeal.js 必须实现 navigateToCommunityGuidelines')

    const postAuditWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/audit-detail/audit-detail.wxml'), 'utf8')
    const postAuditJs = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/audit-detail/audit-detail.js'), 'utf8')
    assert.match(postAuditWxml, /rules-wiki-link.*bindtap="navigateToCommunityGuidelines"/s, 'post audit-detail 规则百科按钮直接绑定直达社区规范')
    assert.match(postAuditJs, /navigateToCommunityGuidelines/, 'post audit-detail 必须实现 navigateToCommunityGuidelines')
  })
})
