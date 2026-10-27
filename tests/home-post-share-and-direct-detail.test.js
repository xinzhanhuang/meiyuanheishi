const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')

test('首页帖子卡片「收藏改转发」与详情页直达专项测试', async (t) => {
  // 1. 测试 post-item.wxml 和 post-item.wxss 声明
  await t.test('1. post-item 组件支持 leftAction 区分转发与收藏', () => {
    const itemWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxml'), 'utf8')
    const itemWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxss'), 'utf8')
    const itemJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.js'), 'utf8')

    // 属性默认值保持 favorite
    assert.match(itemJs, /leftAction:\s*\{\s*type:\s*String,\s*value:\s*['"]favorite['"]/, 'post-item 必须默认 leftAction="favorite"')
    assert.match(itemJs, /onShareTap:/, 'post-item 必须实现 onShareTap')

    // WXML 条件渲染
    assert.match(itemWxml, /wx:(el)?if=['"]\{\{leftAction === 'share'\}\}['"]/, 'post-item 必须包含 leftAction === "share" 判断')
    assert.match(itemWxml, /open-type=['"]share['"]/, '转发按钮必须使用微信小程序原生 open-type="share"')
    assert.match(itemWxml, /icon_share\.png/, '转发图标必须使用统一的 icon_share.png')
    assert.match(itemWxml, /<view class=['"]action-count['"]>转发<\/view>/, '转发按钮必须展示“转发”文字')

    // 原生收藏按钮保留在 else 分支
    assert.match(itemWxml, /icon_collect_no\.png/, '原有收藏未收藏图标必须保留')
    assert.match(itemWxml, /icon_collect_on\.png/, '原有收藏已收藏图标必须保留')

    // WXSS 原生 button reset 样式
    assert.match(itemWxss, /button\.share-action-btn/, '必须包含 button.share-action-btn 样式重置')
    assert.match(itemWxss, /border:\s*none\s*!important/, '转发按钮边框必须重置为 none')
  })

  // 2. 测试首页 index.wxml 传递参数（左下角已由「转发」改为「马住」，分享仍走右上角菜单与 onShareAppMessage）
  await t.test('2. 首页 index.wxml 左下角配置 leftAction="mazhu"', () => {
    const indexWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/index/index.wxml'), 'utf8')
    assert.match(indexWxml, /leftAction=['"]mazhu['"]/, '首页 post-item 必须显式传入 leftAction="mazhu"')
    assert.match(indexWxml, /bind:mazhu=['"]onPostMazhu['"]/, '首页 post-item 必须绑定 bind:mazhu="onPostMazhu"')
  })

  // 3. 测试首页 index.js onShareAppMessage 逻辑
  await t.test('3. 首页 onShareAppMessage 区分按钮转发与菜单分享，精准直达目标帖子', () => {
    // 模拟全局环境与 index.js Page 定义
    let indexPageDef = null
    const originalPage = global.Page
    const originalGetApp = global.getApp
    const originalWx = global.wx

    global.getApp = () => ({
      globalData: {},
      getCurrentSchoolId: () => 'tjarts'
    })
    global.wx = {
      showToast: () => {},
      cloud: {
        database: () => ({
          command: {},
          collection: () => ({})
        })
      }
    }
    global.Page = (cfg) => { indexPageDef = cfg }

    try {
      delete require.cache[require.resolve('../miniprogram/pages/index/index.js')]
      require('../miniprogram/pages/index/index.js')
    } finally {
      global.Page = originalPage
      global.getApp = originalGetApp
      global.wx = originalWx
    }

    assert.ok(indexPageDef && typeof indexPageDef.onShareAppMessage === 'function', 'index.js 必须定义 onShareAppMessage')

    const pageInstance = Object.assign({}, indexPageDef, {
      data: { schoolId: 'tjarts' },
      getCurrentSchoolId: () => 'tjarts'
    })

    const postA = {
      _id: 'post_1001',
      schoolId: 'tjarts',
      ss_xx: {
        nr: '天津美院美术馆当代艺术展写生交流，欢迎大家来交流探讨！',
        tp: ['https://cdn.example.com/art1.jpg', 'https://cdn.example.com/art2.jpg']
      }
    }

    const postB = {
      _id: 'post_2002',
      schoolId: 'tjarts',
      ss_xx: {
        nr: '纯文字分享，没有配图的日常心情说说',
        tp: []
      }
    }

    const postOrder = {
      _id: 'post_3003',
      schoolId: 'tjarts',
      ss_xx: {
        nr: '帮从西门取个快递到一号宿舍楼',
        orderdetail: {
          ordertitle: '西门取大件快递',
          jg: '10'
        }
      }
    }

    // 场景 A：点击帖子 A 的转发按钮
    const shareResA = pageInstance.onShareAppMessage({
      from: 'button',
      target: {
        dataset: {
          id: postA._id,
          post: postA
        }
      }
    })

    assert.ok(shareResA.path.includes('postId=post_1001') || shareResA.path.includes('id=post_1001'), '分享路径必须携带帖子 A 的 ID')
    assert.ok(shareResA.path.includes('/pages/plate2/plate2'), '分享路径必须指向帖子详情页 /pages/plate2/plate2')
    assert.ok(shareResA.path.includes('fenxiang=true'), '分享路径必须携带 fenxiang 标识')
    assert.ok(shareResA.path.includes('schoolId=tjarts'), '分享路径必须携带 schoolId')
    assert.equal(shareResA.imageUrl, 'https://cdn.example.com/art1.jpg', '带图帖子必须取首张图作为封面')
    assert.ok(shareResA.title.includes('天津美院美术馆'), '标题提取正文摘要')

    // 场景 B：点击帖子 B 的转发按钮（无图）
    const shareResB = pageInstance.onShareAppMessage({
      from: 'button',
      target: {
        dataset: {
          id: postB._id,
          post: postB
        }
      }
    })

    assert.ok(!shareResB.path.includes('post_1001'), '分享帖子 B 绝不能带帖子 A 的 ID')
    assert.ok(shareResB.path.includes('post_2002'), '分享帖子 B 必须包含帖子 B 的 ID')
    assert.equal(shareResB.imageUrl, '', '无图帖子 imageUrl 为空')
    assert.ok(shareResB.title.includes('纯文字分享'), '正文提取正确')

    // 场景 C：派单帖子转发
    const shareResOrder = pageInstance.onShareAppMessage({
      from: 'button',
      target: {
        dataset: {
          id: postOrder._id,
          post: postOrder
        }
      }
    })
    assert.ok(shareResOrder.title.includes('派单10元｜西门取大件快递'), '派单帖子标题正确包含赏金与派单标题')

    // 场景 D：由 onPostShare 事件兜底（微信旧基础库 dataset 丢失时）
    pageInstance.onPostShare({
      detail: {
        id: postA._id,
        item: postA
      }
    })
    const shareResFallback = pageInstance.onShareAppMessage({
      from: 'button',
      target: {} // 模拟 dataset 为空
    })
    assert.ok(shareResFallback.path.includes('post_1001'), '事件监听 _lastSharePost 能够提供稳健的兜底保障')

    // 场景 E：右上角胶囊菜单分享（from: 'menu'）
    const shareResMenu = pageInstance.onShareAppMessage({
      from: 'menu'
    })
    assert.equal(shareResMenu.path, '/pages/index/index', '右上角菜单触发时分享首页')
  })

  // 4. 测试详情页 plate2-lifecycle.js 路由参数解析与直达
  await t.test('4. 详情页 plate2 通过分享参数直接拉取服务端数据并支持冷启动直达', () => {
    const utils = require('../miniprogram/utils/util')

    // 生成的真实分享 query
    const shareQuery = {
      id: 'post_1001',
      postId: 'post_1001',
      postType: 'ss',
      source: 'share',
      schoolId: 'tjarts',
      fenxiang: 'true'
    }

    const target = utils.getPostTarget(shareQuery, 'ss')
    assert.equal(target.postId, 'post_1001', 'postId 正确解析')
    assert.equal(target.schoolId, 'tjarts', 'schoolId 正确解析')
    assert.equal(target.source, 'share', 'source 标识为 share')

    const targetUrl = utils.getPostTargetUrl(target)
    assert.ok(targetUrl.startsWith('/pages/plate2/plate2'), '目标页面为 plate2')
    assert.ok(targetUrl.includes('postId=post_1001'), '路径携带 postId')
    assert.ok(targetUrl.includes('schoolId=tjarts'), '路径携带 schoolId')
  })

  // 5. 校验其他页面未受影响（如 plate1.wxml 中不带 leftAction="share"）
  await t.test('5. 其他页面继续保持原有收藏行为不受影响', () => {
    const plate1Wxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate1/plate1.wxml'), 'utf8')
    assert.doesNotMatch(plate1Wxml, /leftAction=['"]share['"]/, 'plate1 页面不得使用 leftAction="share"')
  })
})
