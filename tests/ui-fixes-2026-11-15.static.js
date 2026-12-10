const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const root = path.join(__dirname, '..')
const read = p => fs.readFileSync(path.join(root, p), 'utf8')

test('开屏最短停留不少于 1 秒', () => {
  const js = read('miniprogram/pages/index/index.js')
  assert.ok(/setTimeout\(\(\) => \{[\s\S]*?\}, 1500\)/.test(js), '开屏最短时间应至少 1 秒（当前 1.5 秒）')
})

test('普通举报项使用当前学校兜底，避免 schoolId 为空直接失败', () => {
  const wxml = read('miniprogram/package-admin/pages/admin-governance/admin-governance.wxml')
  const pageJs = read('miniprogram/package-admin/pages/admin-governance/admin-governance.js')
  assert.ok(wxml.includes('data-schoolid="{{item.schoolId || currentSchoolId}}"'), '举报信息项应兜底当前学校')
  assert.ok(pageJs.includes('e.currentTarget.dataset.schoolid || this.data.currentSchoolId'), '查看原帖详情应兜底当前学校')
})

test('评论长按菜单关闭后不锁页面滚动', () => {
  const wxml = read('miniprogram/pages/plate2/plate2.wxml')
  assert.equal(wxml.includes("istrue || showDialog ? 'overflow: hidden;'"), false, 'showDialog 不应锁定页面 overflow')
})

test('首页与帖子昵称单行省略', () => {
  const wxss = read('miniprogram/components/post-item/post-item.wxss')
  assert.ok(/\.author-name-text[^}]*text-overflow: ellipsis/.test(wxss), '帖子昵称应省略')
  assert.ok(/\.author-name-text[^}]*white-space: nowrap/.test(wxss), '帖子昵称应单行')
})

test('居中弹窗与创建马甲弹窗高度统一', () => {
  const custom = read('miniprogram/components/custom-modal/custom-modal.wxss')
  const common = read('miniprogram/styles/common.wxss')
  assert.ok(/\.custom-dialog-card[^}]*max-height: var\(--ui-dialog-max-height/.test(custom), '居中弹窗应使用统一高度 token')
  assert.equal(/\.custom-dialog-card[^}]*min-height/.test(custom), false, '居中弹窗不应强制最小高度')
  assert.equal(/\.create-mask-modal-dialog[^}]*min-height/.test(common), false, '马甲弹窗不应强制最小高度')
  assert.ok(/\.custom-dialog-btn[^}]*height:\s*var\(--ui-dialog-btn-height/.test(custom), '居中弹窗按钮应使用统一原生高度 token')
  assert.ok(/\.create-mask-btn[^}]*height: 80rpx/.test(common), '马甲弹窗按钮应为 80rpx')
})

test('热榜搜索跳到统一搜索页，首页图标与搜索图标同尺寸', () => {
  const js = read('miniprogram/pages/zuiretiezi/zuiretiezi.js')
  const wxss = read('miniprogram/pages/zuiretiezi/zuiretiezi.wxss')
  assert.ok(js.includes("url: '/pages/plate4/plate4'"), '热榜搜索应跳统一搜索页')
  assert.ok(/\.fab-btn-icon\.home-btn\s*\{[^}]*padding: 0/.test(wxss), '首页图标不应额外缩小')
})

test('申诉被驳回后不再显示再次申诉按钮', () => {
  const wxml = read('miniprogram/package-post/pages/post/audit-detail/audit-detail.wxml')
  assert.equal(wxml.includes('重新修改申诉理由'), false, '驳回后不再提供再次申诉按钮')
})

test('帖子详情昵称超长时单行省略', () => {
  const wxss = read('miniprogram/pages/plate2/plate2.wxss')
  assert.ok(/\.user-name\s*\{[^}]*width: 100%/.test(wxss), '昵称容器应占满可用宽度')
  assert.ok(/\.user-name-text\s*\{[^}]*text-overflow: ellipsis/.test(wxss), '昵称文字应省略')
  assert.ok(/\.user-name-text\s*\{[^}]*white-space: nowrap/.test(wxss), '昵称文字应单行')
})

test('首页列表在进入 WXML 前过滤缺失 ss_xx 的脏数据', () => {
  const js = read('miniprogram/pages/index/index.js')
  assert.ok(js.includes("filter(item => item && item.ss_xx && typeof item.ss_xx === 'object')"), '应过滤缺失 ss_xx 的帖子')
  assert.ok(js.includes("item.ss_xx.tp = Array.isArray(item.ss_xx.tp)"), '应兜底图片数组')
  assert.ok(js.includes("item.ss_xx.huifunr = Array.isArray(item.ss_xx.huifunr)"), '应兜底评论数组')
})


test('举报下架写入可追溯的隐藏来源，支持后续申诉恢复', () => {
  const router = read('cloudfunctions/adminAction/router.js')
  const user = read('cloudfunctions/adminAction/user.js')
  assert.ok(router.includes("updateData.moderationSource = 'host_action'"), '举报下架应写隐藏来源')
  assert.ok(router.includes('updateData.hostHiddenByRole = postActorRole.role'), '举报下架应写处理角色')
  assert.ok(user.includes('legacyReportSource'), '总部应兼容旧举报下架记录恢复')
})

test('马甲帖处罚统一反查并落到主账号', () => {
  const service = read('miniprogram/services/admin-service.js')
  const router = read('cloudfunctions/adminAction/router.js')
  const modal = read('miniprogram/components/post-moderation-modal/post-moderation-modal.js')
  assert.ok(service.includes('identityId'), '组合处罚接口应支持 identityId')
  assert.ok(service.includes("identityId ? { identityId } : {}"), '禁言/冻结应透传 identityId')
  assert.ok(modal.includes('identityId: this.data.identityId'), '弹窗提交应携带 identityId')
  assert.ok(router.includes("where({ 'masks.identityId': identityId })"), '后端应按马甲反查主账号')
  assert.ok(router.includes('sourceIdentityId'), '限制记录应保留来源马甲')
})
