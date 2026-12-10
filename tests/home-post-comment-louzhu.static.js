const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const postItemWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-item/post-item.wxml'), 'utf8')
const postItemWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-item/post-item.wxss'), 'utf8')
const filterWxs = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/filter.wxs'), 'utf8')
const getPublicContentJs = fs.readFileSync(path.join(__dirname, '../cloudfunctions/getPublicContent/index.js'), 'utf8')

// 提取 filter.wxs 中的函数供逻辑断言
function evalWxsFunctions() {
  const isLouzhuMatch = filterWxs.match(/var isLouzhu = function\s*\([\s\S]*?\n\}/)
  const getCommentDisplayNameMatch = filterWxs.match(/var getCommentDisplayName = function\s*\([\s\S]*?\n\}/)
  const processTopNameMatch = filterWxs.match(/var processTopName = function\s*\([\s\S]*?\n\}/)
  const normalizeGenderValueMatch = filterWxs.match(/var normalizeGenderValue = function\s*\([\s\S]*?\n\}/)
  const getCommentGenderMatch = filterWxs.match(/var getCommentGender = function\s*\([\s\S]*?\n\}/)
  assert.ok(isLouzhuMatch, 'filter.wxs must contain isLouzhu function')
  assert.ok(getCommentDisplayNameMatch, 'filter.wxs must contain getCommentDisplayName function')
  assert.ok(getCommentGenderMatch, 'filter.wxs must contain getCommentGender function')

  const code = [
    processTopNameMatch[0],
    getCommentDisplayNameMatch[0],
    isLouzhuMatch[0],
    normalizeGenderValueMatch ? normalizeGenderValueMatch[0] : '',
    getCommentGenderMatch[0],
    'return { isLouzhu, getCommentDisplayName, getCommentGender };'
  ].join('\n')

  return new Function(code)()
}

test('1. post-item.wxml includes comment-author-tag with tools.isLouzhu check and displays real name', () => {
  assert.ok(postItemWxml.includes('comment-author-tag'), 'post-item.wxml must render comment-author-tag for louzhu')
  assert.ok(postItemWxml.includes('tools.isLouzhu(item1, item)'), 'comment-author-tag must check tools.isLouzhu(item1, item)')
  assert.ok(postItemWxml.includes('tools.getCommentDisplayName(item1.name, item)'), 'Comment user name must be formatted by getCommentDisplayName')
})

test('2. post-item.wxss defines comment avatar, nickname color #777777, and author tag styling', () => {
  assert.ok(postItemWxss.includes('.comment-author-tag'), 'comment-author-tag styles must be defined')
  assert.match(postItemWxss, /\.comment-author-tag[^}]*background(?:-color)?:\s*var\(--color-primary/s, 'comment-author-tag must follow theme primary color')
  assert.ok(postItemWxss.includes('.comment-user'), 'comment-user must exist')
  assert.ok(postItemWxss.includes('color: #777777'), 'comment-user color must match plate2 sub-reply (#777777)')
  assert.ok(postItemWxss.includes('font-size: 18rpx'), 'comment-author-tag must use 18rpx compact font size')
  assert.ok(postItemWxss.includes('width: 38rpx'), 'comment avatar size should be refined to 38rpx')
  assert.ok(postItemWxss.includes('height: 38rpx'), 'comment avatar height should be refined to 38rpx')
  assert.ok(postItemWxss.includes('margin-right: 12rpx'), 'comment avatar spacing should be 12rpx')
  assert.ok(postItemWxss.includes('.hot-comment-badge'), 'hot-comment-badge must be defined for inline alignment')
})

test('3. cloudfunctions/getPublicContent commentPreview exports plrid, isMask and identityId safely', () => {
  assert.ok(getPublicContentJs.includes('picked.plrid = publicPlrid'), 'commentPreview must safely assign plrid')
  assert.ok(getPublicContentJs.includes('picked.isMask = isMask'), 'commentPreview must assign isMask')
  assert.ok(getPublicContentJs.includes('picked.identityId = isMask ? commentIdentity : \'\''), 'commentPreview must assign identityId for mask')
})

