const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const commentService = require('../miniprogram/services/comment-service')

function loadFilterWxs() {
  const content = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/filter.wxs'), 'utf8')
  const module = { exports: {} }
  const fn = new Function('module', 'exports', content)
  fn(module, module.exports)
  return module.exports
}

const tools = loadFilterWxs()

test('1. 不同昵称的二级互评：正常展示回复目标', () => {
  const rootComment = {
    commentId: 'c_root_1',
    _id: 'c_root_1',
    name: '张三'
  }
  const subCommentY = {
    commentId: 'r_sub_y',
    _id: 'r_sub_y',
    name: '李四',
    rootCommentId: 'c_root_1'
  }

  // 王五回复李四
  const rawSubZ = {
    _id: 'r_sub_z',
    rootCommentId: 'c_root_1',
    replyToCommentId: 'r_sub_y',
    content: '王五的回复内容',
    authorSnapshot: { nickname: '王五' },
    replyToTarget: { nickname: '李四', publicAuthorId: 'u_lisi' }
  }

  const vmZ = commentService.adaptReplyToViewModel(rawSubZ, rootComment)
  assert.equal(vmZ.name, '王五 回复 李四')
  assert.equal(vmZ.targetNickname, '李四')
  assert.equal(vmZ.replyToCommentId, 'r_sub_y')

  const shouldShow = tools.shouldShowSubReplyTarget(vmZ, rootComment)
  assert.equal(shouldShow, true, '不同昵称二级互评应展示回复目标')
})

test('2. 一级与二级作者昵称相同：绝不因同名错误隐藏回复目标', () => {
  // 一级评论由“身份A”发表
  const rootComment = {
    commentId: 'c_root_100',
    _id: 'c_root_100',
    name: '身份A'
  }

  // 二级评论 Y 也是“身份A”在自己楼层发表的
  const subCommentY = {
    commentId: 'r_sub_101',
    _id: 'r_sub_101',
    name: '身份A',
    rootCommentId: 'c_root_100'
  }

  // 马甲 B 回复二级评论 Y（被回复人是身份A，恰好与一级评论作者同名）
  const rawSubZ = {
    _id: 'r_sub_102',
    rootCommentId: 'c_root_100',
    replyToCommentId: 'r_sub_101',
    content: '马甲B回复二级评论Y',
    authorSnapshot: { nickname: '马甲B' },
    replyToTarget: { nickname: '身份A', publicAuthorId: 'identity_a' }
  }

  const vmZ = commentService.adaptReplyToViewModel(rawSubZ, rootComment)
  assert.equal(vmZ.name, '马甲B 回复 身份A')
  assert.equal(vmZ.replyToCommentId, 'r_sub_101')

  // 关键断言：即便被回复人 nickname === rootComment.name，因 replyToCommentId !== rootCommentId，必须展示！
  const shouldShow = tools.shouldShowSubReplyTarget(vmZ, rootComment)
  assert.equal(shouldShow, true, '一级与二级作者同名时，回复二级评论绝不能错误隐藏回复目标')
})

test('3. 同一真实用户切换不同马甲：保证公开身份隔离并正常展示', () => {
  const rootComment = {
    commentId: 'c_root_200',
    _id: 'c_root_200',
    name: '主身份张三'
  }

  // 同一真实用户切换为马甲“匿名猫咪”，回复二级评论（作者也是主身份张三）
  const rawSub = {
    _id: 'r_sub_202',
    rootCommentId: 'c_root_200',
    replyToCommentId: 'r_sub_201',
    content: '马甲视角讨论',
    isMask: true,
    authorSnapshot: { nickname: '匿名猫咪' },
    replyToTarget: { nickname: '主身份张三', publicAuthorId: 'u_real_user_primary' }
  }

  const vm = commentService.adaptReplyToViewModel(rawSub, rootComment)
  assert.equal(vm.name, '匿名猫咪 回复 主身份张三')

  const shouldShow = tools.shouldShowSubReplyTarget(vm, rootComment)
  assert.equal(shouldShow, true, '同一真实用户不同马甲互评展示正常且公开身份隔离')
})

