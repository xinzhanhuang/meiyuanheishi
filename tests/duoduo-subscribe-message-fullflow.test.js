const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8')
}

test('维度 1：subscribe-back 组件结构、文案与样式 1:1 对标朵朵原版', async (t) => {
  const wxml = readText('miniprogram/components/subscribe-back/subscribe-back.wxml')
  const wxss = readText('miniprogram/components/subscribe-back/subscribe-back.wxss')
  const json = JSON.parse(readText('miniprogram/components/subscribe-back/subscribe-back.json'))

  await t.test('1.1 WXML 节点类名、文案与引导动图 1:1 匹配朵朵 subscribeBack', () => {
    assert.equal(json.component, true)
    assert.ok(wxml.includes('wx:if="{{showBack}}"'), '必须受 showBack 控制显隐')
    assert.ok(wxml.includes('class="back-transparent"'), '外层遮罩类名必须为 back-transparent')
    assert.ok(wxml.includes('catchtouchmove="hide"'), '必须绑定 catchtouchmove="hide" 阻止穿透并提供手势关闭')
    assert.ok(wxml.includes('class="back-wrapper"'), '内层容器类名必须为 back-wrapper')
    assert.ok(wxml.includes('padding-top:{{topHeight - 10}}px'), '顶部留白计算必须为 topHeight - 10 px')
    assert.ok(wxml.includes('打开通知才可以即时获取回复'), '主提示文案必须与朵朵原版一致')
    assert.ok(wxml.includes('除他人评论与私聊回复外，没有任何推送打扰'), '副提示文案必须与朵朵原版一致')
    assert.ok(wxml.includes('https://img.uboxs.net/b1f6834610f940f38e36eb670641c1db.gif'), '引导手势动图地址必须对齐朵朵')
  })

  await t.test('1.2 WXSS 遮罩透明度、层级与尺寸 1:1 匹配朵朵 subscribeBack', () => {
    assert.match(wxss, /\.back-transparent\s*\{[\s\S]*?background-color:\s*rgba\(0,\s*0,\s*0,\s*\.8\)/)
    assert.match(wxss, /\.back-transparent\s*\{[\s\S]*?z-index:\s*999999/)
    assert.match(wxss, /\.back-wrapper\s*\{[\s\S]*?padding:\s*0\s+30rpx/)
    assert.match(wxss, /\.tip-1\s*\{[\s\S]*?font-size:\s*34rpx[\s\S]*?font-weight:\s*700/)
    assert.match(wxss, /\.back-image\s*\{[\s\S]*?height:\s*633rpx[\s\S]*?width:\s*690rpx/)
  })

  await t.test('1.3 subscribe-back 组件生命周期与 show/hide 方法行为验证', () => {
    let compDef = null
    const prevComponent = global.Component
    const prevWx = global.wx
    global.Component = (def) => { compDef = def }
    global.wx = {
      getStorageSync: (key) => (key === 'sysInfo' ? { topHeight: 88 } : null)
    }

    try {
      delete require.cache[require.resolve('../miniprogram/components/subscribe-back/subscribe-back.js')]
      require('../miniprogram/components/subscribe-back/subscribe-back.js')
      assert.ok(compDef, 'Component 应成功注册')

      const inst = {
        data: Object.assign({}, compDef.data, { showBack: false }),
        setData(patch) { Object.assign(this.data, patch) }
      }
      compDef.lifetimes.attached.call(inst)
      assert.equal(inst.data.topHeight, 88, '应优先从 sysInfo 读取 topHeight')

      compDef.methods.show.call(inst)
      assert.equal(inst.data.showBack, true, 'show() 应将 showBack 设为 true')

      compDef.methods.hide.call(inst)
      assert.equal(inst.data.showBack, false, 'hide() 应将 showBack 设为 false')
    } finally {
      global.Component = prevComponent
      global.wx = prevWx
    }
  })

  await t.test('1.4 核心页面（发帖页、帖子详情页、首页）均已挂载 #subscribe_back 组件', () => {
    for (const rel of [
      'miniprogram/package-post/pages/post/post',
      'miniprogram/pages/plate2/plate2',
      'miniprogram/pages/index/index'
    ]) {
      const pageJson = JSON.parse(readText(`${rel}.json`))
      const pageWxml = readText(`${rel}.wxml`)
      assert.equal(
        pageJson.usingComponents['subscribe-back'],
        '/components/subscribe-back/subscribe-back',
        `${rel}.json 必须注册 subscribe-back 组件`
      )
      assert.ok(
        pageWxml.includes('<subscribe-back id="subscribe_back"'),
        `${rel}.wxml 必须挂载 id="subscribe_back"`
      )
    }
  })
})

test('维度 2：微信官方授权 4 大状态机全场景模拟测试（对标朵朵 promiseRequestSubscribe）', async (t) => {
  const subscribeService = require('../miniprogram/services/subscribe-service')

  await t.test('2.1 场景 A（首次使用，无缓存）：500ms 后浮现 subscribeBack，用户允许后隐藏并同步 msgnb 配额与缓存', async () => {
    const storage = {}
    let settingCalls = 0
    const prevWx = global.wx
    const prevGetApp = global.getApp

    const appObj = { userInfo: { msgnb: [1, 2] } }
    global.getApp = () => appObj
    global.wx = {
      getStorageSync: (k) => storage[k],
      setStorageSync: (k, v) => { storage[k] = v },
      getSetting: ({ success }) => {
        settingCalls++
        success({
          subscriptionsSetting: {
            mainSwitch: true,
            itemSettings: {}
          }
        })
      },
      requestSubscribeMessage: ({ tmplIds, success }) => {
        // 模拟微信弹窗停留 550ms 后用户点击“允许”
        setTimeout(() => {
          const res = {}
          tmplIds.forEach(id => { res[id] = 'accept' })
          success(res)
        }, 550)
      }
    }

    let backShown = false
    let backHiddenAfter = false
    const mockSubscribeBack = {
      show() { backShown = true },
      hide() { if (backShown) backHiddenAfter = true }
    }

    try {
      const res = await subscribeService.promiseRequestSubscribe(
        [subscribeService.SUBSCRIBE_MESSAGE],
        mockSubscribeBack
      )
      assert.equal(res[subscribeService.SUBSCRIBE_MESSAGE], 'accept')
      assert.equal(backShown, true, '首次未勾选“总是保持”时，超过 500ms 必须浮现 subscribeBack 引导遮罩')
      assert.equal(backHiddenAfter, true, '授权完成后必须隐藏 subscribeBack 遮罩')
      assert.deepEqual(appObj.userInfo.msgnb, [1, 3], '评论订阅配额 msgnb[1] 应自增 1')
      assert.ok(storage.subscriptionsSetting, '应写入本地 subscriptionsSetting 缓存')
      assert.ok(settingCalls >= 2, '初始读取 + 完成后 refreshSubscriptionsSetting 后台刷新')
    } finally {
      global.wx = prevWx
      global.getApp = prevGetApp
    }
  })

  await t.test('2.2 场景 B（用户关闭了微信订阅总开关 mainSwitch: false）：拦截并弹出朵朵同款强引导 Modal，点击确认打开 openSetting', async () => {
    let modalArgs = null
    let openSettingCalled = false
    let requestSubCalled = false
    const prevWx = global.wx

    global.wx = {
      getStorageSync: () => ({ mainSwitch: false, itemSettings: {} }),
      setStorageSync: () => {},
      getSetting: ({ success }) => success && success({ subscriptionsSetting: { mainSwitch: false, itemSettings: {} } }),
      showModal: (opts) => {
        modalArgs = opts
        if (opts.success) opts.success({ confirm: true })
      },
      openSetting: (opts) => {
        if (opts && opts.withSubscriptions) openSettingCalled = true
      },
      requestSubscribeMessage: () => {
        requestSubCalled = true
      }
    }

    try {
      const res = await subscribeService.promiseRequestSubscribe([subscribeService.SUBSCRIBE_MESSAGE])
      assert.equal(requestSubCalled, false, '总开关关闭时不得调用 requestSubscribeMessage')
      assert.ok(modalArgs, '必须弹出强引导 Modal')
      assert.equal(modalArgs.title, '内容发布中')
      assert.equal(modalArgs.content, '检测到你未开启消息订阅，导致消息回复无法及时获取，可能错过相关信息，请前往“订阅消息”允许所有模板接受')
      assert.equal(modalArgs.cancelText, '放弃提醒')
      assert.equal(modalArgs.confirmText, '开启通知')
      assert.equal(openSettingCalled, true, '点击开启通知后必须调用 wx.openSetting({ withSubscriptions: true })')
      assert.deepEqual(res, { stop: true, error: 'mainSwitch is off' })
    } finally {
      global.wx = prevWx
    }
  })

  await t.test('2.3 场景 C（用户拒绝了模板 reject）：弹出强引导 Modal 引导解开限制，且完成后正常 resolve', async () => {
    let modalShown = false
    let openSettingCalled = false
    const prevWx = global.wx

    global.wx = {
      getStorageSync: () => ({ mainSwitch: true, itemSettings: {} }),
      setStorageSync: () => {},
      getSetting: ({ success }) => success && success({ subscriptionsSetting: { mainSwitch: true, itemSettings: {} } }),
      requestSubscribeMessage: ({ tmplIds, success }) => {
        const res = {}
        tmplIds.forEach(id => { res[id] = 'reject' })
        success(res)
      },
      showModal: (opts) => {
        modalShown = true
        if (opts.success) opts.success({ confirm: true })
      },
      openSetting: (opts) => {
        if (opts && opts.withSubscriptions) openSettingCalled = true
      }
    }

    try {
      const res = await subscribeService.promiseRequestSubscribe([subscribeService.SUBSCRIBE_MESSAGE])
      assert.equal(modalShown, true, '任一模板返回 reject 时必须弹出强引导 Modal')
      assert.equal(openSettingCalled, true, '用户确认时应打开订阅设置页')
      assert.equal(res[subscribeService.SUBSCRIBE_MESSAGE], 'reject')
    } finally {
      global.wx = prevWx
    }
  })

  await t.test('2.4 场景 D（用户已勾选“总是保持以上选择”且允许）：秒过不闪现 subscribeBack 遮罩', async () => {
    let backShown = false
    const prevWx = global.wx
    const tmplId = subscribeService.SUBSCRIBE_MESSAGE

    global.wx = {
      getStorageSync: () => ({
        mainSwitch: true,
        itemSettings: { [tmplId]: 'accept' }
      }),
      setStorageSync: () => {},
      getSetting: ({ success }) => success && success({
        subscriptionsSetting: { mainSwitch: true, itemSettings: { [tmplId]: 'accept' } }
      }),
      requestSubscribeMessage: ({ success }) => {
        setTimeout(() => {
          success({ [tmplId]: 'accept' })
        }, 550)
      }
    }

    try {
      const res = await subscribeService.promiseRequestSubscribe(
        [tmplId],
        { show() { backShown = true }, hide() {} }
      )
      assert.equal(res[tmplId], 'accept')
      assert.equal(backShown, false, '当模板已在 itemSettings 中时，即使耗时超过 500ms 也不得弹出 subscribeBack 遮罩')
    } finally {
      global.wx = prevWx
    }
  })
})

test('维度 3：4 大核心业务触发节点调用契约验证', async (t) => {
  await t.test('3.1 节点 1（发帖与发派单）：post-submit-flow 接入 subscribeService.promiseRequestSubscribe', () => {
    const source = readText('miniprogram/package-post/utils/post-submit-flow.js')
    assert.ok(source.includes("require('../../services/subscribe-service')"), '必须引入 subscribe-service')
    assert.ok(source.includes('subscribeService.promiseRequestSubscribe'), 'allowup 与发布确认必须调用 promiseRequestSubscribe')
    assert.ok(source.includes("selectComponent('#subscribe_back')"), '必须关联 #subscribe_back 组件实例')
  })

  await t.test('3.2 节点 2（发表评论与二级回复）：plate2.js 与 plate2-comment-send.js 接入 promiseRequestSubscribe', () => {
    const plate2Source = readText('miniprogram/pages/plate2/plate2.js')
    const commentSendSource = readText('miniprogram/utils/plate2-comment-send.js')
    assert.ok(plate2Source.includes("require('../../services/subscribe-service')"))
    assert.ok(plate2Source.includes('subscribeService.promiseRequestSubscribe'))
    assert.ok(commentSendSource.includes("require('../services/subscribe-service')"))
    assert.ok(commentSendSource.includes('await subscribeService.promiseRequestSubscribe([subscribeService.SUBSCRIBE_MESSAGE]'))
  })

  await t.test('3.3 节点 3（点击马住/追踪）：详情页与列表页仅在切换为追踪（true）时唤起订阅，取消追踪（false）时不打扰', () => {
    const plate2Interactions = readText('miniprogram/utils/plate2-interactions.js')
    const feedInteractions = readText('miniprogram/utils/post-feed-interaction.js')
    assert.match(plate2Interactions, /if\s*\(nextMazhu\)\s*\{[\s\S]*?subscribeService\.promiseRequestSubscribe\(\[subscribeService\.SUBSCRIBE_MESSAGE\]/)
    assert.match(feedInteractions, /if\s*\(next\)\s*\{[\s\S]*?subscribeService\.promiseRequestSubscribe\(\[subscribeService\.SUBSCRIBE_MESSAGE\]/)
  })

  await t.test('3.4 节点 4（派单接单）：plate2-comment-manage.js 确认接单时触发 SUBSCRIBE_ORDER 订阅', () => {
    const commentManage = readText('miniprogram/utils/plate2-comment-manage.js')
    assert.ok(commentManage.includes("require('../services/subscribe-service')"))
    assert.ok(commentManage.includes('subscribeService.promiseRequestSubscribe([subscribeService.SUBSCRIBE_ORDER]'))
  })
})

test('维度 4：极端异常与未开通微信模板时的“业务零卡阻”降级验证', async (t) => {
  const subscribeService = require('../miniprogram/services/subscribe-service')

  await t.test('4.1 当微信未配置模板或返回 20001/网络异常时，promiseRequestSubscribe 平滑 resolve 且收起遮罩，绝不抛错卡死主业务', async () => {
    const prevWx = global.wx
    let backHidden = false

    global.wx = {
      getStorageSync: () => null,
      setStorageSync: () => {},
      getSetting: ({ fail }) => fail && fail(new Error('getSetting failed')),
      requestSubscribeMessage: ({ fail }) => {
        fail({ errCode: 20001, errMsg: 'requestSubscribeMessage:fail template id not exist' })
      }
    }

    try {
      const result = await subscribeService.promiseRequestSubscribe(
        ['INVALID_TEMPLATE_ID'],
        { show() {}, hide() { backHidden = true } }
      )
      assert.equal(result.stop, true, '失败时应返回 stop: true 标识')
      assert.equal(backHidden, true, '失败时必须确保隐藏 subscribeBack 遮罩')
    } finally {
      global.wx = prevWx
    }
  })
})
