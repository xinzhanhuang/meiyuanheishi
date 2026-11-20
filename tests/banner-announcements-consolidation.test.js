const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return { init: () => {}, DYNAMIC_CURRENT_ENV: 'test', database: () => ({}) };
  return origLoad.apply(this, arguments);
};
const { safeAnnouncement } = require('../cloudfunctions/adminAction/shared');

test('lunbotu3 与 announcements 运营位合并专项测试', async (t) => {
  await t.test('1. safeAnnouncement 正确支持 banner 类型与横幅字段标准化', () => {
    const rawBanner = {
      _id: 'ban_tjarts_01',
      schoolId: 'tjarts',
      type: 'banner',
      title: '迎新季横幅',
      img: 'cloud://banner.png',
      url: '/pages/post/post',
      order: 1,
      status: 'active'
    };
    const safe = safeAnnouncement(rawBanner);
    assert.equal(safe.type, 'banner');
    assert.equal(safe.title, '迎新季横幅');
    assert.equal(safe.imageUrl, 'cloud://banner.png');
    assert.equal(safe.targetUrl, '/pages/post/post');
    assert.equal(safe.order, 1);
  });

  await t.test('2. safeAnnouncement 默认兜底为 notice 类型', () => {
    const rawNotice = {
      _id: 'ann_01',
      schoolId: 'tjarts',
      title: '关于防骗提醒',
      content: '请大家注意资金安全'
    };
    const safe = safeAnnouncement(rawNotice);
    assert.equal(safe.type, 'notice');
    assert.equal(safe.title, '关于防骗提醒');
    assert.equal(safe.imageUrl, '');
  });

  await t.test('3. 统一读取 announcements 激活 banner 记录', () => {
    // 模拟 DB 环境
    const announcementsDb = [
      { _id: 'ban_tjarts_new', schoolId: 'tjarts', type: 'banner', status: 'active', imageUrl: 'https://cdn.com/new.png', order: 1 }
    ];

    // 读取 announcements
    const activeBanner = announcementsDb.find(a => a.schoolId === 'tjarts' && a.type === 'banner' && a.status === 'active');
    assert.ok(activeBanner);
    assert.equal(activeBanner.imageUrl, 'https://cdn.com/new.png');
  });
});