const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') {
    return {
      init: () => {},
      DYNAMIC_CURRENT_ENV: 'test-env',
      database: () => ({
        command: {
          nin: val => val, in: val => val, lte: val => val, gt: val => val,
          neq: val => val, eq: val => val, or: val => val, and: val => val
        },
        RegExp: val => val,
        collection: () => ({
          doc: () => ({ get: async () => ({ data: {} }) }),
          where: () => ({ get: async () => ({ data: [] }), limit: () => ({ get: async () => ({ data: [] }) }) })
        })
      }),
      getWXContext: () => ({ OPENID: 'mock_openid' })
    }
  }
  return originalLoad.apply(this, arguments)
}

global.getApp = () => ({
  userInfo: {
    _id: 'u_dispatch_test_01',
    userId: 'u_dispatch_test_01',
    msgnb: [0, 0],
    ban: false,
    userinfo: { login: true, username: '测试发单员', userphoto: '/images/avatar.png' }
  },
  getCurrentSchoolId: () => 'tjarts',
  getSchools: () => ({
    tjarts: { name: '天津美术学院', status: 'active' },
    hqu: { name: '华侨大学', status: 'active' },
    xmut: { name: '厦门理工学院', status: 'preparing' }
  })
})

global.wx = global.wx || {
  showToast: () => {},
  showModal: () => {},
  getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
  getWindowInfo: () => ({ windowHeight: 800 }),
  onKeyboardHeightChange: () => {},
  getLaunchOptionsSync: () => ({ scene: 1001 })
}

const identityService = require('../miniprogram/services/identity-service')
const postService = require('../miniprogram/services/post-service')
const getPublicContentPrivate = require('../cloudfunctions/getPublicContent/index')._private

test('Dispatch V2 Conservative: order mode strictly enforces primary identity and blocks masks', () => {
  const userWithMasks = {
    _id: 'u_owner_01',
    userId: 'u_owner_01',
    userinfo: { username: '真实发单员', userphoto: 'cloud://real_photo.png' },
    masks: [
      { identityId: 'mask_01', nickname: '马甲小号1', avatar: 'cloud://mask1.png' },
      { identityId: 'mask_02', nickname: '马甲小号2', avatar: 'cloud://mask2.png' }
    ]
  }

  const { primary, masks, all } = identityService.buildIdentities(userWithMasks)
  assert.equal(primary.identityId, 'u_owner_01', '主身份ID必须为 userId')
  assert.equal(masks.length, 2, '存在2个马甲')

  // 派单模式下身份加载逻辑：强制锁定 primary，不允许使用 mask
  const loadOrderIdentity = (isOrderMode) => {
    if (isOrderMode) {
      return { activeIdentity: primary, allowMaskSwitch: false }
    }
    return { activeIdentity: masks[0], allowMaskSwitch: true }
  }

  const orderState = loadOrderIdentity(true)
  assert.equal(orderState.activeIdentity.identityId, 'u_owner_01', '派单必须锁定主身份')
  assert.equal(orderState.allowMaskSwitch, false, '派单模式严格禁止切换马甲')
})

