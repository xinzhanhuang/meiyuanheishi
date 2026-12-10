/**
 * tests/cloud-image-resolution-and-sheet.test.js
 * 验证 cloud:// 图片云存储路径在 custom-modal 及 plate2 中的解析防 500 机制，
 * 以及 school-home 公告弹窗升级为半屏弹窗 (Bottom Sheet)。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('1. custom-modal.js 具备 _resolveCloudUrl 并能将 cloud:// 安全解析为 tempFileURL', async () => {
  let capturedComponent = null
  const origComponent = global.Component
  global.Component = (opts) => { capturedComponent = opts }

  try {
    delete require.cache[require.resolve('../miniprogram/components/custom-modal/custom-modal.js')]
    require('../miniprogram/components/custom-modal/custom-modal.js')

    assert.ok(capturedComponent)
    assert.equal(typeof capturedComponent.methods._resolveCloudUrl, 'function')

    // Mock global wx.cloud
    let requestedList = null
    global.wx = {
      cloud: {
        getTempFileURL: async ({ fileList }) => {
          requestedList = fileList
          return {
            fileList: [
              { fileID: fileList[0], tempFileURL: 'https://746a-cloudbase-fake.tcb.qcloud.la/test.png' }
            ]
          }
        }
      }
    }

    const compInstance = {
      data: { isDark: false, visible: false },
      _nextSession: capturedComponent.methods._nextSession,
      _clearCloseTimer: capturedComponent.methods._clearCloseTimer,
      syncTheme: capturedComponent.methods.syncTheme,
      _resolveCloudUrl: capturedComponent.methods._resolveCloudUrl,
      _computeDialogTopStyle: capturedComponent.methods._computeDialogTopStyle,
      setData(update, cb) {
        Object.assign(this.data, update)
        if (typeof cb === 'function') cb()
      }
    }

    // 1. 普通 https 链接不走 getTempFileURL
    const httpsRes = await compInstance._resolveCloudUrl('https://example.com/qr.png')
    assert.equal(httpsRes, 'https://example.com/qr.png')

    // 2. cloud:// 链接自动换取 tempFileURL
    const cloudRes = await compInstance._resolveCloudUrl('cloud://test-env/image.png')
    assert.equal(cloudRes, 'https://746a-cloudbase-fake.tcb.qcloud.la/test.png')
    assert.deepEqual(requestedList, ['cloud://test-env/image.png'])

    // 3. 测试 openModal 传入 cloud:// 时初次 setData 设为空防 500，并在完成后更新为 tempFileURL
    let setDataCallCount = 0
    let recordedImageUrls = []
    compInstance.setData = function(update, cb) {
      setDataCallCount++
      if (update.imageUrl !== undefined) {
        recordedImageUrls.push(update.imageUrl)
      }
      Object.assign(this.data, update)
      if (typeof cb === 'function') cb()
    }

    const modalPromise = capturedComponent.methods.openModal.call(compInstance, {
      title: '校内群聊',
      imageUrl: 'cloud://test-env/image.png'
    })

    // 初始防止 500 为 ''
    assert.equal(recordedImageUrls[0], '')

    // 等待异步 promise 解析完成
    await new Promise(r => setTimeout(r, 50))
    // 最终更新为 https 链接
    assert.ok(recordedImageUrls.includes('https://746a-cloudbase-fake.tcb.qcloud.la/test.png'))

    // 模拟点击确认关闭弹窗，使 modalPromise 正常 resolve
    if (typeof compInstance.data._resolve === 'function') {
      compInstance.data._resolve({ confirm: true })
    }
    await modalPromise
  } finally {
    global.Component = origComponent
    delete global.wx
  }
})

test('2. plate2.js _openGroupChatModal 安全呼出极简半屏抽屉弹窗', async () => {
  const plate2Content = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.js'), 'utf-8')
  assert.ok(plate2Content.includes('_openGroupChatModal(imageUrl)'), '必须支持 _openGroupChatModal')
  assert.ok(plate2Content.includes('modalComp.openDrawer'), '优先调用 openDrawer 打开半屏弹窗')
  assert.ok(plate2Content.includes('showClose: false'), '无关闭叉叉按钮')
  assert.ok(plate2Content.includes('showFooter: false'), '无底部按钮')
})

test('3. custom-modal.wxml 支持半屏抽屉顶部单小横杠与纯图片展示', async () => {
  const modalWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/custom-modal/custom-modal.wxml'), 'utf-8')
  assert.ok(modalWxml.includes('sheet-drag-handle'), '顶部包含小横杠样式')
  assert.ok(modalWxml.includes('custom-drawer-image-wrapper'), '半屏模式支持图片二维码展示')
  assert.ok(modalWxml.includes('drawer-body-pure-image'), '支持纯图片无标题模式样式')
})

test('4. school-home.wxml 公告弹窗升级为半屏弹窗 (Bottom Sheet)', async () => {
  const wxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/school-home/school-home.wxml'), 'utf-8')
  
  // 必须使用半屏弹窗结构
  assert.ok(wxml.includes('class="apply-sheet-container"'), '使用半屏弹窗容器')
  assert.ok(wxml.includes('class="apply-sheet-dialog"'), '使用半屏弹窗主体')
  assert.ok(wxml.includes('class="apply-sheet-header"'), '包含半屏弹窗顶部头部')
  assert.ok(wxml.includes('show-menu-by-longpress="true"'), '图片支持长按识别')
  assert.ok(wxml.includes('bindtap="closeAnnouncementModal"'), '点击半屏遮罩与底部按钮可关闭')
})

test('5. school-home 校园社群二维码左右拉满、上下自适应并支持直接长按识别 (免去多余弹窗)', async () => {
  const wxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/school-home/school-home.wxss'), 'utf-8')
  assert.ok(wxss.includes('width: 100%'), 'community-code 宽度左右拉满')

  const wxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/school-home/school-home.wxml'), 'utf-8')
  assert.ok(wxml.includes('community-code" src="{{communityQrCode}}" mode="widthFix"'), '采用 mode="widthFix" 上下自适应')
  assert.ok(wxml.includes('show-menu-by-longpress="true"'), '支持长按直接识别')
  assert.ok(!wxml.includes('bindtap="previewCommunity"'), '已移除多余的点击弹窗事件')

  const js = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/school-home/school-home.js'), 'utf-8')
  assert.ok(!js.includes('previewCommunity()'), '已彻底清理废弃的 previewCommunity 函数')
})

