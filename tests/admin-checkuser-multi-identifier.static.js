const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const ADMIN_ACTION_FILES = ['index', 'base', 'shared', 'host', 'moderation', 'user', 'ops']
function readAdminAction(dir) {
  return ADMIN_ACTION_FILES.map(name => fs.readFileSync(path.join(dir, name + '.js'), 'utf8')).join('\n')
}


test('adminAction getUser 多标识兼容与 plate2 头像标识优先级', async (t) => {
  const adminJsPath = path.join(__dirname, '../cloudfunctions/adminAction/index.js')
  const adminJs = readAdminAction(path.join(__dirname, '../cloudfunctions/adminAction'))

  await t.test('1. adminAction getUser 必须使用 _.or 兼容 userId, _id, _openid，且支持数字 ID 与主键 doc 读取', () => {
    assert.match(adminJs, /async\s+function\s+getUser\([\s\S]*?_\.or\(/, 'getUser 必须使用 _.or 兼容多标识查询')
    assert.match(adminJs, /doc\(queryId\)\.get\(\)/, 'getUser 必须优先使用 doc 主键读取')
    assert.match(adminJs, /asNumber/, 'getUser 必须兼容纯数字 ID 查询')
    assert.match(adminJs, /function\s+text\([\s\S]*?String\(value\)/, 'text 工具函数必须能安全处理数字')
  })

  await t.test('2. plate2.wxml 发帖人头像 data-id 必须优先取 userId 与 authorId', () => {
    const plate2Wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
    assert.match(plate2Wxml, /ss_xx\.userId\s*\|\|\s*ss_xx\.authorId\s*\|\|\s*ss_xx\.ss_xx\.userId\s*\|\|\s*ss_xx\.ss_xx\.lzid/, '发帖人头像 data-id 必须优先取 userId/authorId')
  })

  await t.test('3. plate2-management.js 中头像点击一律直接平滑进入主页，不打扰弹出管理处罚菜单', () => {
    const mgmtPath = path.join(__dirname, '../miniprogram/utils/plate2-management.js')
    const mgmtJs = fs.readFileSync(mgmtPath, 'utf8')
    assert.match(mgmtJs, /wx\.navigateTo\(\{\s*url:\s*`\/pages\/user-home\/user-home\?userId=/, '头像点击直接进入公开主页')
    assert.doesNotMatch(mgmtJs, /wx\.showActionSheet\(\{\s*itemList:\s*\['查看公开主页'/, '头像点击不再弹出 ActionSheet 打扰')
  })

  await t.test('4. 管理处罚收敛至案发现场（详情/信息流更多菜单、评论长按、个人主页），且严格限制大主持和总部管理员', () => {
    const plate2Wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
    assert.match(plate2Wxml, /违规处置/, '详情页更多操作包含一体化违规处置入口')
    assert.match(plate2Wxml, /post-moderation-modal/, '详情页挂载 post-moderation-modal 抽屉')

    const moreModalWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-more-modal/post-more-modal.wxml'), 'utf8')
    assert.match(moreModalWxml, /违规处置/, '通用更多操作组件包含一体化违规处置入口')

    const commentsJs = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-comments.js'), 'utf8')
    assert.match(commentsJs, /restrict_user/, '评论长按菜单支持禁言该用户')
    assert.match(commentsJs, /canModerate/, '评论长按菜单严格限制大主持/总部管理员')

    const userHomeWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
    assert.match(userHomeWxml, /canRestrictUser/, '个人主页支持大主持/总部管理员管理处罚')
    assert.match(userHomeWxml, /user-restriction-modal/, '个人主页挂载 user-restriction-modal 抽屉')
  })
})
