const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') {
    return {
      init() {},
      DYNAMIC_CURRENT_ENV: 'test',
      database: () => ({
        command: {
          in: v => ({ op: 'in', value: v }),
          aggregate: {}
        },
        collection: () => ({
          where: () => ({ get: async () => ({ data: [] }) })
        })
      }),
      getWXContext: () => ({ OPENID: 'mock_user' })
    }
  }
  return originalLoad.apply(this, arguments)
}

const getPublicContentPath = path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js')
const getPublicContentSource = fs.readFileSync(getPublicContentPath, 'utf8')
const postItemWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxml'), 'utf8')
const postItemWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxss'), 'utf8')
const postItemJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.js'), 'utf8')
const plate2CommentManageJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/utils/plate2-comment-manage.js'), 'utf8')

test('1. getPublicContent formatV2CommentPreview formats deleted_by_user comments safely', () => {
  delete require.cache[require.resolve(getPublicContentPath)]
  const gpcModule = require(getPublicContentPath)
  const formatV2 = gpcModule._private && gpcModule._private.formatV2CommentPreview

  assert.ok(typeof formatV2 === 'function', 'formatV2CommentPreview should be exported in _private')

  const mockComments = [
    {
      _id: 'c_normal_1',
      postId: 'p1',
      content: '这是一条正常评论',
      authorSnapshot: { nickname: '小明', avatar: 'https://img/xm.png', gender: '男' },
      status: 'normal',
      likeCount: 5,
      createdAt: 1000
    },
    {
      _id: 'c_deleted_2',
      postId: 'p1',
      content: '敏感原始违规内容',
      images: ['https://img/del.png'],
      authorSnapshot: { nickname: '小红', avatar: 'https://img/xh.png', gender: '女' },
      status: 'deleted_by_user',
      likeCount: 2,
      createdAt: 2000
    }
  ]

  const formatted = formatV2(mockComments)
  assert.equal(formatted.length, 2, 'Should keep both comments')

  // Normal comment
  assert.equal(formatted[0].wbnr, '这是一条正常评论')
  assert.equal(formatted[0].isPlaceholder, false)
  assert.equal(formatted[0].name, '小明')

  // Deleted comment
  assert.equal(formatted[1].wbnr, '* 该回复已被本人删除 *', 'Deleted comment content must be sanitized placeholder')
  assert.equal(formatted[1].isPlaceholder, true, 'isPlaceholder must be true')
  assert.equal(formatted[1].status, 'deleted_by_user')
  assert.deepEqual(formatted[1].tp, [], 'Images must be emptied')
  assert.equal(formatted[1].name, '小红', 'Original author nickname must be preserved')
  assert.equal(formatted[1].photo, 'https://img/xh.png', 'Original author avatar must be preserved')
  assert.equal(formatted[1].gender, '女', 'Original author gender must be preserved')
})

test('2. getPublicContent database query includes deleted_by_user in aggregate and fallback query', () => {
  assert.ok(
    getPublicContentSource.includes("status: _.in(['normal', 'deleted_by_user'])"),
    'Database match/where query must include both normal and deleted_by_user'
  )
  assert.ok(
    getPublicContentSource.includes("c.status === 'normal' || c.status === 'deleted_by_user'"),
    'Fallback memory filter must accept deleted_by_user'
  )
})

test('3. plate2-comment-manage retains placeholder comments when updating app.ssinfo.latestComments', () => {
  assert.ok(
    plate2CommentManageJs.includes("c.isPlaceholder === true || c.status === 'deleted_by_user'"),
    'Must handle placeholder and deleted_by_user when updating latestComments'
  )
  assert.ok(
    plate2CommentManageJs.includes("placeholderText = '* 该回复已被本人删除 *'"),
    'Must set wbnr to * 该回复已被本人删除 * when comment is deleted by author'
  )
})

test('4. post-item renders deleted comment with custom muted style, suppressed hot badge and images', () => {
  // WXML: comment-content-deleted, hot badge suppressed, image tag suppressed
  assert.ok(
    postItemWxml.includes("item1.isPlaceholder || item1.status === 'deleted_by_user' ? 'comment-content-deleted' : ''"),
    'WXML should apply comment-content-deleted class to deleted comments'
  )
  assert.ok(
    postItemWxml.includes("!item1.isPlaceholder && item1.status !== 'deleted_by_user'"),
    'WXML should suppress hot badge or images on deleted comments'
  )
  assert.ok(
    postItemWxml.includes('catchtap="onCommentAvatarTap"'),
    'Comment avatar should have onCommentAvatarTap handler'
  )

  // WXSS: comment-content-deleted defined
  assert.ok(
    postItemWxss.includes('.comment-content-deleted'),
    'post-item.wxss must define .comment-content-deleted'
  )
  assert.ok(
    postItemWxss.includes('text-align: left'),
    '.comment-content-deleted should align left'
  )

  // JS: onCommentAvatarTap defined
  assert.ok(
    postItemJs.includes('onCommentAvatarTap: function'),
    'post-item.js must define onCommentAvatarTap handler'
  )
})
