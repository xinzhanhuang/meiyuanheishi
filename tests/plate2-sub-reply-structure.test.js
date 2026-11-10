const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const plate2Wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
const plate2Wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxss'), 'utf8')
const filterWxs = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/filter.wxs'), 'utf8')

// 提取 filter.wxs 中的函数进行逻辑断言
function evalWxsFunctions() {
  const isLouzhuMatch = filterWxs.match(/var isLouzhu = function\s*\([\s\S]*?\n\}/)
  const processSubReplyNameMatch = filterWxs.match(/var processSubReplyName = function\s*\([\s\S]*?\n\}/)
  const getCommentDisplayNameMatch = filterWxs.match(/var getCommentDisplayName = function\s*\([\s\S]*?\n\}/)
  const processTopNameMatch = filterWxs.match(/var processTopName = function\s*\([\s\S]*?\n\}/)
  const shouldShowSubReplyTargetMatch = filterWxs.match(/var shouldShowSubReplyTarget = function\s*\([\s\S]*?\n\}/)
  assert.ok(isLouzhuMatch, 'filter.wxs must contain isLouzhu function')
  assert.ok(processSubReplyNameMatch, 'filter.wxs must contain processSubReplyName function')
  assert.ok(getCommentDisplayNameMatch, 'filter.wxs must contain getCommentDisplayName function')
  assert.ok(shouldShowSubReplyTargetMatch, 'filter.wxs must contain shouldShowSubReplyTarget function')

  const code = [
    processTopNameMatch[0],
    processSubReplyNameMatch[0],
    getCommentDisplayNameMatch[0],
    isLouzhuMatch[0],
    shouldShowSubReplyTargetMatch[0],
    'return { isLouzhu, processSubReplyName, getCommentDisplayName, shouldShowSubReplyTarget };'
  ].join('\n')

  return new Function(code)()
}

test('1. filter.wxs isLouzhu correctly identifies post owner under primary and mask identities', () => {
  const { isLouzhu } = evalWxsFunctions()

  // 普通帖子，主身份评论
  const normalPost = {
    userId: 'user-100',
    ss_xx: { lzid: 'user-100' },
    isMask: false
  }
  assert.equal(isLouzhu({ plrid: 'user-100', isMask: false }, normalPost), true, '普通发帖同用户评论是楼主')
  assert.equal(isLouzhu({ plrid: 'user-200', isMask: false }, normalPost), false, '非作者评论不是楼主')

  // 马甲帖子，相同马甲身份评论
  const maskPost = {
    userId: 'mask-999',
    maskId: 'mask-999',
    ss_xx: { maskId: 'mask-999' },
    isMask: true
  }
  assert.equal(isLouzhu({ identityId: 'mask-999', isMask: true }, maskPost), true, '同马甲发帖和评论是楼主')
  assert.equal(isLouzhu({ identityId: 'mask-888', isMask: true }, maskPost), false, '不同马甲评论不是楼主')

  // 严格隔离：马甲发帖，主号回帖（或主号发帖，马甲回帖）绝不能认作楼主
  assert.equal(isLouzhu({ plrid: 'user-100', isMask: false }, maskPost), false, '马甲发帖主号回帖绝不认作楼主')
  assert.equal(isLouzhu({ identityId: 'mask-999', isMask: true }, normalPost), false, '主号发帖马甲回帖绝不认作楼主')

  // 强化防护：马甲帖（使用 identityId 而无 maskId），且主号回帖即使误带 louzhu=true，也坚决一票否决认作 false
  const realMaskPost = {
    userId: 'user-100', // 底层归属真实主号
    identityId: 'mask-999',
    ss_xx: { identityId: 'mask-999', lzid: 'user-100' },
    isMask: true
  }
  assert.equal(isLouzhu({ identityId: 'mask-999', isMask: true }, realMaskPost), true, '真实马甲帖同马甲识别为楼主')
  assert.equal(isLouzhu({ plrid: 'user-100', isMask: false, louzhu: true }, realMaskPost), false, '真实马甲帖主号回帖即使带louzhu=true也绝不认作楼主')

  // 存量兼容：旧数据名字直接包含 "楼主"
  assert.equal(isLouzhu({ name: '楼主' }, null), true, '名字为楼主直接识别')
  assert.equal(isLouzhu({ name: '楼主 回复 张三' }, null), true, '楼主回复他人识别')
})

