const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const rootDir = path.resolve(__dirname, '..')

test('马甲创建弹窗优化与相册/GIF动图头像支持全链路验证', async (t) => {
  await t.test('1. 三个页面 WXML 彻底移除 create-mask-modal-desc 与冗余副标题', () => {
    const postWxml = fs.readFileSync(path.join(rootDir, 'miniprogram/package-post/pages/post/post.wxml'), 'utf8')
    const plate2Wxml = fs.readFileSync(path.join(rootDir, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8')
    const userHomeWxml = fs.readFileSync(path.join(rootDir, 'miniprogram/pages/user-home/user-home.wxml'), 'utf8')

    for (const [name, content] of Object.entries({ postWxml, plate2Wxml, userHomeWxml })) {
      assert.strictEqual(content.includes('create-mask-modal-title'), false, `${name} 不应再包含 create-mask-modal-title 标题`)
      assert.strictEqual(content.includes('create-mask-modal-desc'), false, `${name} 不应再包含 create-mask-modal-desc 节点`)
      assert.strictEqual(content.includes('系统表情随机头像，最多拥有2个马甲'), false, `${name} 不应再包含旧副标题文案`)
      assert.strictEqual(content.includes('avatar-camera-badge'), false, `${name} 不应再包含头像左下角相机角标`)
      assert.strictEqual(content.includes('random-dice-btn'), false, `${name} 不应再包含头像右下角骰子角标`)
      assert.strictEqual(content.includes('emoji-picker-scroll'), false, `${name} 不应再包含多余表情横向滚动选择条`)
      assert.ok(content.includes('bindtap="chooseCustomMaskAvatar"'), `${name} 必须绑定相册自定义上传头像事件`)
      assert.ok(content.includes('上传头像'), `${name} 必须包含上传头像胶囊`)
      assert.ok(content.includes('randomizeMaskEmoji'), `${name} 必须包含随机表情胶囊`)
    }
  })

  await t.test('2. identity-mask-sheet.js 具备 chooseCustomMaskAvatar 并复用 avatar-uploader 保护动图', () => {
    const code = fs.readFileSync(path.join(rootDir, 'miniprogram/utils/identity-mask-sheet.js'), 'utf8')
    assert.ok(code.includes('chooseCustomMaskAvatar()'), '必须包含 chooseCustomMaskAvatar 方法')
    assert.ok(code.includes('chooseAndUploadAvatar'), '必须复用统一上传工具 chooseAndUploadAvatar')

    const uploaderCode = fs.readFileSync(path.join(rootDir, 'miniprogram/utils/avatar-uploader.js'), 'utf8')
    assert.ok(uploaderCode.includes("sizeType: ['original']"), '必须使用单选项 original 保住 GIF 动图帧且隐藏原图勾选框')
    assert.ok(uploaderCode.includes('512 * 1024'), '必须包含 512KB GIF 体积限制')
    assert.ok(uploaderCode.includes("lastIndexOf('.')"), '必须提取原始文件扩展名')
  })

  await t.test('3. chooseCustomMaskAvatar 运行时模拟：正常上传与动图扩展名保留', async () => {
    const { createIdentityMaskMethods } = require('../miniprogram/utils/identity-mask-sheet.js')
    let uploadedCloudPath = ''
    let uploadedFilePath = ''
    let toastMsg = ''

    global.wx = {
      chooseMedia({ count, mediaType, sizeType, success }) {
        assert.equal(count, 1)
        assert.deepEqual(sizeType, ['original'])
        success({
          tempFiles: [{
            tempFilePath: 'wxfile://tmp_gif_avatar_12345.gif',
            size: 1024 * 500
          }]
        })
      },
      showLoading() {},
      hideLoading() {},
      showToast({ title }) {
        toastMsg = title
      },
      cloud: {
        uploadFile({ cloudPath, filePath, success }) {
          uploadedCloudPath = cloudPath
          uploadedFilePath = filePath
          success({ fileID: 'cloud://test-env/userphoto/mask_avatar.gif' })
        }
      }
    }

    const mockCtx = {
      data: {
        newMaskAvatar: '',
        isCustomMaskAvatar: false
      },
      setData(patch) {
        Object.assign(this.data, patch)
      }
    }

    const methods = createIdentityMaskMethods()
    await methods.chooseCustomMaskAvatar.call(mockCtx)

    assert.ok(uploadedCloudPath.endsWith('.gif'), `云端路径必须保留 .gif 扩展名: ${uploadedCloudPath}`)
    assert.equal(mockCtx.data.newMaskAvatar, 'cloud://test-env/userphoto/mask_avatar.gif')
    assert.equal(mockCtx.data.isCustomMaskAvatar, true)
    assert.equal(toastMsg, '头像已就绪')
  })

  await t.test('4. common.wxss 包含双选项胶囊与相机角标样式', () => {
    const wxss = fs.readFileSync(path.join(rootDir, 'miniprogram/styles/common.wxss'), 'utf8')
    assert.ok(wxss.includes('.create-mask-avatar-actions'), '必须包含操作区容器样式')
    assert.ok(wxss.includes('.avatar-action-pill'), '必须包含操作胶囊样式')
    assert.ok(wxss.includes('.avatar-camera-badge'), '必须包含相机角标样式')
  })

  await t.test('5. randomizeMaskEmoji 仅随机更换头像表情，绝不重置或冲掉用户已编辑的昵称', () => {
    const { createIdentityMaskMethods } = require('../miniprogram/utils/identity-mask-sheet.js')
    const mockCtx = {
      data: {
        newMaskNickname: '用户自定义昵称123',
        newMaskAvatar: 'old_avatar_base64',
        selectedEmoji: '🐶',
        selectedEmojiBg: '#FFEAA7',
        isCustomMaskAvatar: false
      },
      setData(patch) {
        Object.assign(this.data, patch)
      }
    }

    const methods = createIdentityMaskMethods()
    methods.randomizeMaskEmoji.call(mockCtx)

    // 昵称必须严格保留，不被随机重置
    assert.equal(mockCtx.data.newMaskNickname, '用户自定义昵称123', '点击随机表情时昵称必须保持不变')
    // 头像与表情必须已被随机刷新
    assert.ok(mockCtx.data.newMaskAvatar, '必须生成新的头像')
    assert.ok(mockCtx.data.selectedEmoji, '必须具备新的表情')
  })
})
