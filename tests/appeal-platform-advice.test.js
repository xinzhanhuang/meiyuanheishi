const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const appealWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/my/appeal/appeal.wxml'), 'utf8')
const appealJsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/my/appeal/appeal.js'), 'utf8')

function loadAppealPageWithRestriction(restrictionItem, options = {}) {
  let pageDef = null
  const mockAdminService = {
    getMyRestrictions: async () => (restrictionItem ? [restrictionItem] : []),
    listMyAppeals: async () => [],
    getMyModeratedPosts: async () => []
  }

  vm.runInNewContext(appealJsSource, {
    Page: def => { pageDef = def },
    getApp: () => ({ userInfo: { userId: 'u_test_1', nickName: '测试同学', schoolName: '本校' } }),
    require: req => {
      if (req.endsWith('admin-service')) return mockAdminService
      if (req.endsWith('theme')) return { applyThemeToPage() {} }
      if (req.endsWith('community-rules-map')) return { getClausesByReason: () => [] }
      return {}
    },
    wx: {
      setNavigationBarTitle() {},
      showToast() {},
      stopPullDownRefresh() {}
    },
    console,
    Date,
    Number,
    String,
    Array,
    Object,
    Boolean,
    Promise,
    encodeURIComponent,
    decodeURIComponent
  })

  const state = JSON.parse(JSON.stringify(pageDef.data))
  const instance = Object.assign({}, pageDef, {
    data: state,
    setData(patch) {
      for (const [k, v] of Object.entries(patch || {})) {
        if (k.includes('.')) {
          const [root, leaf] = k.split('.')
          this.data[root] = Object.assign({}, this.data[root], { [leaf]: v })
        } else {
          this.data[k] = v
        }
      }
    }
  })

  return instance.onLoad(options).then(() => instance)
}

test('appeal-platform-advice: 平台建议卡片动态展示受限范围与保留权利', async (t) => {
  await t.test('1. 模板绑定 platformAdviceList 到平台建议卡片', () => {
    assert.match(appealWxml, /xhs-advice-card[\s\S]*platformAdviceList/, '平台建议卡片必须绑定 platformAdviceList')
  })

  await t.test('2. 禁止评论(comment)明确告知保留发帖点赞收藏与申诉', async () => {
    const inst = await loadAppealPageWithRestriction({ _id: 'r1', type: 'comment', active: true, reason: '不友善言论' })
    const joined = inst.data.platformAdviceList.map(i => i.text).join(' ')
    assert.match(joined, /禁止发表评论与回复/)
    assert.match(joined, /点赞、收藏、发布帖子\/派单及发起申诉/)
  })

  await t.test('3. 禁止发帖(post)明确告知保留评论点赞收藏接单与申诉', async () => {
    const inst = await loadAppealPageWithRestriction({ _id: 'r2', type: 'post', active: true, reason: '违规广告' })
    const joined = inst.data.platformAdviceList.map(i => i.text).join(' ')
    assert.match(joined, /禁止发布新帖子与新派单/)
    assert.match(joined, /发表评论、点赞、收藏、接单及发起申诉/)
  })

  await t.test('4. 紧急冻结(emergency_freeze)与全平台封禁(global_ban)告知冻结/封禁范围并保留申诉权利', async () => {
    const instFreeze = await loadAppealPageWithRestriction({ _id: 'r3', type: 'emergency_freeze', active: true, reason: '恶意刷屏' })
    const freezeJoined = instFreeze.data.platformAdviceList.map(i => i.text).join(' ')
    assert.match(freezeJoined, /紧急冻结期/)
    assert.match(freezeJoined, /提交人工申诉/)

    const instBan = await loadAppealPageWithRestriction({ _id: 'r4', type: 'global_ban', active: true, reason: '严重违规' })
    const banJoined = instBan.data.platformAdviceList.map(i => i.text).join(' ')
    assert.match(banJoined, /全平台封禁状态/)
    assert.match(banJoined, /提交账号申诉/)
  })

  await t.test('5. 解封或无限制状态展示正常权限说明', async () => {
    const instRestored = await loadAppealPageWithRestriction({ _id: 'r5', type: 'both', active: false, reason: '旧记录' })
    const restoredJoined = instRestored.data.platformAdviceList.map(i => i.text).join(' ')
    assert.match(restoredJoined, /均可正常使用/)
  })
})
