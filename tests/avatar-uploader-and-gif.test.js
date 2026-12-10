const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const rootDir = path.resolve(__dirname, '..')

test('统一头像与动图选择上传工具 (avatar-uploader) 全链路验证', async (t) => {
  await t.test('1. avatar-uploader.js 封装完善，禁用原图并具备静图压缩、扩展名保护与 512KB GIF 限制', () => {
    const code = fs.readFileSync(path.join(rootDir, 'miniprogram/utils/avatar-uploader.js'), 'utf8')
    assert.ok(code.includes('chooseAndUploadAvatar'), '必须导出 chooseAndUploadAvatar 函数')
    assert.ok(code.includes("sizeType: ['original']"), '必须使用单选项 original 保住 GIF 动图帧且隐藏原图勾选框')
    assert.ok(code.includes('compressImage'), '静态头像必须经 wx.compressImage 压缩')
    assert.ok(code.includes('maxGifSize'), '必须支持 GIF 512KB 体积限制')
    assert.ok(code.includes('dotIdx'), '必须动态解析真实扩展名')
  })

  await t.test('2. pages/my/set/set.js 彻底复用 avatar-uploader 的 uploadAvatarFile', () => {
    const setJs = fs.readFileSync(path.join(rootDir, 'miniprogram/pages/my/set/set.js'), 'utf8')
    assert.ok(setJs.includes('avatar-uploader'), 'set.js 必须引入 avatar-uploader')
    assert.ok(setJs.includes('uploadAvatarFile'), 'set.js 必须调用 uploadAvatarFile 上传 chooseAvatar 头像')
    assert.strictEqual(setJs.includes("Date.now() + '.png'"), false, 'set.js 不得再写死 .png 后缀')
  })

  await t.test('3. chooseAndUploadAvatar 运行时模拟：GIF动图完整保留扩展名与返回 fileID', async () => {
    const { chooseAndUploadAvatar } = require('../miniprogram/utils/avatar-uploader.js')
    let cloudPathSaved = ''

    global.wx = {
      chooseMedia({ count, mediaType, sizeType, success }) {
        assert.equal(count, 1)
        assert.deepEqual(sizeType, ['original'])
        success({
          tempFiles: [{
            tempFilePath: 'wxfile://my_cool_avatar.GIF',
            size: 1024 * 300 // 300KB <= 512KB
          }]
        })
      },
      showLoading() {},
      hideLoading() {},
      showToast() {},
      cloud: {
        uploadFile({ cloudPath, filePath, success }) {
          cloudPathSaved = cloudPath
          success({ fileID: 'cloud://prod-env/userphoto/user_123.gif' })
        }
      }
    }

    const res = await chooseAndUploadAvatar({
      prefix: 'user_',
      folder: 'userphoto'
    })

    assert.ok(res, '应成功返回')
    assert.equal(res.fileID, 'cloud://prod-env/userphoto/user_123.gif')
    assert.equal(res.ext, 'gif')
    assert.ok(cloudPathSaved.endsWith('.gif'), `云端路径必须包含正确的 .gif 后缀: ${cloudPathSaved}`)
  })

  await t.test('4. chooseAndUploadAvatar 运行时模拟：体积超限拦截 (大于8MB)', async () => {
    const { chooseAndUploadAvatar } = require('../miniprogram/utils/avatar-uploader.js')
    let toastShown = ''

    global.wx = {
      chooseMedia({ success }) {
        success({
          tempFiles: [{
            tempFilePath: 'wxfile://too_large_avatar.gif',
            size: 1024 * 1024 * 10 // 10MB
          }]
        })
      },
      showLoading() {},
      hideLoading() {},
      showToast({ title }) {
        toastShown = title
      },
      cloud: {
        uploadFile() {
          assert.fail('超限文件绝不应该触发云存储上传')
        }
      }
    }

    await assert.rejects(
      async () => {
        await chooseAndUploadAvatar()
      },
      /FILE_TOO_LARGE/,
      'GIF 超过 512KB 必须抛出异常拦截'
    )

    assert.equal(toastShown, '动图头像不能超过512KB')
  })

  await t.test('5. 用户取消选图时安全返回 null 不抛异常阻断流程', async () => {
    const { chooseAndUploadAvatar } = require('../miniprogram/utils/avatar-uploader.js')

    global.wx = {
      chooseMedia({ fail }) {
        fail({ errMsg: 'chooseMedia:fail cancel' })
      }
    }

    const res = await chooseAndUploadAvatar()
    assert.equal(res, null, '用户取消选图时应安全返回 null')
  })
})