test('4. 不同用户使用相同匿名昵称：同名匿名互评正确保留回复关系', () => {
  const rootComment = {
    commentId: 'c_root_300',
    _id: 'c_root_300',
    name: '楼主'
  }

  // 两位不同用户都使用系统默认昵称“匿名学友”
  const rawSub = {
    _id: 'r_sub_302',
    rootCommentId: 'c_root_300',
    replyToCommentId: 'r_sub_301',
    content: '匿名学友回复另一个匿名学友',
    isMask: true,
    authorSnapshot: { nickname: '匿名学友' },
    replyToTarget: { nickname: '匿名学友', publicAuthorId: 'mask_other' }
  }

  const vm = commentService.adaptReplyToViewModel(rawSub, rootComment)
  // 校验 comment-service 是否移除了 rawNickname !== replyToNickname 的限制
  assert.equal(vm.name, '匿名学友 回复 匿名学友')
  assert.equal(vm.targetNickname, '匿名学友')

  const shouldShow = tools.shouldShowSubReplyTarget(vm, rootComment)
  assert.equal(shouldShow, true, '相同匿名昵称互评必须展示回复目标')
})

test('5. 直接回复一级评论：replyToCommentId 等于根评论 ID 时不展示回复目标', () => {
  const rootComment = {
    commentId: 'c_root_400',
    _id: 'c_root_400',
    name: '一级评论作者'
  }

  // 直接回复一级评论，replyToCommentId 指向根评论本身
  const rawSubDirect = {
    _id: 'r_sub_401',
    rootCommentId: 'c_root_400',
    replyToCommentId: 'c_root_400',
    content: '直接对一级评论的回复',
    authorSnapshot: { nickname: '回复者李四' },
    replyToTarget: { nickname: '一级评论作者', publicAuthorId: 'u_root' }
  }

  const vm = commentService.adaptReplyToViewModel(rawSubDirect, rootComment)
  assert.equal(vm.lv, 1, '直接回复根评论应派生 lv = 1')
  assert.equal(vm.name, '回复者李四', '直接回复根评论不拼装回复文本')

  const shouldShow = tools.shouldShowSubReplyTarget(vm, rootComment)
  assert.equal(shouldShow, false, '直接回复一级评论不展示“回复 XXX”')
})

test('6. 历史缺少 replyToCommentId 的评论：安全保留旧版启发式兼容', () => {
  const rootComment = {
    commentId: 'c_root_500',
    _id: 'c_root_500',
    name: '历史根用户',
    plrid: 'user_root_openid'
  }

  // 场景 6.1：历史旧评论显式带 lv: 1（代表直接回复根评论）
  const legacyDirect = {
    name: '历史用户 回复 历史根用户',
    lv: 1
  }
  assert.equal(tools.shouldShowSubReplyTarget(legacyDirect, rootComment), false, '历史 lv: 1 评论不展示目标')

  // 场景 6.2：历史旧评论无 ID，但被回复人名字与根评论完全相同且无二级指向
  const legacySameName = {
    name: '历史用户B 回复 历史根用户',
    lv: 2
  }
  assert.equal(tools.shouldShowSubReplyTarget(legacySameName, rootComment), false, '历史缺少权威 ID 时回退启发式判定')

  // 场景 6.3：历史旧评论回复其他不同昵称的用户
  const legacyOtherSub = {
    name: '历史用户C 回复 其他子用户',
    lv: 2
  }
  assert.equal(tools.shouldShowSubReplyTarget(legacyOtherSub, rootComment), true, '历史缺少权威 ID 但被回复人不同时正常展示目标')
})

test('7. 被回复评论删除后的展示兼容：仍能基于权威 ID 准确保留回复目标关系', () => {
  const rootComment = {
    commentId: 'c_root_600',
    _id: 'c_root_600',
    name: '根用户'
  }

  // 被回复的目标二级评论已被作者主动删除
  const rawSubToDeleted = {
    _id: 'r_sub_602',
    rootCommentId: 'c_root_600',
    replyToCommentId: 'r_sub_601_deleted',
    content: '回复那条已删除的评论',
    authorSnapshot: { nickname: '用户D' },
    replyToTarget: { nickname: '已删除的用户', publicAuthorId: 'u_deleted' }
  }

  const vm = commentService.adaptReplyToViewModel(rawSubToDeleted, rootComment)
  assert.equal(vm.name, '用户D 回复 已删除的用户')
  assert.equal(vm.replyToCommentId, 'r_sub_601_deleted')

  const shouldShow = tools.shouldShowSubReplyTarget(vm, rootComment)
  assert.equal(shouldShow, true, '被回复评论删除后，子回复依然基于权威 ID 准确展示回复关系')
})
