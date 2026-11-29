const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('跨设备键盘兼容: Android 软键盘同层内嵌与光标间距规范化校验', async (t) => {
  const root = path.resolve(__dirname, '..')
  const postWxml = fs.readFileSync(path.join(root, 'miniprogram/package-post/pages/post/post.wxml'), 'utf8')
  const postWxss = fs.readFileSync(path.join(root, 'miniprogram/package-post/pages/post/post.wxss'), 'utf8')
  const plate2Wxml = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  const userHomeWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  const auditDetailWxml = fs.readFileSync(path.join(root, 'miniprogram/package-post/pages/post/audit-detail/audit-detail.wxml'), 'utf8')

  await t.test('1. 派单模式赏金输入框与需求描述文本域必须包含 always-embed 与 cursor-spacing', () => {
    // 赏金输入框
    assert.match(postWxml, /class="price-input"[^>]*always-embed="\{\{true\}\}"/, '赏金输入框必须开启 always-embed 防错位穿透')
    assert.match(postWxml, /class="price-input"[^>]*cursor-spacing="30"/, '赏金输入框必须配置 cursor-spacing 安全间距')

    // 描述需求文本域
    assert.match(postWxml, /name="wbnr"[^>]*class="textarea-full"[^>]*always-embed="\{\{true\}\}"/, '派单需求描述必须开启 always-embed')
    assert.match(postWxml, /name="wbnr"[^>]*class="textarea-full"[^>]*cursor-spacing="30"/, '派单需求描述必须配置 cursor-spacing')
  })

  await t.test('2. 普通发帖正文文本域、投票项与抽奖输入框必须包含同层内嵌与光标间距', () => {
    // 发帖正文
    assert.match(postWxml, /class="duo-post-textarea post-textarea-full"[^>]*always-embed="\{\{true\}\}"/, '发帖正文 textarea 必须开启 always-embed')
    assert.match(postWxml, /class="duo-post-textarea post-textarea-full"[^>]*cursor-spacing="30"/, '发帖正文 textarea 必须配置 cursor-spacing')

    // 投票选项与投票天数
    assert.match(postWxml, /class="duo-option-input[^"]*"[^>]*always-embed="\{\{true\}\}"/, '投票选项 input 必须开启 always-embed')
    assert.match(postWxml, /class="duo-vote-time-input"[^>]*always-embed="\{\{true\}\}"/, '投票天数 input 必须开启 always-embed')

    // 抽奖奖品
    assert.match(postWxml, /class="duo-lottery-input"[^>]*always-embed="\{\{true\}\}"/, '抽奖奖品 input 必须开启 always-embed')
  })

  await t.test('3. 帖子审核与详情页弹窗多行输入必须包含 always-embed 与间距缓冲', () => {
    assert.match(auditDetailWxml, /class="appeal-textarea"[^>]*always-embed="\{\{true\}\}"/, '审核修改文本域必须开启 always-embed')
    assert.match(plate2Wxml, /class="weui-textarea"[^>]*always-embed="\{\{true\}\}"/, '详情修改正文弹窗必须开启 always-embed')
  })

  await t.test('4. 马甲创建弹窗昵称输入框必须具备 always-embed 与间距保护', () => {
    assert.match(postWxml, /class="create-mask-input"[^>]*always-embed="\{\{true\}\}"/, 'post.wxml 马甲输入框必须配置 always-embed')
    assert.match(plate2Wxml, /class="create-mask-input"[^>]*always-embed="\{\{true\}\}"/, 'plate2.wxml 马甲输入框必须配置 always-embed')
    assert.match(userHomeWxml, /class="create-mask-input"[^>]*always-embed="\{\{true\}\}"/, 'user-home.wxml 马甲输入框必须配置 always-embed')
  })

  await t.test('5. post.wxss 滚动容器必须满足 flex: 1 弹性撑满与平滑触摸滚动', () => {
    assert.ok(postWxss.includes('.post-scroll-view'), '必须包含 .post-scroll-view 样式定义')
    assert.ok(postWxss.includes('flex: 1;'), '必须包含 flex: 1 适配键盘高度缩水')
    assert.ok(postWxss.includes('-webkit-overflow-scrolling: touch;'), '必须包含 iOS 平滑滚动阻尼')
  })

  await t.test('6. 底部投票有效期行必须具备键盘动态滚动垫片、scroll-into-view 定位与防高频覆写光标保护', () => {
    const postJs = fs.readFileSync(path.join(root, 'miniprogram/package-post/pages/post/post.js'), 'utf8')
    assert.match(postWxml, /scroll-into-view="\{\{scrollIntoViewId\}\}"/, 'post-scroll-view 必须绑定 scroll-into-view')
    assert.match(postWxml, /id="vote-duration-row"/, '投票有效期行必须具备 id="vote-duration-row"')
    assert.match(postWxml, /class="duo-post-bottom-placeholder"[^>]*keyboardHeight/, '底部占位块必须随 keyboardHeight 动态撑高以提供滚动余量')
    assert.ok(postJs.includes('onVoteDurationFocus') && postJs.includes('onVoteDurationBlur'), 'post.js 必须包含投票有效期聚焦与失焦滚动保护')
    assert.ok(postJs.includes('nextVal !== raw'), 'bindVoteDuration 仅在数值越界截断时才立刻 setData 回写 value，防止正常输入打断原生光标')
  })
})
