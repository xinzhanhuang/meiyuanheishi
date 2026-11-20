const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// 1. 静态模板检查：WXML 必须 1:1 覆盖朵朵原版的校内十大、热门版块、历史热帖及右下角搜索胶囊
test('zuiretiezi.wxml 必须 1:1 完整复刻朵朵朵圈热榜结构', () => {
  const wxmlPath = path.join(__dirname, '../miniprogram/pages/zuiretiezi/zuiretiezi.wxml')
  const content = fs.readFileSync(wxmlPath, 'utf8')

  // 1. 顶部三大板块 TabBar
  assert.ok(content.includes('class="area-item-wrapper"'), '必须包含吸顶 TabBar 容器')
  assert.ok(content.includes('校内十大'), '必须包含“校内十大”Tab')
  assert.ok(content.includes('热门版块'), '必须包含“热门版块”Tab')
  assert.ok(content.includes('历史热帖'), '必须包含“历史热帖”Tab')
  assert.ok(content.includes('class="area-bottom-line"'), '必须包含激活底线')

  // 2. 校内十大细节
  assert.ok(content.includes('id="hotTen"'), '必须包含 #hotTen 锚点容器')
  assert.ok(content.includes('class="hot-ten-item"'), '必须包含 hot-ten-item 卡片')
  assert.ok(content.includes('class="tag-index {{index < 3 ? \'tag-index-top\' : \'tag-index-normal\'}}"'), '必须包含前三名金黄胶囊排名')
  assert.ok(content.includes('评论'), '必须包含评论数')
  assert.ok(content.includes('点赞'), '必须包含点赞数')
  assert.ok(content.includes('阅读'), '必须包含阅读数')
  assert.ok(content.includes('class="item-title {{item.hasRead ? \'read\' : \'\'}}"'), '必须包含两行截断标题及已读置灰')
  assert.ok(content.includes('class="item-cover"'), '必须包含 190*126 单图封面')
  assert.ok(content.includes('class="tag-name-class-hot-ten"'), '必须包含板块胶囊标签')
  assert.ok(content.includes('class="hot-ten-avatar"'), '必须包含微型作者头像')
  assert.ok(content.includes('class="hot-ten-time"'), '必须包含相对时间')

  // 3. 热门版块细节
  assert.ok(content.includes('id="hotTopic"'), '必须包含 #hotTopic 锚点容器')
  assert.ok(content.includes('热门版块'), '必须包含居中虚线标题热门版块')
  assert.ok(content.includes('class="topic-badge {{index < 3 ? \'badge-top\' : \'badge-normal\'}}"'), '必须包含 TOP 01/02/03 飘带徽章')
  assert.ok(content.includes('class="topic-item-name"'), '必须包含版块大名称')
  assert.ok(content.includes('class="topic-data-row"'), '必须包含向上箭头热度数据行')
  assert.ok(content.includes('class="topic-item-last-content"'), '必须包含最新动态单行预览')

  // 4. 历史热帖细节
  assert.ok(content.includes('id="hotHistory"'), '必须包含 #hotHistory 锚点容器')
  assert.ok(content.includes('搭乘时光机，带你回到过去 >'), '必须包含时光机横条文案')
  assert.ok(content.includes('/images/home/icon_time_machine.png'), '必须复用时光机图标')

  // 5. 右下角首页同款伸缩胶囊（搜索放大镜 + 回到首页）
  assert.ok(content.includes('class="fab-container'), '必须包含右下角悬浮伸缩胶囊')
  assert.ok(content.includes('/images/search_fab.png'), '必须包含搜索放大镜图标')
  assert.ok(content.includes('/images/home_fab.png'), '必须包含回到首页图标')
  assert.ok(content.includes('bindtap="toSearchAndTopic"'), '必须绑定搜索跳转')
  assert.ok(content.includes('bindtap="goHome"'), '必须绑定回到首页跳转')
})

