const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('words-splash: 启动每日一词加载遮罩组件与词库完整性', async (t) => {
  const root = path.resolve(__dirname, '..')

  await t.test('1. 词库包含精选词汇且具备随机提取方法', () => {
    const dict = require('../miniprogram/utils/dict-words.js')
    assert.ok(Array.isArray(dict.DICT_WORDS), 'DICT_WORDS 必须为数组')
    assert.ok(dict.DICT_WORDS.length >= 30, '词库量应至少包含 30 个精选单词')
    const sample = dict.getRandomWord()
    assert.ok(sample.word, '单词对象必须包含 word 属性')
    assert.ok(sample.phonetic, '单词对象必须包含音标 phonetic 属性')
    assert.ok(Array.isArray(sample.trans) && sample.trans.length > 0, '单词对象必须包含释义 trans 列表')
  })

  await t.test('2. 组件结构与动效（垂直居中布局、复用首页 36rpx loading2.gif 比例、无多余按钮）', () => {
    const wxml = fs.readFileSync(path.join(root, 'miniprogram/components/words-splash/words-splash.wxml'), 'utf8')
    const wxss = fs.readFileSync(path.join(root, 'miniprogram/components/words-splash/words-splash.wxss'), 'utf8')
    const js = fs.readFileSync(path.join(root, 'miniprogram/components/words-splash/words-splash.js'), 'utf8')

    // 结构对齐朵朵与原生加载图
    assert.ok(wxml.includes('words-dictionary-card'), '必须包含白底大卡片容器')
    assert.ok(wxml.includes('/images/loading2.gif'), '动图必须复用首页原生 /images/loading2.gif 动图')
    assert.ok(wxml.includes('loading-img'), '动图必须包含 loading-img 类')
    assert.ok(wxml.includes('words-dictionary-word'), '必须包含 words-dictionary-word 单词')
    assert.ok(wxml.includes('words-dictionary-pronounce'), '必须包含 words-dictionary-pronounce 音标')
    assert.ok(wxml.includes('words-dictionary-trans'), '必须包含 words-dictionary-trans 释义')

    // 顶部导航栏小程序标题（复刻朵朵，内容为“集美Hi市”）
    assert.ok(wxml.includes('words-splash-nav-bar'), '必须包含 words-splash-nav-bar 顶部导航栏')
    assert.ok(wxml.includes('集美Hi市'), '顶部导航栏必须展示小程序名称：集美Hi市')
    assert.ok(wxss.includes('words-splash-title'), '必须包含 words-splash-title 样式')
    assert.ok(js.includes('statusBarHeight'), '组件必须动态计算 statusBarHeight')
    assert.ok(js.includes('navBarHeight'), '组件必须动态计算 navBarHeight')

    // 移除不必要的按钮
    assert.ok(!wxml.includes('换一换'), '已去掉多余的换一换按钮')
    assert.ok(!wxml.includes('进入黑市'), '已去掉多余的进入黑市按钮')

    // 样式对齐居中与首页动图尺寸
    assert.ok(wxss.includes('position: fixed'), '遮罩必须全屏 fixed')
    assert.ok(wxss.includes('z-index: 99999'), '遮罩层级必须在顶层')
    assert.ok(wxss.includes('justify-content: center'), '卡片内部必须通过 justify-content: center 垂直居中')
    assert.ok(wxss.includes('36rpx'), '动图大小必须与首页 loading-img 一致为 36rpx')
    assert.ok(wxss.includes('opacity: 0'), '必须具备淡出渐隐过渡动画')

    // 交互与调度
    assert.ok(js.includes('isFading'), '组件通过 isFading 控制平滑淡出过渡')
  })

  await t.test('3. 首页正常接入背单词遮罩并由数据就绪驱动关闭', () => {
    const indexJson = fs.readFileSync(path.join(root, 'miniprogram/pages/index/index.json'), 'utf8')
    const indexWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/index/index.wxml'), 'utf8')
    const indexJs = fs.readFileSync(path.join(root, 'miniprogram/pages/index/index.js'), 'utf8')
    const splashWxml = fs.readFileSync(path.join(root, 'miniprogram/components/words-splash/words-splash.wxml'), 'utf8')
    const splashJs = fs.readFileSync(path.join(root, 'miniprogram/components/words-splash/words-splash.js'), 'utf8')

    assert.ok(indexJson.includes('words-splash'), '首页 index.json 注册 words-splash 组件')
    assert.ok(indexWxml.includes('<words-splash'), '首页 index.wxml 挂载 words-splash 标签')
    assert.ok(indexJs.includes('showWordSplash'), '首页 data 包含 showWordSplash 状态')
    assert.ok(indexJs.includes('splashLoadingPaused'), '首页 data 包含 splashLoadingPaused 动图静止状态')
    assert.ok(indexJs.includes('_initWordSplashSchedule'), '首页在启动时初始化调度器')
    assert.ok(indexJs.includes('_tryDismissWordSplash'), '首屏帖子加载完成后尝试平滑关闭遮罩')

    // 1.5 秒硬性时间门槛与有内容才关闭
    assert.ok(indexJs.includes('1500'), '开屏至少保留严格的 1.5 秒 (1500ms)')
    assert.ok(indexJs.includes('this.data.ss_xx.length > 0'), '1.5秒后必须有内容才允许关闭遮罩')

    // 极端情况动图静止定格与无文字打扰
    assert.ok(splashWxml.includes('loading2_static.png'), '极端情况动图支持切换为静态定格帧')
    assert.ok(splashJs.includes('loadingPaused'), 'words-splash 支持 loadingPaused 属性控制动图停转')
    assert.ok(!splashWxml.includes('无信号'), '不出现多余的文字提示词，保持纯净静止美学')
  })
})
