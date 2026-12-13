/**
 * 多租户运营位投放体系服务层 (Operation Slot Service) 2.0
 * 支持按 schoolId 多校区隔离 + 按 slot 插槽位置精准投放：
 * - 'post_detail_footer': 帖子详情页底部
 * - 'feed_interstitial' : 首页信息流插屏
 * - 'school_home'       : 校园主页官方宣传
 */

const { callCloudFunction } = require('../utils/cloud-call');

const CACHE_PREFIX = 'op_slots_v2_';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 小时缓存（下拉刷新可强刷）

/**
 * 经典历史真实广告兜底池（确保离线或云端尚未导入数据时，广告永不白屏）
 */
const DEFAULT_FALLBACK_SLOTS = [
  {
    _id: 'slot_fallback_01',
    id: 'slot_fallback_01',
    title: 'mall/pages/studentActivity/studentVerify/index',
    targetUrl: 'mall/pages/studentActivity/studentVerify/index',
    url: 'mall/pages/studentActivity/studentVerify/index',
    content: '轮播图二',
    cover: 'cloud://tafaheishi-1gs4bxsvcf864035.7461-tafaheishi-1gs4bxsvcf864035-1316611774/ss_img1/未命名的设计(1)副本 (2).png',
    imageUrl: 'cloud://tafaheishi-1gs4bxsvcf864035.7461-tafaheishi-1gs4bxsvcf864035-1316611774/ss_img1/未命名的设计(1)副本 (2).png',
    Appid: 'wx25f982a55e60a540',
    appId: 'wx25f982a55e60a540',
    type: 0,
    targetType: 'miniprogram'
  },
  {
    _id: 'slot_fallback_02',
    id: 'slot_fallback_02',
    title: 'pages/webview/index?url=https://www.ucca-group.com/careers/',
    targetUrl: 'pages/webview/index?url=https://www.ucca-group.com/careers/',
    url: 'pages/webview/index?url=https://www.ucca-group.com/careers/',
    content: '轮播图三',
    cover: 'cloud://tafaheishi-1gs4bxsvcf864035.7461-tafaheishi-1gs4bxsvcf864035-1316611774/ss_img1/未命名的设计(1)副本 (3).png',
    imageUrl: 'cloud://tafaheishi-1gs4bxsvcf864035.7461-tafaheishi-1gs4bxsvcf864035-1316611774/ss_img1/未命名的设计(1)副本 (3).png',
    Appid: 'wxa5cf34477638f81d',
    appId: 'wxa5cf34477638f81d',
    type: 0,
    targetType: 'miniprogram'
  },
  {
    _id: 'slot_fallback_03',
    id: 'slot_fallback_03',
    title: 'https://mp.weixin.qq.com/s/X9VJCMq2CEZFN7Wx66bcZg',
    targetUrl: 'https://mp.weixin.qq.com/s/X9VJCMq2CEZFN7Wx66bcZg',
    url: 'https://mp.weixin.qq.com/s/X9VJCMq2CEZFN7Wx66bcZg',
    content: '精选推文专区',
    cover: 'cloud://tafaheishi-1gs4bxsvcf864035.7461-tafaheishi-1gs4bxsvcf864035-1316611774/ss_img1/截屏2024-04-08 下午8.18.26.png',
    imageUrl: 'cloud://tafaheishi-1gs4bxsvcf864035.7461-tafaheishi-1gs4bxsvcf864035-1316611774/ss_img1/截屏2024-04-08 下午8.18.26.png',
    Appid: '1',
    appId: '1',
    type: 1,
    targetType: 'h5'
  },
  {
    _id: 'slot_fallback_04',
    id: 'slot_fallback_04',
    title: 'https://mp.weixin.qq.com/s/vGjGVfwc7DLKFFDjjhu1lQ',
    targetUrl: 'https://mp.weixin.qq.com/s/vGjGVfwc7DLKFFDjjhu1lQ',
    url: 'https://mp.weixin.qq.com/s/vGjGVfwc7DLKFFDjjhu1lQ',
    content: '艺术期刊专栏',
    cover: 'cloud://tafaheishi-1gs4bxsvcf864035.7461-tafaheishi-1gs4bxsvcf864035-1316611774/ss_img1/艺术期刊22.png',
    imageUrl: 'cloud://tafaheishi-1gs4bxsvcf864035.7461-tafaheishi-1gs4bxsvcf864035-1316611774/ss_img1/艺术期刊22.png',
    Appid: '1',
    appId: '1',
    type: 1,
    targetType: 'h5'
  },
  {
    _id: 'slot_fallback_05',
    id: 'slot_fallback_05',
    title: 'pages/index/index',
    targetUrl: 'pages/index/index',
    url: 'pages/index/index',
    content: '鸭刷',
    cover: 'cloud://tafaheishi-1gs4bxsvcf864035.7461-tafaheishi-1gs4bxsvcf864035-1316611774/userphoto/yashuayishu2.png',
    imageUrl: 'cloud://tafaheishi-1gs4bxsvcf864035.7461-tafaheishi-1gs4bxsvcf864035-1316611774/userphoto/yashuayishu2.png',
    Appid: 'wx3e92b37c208f5d63',
    appId: 'wx3e92b37c208f5d63',
    type: 0,
    targetType: 'miniprogram'
  }
];