// 2. 静态样式检查：WXSS 规范
test('zuiretiezi.wxss 样式必须符合 1:1 视觉属性', () => {
  const wxssPath = path.join(__dirname, '../miniprogram/pages/zuiretiezi/zuiretiezi.wxss')
  const content = fs.readFileSync(wxssPath, 'utf8')

  assert.ok(content.includes('.area-item-wrapper'), '必须定义 .area-item-wrapper')
  assert.ok(content.includes('position: sticky'), 'TabBar 必须吸顶')
  assert.ok(content.includes('.tag-index-top'), '必须定义金黄渐变胶囊')
  assert.ok(content.includes('.item-title'), '必须定义标题')
  assert.ok(content.includes('-webkit-line-clamp: 2'), '标题必须两行截断')
  assert.ok(content.includes('.item-cover'), '必须定义单图封面')
  assert.ok(content.includes('width: 190rpx'), '封面图宽 190rpx')
  assert.ok(content.includes('height: 126rpx'), '封面图高 126rpx')
  assert.ok(content.includes('.topic-logo-box'), '必须定义版块 128rpx 方形图')
  assert.ok(content.includes('width: 128rpx'), '版块图宽 128rpx')
  assert.ok(content.includes('height: 128rpx'), '版块图高 128rpx')
  assert.ok(content.includes('.topic-badge'), '必须定义飘带徽章')
  assert.ok(content.includes('clip-path'), '飘带徽章必须有缺口裁切')
  assert.ok(content.includes('.fab-container'), '必须定义首页同款伸缩胶囊')
  assert.ok(content.includes('background-color: var(--color-primary, var(--ui-primary, #384f8f))'), '悬浮胶囊必须为纯色且跟随系统主题色')
  assert.ok(!/\.fab-container\s*\{[^}]*linear-gradient/.test(content), '悬浮胶囊不得使用渐变色')
  assert.ok(content.includes('.fab-expanded'), '必须定义展开态高度')
  assert.ok(content.includes('.fab-collapsed'), '必须定义收缩态高度')
  assert.ok(content.includes('border-radius: 50rpx'), '搜索按钮必须是大圆角胶囊')
  assert.ok(!content.includes('translateX(180rpx)'), '禁止向右平移导致文字被边缘截断')
  assert.ok(content.includes('.time-machine-bar'), '必须定义时光机横条')
  assert.ok(content.includes('color: var(--ui-primary, var(--color-primary, #384f8f))'), '时光机文案必须使用品牌主色变量，禁止白底白字')
  assert.ok(!content.includes('.time-machine-text {\n  font-size: 26rpx;\n  font-weight: 600;\n  color: var(--color-primary-text'), '时光机文案不得误用 --color-primary-text')
})

