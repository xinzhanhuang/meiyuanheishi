const test = require('node:test')
const assert = require('node:assert/strict')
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

const getCommentsPath = path.resolve(__dirname, '../cloudfunctions/getComments/index.js')
const getPublicContentPath = path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js')
const commentService = require('../miniprogram/services/comment-service')

test('1. 评论占位全景分类：本人删除、楼主删除与围观群众嘘爆', () => {
  delete require.cache[require.resolve(getPublicContentPath)]
  const gpcModule = require(getPublicContentPath)
  const formatV2Preview = gpcModule._private.formatV2CommentPreview

  const mockList = [
    {
      _id: 'c_self_1',
      postId: 'p1',
      content: '本人说的话',
      status: 'deleted_by_user',
      deleteType: 'self',
      authorSnapshot: { nickname: '用户A', avatar: '/a.png' }
    },
    {
      _id: 'c_louzhu_2',
      postId: 'p1',
      content: '被楼主删的话',
      status: 'deleted_by_user',
      deleteType: 'louzhu',
      authorSnapshot: { nickname: '用户B', avatar: '/b.png' }
    },
    {
      _id: 'c_report_3',
      postId: 'p1',
      content: '被举报下架的话',
      status: 'deleted_by_user',
      deleteType: 'report',
      authorSnapshot: { nickname: '用户C', avatar: '/c.png' }
    },
    {
      _id: 'c_admin_4',
      postId: 'p1',
      content: '违规被管理员下架的话',
      status: 'banned_by_admin',
      deleteType: 'admin',
      authorSnapshot: { nickname: '用户D', avatar: '/d.png' }
    }
  ]

  // 1. 首页信息流格式化校验
  const previews1 = formatV2Preview([mockList[0], mockList[1], mockList[2]])
  const previews2 = formatV2Preview([mockList[3]])
  const allPreviews = [...previews1, ...previews2]

  assert.equal(allPreviews[0].wbnr, '* 该回复已被本人删除 *', '本人删除文案无歧义')
  assert.equal(allPreviews[1].wbnr, '* 该回复已被楼主删除 *', '楼主删除文案明确归属')
  assert.equal(allPreviews[2].wbnr, '* 该回复已被围观群众嘘爆 *', '举报下架统一为围观群众嘘爆')
  assert.equal(allPreviews[3].wbnr, '* 该回复已被围观群众嘘爆 *', '违规下架统一为围观群众嘘爆')

  // 2. 前端 ViewModel 适配器校验
  mockList.forEach((raw, idx) => {
    const vm = commentService.adaptCommentToViewModel(raw, { schoolId: 'tjarts' })
    assert.equal(vm.wbnr, allPreviews[idx].wbnr, `ViewModel 与首页预览文案保持严格一致: [${idx}]`)
  })
})
