const test = require('node:test')
const assert = require('node:assert/strict')

const identityService = require('../miniprogram/services/identity-service')

test('Emoji Avatar 编码根因验证: UTF-8 编码无损，杜绝 =/ 乱码', () => {
  const emoji = '😄'
  const bg = '#FFEDD5'
  const avatarUri = identityService.generateEmojiAvatar(emoji, bg)

  assert.ok(avatarUri.startsWith('data:image/svg+xml;base64,'), '头像应为标准 Base64 SVG Data URI')

  const base64Part = avatarUri.replace('data:image/svg+xml;base64,', '')
  const decodedSvg = Buffer.from(base64Part, 'base64').toString('utf8')

  // 核心断言 1: 解码后的 SVG 必须包含原始完整的 Emoji 字符
  assert.ok(decodedSvg.includes(emoji), `解码后的 SVG 必须包含完整的 Emoji '${emoji}'`)

  // 核心断言 2: 绝不能出现截断产生的 =/ 乱码字符
  assert.ok(!decodedSvg.includes('=' + String.fromCharCode(4)), '绝不能包含 = 截断乱码')
  assert.ok(!decodedSvg.includes('=/'), '绝不能包含 =/ 乱码')
  assert.ok(decodedSvg.includes(`fill="${bg}"`), '背景色必须正确保留')
})

test('Emoji Avatar 小程序环境验证: wx.arrayBufferToBase64 覆盖全部候选 Emoji', () => {
  // 模拟微信小程序环境：屏蔽全局 Buffer 和 btoa，仅提供 wx.arrayBufferToBase64
  const originalBuffer = global.Buffer
  const originalBtoa = global.btoa
  global.Buffer = undefined
  global.btoa = undefined

  global.wx = {
    arrayBufferToBase64: (buffer) => {
      // 模拟微信原生实现：以真实字节转 Base64
      const bytes = new Uint8Array(buffer)
      let binary = ''
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i])
      }
      return originalBuffer.from(binary, 'binary').toString('base64')
    }
  }

  try {
    const list = identityService.EMOJI_LIST
    assert.ok(Array.isArray(list) && list.length > 0, '候选表情列表必须存在')

    // 对列表中所有 18 个表情全部测试一遍，确保无论随机到哪一个均无乱码
    for (const char of list) {
      const avatar = identityService.generateEmojiAvatar(char, '#E0F2FE')
      assert.ok(avatar.startsWith('data:image/svg+xml;base64,'))
      const b64 = avatar.replace('data:image/svg+xml;base64,', '')
      const decoded = originalBuffer.from(b64, 'base64').toString('utf8')
      assert.ok(decoded.includes(char), `候选表情 '${char}' 生成的 Base64 解码后必须无损包含该表情`)
      assert.ok(!decoded.includes('=' + String.fromCharCode(4)), `表情 '${char}' 绝不能退化为截断乱码`)
    }
  } finally {
    global.Buffer = originalBuffer
    global.btoa = originalBtoa
    delete global.wx
  }
})

test('马甲创建链路: 随机、选择、创建与身份列表读取完整流程', () => {
  // 1. 测试随机表情生成
  const randomSetup = identityService.getRandomEmojiSetup()
  assert.ok(identityService.EMOJI_LIST.includes(randomSetup.emoji), '随机表情必须来自候选池')
  assert.ok(identityService.BG_COLORS.includes(randomSetup.bg), '随机背景必须来自候选池')
  assert.ok(randomSetup.nickname.startsWith('萌新'), '默认昵称格式正确')
  assert.ok(randomSetup.avatar.startsWith('data:image/svg+xml;base64,'), '随机头像格式合法')

  // 2. 测试候选表情手动选择与切换
  const customAvatar = identityService.generateEmojiAvatar('🦊', '#DCFCE7')
  const decodedCustom = Buffer.from(customAvatar.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8')
  assert.ok(decodedCustom.includes('🦊'))
  assert.ok(decodedCustom.includes('#DCFCE7'))

  // 3. 测试用户身份构建 (主号 + 2个马甲)
  const mockUser = {
    userId: 'u_test_999',
    userinfo: { username: '主号用户', userphoto: '/images/avatar.png' },
    masks: [
      { identityId: 'mask_1', nickname: '马甲1', avatar: randomSetup.avatar, createdAt: 1000 },
      { identityId: 'mask_2', nickname: '马甲2', avatar: customAvatar, createdAt: 2000 }
    ]
  }

  const identities = identityService.buildIdentities(mockUser)
  assert.equal(identities.primary.identityId, 'u_test_999')
  assert.equal(identities.primary.isPrimary, true)
  assert.equal(identities.masks.length, 2)
  assert.equal(identities.masks[0].identityId, 'mask_1')
  assert.equal(identities.masks[0].avatar, randomSetup.avatar)
  assert.equal(identities.masks[1].identityId, 'mask_2')
  assert.equal(identities.masks[1].avatar, customAvatar)
  assert.equal(identities.all.length, 3)

  // 4. 测试激活身份切换
  const active1 = identityService.getActiveIdentity(mockUser)
  assert.equal(active1.identityId, 'u_test_999', '未指定时默认主身份')
})
