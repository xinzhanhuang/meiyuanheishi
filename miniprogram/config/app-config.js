/**
 * 全局特性开关与运行配置
 * 
 * [FEATURE_FLAG: STRICT_PROFILE_CHECK]
 * 测试阶段通过本文件集中控制，测试结束后可一键恢复或一键剥离，不污染业务代码。
 */

module.exports = {
  // 是否启用发帖/派单/评论必须完善【头像、昵称、手机号、学校】的严格硬拦截
  // false: 测试体验模式（免拦截，新老用户均可畅通发帖、评论、体验所有功能）
  // true: 正式上线模式（严格核验必填资料，未完善时弹窗拦截并引导去完善）
  ENABLE_STRICT_PROFILE_CHECK: false,

  // 微信安全审核（文本/图片）容错降级开关
  // false: 个人/免费开发版无接口权限或报错时不阻塞发帖，打印告警日志并放行
  // true: 正式安全审核（审核失败存入草稿箱）
  ENABLE_STRICT_CONTENT_SECURITY: false
}
