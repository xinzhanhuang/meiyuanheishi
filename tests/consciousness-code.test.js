const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')

const ccService = require('../miniprogram/services/consciousness-code-service')
const fallbackData = require('../cloudfunctions/login/consciousness-codes-fallback.json')

test('意识代码词库完整性：413 通用词 + 20 厦工艺彩蛋词 + 24 审核敏感标记 + 零空释义', () => {
  assert.equal(fallbackData.global_base.items.length, 413)
  assert.equal(fallbackData.school_artfzu.items.length, 20)
  const sensitiveCount = fallbackData.global_base.items.filter(i => i.reviewSensitive).length
  assert.equal(sensitiveCount, 24)
  const allItems = [...fallbackData.global_base.items, ...fallbackData.school_artfzu.items]
  assert.ok(allItems.every(i => typeof i.desc === 'string' && i.desc.trim().length > 0), '每条意识代码必须具备非空解释')
  assert.ok(allItems.every(i => !/公路商店|原版意识代码|词条/.test(i.desc)), '解释文案不得包含禁词')
})

test('consciousness-code-service：Tab 构建、用户代码提取、共同代码置顶与小百科兜底', () => {
  const items = [
    ...fallbackData.school_artfzu.items.map(i => ({ ...i, scope: 'artfzu' })),
    ...fallbackData.global_base.items.map(i => ({ ...i, scope: 'global' }))
  ]

  const tabs = ccService.buildTabs(items)
  assert.equal(tabs[0].key, '__recommended__')
  assert.equal(tabs[1].key, '__school__')
  assert.ok(tabs.some(t => t.label === '美学风格'))
  assert.ok(tabs.some(t => t.label === '人格测试'))

  assert.deepEqual(ccService.getUserCodeIds({ consciousnessCodes: ['cc_001', 'cc_002'] }), ['cc_001', 'cc_002'])
  assert.deepEqual(ccService.getUserCodeIds({ userinfo: { consciousnessCodes: ['cc_003'] } }), ['cc_003'])

  const shared = ccService.computeSharedCodes(
    ['cc_001', 'cc_414', 'cc_002'],
    ['cc_414', 'cc_002'],
    items
  )
  assert.equal(shared.sharedCount, 2)
  assert.equal(shared.orderedList[0].isShared, true)
  assert.equal(shared.orderedList[1].isShared, true)
  assert.equal(shared.orderedList[2].isShared, false)
  assert.ok(shared.orderedList[0].fullDesc.length > 0)
})