test('2. processSubReplyName cuts from-name at 10 chars and to-name at 5 chars, and reverts 楼主 to real username', () => {
  const { processSubReplyName } = evalWxsFunctions()

  // 1. 发评人超过10个字加省略号，不超过保留
  assert.equal(processSubReplyName('一二三四五六七八九十', 'from'), '一二三四五六七八九十')
  assert.equal(processSubReplyName('一二三四五六七八九十一', 'from'), '一二三四五六七八九十...')
  assert.equal(processSubReplyName('一二三四五六七八九十一 回复 李四', 'from'), '一二三四五六七八九十...')

  // 2. 被回复人超过5个字加省略号，不超过保留
  assert.equal(processSubReplyName('张三 回复 一二三四五', 'to'), '一二三四五')
  assert.equal(processSubReplyName('张三 回复 一二三四五六', 'to'), '一二三四五...')

  // 3. 历史老数据名为“楼主”，在有 post.ss_xx.username 时还原真实昵称
  const post = {
    ss_xx: { username: '真实发帖同学' }
  }
  assert.equal(processSubReplyName('楼主', 'from', post), '真实发帖同学')
  assert.equal(processSubReplyName('楼主 回复 楼主', 'from', post), '真实发帖同学')
  assert.equal(processSubReplyName('楼主 回复 楼主', 'to', post), '真实发帖同...') // 真实发帖同学(6字)截断为5字+...
})

test('3. getCommentDisplayName restores real username for legacy 楼主 comments', () => {
  const { getCommentDisplayName } = evalWxsFunctions()
  const post = { ss_xx: { username: '原帖作者名' } }

  assert.equal(getCommentDisplayName('楼主', post), '原帖作者名')
  assert.equal(getCommentDisplayName('普通同学', post), '普通同学')
})

test('4. plate2.wxml sub-reply structure and school tags', () => {
  assert.ok(plate2Wxml.includes('sub-reply-header-row'), 'Must contain sub-reply-header-row container')
  assert.ok(plate2Wxml.includes('sub-reply-author-tag'), 'Must contain sub-reply-author-tag for louzhu')
  assert.ok(plate2Wxml.includes('tools.isLouzhu(item1, ss_xx)'), 'Must evaluate isLouzhu for sub-reply item1')
  assert.ok(plate2Wxml.includes('sub-reply-school-tag'), 'Must contain sub-reply-school-tag for foreign school')
  assert.ok(plate2Wxml.includes('sub-reply-content-row'), 'Must contain sub-reply-content-row container')
  assert.ok(plate2Wxml.includes('sub-reply-relation'), 'Must contain sub-reply-relation for 回复 text')
  assert.ok(plate2Wxml.includes('sub-reply-target-user'), 'Must contain sub-reply-target-user for @target user')
  assert.ok(plate2Wxml.includes('sub-reply-colon'), 'Must contain sub-reply-colon for colon separator')
  assert.ok(plate2Wxml.includes('comment-author-tag'), 'First level comment must also have comment-author-tag')
  assert.ok(plate2Wxml.includes('comment-user-box'), 'First level comment must wrap user info in comment-user-box')
})

test('5. plate2.wxss defines styles for sub-reply two-row layout, school tag, and inline-flex alignment', () => {
  assert.ok(plate2Wxss.includes('.sub-reply-header-row'), 'sub-reply-header-row styles must exist')
  assert.ok(plate2Wxss.includes('.sub-reply-author-tag'), 'sub-reply-author-tag styles must exist')
  assert.ok(plate2Wxss.includes('.sub-reply-school-tag'), 'sub-reply-school-tag styles must exist')
  assert.ok(plate2Wxss.includes('.sub-reply-content-row'), 'sub-reply-content-row styles must exist')
  assert.ok(plate2Wxss.includes('.sub-reply-target-user'), 'sub-reply-target-user styles must exist')
  assert.ok(plate2Wxss.includes('.sub-reply-colon'), 'sub-reply-colon styles must exist')
  assert.ok(plate2Wxss.includes('.name-text-container'), 'name-text-container styles must exist')
  assert.ok(plate2Wxss.includes('.comment-user-box'), 'comment-user-box styles must exist')
})

