const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('黑市 2.0｜详情页与主页点赞升级为朵朵同款爱心图标、粉红样式与Q弹动画验证', async (t) => {
  const root = path.resolve(__dirname, '..')

  await t.test('1. 朵朵同款爱心图标资源已正确放入 miniprogram/images/icon 目录', () => {
    const noPath = path.join(root, 'miniprogram/images/icon/icon_like_no.png')
    const onPath = path.join(root, 'miniprogram/images/icon/icon_like_on.png')
    assert.ok(fs.existsSync(noPath), '未点赞图标 icon_like_no.png 应存在')
    assert.ok(fs.existsSync(onPath), '已点赞图标 icon_like_on.png 应存在')
    assert.ok(fs.statSync(noPath).size > 0, '未点赞图标大小应大于 0')
    assert.ok(fs.statSync(onPath).size > 0, '已点赞图标大小应大于 0')
  })

  await t.test('2. 详情页 plate2.wxml 使用爱心图标并绑定 Q 弹动画', () => {
    const plate2Wxml = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8')
    assert.ok(plate2Wxml.includes('/images/icon/icon_like_on.png'), 'plate2 应使用 icon_like_on.png')
    assert.ok(plate2Wxml.includes('/images/icon/icon_like_no.png'), 'plate2 应使用 icon_like_no.png')
    assert.ok(plate2Wxml.includes('like-bounce-anim'), 'plate2 点赞图标应绑定 like-bounce-anim 动画类')
  })

  await t.test('3. 主页卡片 post-item.wxml 使用爱心图标并绑定 Q 弹动画', () => {
    const postItemWxml = fs.readFileSync(path.join(root, 'miniprogram/components/post-item/post-item.wxml'), 'utf8')
    assert.ok(postItemWxml.includes('/images/icon/icon_like_on.png'), 'post-item 应使用 icon_like_on.png')
    assert.ok(postItemWxml.includes('/images/icon/icon_like_no.png'), 'post-item 应使用 icon_like_no.png')
    assert.ok(postItemWxml.includes('like-bounce-anim'), 'post-item 点赞图标应绑定 like-bounce-anim 动画类')
    assert.ok(postItemWxml.includes('action-count-liked'), 'post-item 点赞计数应绑定 action-count-liked 高亮类')
  })

  await t.test('4. plate2.wxss 与 posts.wxss 包含弹性关键帧动画与朵朵粉红高亮色', () => {
    const plate2Wxss = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.wxss'), 'utf8')
    const postsWxss = fs.readFileSync(path.join(root, 'miniprogram/styles/posts.wxss'), 'utf8')

    // 弹性关键帧
    assert.ok(plate2Wxss.includes('@keyframes like-bounce'), 'plate2.wxss 应包含 @keyframes like-bounce')
    assert.ok(postsWxss.includes('@keyframes like-bounce'), 'posts.wxss 应包含 @keyframes like-bounce')
    assert.ok(plate2Wxss.includes('.like-bounce-anim'), 'plate2.wxss 应包含 .like-bounce-anim 类')
    assert.ok(postsWxss.includes('.like-bounce-anim'), 'posts.wxss 应包含 .like-bounce-anim 类')

    // 朵朵粉红高亮色 #fd4f37
    assert.ok(plate2Wxss.includes('#fd4f37'), 'plate2.wxss 应使用朵朵同款粉红高亮色 #fd4f37')
    assert.ok(postsWxss.includes('#fd4f37'), 'posts.wxss 应使用朵朵同款粉红高亮色 #fd4f37')
  })

  await t.test('5. post-item 组件 onLikeTap 触发时正确激活 likeAnim 动画状态', () => {
    // 模拟 Component 环境
    let componentOptions = null
    const originalComponent = global.Component
    global.Component = (opts) => { componentOptions = opts }

    const postItemModulePath = path.resolve(root, 'miniprogram/components/post-item/post-item.js')
    delete require.cache[require.resolve(postItemModulePath)]
    require(postItemModulePath)

    assert.ok(componentOptions, '应捕获到 Component 定义')
    assert.equal(componentOptions.data.likeAnim, false, 'likeAnim 默认初始值应为 false')

    const mockInstance = {
      data: {
        item: { love: false, ss_xx: { dianzannb: 10 } },
        index: 0,
        likeAnim: false
      },
      eventsTriggered: [],
      setData(upd) {
        Object.assign(this.data, upd)
      },
      triggerEvent(name, detail) {
        this.eventsTriggered.push({ name, detail })
      }
    }

    // 模拟点赞点击
    componentOptions.methods.onLikeTap.call(mockInstance)
    assert.equal(mockInstance.data.likeAnim, true, '从未点赞变为点赞时，应激活 likeAnim 为 true')
    assert.equal(mockInstance.eventsTriggered.length, 1, '应派发 like 事件')

    // 恢复全局环境
    global.Component = originalComponent
  })
})
