const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const projectRoot = path.resolve(__dirname, '..')
const schoolHomeWxml = fs.readFileSync(path.join(projectRoot, 'miniprogram/pages/school-home/school-home.wxml'), 'utf8')
const schoolHomeWxss = fs.readFileSync(path.join(projectRoot, 'miniprogram/pages/school-home/school-home.wxss'), 'utf8')

test('1. school-home.wxml 公告弹窗包含图片/二维码展示节点并支持长按识别与点击预览', () => {
  assert.ok(schoolHomeWxml.includes('announcement-modal-image-wrap'), '必须包含 announcement-modal-image-wrap 图片容器')
  assert.ok(schoolHomeWxml.includes('announcement-modal-img'), '必须包含 announcement-modal-img 图片类名')
  assert.ok(schoolHomeWxml.includes('wx:if="{{activeAnnouncement.imageUrl}}"'), '必须根据 activeAnnouncement.imageUrl 条件渲染')
  assert.ok(schoolHomeWxml.includes('show-menu-by-longpress="true"'), '公告内图片必须支持长按识别二维码/保存')
  assert.ok(schoolHomeWxml.includes('bindtap="previewAnnouncementImage"'), '公告内图片必须支持点击放大预览')
})

test('2. school-home.wxss 包含公告图片样式规范', () => {
  assert.ok(schoolHomeWxss.includes('.announcement-modal-image-wrap'), '必须包含图片容器样式定义')
  assert.ok(schoolHomeWxss.includes('.announcement-modal-img'), '必须包含图片自适应宽度与圆角定义')
})

test('3. school-home.js viewAnnouncementDetail 解析 imageUrl 且 previewAnnouncementImage 正常触发', async () => {
  let capturedPage = null
  const origPage = global.Page
  const origGetApp = global.getApp
  global.getApp = () => ({ userInfo: {} })
  global.Page = (cfg) => { capturedPage = cfg }

  const jsPath = path.join(projectRoot, 'miniprogram/pages/school-home/school-home.js')
  delete require.cache[jsPath]
  require(jsPath)
  global.Page = origPage

  assert.ok(capturedPage, 'school-home.js 必须正常注册')
  assert.equal(typeof capturedPage.viewAnnouncementDetail, 'function', '必须具备 viewAnnouncementDetail 方法')
  assert.equal(typeof capturedPage.previewAnnouncementImage, 'function', '必须具备 previewAnnouncementImage 方法')

  // 测试查看公告详情时的字段解析
  const pageInstance = {
    data: {
      announcements: [
        {
          title: '官方校友群指引',
          content: '请扫码入群',
          imageUrl: 'cloud://group-qr.png',
          dateStr: '2026-11-19',
          publisherRoleTitle: '总部'
        }
      ],
      activeAnnouncement: null,
      showAnnouncementModal: false
    },
    setData(update) {
      Object.assign(this.data, update)
    },
    viewAnnouncementDetail: capturedPage.viewAnnouncementDetail,
    previewAnnouncementImage: capturedPage.previewAnnouncementImage
  }

  pageInstance.viewAnnouncementDetail({ currentTarget: { dataset: { index: 0 } } })
  assert.equal(pageInstance.data.showAnnouncementModal, true)
  assert.ok(pageInstance.data.activeAnnouncement)
  assert.equal(pageInstance.data.activeAnnouncement.title, '官方校友群指引')
  assert.equal(pageInstance.data.activeAnnouncement.imageUrl, 'cloud://group-qr.png')

  // 测试点击放大图片预览
  let previewUrls = null
  global.wx = {
    previewImage: (opts) => { previewUrls = opts && opts.urls }
  }
  await pageInstance.previewAnnouncementImage()
  assert.deepEqual(previewUrls, ['cloud://group-qr.png'])

  global.getApp = origGetApp
})