test('6. plate2.wxss verifies that 回复 昵称 font size is smaller than content font size', () => {
  // 正文字号为 28rpx
  const contentRowMatch = plate2Wxss.match(/\.sub-reply-content-row\s*\{[\s\S]*?font-size:\s*([0-9]+)rpx/)
  assert.ok(contentRowMatch, 'content-row must have font-size')
  const contentFontSize = parseInt(contentRowMatch[1], 10)

  // 回复标签字号为 24rpx（小一点）
  const relationMatch = plate2Wxss.match(/\.sub-reply-relation\s*\{[\s\S]*?font-size:\s*([0-9]+)rpx/)
  assert.ok(relationMatch, 'sub-reply-relation must have font-size')
  const relationFontSize = parseInt(relationMatch[1], 10)

  // 被回复目标用户字号为 24rpx（小一点）
  const targetUserMatch = plate2Wxss.match(/\.sub-reply-target-user\s*\{[\s\S]*?font-size:\s*([0-9]+)rpx/)
  assert.ok(targetUserMatch, 'sub-reply-target-user must have font-size')
  const targetUserFontSize = parseInt(targetUserMatch[1], 10)

  assert.equal(relationFontSize, 24, '回复标签字号调整为24rpx')
  assert.equal(targetUserFontSize, 24, '被回复人昵称字号调整为24rpx')
  assert.ok(targetUserFontSize < contentFontSize, '回复昵称字号必须小一点（小于正文字号）')
})

test('7. shouldShowSubReplyTarget hides 回复 昵称 for level 1 replies and shows only for reply-to-reply', () => {
  const { shouldShowSubReplyTarget } = evalWxsFunctions()

  const post = { ss_xx: { username: '原帖作者' } }
  const parentComment = {
    name: '一级评论人张三',
    plrid: 'user-zhangsan',
    wbnr: '这是一级评论'
  }

  // 1. 没有被回复人（纯二级评论），返回 false
  assert.equal(shouldShowSubReplyTarget({ name: '李四' }, parentComment, post), false, '无回复目标时不展示')

  // 2. 具有 lv === 1（显式回复一级评论），返回 false
  assert.equal(shouldShowSubReplyTarget({ name: '李四 回复 一级评论人张三', lv: 1 }, parentComment, post), false, 'lv=1的回复一级评论不展示')

  // 3. 历史数据没有设置 lv，但回复目标是一级评论人，返回 false
  assert.equal(shouldShowSubReplyTarget({ name: '李四 回复 一级评论人张三' }, parentComment, post), false, '回复一级评论作者不展示')

  // 4. 一级评论作者历史名字为“楼主”，真实还原后匹配，返回 false
  const louzhuParent = { name: '楼主', plrid: 'lz-id', wbnr: '楼主发言' }
  assert.equal(shouldShowSubReplyTarget({ name: '王五 回复 楼主' }, louzhuParent, post), false, '回复楼主(还原为原帖作者后匹配)不展示')

  // 5. 回复一级评论作者的bhfid与plrid一致且引用了一级评论内容，返回 false
  assert.equal(shouldShowSubReplyTarget({
    name: '赵六',
    bhfid: 'user-zhangsan',
    bhfpl: '这是一级评论'
  }, parentComment, post), false, 'ID和内容匹配一级评论的不展示')

  // 6. 一级评论的回复的回复（三级评论）：回复的是楼中楼里的其他子评论者李四，返回 true！
  assert.equal(shouldShowSubReplyTarget({
    name: '王五 回复 李四',
    lv: 2
  }, parentComment, post), true, '回复楼中楼其他子评论时必须展示 回复 昵称')

  // 7. 验证 plate2.wxml 中已使用 shouldShowSubReplyTarget 进行条件判断
  assert.ok(plate2Wxml.includes('tools.shouldShowSubReplyTarget(item1, item0, ss_xx)'), 'plate2.wxml must use shouldShowSubReplyTarget')
})

test('8. plate2.wxml and plate2.wxss define gender indicators for sub-replies', () => {
  // 1. 验证 plate2.wxml 中二级回复头部包含性别类
  assert.ok(plate2Wxml.includes('sub-reply-gender-text'), 'plate2.wxml must contain sub-reply-gender-text')
  assert.ok(plate2Wxml.includes('sub-reply-gender-icon'), 'plate2.wxml must contain sub-reply-gender-icon')

  // 2. 验证使用 tools.getCommentGender(item1, ss_xx)
  assert.ok(plate2Wxml.includes("tools.getCommentGender(item1, ss_xx)=='女生⚢'"), 'Must check female symbol for sub-reply')
  assert.ok(plate2Wxml.includes("tools.getCommentGender(item1, ss_xx)=='男生⚣'"), 'Must check male symbol for sub-reply')
  assert.ok(plate2Wxml.includes("tools.getCommentGender(item1, ss_xx)=='女生♀'"), 'Must check female icon for sub-reply')
  assert.ok(plate2Wxml.includes("tools.getCommentGender(item1, ss_xx)=='男生♂'"), 'Must check male icon for sub-reply')

  // 3. 验证 plate2.wxss 中定义了对应的微调样式
  assert.ok(plate2Wxss.includes('.sub-reply-gender-text'), 'plate2.wxss must define .sub-reply-gender-text')
  assert.ok(plate2Wxss.includes('.sub-reply-gender-icon'), 'plate2.wxss must define .sub-reply-gender-icon')
})

test('9. plate2 layout verifies author time below nickname without dot, hot-comment spacing, and ellipsis handling', () => {
  // 1. 验证主帖昵称下方展示时间且去掉中间小点
  assert.ok(plate2Wxml.includes('post-author-row'), 'plate2.wxml must contain post-author-row')
  assert.ok(!plate2Wxml.includes('<text class="author-dot">·</text>'), 'plate2.wxml must not contain author-dot between nickname and time')
  assert.match(plate2Wxss, /\.post-author-row\s*\{[\s\S]*?flex-direction:\s*column/, 'plate2.wxss .post-author-row must use column direction so time is below nickname')

  // 2. 验证热评与点赞间距大于等于 16rpx
  const hotMatch = plate2Wxss.match(/\.hot-comment-icon-container\s*\{[\s\S]*?margin-right:\s*([0-9]+)rpx/)
  assert.ok(hotMatch, 'hot-comment-icon-container must have margin-right')
  assert.ok(parseInt(hotMatch[1], 10) >= 16, 'hot-comment margin-right must be at least 16rpx')

  // 3. 验证一级评论单行防折行与自适应省略号
  assert.ok(plate2Wxml.includes('comment-user-name'), 'plate2.wxml must wrap comment username with comment-user-name')
  assert.ok(plate2Wxss.includes('.comment-user-name'), 'plate2.wxss must define .comment-user-name')
  const nameTextContainerMatch = plate2Wxss.match(/\.name-text-container\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
  assert.ok(nameTextContainerMatch, 'name-text-container must use flex-wrap: nowrap to prevent breaking into second row')

  // 4. 验证二级回复单行防折行与自适应省略号
  const subHeaderMatch = plate2Wxss.match(/\.sub-reply-header-row\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
  assert.ok(subHeaderMatch, 'sub-reply-header-row must use flex-wrap: nowrap to prevent breaking into second row')
  const subUserMatch = plate2Wxss.match(/\.sub-reply-user\s*\{[\s\S]*?text-overflow:\s*ellipsis/)
  assert.ok(subUserMatch, 'sub-reply-user must have text-overflow: ellipsis')
})

