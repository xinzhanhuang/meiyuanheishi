const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('1. post-moderation-modal 组件 1:1 复用支持评论违规处置（3档梯度与原因标签）', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-moderation-modal/post-moderation-modal.wxml'), 'utf8')
  const js = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-moderation-modal/post-moderation-modal.js'), 'utf8')

  // 1. 目标简报自适应评论人
  assert.ok(wxml.includes("targetType === 'comment' ? '评论人：' : '发帖人：'"), '简报应支持评论人')
  assert.ok(wxml.includes('wx:if="{{post || comment}}"'), '简报支持 post 或 comment 存在')

  // 2. 档位 1: 仅下架此评论
  assert.ok(wxml.includes("targetType === 'comment' ? '仅下架此评论' : '仅下架此帖'"), '档位1标题应支持仅下架此评论')
  assert.ok(wxml.includes("targetType === 'comment' ? '仅下架当前评论，不影响评论人账号正常发帖与评论'"), '档位1描述应支持评论说明')

  // 3. 档位 2: 下架评论 + 禁言禁发
  assert.ok(wxml.includes("targetType === 'comment' ? '下架评论 + 禁言禁发' : '下架帖子 + 禁言禁发'"), '档位2标题应支持下架评论+禁言禁发')
  assert.ok(wxml.includes("下架违规评论，并按马甲反查主账号"), '马甲评论应反查主账号')

  // 4. 档位 3: 下架评论 + 紧急冻结
  assert.ok(wxml.includes("targetType === 'comment' ? '下架评论 + 紧急冻结' : '下架帖子 + 紧急冻结'"), '档位3标题应支持下架评论+紧急冻结')
  assert.ok(wxml.includes("针对涉黄、严重诈骗或刷屏：下架评论"), '档位3描述应针对涉黄或刷屏评论')

  // 5. JS 属性与解析
  assert.ok(js.includes("targetType:"), 'JS应支持 targetType 属性')
  assert.ok(js.includes("comment:"), 'JS应支持 comment 属性')
  assert.ok(js.includes("parseCommentDetails(comment)"), 'JS应支持 parseCommentDetails')
  assert.ok(js.includes("adminService.moderateCommentAndAuthor"), 'JS应调用 moderateCommentAndAuthor')
})

test('2. adminService.moderateCommentAndAuthor 支持三大处置梯度（仅下架、下架+禁言、下架+紧急冻结）', async () => {
  const adminService = require('../miniprogram/services/admin-service')
  assert.equal(typeof adminService.moderateCommentAndAuthor, 'function', 'adminService 应导出 moderateCommentAndAuthor')

  // 缺少 commentId 校验拦截
  await assert.rejects(
    async () => { await adminService.moderateCommentAndAuthor({}) },
    { message: '缺少评论ID' }
  )
})

test('3. plate2 详情页长按评论唤起 1:1 违规处置抽屉并支持成功后本地乐观移除', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  const manageJs = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-comment-manage.js'), 'utf8')
  const plate2Mgmt = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-management.js'), 'utf8')

  // wxml 挂载
  assert.ok(wxml.includes('targetType="{{moderationTargetType || \'post\'}}"'), '抽屉挂载支持动态 targetType')
  assert.ok(wxml.includes('comment="{{moderationTargetComment}}"'), '抽屉挂载支持动态 comment')

  // 长按违规删除打开违规处置抽屉
  assert.ok(manageJs.includes("showPostModerationModal: true"), '管理员删评应唤起治理抽屉')
  assert.ok(manageJs.includes("moderationTargetType: 'comment'"), '标记治理类型为 comment')
  assert.ok(manageJs.includes("removeCommentLocally"), '应导出并支持 removeCommentLocally')

  // 处置成功后移除评论
  assert.ok(plate2Mgmt.includes("detail.targetType === 'comment'"), '成功回调判断评论处置')
  assert.ok(plate2Mgmt.includes("removeCommentLocally.call(this"), '评论处置成功后乐观移除')
})