// 3. 逻辑链路测试：zuiretiezi.js 一站式数据加载、锚点滚动、悬浮胶囊动效及详情跳转
test('zuiretiezi.js 逻辑与交互行为全覆盖', async () => {
  const storage = {}
  let navigatedUrl = ''
  let pageScrollOpt = null

  global.wx = {
    cloud: {
      database: () => ({
        command: { in: arr => ({ $in: arr }), eq: val => ({ $eq: val }) },
        collection: () => ({ where: () => ({ limit: () => ({ get: () => Promise.resolve({ data: [] }) }) }) })
      })
    },
    getStorageSync(key) { return storage[key] },
    setStorageSync(key, val) { storage[key] = val },
    navigateTo({ url }) { navigatedUrl = url },
    switchTab({ url }) { navigatedUrl = url },
    pageScrollTo(opt) { pageScrollOpt = opt },
    stopPullDownRefresh() {},
    showToast() {}
  }

  global.getApp = () => ({
    getCurrentSchoolId: () => 'SCH_TEST',
    ensureCurrentUser: () => Promise.resolve({ userId: 'u1' })
  })

  let pageOptions = null
  global.Page = options => { pageOptions = options }

  delete require.cache[require.resolve('../miniprogram/pages/zuiretiezi/zuiretiezi.js')]
  require('../miniprogram/pages/zuiretiezi/zuiretiezi.js')

  const postListService = require('../miniprogram/services/content-list-service.js')
  const originalQueryPosts = postListService.queryPosts
  const originalGetHotBoards = postListService.getHotBoards

  postListService.queryPosts = opt => {
    if (opt.scope === 'hot') {
      return Promise.resolve({
        data: [
          {
            _id: 'post_1',
            time: Date.now() - 3600000,
            schoolId: 'SCH_TEST',
            ss_xx: { nr: '有簧外山庄，之江诚品整租两室吗？', tp: ['cloud://img.jpg'], look: 483, dianzannb: 0, huifunb: 1, choosetitle: '日常生活' }
          }
        ]
      })
    }
    return Promise.resolve({ data: [] })
  }

  postListService.getHotBoards = opt => {
    return Promise.resolve([
      {
        name: '身边趣事',
        hotScore: 998,
        lastContent: '西区草坪偶遇一只超级不怕人的大橘猫，太可爱了！',
        postCount: 12
      },
      {
        name: '吐槽爆料',
        hotScore: 820,
        lastContent: '今天一食堂的阿姨手抖绝技又升级了…',
        postCount: 8
      }
    ])
  }

  const page = {
    data: { ...pageOptions.data },
    setData(patch, cb) {
      for (const [key, val] of Object.entries(patch)) {
        if (key.includes('.') || key.includes('[')) {
          const parts = key.replace(/\]/g, '').split(/[\.\[]/)
          let curr = this.data
          for (let i = 0; i < parts.length - 1; i++) curr = curr[parts[i]]
          curr[parts[parts.length - 1]] = val
        } else {
          this.data[key] = val
        }
      }
      if (typeof cb === 'function') cb()
    }
  }
  for (const [k, v] of Object.entries(pageOptions)) {
    if (typeof v === 'function') page[k] = v.bind(page)
  }

  // 场景 1：onLoad 并行拉取三大板块数据（含真实热门板块及自动补齐）
  page.onLoad()
  await new Promise(resolve => setTimeout(resolve, 80))

  assert.strictEqual(page.data.topTenList.length, 1, '校内十大必须成功加载')
  assert.strictEqual(page.data.topTenList[0]._id, 'post_1')
  assert.strictEqual(page.data.hotTopicList.length, 5, '热门版块必须自动补齐至 5 个')
  assert.strictEqual(page.data.hotTopicList[0].name, '身边趣事', '第一名必须为真实动态板块')
  assert.strictEqual(page.data.hotTopicList[0].emoji, '🐱', '必须匹配专属 Emoji')
  assert.strictEqual(page.data.hotTopicList[1].name, '吐槽爆料', '第二名必须为真实动态板块')
  assert.strictEqual(page.data.hotTopicList[1].emoji, '📢', '必须匹配吐槽爆料 Emoji')
  assert.strictEqual(page.data.hotTopicList[2].name, '日常生活', '后续板块必须由官方预设平滑补齐')

  // 场景 2：点击吸顶 TabBar 进行平滑锚点定位
  page.onTapAreaItem({ currentTarget: { dataset: { id: 'hotTopic' } } })
  assert.strictEqual(page.data.activeAreaId, 'hotTopic', '激活 Tab 必须更新为 hotTopic')
  assert.strictEqual(pageScrollOpt.selector, '#hotTopic', 'pageScrollTo 必须定位到 #hotTopic')

  // 场景 3：点击帖子跳转详情，并标记已读置灰
  page.toPostDetail({
    currentTarget: {
      dataset: { item: page.data.topTenList[0], index: 0 }
    }
  })
  assert.strictEqual(page.data.topTenList[0].hasRead, true, '帖子点击后必须标为已读')
  assert.ok(storage['hot_read_ids'].includes('post_1'), '已读 ID 必须存入 storage')
  assert.ok(navigatedUrl.includes('id=post_1'), '必须跳转到详情页')

  // 场景 4：点击版块卡片跳转对应版块
  page.toTopicPage({ currentTarget: { dataset: { name: '学业疑难' } } })
  assert.ok(navigatedUrl.includes('choosetitle=%E5%AD%A6%E4%B8%9A%E7%96%91%E9%9A%BE'), '必须跳转至学业疑难版块')

  // 场景 5：页面下滑收起为单按钮，上滑展开为双按钮
  page.onPageScroll({ scrollTop: 100 })
  assert.strictEqual(page.data.showSearchFab, false, '向下滚动时 showSearchFab 必须为 false (收缩态)')
  page.onPageScroll({ scrollTop: 50 })
  assert.strictEqual(page.data.showSearchFab, true, '向上滚动时 showSearchFab 必须为 true (展开态)')

  // 场景 6：点击悬浮胶囊中的放大镜跳转搜索页
  page.toSearchAndTopic()
  assert.strictEqual(navigatedUrl, '/pages/plate4/plate4', '必须跳转至统一搜索页')

  // 场景 7：点击回到首页图标跳转首页
  page.goHome()
  assert.strictEqual(navigatedUrl, '/pages/index/index', '必须通过 switchTab 跳转至首页')

  // 还原 mock
  postListService.queryPosts = originalQueryPosts
  postListService.getHotBoards = originalGetHotBoards
})