test('login 云函数：getConsciousnessCodes 审核开关过滤、updateProfile 30项上限与马甲主页严格隔离', async () => {
  let reviewModeFlag = false
  const userDoc = {
    _id: 'doc_u1',
    _openid: 'openid_u1',
    userId: 'u_001',
    homeSchoolId: 'artfzu',
    showPersonalInfo: true,
    userinfo: { username: '测试同学', userphoto: '/avatar.png' },
    masks: [{ identityId: 'mask_01', nickname: '匿名小猫', avatar: '/cat.png' }],
    consciousnessCodes: []
  }

  const db = {
    command: { in: v => v, push: v => v, inc: v => v, or: v => v },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (name === 'consciousness_codes' && id === 'global_base') {
                return { data: { ...fallbackData.global_base, reviewMode: reviewModeFlag } }
              }
              if (name === 'consciousness_codes' && id === 'school_artfzu') {
                return { data: fallbackData.school_artfzu }
              }
              if (name === 'users' && id === 'doc_u1') {
                return { data: userDoc }
              }
              return { data: null }
            },
            async update({ data }) {
              if (name === 'users' && id === 'doc_u1') {
                Object.assign(userDoc, data)
              }
              return { stats: { updated: 1 } }
            },
            async set() { return { _id: id } }
          }
        },
        where(q) {
          return {
            limit() {
              return {
                async get() {
                  if (name === 'users' && (q._openid === 'openid_u1' || q.userId === 'u_001' || Array.isArray(q))) {
                    return { data: [userDoc] }
                  }
                  if (name === 'schools') {
                    return { data: [{ _id: 'artfzu', status: 'active' }] }
                  }
                  return { data: [] }
                }
              }
            }
          }
        }
      }
    }
  }

  const origLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        DYNAMIC_CURRENT_ENV: 'test',
        init() {},
        database: () => db,
        getWXContext: () => ({ OPENID: 'openid_u1' })
      }
    }
    return origLoad.apply(this, arguments)
  }

  const loginPath = path.resolve(__dirname, '../cloudfunctions/login/index.js')
  delete require.cache[loginPath]
  const loginFn = require(loginPath)

  try {
    // 1. 正常模式拉取 413 + 20 = 433 词
    const normalCatalog = await loginFn.main({ action: 'getConsciousnessCodes', schoolId: 'artfzu' })
    assert.equal(normalCatalog.success, true)
    assert.equal(normalCatalog.items.length, 433)

    // 2. 开启审核模式自动过滤 24 个敏感词
    reviewModeFlag = true
    const reviewCatalog = await loginFn.main({ action: 'getConsciousnessCodes', schoolId: 'artfzu' })
    assert.equal(reviewCatalog.success, true)
    assert.equal(reviewCatalog.items.length, 433 - 24)
    reviewModeFlag = false

    // 3. 保存超过 30 个与重复项时自动去重并截断至 30 个
    const manyIds = Array.from({ length: 40 }, (_, i) => `cc_${String(i + 1).padStart(3, '0')}`)
    manyIds.unshift('cc_001', 'invalid_id_xxx')
    const saveRes = await loginFn.main({
      action: 'updateProfile',
      profile: { gender: '女生♀', hometown: '福建省 厦门市', consciousnessCodes: manyIds }
    })
    assert.equal(saveRes.success, true)
    assert.equal(saveRes.user.consciousnessCodes.length, 30)
    assert.ok(!saveRes.user.consciousnessCodes.includes('invalid_id_xxx'))

    // 4. 马甲主页绝不透出主身份意识代码
    const maskProfileRes = await loginFn.main({
      action: 'getPublicProfile',
      targetUserId: 'u_001',
      maskId: 'mask_01'
    })
    assert.equal(maskProfileRes.success, true)
    assert.equal(maskProfileRes.profile.isMask, true)
    assert.deepEqual(maskProfileRes.profile.consciousnessCodes, [])

    // 5. 主身份主页在开启隐私开关时正常透出意识代码
    const mainProfileRes = await loginFn.main({
      action: 'getPublicProfile',
      targetUserId: 'u_001'
    })
    assert.equal(mainProfileRes.success, true)
    assert.equal(mainProfileRes.profile.consciousnessCodes.length, 30)
  } finally {
    Module._load = origLoad
    delete require.cache[loginPath]
  }
})

test('静态结构核验：set 页入口、独立设置页、公开主页与公共小百科组件复用', () => {
  const setWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/my/set/set.wxml'), 'utf8')
  assert.ok(setWxml.includes('个人意识代码'), 'set.wxml 入口必须改名为个人意识代码')
  assert.ok(setWxml.includes('openConsciousnessCodePage'), 'set.wxml 必须绑定跳转独立设置页')
  assert.ok(!setWxml.includes('showEditDetailModal'), 'set.wxml 不得残留已下线的旧资料抽屉弹窗')

  const ccWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/my/consciousness-code/consciousness-code.wxml'), 'utf8')
  assert.ok(ccWxml.includes('<cc-encyclopedia-modal'), '设置页必须复用 cc-encyclopedia-modal 组件')

  const userHomeWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  assert.ok(userHomeWxml.includes('cc-profile-card'), '公开主页必须包含个人意识代码区')
  assert.ok(userHomeWxml.includes('cc-wall-sheet'), '公开主页必须包含半屏意识代码墙抽屉')
  assert.ok(userHomeWxml.includes('<cc-encyclopedia-modal'), '公开主页必须复用 cc-encyclopedia-modal 组件')
  assert.ok(userHomeWxml.includes('onTapProfileMore'), '管理处罚必须收纳到更多按钮菜单')
  assert.ok(!userHomeWxml.includes('profile-admin-btn'), '公开主页底部不再保留独立大号管理处罚按钮')
})
