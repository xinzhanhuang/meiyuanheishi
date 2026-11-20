const test = require('node:test')
const assert = require('node:assert/strict')
const {
  RANDOM_COMMENT_PLACEHOLDERS,
  getRandomCommentPlaceholder,
  isDefaultCommentPlaceholder
} = require('../miniprogram/utils/plate2-comment-placeholder')

test('【评论随机占位文案库】1. 核心文案配置必须包含用户指定的8条提示语', () => {
  const expectedList = [
    "随手一回，造福大家",
    "发言前请三思哟",
    "真挚的发言会得到大家的点赞",
    "喜欢但心口难开，换马甲马上hi",
    "网上兼职刷单刷信誉都是诈骗",
    "网上贷款先交钱，都是诈骗",
    "未知链接不点击，陌生来电不轻信",
    "个人信息不透露，转账汇款多核实"
  ]

  assert.equal(RANDOM_COMMENT_PLACEHOLDERS.length, 8, '占位语库必须包含 8 条精选文案')
  for (const item of expectedList) {
    assert.ok(RANDOM_COMMENT_PLACEHOLDERS.includes(item), `文案库必须包含: ${item}`)
  }
})

test('【评论随机占位文案库】2. getRandomCommentPlaceholder 能够正确随机返回且支持排重', () => {
  const picked = new Set()
  for (let i = 0; i < 50; i++) {
    const text = getRandomCommentPlaceholder()
    assert.ok(RANDOM_COMMENT_PLACEHOLDERS.includes(text))
    picked.add(text)
  }
  // 50 次抽样应覆盖大部分文案
  assert.ok(picked.size >= 4, '多次抽取应展现出随机分布')

  // 测试 exclude 参数
  const excludeText = RANDOM_COMMENT_PLACEHOLDERS[0]
  for (let i = 0; i < 20; i++) {
    const next = getRandomCommentPlaceholder(excludeText)
    assert.notEqual(next, excludeText, '传入 exclude 时不应返回相同文案')
  }
})

test('【评论随机占位文案库】3. isDefaultCommentPlaceholder 正确识别默认占位与回复目标', () => {
  assert.equal(isDefaultCommentPlaceholder(''), true)
  assert.equal(isDefaultCommentPlaceholder(null), true)
  assert.equal(isDefaultCommentPlaceholder('留下你的评论吧'), true, '历史默认值必须兼容识别')
  assert.equal(isDefaultCommentPlaceholder('随手一回，造福大家'), true)
  assert.equal(isDefaultCommentPlaceholder('网上兼职刷单刷信誉都是诈骗'), true)

  // 回复态不应被误判为默认一级占位
  assert.equal(isDefaultCommentPlaceholder('回复 @小明'), false)
  assert.equal(isDefaultCommentPlaceholder('回复: 张三'), false)
  assert.equal(isDefaultCommentPlaceholder('回复 李四'), false)
})

test('【评论随机占位文案库】4. plate2.js 在取消回复时恢复随机占位文案', () => {
  global.getApp = () => ({ userInfo: { userId: 'u1' } })
  global.wx = {
    getStorageSync: () => 0,
    setStorageSync: () => {},
    hideKeyboard: () => {}
  }

  let capturedPlate2 = null
  const originalPage = global.Page
  global.Page = (cfg) => { capturedPlate2 = cfg }
  delete require.cache[require.resolve('../miniprogram/pages/plate2/plate2.js')]
  require('../miniprogram/pages/plate2/plate2.js')
  global.Page = originalPage

  const page = {
    ...capturedPlate2,
    data: {
      ...capturedPlate2.data,
      input: '回复 @测试用户',
      wbnr: '',
      focus: true,
      showKeyboardMask: true
    },
    setData(updates, cb) {
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    }
  }

  // 点击遮罩取消回复
  page.hideKeyboard()
  assert.ok(isDefaultCommentPlaceholder(page.data.input), '取消回复后 input 必须恢复为默认文案库中的占位文案')
  assert.ok(RANDOM_COMMENT_PLACEHOLDERS.includes(page.data.input), '必须为 8 条文案之一')
  assert.equal(page.data.input.includes('回复'), false, '不得残留回复字眼')
})
