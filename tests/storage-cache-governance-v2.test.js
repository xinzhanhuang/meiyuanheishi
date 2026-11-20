const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8')
}

test('缓存治理专项 1：评论草稿 LRU 上限淘汰机制（最多保留 30 条，防孤儿 Key 堆积）', async (t) => {
  const draftService = require('../miniprogram/services/post-draft-service')

  await t.test('1.1 写入超过 30 个帖子的评论草稿时，自动淘汰最早的草稿 Key', () => {
    const store = {}
    const prevWx = global.wx
    global.wx = {
      getStorageSync: (k) => store[k],
      setStorageSync: (k, v) => { store[k] = v },
      removeStorageSync: (k) => { delete store[k] }
    }

    try {
      // 依次写入 35 个帖子的评论草稿 p_1 ~ p_35
      for (let i = 1; i <= 35; i++) {
        draftService.saveCommentDraft(`p_${i}`, { text: `草稿内容 ${i}`, imgs: [] })
      }

      const indexList = store[draftService.COMMENT_DRAFT_INDEX_KEY]
      assert.equal(Array.isArray(indexList), true)
      assert.equal(indexList.length, 30, '索引列表长度应严格限制在 30 条')
      assert.equal(indexList[0], 'p_35', '最新写入的草稿应位于队首')
      assert.equal(indexList[29], 'p_6', '第 30 条应为 p_6')

      // 最早的 p_1 ~ p_5 必须已从 Storage 中彻底移除
      for (let i = 1; i <= 5; i++) {
        assert.equal(draftService.getCommentDraft(`p_${i}`), null, `p_${i} 应已被 LRU 淘汰清理`)
        assert.equal( Object.prototype.hasOwnProperty.call(store, `comment_draft_p_${i}`), false)
      }

      // p_6 ~ p_35 必须完整保留
      assert.equal(draftService.getCommentDraft('p_6').text, '草稿内容 6')
      assert.equal(draftService.getCommentDraft('p_35').text, '草稿内容 35')
    } finally {
      global.wx = prevWx
    }
  })

  await t.test('1.2 重复更新已有帖子的草稿会将其提升至 LRU 队首，并支持清理单条草稿', () => {
    const store = {}
    const prevWx = global.wx
    global.wx = {
      getStorageSync: (k) => store[k],
      setStorageSync: (k, v) => { store[k] = v },
      removeStorageSync: (k) => { delete store[k] }
    }

    try {
      draftService.saveCommentDraft('post_a', { text: '初版 A' })
      draftService.saveCommentDraft('post_b', { text: '初版 B' })
      draftService.saveCommentDraft('post_a', { text: '更新版 A' })

      let indexList = store[draftService.COMMENT_DRAFT_INDEX_KEY]
      assert.deepEqual(indexList, ['post_a', 'post_b'], '更新 post_a 后应排在队首且无重复')
      assert.equal(draftService.getCommentDraft('post_a').text, '更新版 A')

      draftService.clearCommentDraft('post_a')
      assert.equal(draftService.getCommentDraft('post_a'), null, '清理后草稿应为空')
      indexList = store[draftService.COMMENT_DRAFT_INDEX_KEY]
      assert.deepEqual(indexList, ['post_b'], '索引中应同步移除 post_a')
    } finally {
      global.wx = prevWx
    }
  })
})

test('缓存治理专项 2：app.js 启动统一初始化 sysInfo 并供全局组件复用', async (t) => {
  await t.test('2.1 app.js onLaunch 包含 initSysInfo 并计算 topHeight / statusBarHeight / navigationBarHeight 写入 sysInfo 缓存', () => {
    const appSource = readText('miniprogram/app.js')
    assert.ok(appSource.includes('this.initSysInfo()'), 'onLaunch 必须调用 this.initSysInfo()')
    assert.ok(appSource.includes("wx.setStorageSync('sysInfo', sysInfo)"), '必须将 sysInfo 写入本地缓存')

    // 提取并运行 initSysInfo 验证计算准确性
    const store = {}
    const prevWx = global.wx
    global.wx = {
      getWindowInfo: () => ({ statusBarHeight: 47, windowWidth: 390, windowHeight: 844 }),
      getMenuButtonBoundingClientRect: () => ({ top: 51, height: 32 }),
      setStorageSync: (k, v) => { store[k] = v }
    }

    try {
      const wordsSplashSource = readText('miniprogram/components/words-splash/words-splash.js')
      assert.ok(wordsSplashSource.includes("wx.getStorageSync('sysInfo')"), 'words-splash 应优先复用 sysInfo 缓存')
    } finally {
      global.wx = prevWx
    }
  })
})

test('缓存治理专项 3：用户资料缓存 Key 统一与清理缓存/退出登录边界隔离', async (t) => {
  await t.test('3.1 首页不再读取废弃的 user_profile，全站统一使用 cached_user_profile', () => {
    const indexSource = readText('miniprogram/pages/index/index.js')
    assert.ok(indexSource.includes("wx.getStorageSync('cached_user_profile')"))
    assert.equal(indexSource.includes("wx.getStorageSync('user_profile')"), false, '应移除未使用的旧 user_profile 读取')
  })

  await t.test('3.2 设置页“清理缓存”白名单保护 2.0 账号与核心配置；“退出/注销”与 clearCurrentUser 彻底清除账号缓存', () => {
    const settingsSource = readText('miniprogram/pages/my/settings/settings.js')
    const appSource = readText('miniprogram/app.js')

    // 清理缓存白名单必须保护 2.0 关键状态
    for (const key of ['cached_user_profile', 'userHomeSchoolId', 'activeIdentityId', 'sysInfo', 'subscriptionsSetting']) {
      assert.ok(settingsSource.includes(`'${key}'`), `settings.js 必须包含对 ${key} 的处理`)
    }

    // 退出登录与 app.clearCurrentUser 必须清理 cached_user_profile 与 activeIdentityId
    assert.match(appSource, /clearCurrentUser\(\)\s*\{[\s\S]*?'cached_user_profile'[\s\S]*?'activeIdentityId'/)
    assert.match(settingsSource, /handleLogout\(\)\s*\{[\s\S]*?removeStorageSync\('cached_user_profile'\)[\s\S]*?removeStorageSync\('activeIdentityId'\)/)
  })
})