test('4. tools.isLouzhu correctly matches post-item comments from home feed', () => {
  const { isLouzhu } = evalWxsFunctions()

  // 场景 A: 主号帖子，评论者即原帖作者（通过 plrid 匹配）
  const normalPost = {
    userId: 'user_author_888',
    ss_xx: { lzid: 'user_author_888' },
    isMask: false
  }
  const authorComment = {
    plrid: 'user_author_888',
    name: '作者小明',
    isMask: false
  }
  const strangerComment = {
    plrid: 'user_other_111',
    name: '路人甲',
    isMask: false
  }
  assert.equal(isLouzhu(authorComment, normalPost), true, '主号发帖人自己的评论被正确识别为楼主')
  assert.equal(isLouzhu(strangerComment, normalPost), false, '其他用户评论不是楼主')

  // 场景 B: 马甲帖子，评论也是同一马甲（通过 identityId 匹配）
  const maskPost = {
    userId: 'mask_ghost_666',
    maskId: 'mask_ghost_666',
    ss_xx: { maskId: 'mask_ghost_666' },
    isMask: true
  }
  const sameMaskComment = {
    identityId: 'mask_ghost_666',
    name: '神秘猫咪',
    isMask: true
  }
  const diffMaskComment = {
    identityId: 'mask_ghost_777',
    name: '神秘狗狗',
    isMask: true
  }
  assert.equal(isLouzhu(sameMaskComment, maskPost), true, '同一马甲发帖和评论被正确识别为楼主')
  assert.equal(isLouzhu(diffMaskComment, maskPost), false, '不同马甲评论不是楼主')
  assert.equal(isLouzhu(authorComment, maskPost), false, '马甲发帖主号评论绝不能识别为楼主')

  // 场景 C: 评论自带 louzhu 标记
  const markedLouzhuComment = {
    louzhu: true,
    name: '普通昵称'
  }
  assert.equal(isLouzhu(markedLouzhuComment, normalPost), true, '评论携带 louzhu=true 标志直接识别为楼主')

  // 场景 D: 历史数据非马甲且同名同头像兜底
  const fallbackComment = {
    plrid: 'unknown_old_id',
    name: '作者小明',
    photo: 'https://avatar/xm.png',
    isMask: false
  }
  const fallbackPost = {
    userId: 'user_author_888',
    ss_xx: {
      username: '作者小明',
      userphoto: 'https://avatar/xm.png'
    },
    isMask: false
  }
  assert.equal(isLouzhu(fallbackComment, fallbackPost), true, '非马甲同名同头像兜底识别为楼主')
})

test('5. post-item renders comment gender badges and getPublicContent exports gender and louzhu', () => {
  assert.ok(postItemWxml.includes('comment-gender-text'), 'post-item.wxml must render comment-gender-text')
  assert.ok(postItemWxml.includes('comment-gender-img'), 'post-item.wxml must render comment-gender-img')
  assert.ok(postItemWxss.includes('.comment-gender-text'), 'post-item.wxss must define .comment-gender-text')
  assert.ok(postItemWxss.includes('.comment-gender-img'), 'post-item.wxss must define .comment-gender-img')
  assert.ok(getPublicContentJs.includes("'gender'"), 'commentPreview whitelist must include gender')
  assert.ok(getPublicContentJs.includes("'louzhu'"), 'commentPreview whitelist must include louzhu')

  const { getCommentGender } = evalWxsFunctions()
  // 1. 评论自身有 gender
  assert.equal(getCommentGender({ gender: '女生⚢' }, {}), '女生⚢')
  // 2. 评论自身无 gender 但为楼主
  const post = { ss_xx: { gender: '男生♂', username: '大明' }, isMask: false }
  const louzhuComment = { louzhu: true, name: '大明' }
  assert.equal(getCommentGender(louzhuComment, post), '男生♂')
  // 3. 评论自身无 gender 且不是楼主
  assert.equal(getCommentGender({ name: '路人' }, post), '')
})

test('6. post-item.wxss ensures comment-header-row nowrap and comment-user ellipsis', () => {
  // 1. 验证 comment-header-row 设为 flex-wrap: nowrap 防止挤压换行
  const headerRowMatch = postItemWxss.match(/\.comment-header-row\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
  assert.ok(headerRowMatch, 'comment-header-row must use flex-wrap: nowrap')

  // 2. 验证 comment-user 具备自适应省略号样式
  const userEllipsisMatch = postItemWxss.match(/\.comment-user\s*\{[\s\S]*?text-overflow:\s*ellipsis/)
  assert.ok(userEllipsisMatch, 'comment-user must have text-overflow: ellipsis')
  const userWhiteMatch = postItemWxss.match(/\.comment-user\s*\{[\s\S]*?white-space:\s*nowrap/)
  assert.ok(userWhiteMatch, 'comment-user must have white-space: nowrap')
  const userShrinkMatch = postItemWxss.match(/\.comment-user\s*\{[\s\S]*?flex-shrink:\s*1/)
  assert.ok(userShrinkMatch, 'comment-user must have flex-shrink: 1')

  // 3. 验证时间、楼主标签、热评徽章不可压缩
  assert.ok(postItemWxss.includes('.comment-time'), 'comment-time must exist')
  const timeShrinkMatch = postItemWxss.match(/\.comment-time\s*\{[\s\S]*?flex-shrink:\s*0/)
  assert.ok(timeShrinkMatch, 'comment-time must have flex-shrink: 0')
  const badgeShrinkMatch = postItemWxss.match(/\.hot-comment-badge\s*\{[\s\S]*?flex-shrink:\s*0/)
  assert.ok(badgeShrinkMatch, 'hot-comment-badge must have flex-shrink: 0')
})


