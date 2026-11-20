const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('【首页信息流字体对齐】评论内容字体大小与字重必须与帖子正文完全一致', () => {
  const postItemWxssPath = path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxss')
  const postsWxssPath = path.resolve(__dirname, '../miniprogram/styles/posts.wxss')

  const postItemWxss = fs.readFileSync(postItemWxssPath, 'utf8')
  const postsWxss = fs.readFileSync(postsWxssPath, 'utf8')

  // 1. 帖子正文字体
  assert.ok(postsWxss.includes('font-size: 28rpx;'), '帖子正文字号为 28rpx')
  assert.ok(postsWxss.includes('line-height: 42rpx;'), '帖子正文行高为 42rpx')

  // 2. post-item 评论行与评论内容字体
  assert.ok(postItemWxss.includes('.comment-body-row'), 'post-item 必须定义 .comment-body-row')
  assert.ok(postItemWxss.includes('.comment-content'), 'post-item 必须定义 .comment-content')

  // 匹配 .comment-body-row 中的样式
  const bodyRowMatch = postItemWxss.match(/\.comment-body-row\s*\{([^}]+)\}/)
  assert.ok(bodyRowMatch, '必须匹配到 .comment-body-row')
  const bodyRowContent = bodyRowMatch[1]
  assert.ok(bodyRowContent.includes('font-size: 28rpx;'), '评论行字号必须为 28rpx（与正文一致）')
  assert.ok(bodyRowContent.includes('line-height: 42rpx;'), '评论银行高必须为 42rpx（与正文一致）')
  assert.ok(bodyRowContent.includes('font-weight: 400;'), '评论行字重必须为 400（常规粗细，与正文一致）')

  // 匹配 .comment-content 中的样式
  const contentMatch = postItemWxss.match(/\.comment-content\s*\{([^}]+)\}/)
  assert.ok(contentMatch, '必须匹配到 .comment-content')
  const commentContentStyles = contentMatch[1]
  assert.ok(commentContentStyles.includes('font-size: 28rpx;'), '评论内容字号必须为 28rpx')
  assert.ok(commentContentStyles.includes('line-height: 42rpx;'), '评论内容行高必须为 42rpx')
  assert.ok(commentContentStyles.includes('font-weight: 400;'), '评论内容字重必须为 400')
})
