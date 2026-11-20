const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return { init: () => {}, DYNAMIC_CURRENT_ENV: 'test', database: () => ({}) };
  return origLoad.apply(this, arguments);
};
const { safeAnnouncement } = require('../cloudfunctions/adminAction/shared');
const { getCacheKey } = require('../miniprogram/services/slot-service');

test('多租户运营位投放体系 (Operation Slot System) 2.0 专项测试', async (t) => {
  await t.test('1. getCacheKey 规范生成学校与插槽隔离键', () => {
    assert.equal(getCacheKey('tjarts', 'post_detail_footer'), 'op_slots_v2_tjarts_post_detail_footer');
    assert.equal(getCacheKey('', 'feed_interstitial'), 'op_slots_v2_global_feed_interstitial');
    assert.equal(getCacheKey('hqu', ''), 'op_slots_v2_hqu_post_detail_footer');
  });

  await t.test('2. safeAnnouncement 规范提取 slot, targetType, appId, startAt, endAt', () => {
    const raw = {
      _id: 'slot_01',
      schoolId: 'tjarts',
      type: 'banner',
      slot: 'post_detail_footer',
      title: '天美画材特惠',
      imageUrl: 'https://cdn.com/ad.png',
      targetUrl: '/pages/plate2/plate2?id=123',
      targetType: 'miniprogram',
      appId: 'wx1234567890',
      order: 1,
      startAt: 1700000000000,
      endAt: 1735689600000,
      status: 'active'
    };

    const formatted = safeAnnouncement(raw);
    assert.equal(formatted.slot, 'post_detail_footer');
    assert.equal(formatted.targetType, 'miniprogram');
    assert.equal(formatted.appId, 'wx1234567890');
    assert.equal(formatted.startAt, 1700000000000);
    assert.equal(formatted.endAt, 1735689600000);
    assert.equal(formatted.imageUrl, 'https://cdn.com/ad.png');
    assert.equal(formatted.title, '天美画材特惠');
  });

  await t.test('3. 多租户运营位模拟查询与有效期过滤', () => {
    const now = 1710000000000;
    const dbSlots = [
      {
        _id: '1',
        schoolId: 'tjarts',
        slot: 'post_detail_footer',
        type: 'banner',
        status: 'active',
        startAt: 1700000000000,
        endAt: 1720000000000,
        order: 1
      },
      {
        _id: '2',
        schoolId: 'tjarts',
        slot: 'post_detail_footer',
        type: 'banner',
        status: 'active',
        startAt: 1720000000000, // 尚未开始
        endAt: 1730000000000,
        order: 2
      },
      {
        _id: '3',
        schoolId: 'hqu', // 其他学校
        slot: 'post_detail_footer',
        type: 'banner',
        status: 'active',
        order: 1
      }
    ];

    // 针对 tjarts 查询有效位
    const filtered = dbSlots.filter(item => {
      if (item.schoolId !== 'tjarts' && item.schoolId !== 'global') return false;
      if (item.startAt && item.startAt > now) return false;
      if (item.endAt && item.endAt <= now) return false;
      return true;
    });

    assert.equal(filtered.length, 1);
    assert.equal(filtered[0]._id, '1');
  });

  await t.test('4. global 全局广告支持按 excludedSchools 精准屏蔽特定院校', () => {
    const rawGlobal = {
      _id: 'global_ad_01',
      schoolId: 'global',
      slot: 'feed_interstitial',
      type: 'banner',
      title: '全国考级广告',
      status: 'active',
      excludedSchools: ['tjarts', 'cafa']
    };

    const formatted = safeAnnouncement(rawGlobal);
    assert.deepEqual(formatted.excludedSchools, ['tjarts', 'cafa']);

    const ads = [formatted];

    // 天津美院浏览：命中排除名单，被屏蔽
    const tjartsAds = ads.filter(ad => {
      if (ad.excludedSchools && ad.excludedSchools.includes('tjarts')) return false;
      return true;
    });
    assert.equal(tjartsAds.length, 0);

    // 国美(caa)浏览：未被排除，正常展示
    const caaAds = ads.filter(ad => {
      if (ad.excludedSchools && ad.excludedSchools.includes('caa')) return false;
      return true;
    });
    assert.equal(caaAds.length, 1);
    assert.equal(caaAds[0]._id, 'global_ad_01');
  });
});