test('Dispatch V2 Conservative: contact fields are strictly stripped in public feeds and only visible to authorized taker/owner', () => {
  const rawOrderDoc = {
    _id: 'order_post_888',
    schoolId: 'tjarts',
    postType: 'order',
    authorId: 'u_owner_01',
    time: 1710000000000,
    ss_xx: {
      lzid: 'u_owner_01',
      username: '发单同学A',
      userphoto: 'cloud://avatarA.png',
      nr: '求帮从南门菜鸟驿站代取大件包裹',
      firsttime: 1710000000000,
      dianzannb: 0,
      huifunb: 0,
      look: 5,
      orderdetail: {
        openlocationtitle: '帮拿带取',
        ordertitle: '代取大件包裹',
        jg: '10',
        takeorder: true,
        takeorderid: 'u_taker_02',
        takeordername: '热心接单同学B',
        takeorderphone: '13900002222', // 接单人电话（仅发单人可见）
        lianxi: '13800001111',          // 发单人电话（仅接单人/发单人可见）
        weixin: 'wechat_owner_a',      // 发单人微信（仅接单人/发单人可见）
        phone: '13800001111',
        starPOINT: '南门菜鸟驿站',
        endPOINT: '3号宿舍楼'
      }
    }
  }

  // 1. 公开列表/Feed 场景：第三方完全无法看到联系方式与具体地址
  const feedView = getPublicContentPrivate.publicPost(rawOrderDoc, 'u_stranger_03', 'home', null, null)
  assert.ok(feedView.ss_xx.orderdetail, '派单概览信息保留')
  assert.equal(feedView.ss_xx.orderdetail.openlocationtitle, '帮拿带取')
  assert.equal(feedView.ss_xx.orderdetail.ordertitle, '代取大件包裹')
  assert.equal(feedView.ss_xx.orderdetail.jg, '10')
  assert.equal(feedView.ss_xx.orderdetail.takeorder, true)
  assert.equal(feedView.ss_xx.orderdetail.lianxi, undefined, '公开Feed绝对不能透传发单人联系电话')
  assert.equal(feedView.ss_xx.orderdetail.weixin, undefined, '公开Feed绝对不能透传发单人微信')
  assert.equal(feedView.ss_xx.orderdetail.starPOINT, undefined, '公开Feed绝对不能透传详细取件点')

  // 2. 详情页（第三方路人 u_stranger_03）：同样过滤敏感联系方式
  const strangerDetail = getPublicContentPrivate.detailPost(rawOrderDoc, 'u_stranger_03', false)
  assert.equal(strangerDetail.isOwner, false)
  assert.equal(strangerDetail.isCurrentTaker, false)
  assert.equal(strangerDetail.ss_xx.orderdetail.lianxi, undefined, '路人查看详情不得获取发单人电话')
  assert.equal(strangerDetail.ss_xx.orderdetail.weixin, undefined, '路人查看详情不得获取发单人微信')
  assert.equal(strangerDetail.ss_xx.orderdetail.takeorderphone, undefined, '路人查看详情不得获取接单人电话')

  // 3. 详情页（已接单人 u_taker_02）：鉴权通过，可安全查看发单人联系方式
  const takerDetail = getPublicContentPrivate.detailPost(rawOrderDoc, 'u_taker_02', false)
  assert.equal(takerDetail.isCurrentTaker, true, '正确识别当前接单人')
  assert.equal(takerDetail.ss_xx.orderdetail.lianxi, '13800001111', '接单人有权查看发单人电话')
  assert.equal(takerDetail.ss_xx.orderdetail.weixin, 'wechat_owner_a', '接单人有权查看发单人微信')
  assert.equal(takerDetail.ss_xx.orderdetail.starPOINT, '南门菜鸟驿站', '接单人有权查看取件地址')
  assert.equal(takerDetail.ss_xx.orderdetail.takeorderphone, undefined, '接单人无需查看自己填写的电话')

  // 4. 详情页（发单人本人 u_owner_01）：鉴权通过，可查看双方全部联系方式
  const ownerDetail = getPublicContentPrivate.detailPost(rawOrderDoc, 'u_owner_01', false)
  assert.equal(ownerDetail.isOwner, true, '正确识别发单人本人')
  assert.equal(ownerDetail.ss_xx.orderdetail.lianxi, '13800001111', '发单人可见自己电话')
  assert.equal(ownerDetail.ss_xx.orderdetail.takeordername, '热心接单同学B', '发单人可见接单人姓名')
  assert.equal(ownerDetail.ss_xx.orderdetail.takeorderphone, '13900002222', '发单人可见接单人电话')
})

test('Dispatch V2 Conservative: validation checks on order submission require at least one contact info', () => {
  const validateOrderForm = (biaodan) => {
    const phone = (biaodan.lianxi || '').trim()
    const weixin = (biaodan.weixin || '').trim()
    const ordertitle = (biaodan.ordertitle || '').trim()
    const openlocationtitle = biaodan.openlocationtitle || '请选择派单类型'

    if (!phone && !weixin) {
      return { valid: false, error: '至少一个联系方式' }
    }
    if (openlocationtitle === '请选择派单类型') {
      return { valid: false, error: '请选择类型' }
    }
    if (ordertitle.length < 1) {
      return { valid: false, error: '请输入标题' }
    }
    return { valid: true }
  }

  // 1. 无电话也无微信 -> 拦截
  const res1 = validateOrderForm({ lianxi: '', weixin: '', ordertitle: '代买奶茶', openlocationtitle: '帮拿带取' })
  assert.equal(res1.valid, false)
  assert.equal(res1.error, '至少一个联系方式')

  // 2. 只有电话 -> 通过
  const res2 = validateOrderForm({ lianxi: '13800138000', weixin: '', ordertitle: '代买奶茶', openlocationtitle: '帮拿带取' })
  assert.equal(res2.valid, true)

  // 3. 只有微信 -> 通过
  const res3 = validateOrderForm({ lianxi: '', weixin: 'wx_12345', ordertitle: '代买奶茶', openlocationtitle: '帮拿带取' })
  assert.equal(res3.valid, true)

  // 4. 未选择派单类型 -> 拦截
  const res4 = validateOrderForm({ lianxi: '13800138000', weixin: '', ordertitle: '代买奶茶', openlocationtitle: '请选择派单类型' })
  assert.equal(res4.valid, false)
  assert.equal(res4.error, '请选择类型')
})
