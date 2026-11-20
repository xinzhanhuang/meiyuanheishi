/**
 * config-service.js
 * 系统配置服务（system 集合已下线，转为本地静态安全配置，不再发起云函数请求）
 */

const STATIC_CONFIG = Object.freeze({ system: { tpcheck: false } })

function bindCurrentUser() {
  // 保持空实现兼容
}

function getClientConfig() {
  return Promise.resolve(STATIC_CONFIG)
}

module.exports = { getClientConfig, bindCurrentUser }

