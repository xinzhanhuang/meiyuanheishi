// 测试会先删除本文件的 require.cache 再重新 require，以注入新的 wx-server-sdk mock。
// 拆分后 db / 单例分散在子模块中，必须同时清掉子模块缓存，才能拿到新的 mock 实例。
for (const name of ['base', 'shared', 'managers', 'host', 'moderation', 'user', 'ops', 'permissions', 'router', 'private']) {
  try { delete require.cache[require.resolve('./' + name)] } catch (_) {}
}

const router = require('./router')
const _private = require('./private')

exports.main = async (event = {}, context) => router.entry(event, context)
exports._private = _private