function getCacheKey(schoolId, slot) {
  const sId = schoolId || 'global';
  const sSlot = slot || 'post_detail_footer';
  return `${CACHE_PREFIX}${sId}_${sSlot}`;
}

/**
 * 获取指定院校和插槽位置的运营位列表
 * @param {string} schoolId 院校ID
 * @param {string} slot 插槽标识 (如 'post_detail_footer', 'feed_interstitial')
 * @param {object} options 选项 (如 { forceRefresh: false })
 * @returns {Promise<Array>} 返回运营位列表 (100% 兼容 cover, Appid, type, title, url 字段)
 */
async function getSlots(schoolId = '', slot = 'post_detail_footer', options = {}) {
  const targetSchoolId = schoolId || (typeof getApp === 'function' && getApp() && getApp().currentSchool && (getApp().currentSchool.id || getApp().currentSchool.schoolId)) || 'global';
  const cacheKey = getCacheKey(targetSchoolId, slot);

  // 1. 尝试从本地 Storage 读取缓存实现 0 毫秒秒开
  if (!options.forceRefresh && typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
    try {
      const cachedRecord = wx.getStorageSync(cacheKey);
      if (cachedRecord && cachedRecord.expiresAt && Date.now() < cachedRecord.expiresAt && Array.isArray(cachedRecord.slots)) {
        return cachedRecord.slots;
      }
    } catch (_) {}
  }

  // 2. 从云函数拉取最新排期配置
  try {
    const res = await callCloudFunction('getPublicContent', {
      action: 'getOperationSlots',
      schoolId: targetSchoolId,
      slot
    });

    if (res && res.success === true && Array.isArray(res.slots) && res.slots.length > 0) {
      const slots = res.slots;
      // 写入本地缓存
      if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
        try {
          wx.setStorageSync(cacheKey, {
            expiresAt: Date.now() + CACHE_TTL_MS,
            slots
          });
        } catch (_) {}
      }
      return slots;
    }
  } catch (err) {
    console.warn(`[slot-service] 拉取运营位 [${targetSchoolId}/${slot}] 失败:`, err);
  }

  // 3. 降级回退：若云端失败，尝试读过期的本地缓存兜底
  if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
    try {
      const expiredRecord = wx.getStorageSync(cacheKey);
      if (expiredRecord && Array.isArray(expiredRecord.slots) && expiredRecord.slots.length > 0) {
        return expiredRecord.slots;
      }
    } catch (_) {}
  }

  // 4. 终极兜底：返回经典内置真实广告列表（过滤被排除的学校，确保广告永不丢失）
  return DEFAULT_FALLBACK_SLOTS.filter(item => !targetSchoolId || !Array.isArray(item.excludedSchools) || !item.excludedSchools.includes(targetSchoolId));
}

module.exports = {
  getSlots,
  getCacheKey
};