// 4. 云函数 getPublicContent 的 hotBoards 计算逻辑单元测试
test('cloudfunction getPublicContent hotBoards 真实聚合与热度加权计算验证', async () => {
  const Module = require('module')
  const originalLoad = Module._load

  const mockDb = {
    command: {
      nin: () => ({}),
      lte: () => ({}),
      eq: () => ({}),
      and: () => ({}),
      aggregate: {
        sum: field => ({ $sum: field }),
        first: field => ({ $first: field }),
        ifNull: args => ({ $ifNull: args }),
        add: args => ({ $add: args }),
        multiply: args => ({ $multiply: args }),
        floor: arg => ({ $floor: arg })
      }
    },
    collection(name) {
      if (name === 'schools') {
        return {
          doc: () => ({ get: () => Promise.resolve({ data: { schoolId: 'SCH_TEST', status: 'active' } }) }),
          where: () => ({ limit: () => ({ get: () => Promise.resolve({ data: [{ schoolId: 'SCH_TEST', status: 'active' }] }) }) })
        }
      }
      if (name === 'ss') {
        return {
          aggregate() {
            return {
              match() { return this },
              sort() { return this },
              group() { return this },
              project() { return this },
              limit() { return this },
              end() {
                return Promise.resolve({
                  list: [
                    {
                      _id: '身边趣事',
                      name: '身边趣事',
                      postCount: 10,
                      totalLikes: 20,
                      totalComments: 30,
                      totalLook: 500,
                      lastContent: '大橘猫真可爱',
                      lastTime: 1700000000000,
                      hotScore: (10 * 20) + (30 * 5) + (20 * 2) + Math.floor(500 * 0.1) // 200 + 150 + 40 + 50 = 440
                    }
                  ]
                })
              }
            }
          },
          where() {
            return {
              orderBy() {
                return {
                  limit() {
                    return {
                      get() {
                        return Promise.resolve({ data: [] })
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
      return {}
    }
  }

  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init() {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => mockDb,
        getWXContext: () => ({ OPENID: 'user_test' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const cloudFile = require.resolve('../cloudfunctions/getPublicContent/index.js')
  delete require.cache[cloudFile]
  let result
  try {
    const getPublicContent = require(cloudFile)
    result = await getPublicContent.main({
      action: 'hotBoards',
      schoolId: 'SCH_TEST',
      limit: 5
    })
  } finally {
    Module._load = originalLoad
    delete require.cache[cloudFile]
  }

  assert.strictEqual(result.success, true, 'hotBoards 必须执行成功')
  assert.strictEqual(result.list.length, 1, '必须返回 1 个聚合板块')
  assert.strictEqual(result.list[0].name, '身边趣事')
  assert.strictEqual(result.list[0].hotScore, 440, '热度公式必须精确匹配: 10*20 + 30*5 + 20*2 + 500*0.1 = 440')
  assert.strictEqual(result.list[0].lastContent, '大橘猫真可爱')
})

