const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const projectRoot = path.resolve(__dirname, '..')
const plate2Wxml = fs.readFileSync(path.join(projectRoot, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8')
const plate2Wxss = fs.readFileSync(path.join(projectRoot, 'miniprogram/pages/plate2/plate2.wxss'), 'utf8')
const customModalWxml = fs.readFileSync(path.join(projectRoot, 'miniprogram/components/custom-modal/custom-modal.wxml'), 'utf8')
const customModalWxss = fs.readFileSync(path.join(projectRoot, 'miniprogram/components/custom-modal/custom-modal.wxss'), 'utf8')

test('1. 旧版废弃 <modal> 标签与 .imagetc 样式已从 plate2 彻底移除', () => {
  assert.ok(!plate2Wxml.includes('<modal'), 'plate2.wxml 严禁残留微信已废弃的 <modal> 标签')
  assert.ok(!plate2Wxml.includes('modalHidden111'), 'plate2.wxml 严禁残留 modalHidden111 遗留字段')
  assert.ok(!plate2Wxml.includes('imagetc'), 'plate2.wxml 严禁残留 imagetc 遗留类名')
  assert.ok(!plate2Wxss.includes('.imagetc'), 'plate2.wxss 严禁残留 .imagetc 负边距 hack 样式')
})

test('2. custom-modal 组件已扩展支持 imageUrl 图片与二维码展示模式', () => {
  // WXML
  assert.ok(customModalWxml.includes('custom-dialog-image-wrapper'), 'custom-modal.wxml 必须包含图片外包容器')
  assert.ok(customModalWxml.includes('wx:if="{{imageUrl}}"'), '必须根据 imageUrl 条件渲染图片')
  assert.ok(customModalWxml.includes('show-menu-by-longpress="true"'), '图片节点必须支持长按识别二维码/保存菜单')
  assert.ok(customModalWxml.includes('mode="widthFix"'), '图片应为 widthFix 保持自适应比例')

  // WXSS
  assert.ok(customModalWxss.includes('.custom-dialog-image-wrapper'), 'custom-modal.wxss 必须定义图片容器样式')
  assert.ok(customModalWxss.includes('.custom-dialog-image'), 'custom-modal.wxss 必须定义图片自适应尺寸')
  assert.ok(customModalWxss.includes('theme-dark .custom-dialog-image-wrapper'), 'custom-modal.wxss 必须适配暗黑模式底色')
})

test('3. plate2.js 的 noticet 点击群聊弹窗逻辑完全由 custom-modal 接管', async () => {
  let capturedPageConfig = null
  const origPage = global.Page
  const origGetApp = global.getApp
  global.getApp = () => ({ userInfo: {}, heishiweixin: '' })
  global.Page = (cfg) => { capturedPageConfig = cfg }

  // 清除 plate2.js require 缓存
  const plate2JsPath = path.join(projectRoot, 'miniprogram/pages/plate2/plate2.js')
  delete require.cache[plate2JsPath]
  require(plate2JsPath)
  global.Page = origPage

  assert.ok(capturedPageConfig, 'plate2.js 必须正常通过 Page 注册')
  assert.equal(capturedPageConfig.data.modalHidden111, undefined, 'data 中已无 modalHidden111 废弃状态')
  assert.equal(capturedPageConfig.data.cancelanniu, undefined, 'data 中已无 cancelanniu 废弃状态')
  assert.equal(typeof capturedPageConfig.noticet, 'function', '必须具备 noticet 方法')
  assert.equal(typeof capturedPageConfig.modalConfirm, 'undefined', '废弃的 modalConfirm 方法已移除')

  // Case A: 未配置群聊图片时给出 Toast 提示
  let toastMsg = ''
  global.wx = {
    showToast: (opts) => { toastMsg = opts && opts.title }
  }
  const pageInstanceWithoutImg = {
    data: { heishiweixin: '' },
    noticet: capturedPageConfig.noticet,
    _openGroupChatModal: capturedPageConfig._openGroupChatModal
  }
  await pageInstanceWithoutImg.noticet()
  assert.equal(toastMsg, '暂未配置校内群聊二维码')

  // Case B: 配置了群聊图片时，调用 #custom-modal 的 openDrawer 展现极简半屏群聊图片
  let modalOpened = false
  let modalArgs = null
  const pageInstanceWithImg = {
    data: { heishiweixin: 'https://example.com/group-qr.png' },
    selectComponent(selector) {
      if (selector === '#custom-modal') {
        return {
          openDrawer(opts) {
            modalOpened = true
            modalArgs = opts
            return Promise.resolve({ confirm: true })
          },
          openModal(opts) {
            modalOpened = true
            modalArgs = opts
            return Promise.resolve({ confirm: true })
          }
        }
      }
      return null
    },
    noticet: capturedPageConfig.noticet,
    _openGroupChatModal: capturedPageConfig._openGroupChatModal
  }
  await pageInstanceWithImg.noticet()
  assert.equal(modalOpened, true, '必须成功调用 custom-modal.openDrawer')
  assert.equal(modalArgs.title, '', '极简半屏弹窗无标题')
  assert.equal(modalArgs.content, '', '极简半屏弹窗无文字提示')
  assert.equal(modalArgs.imageUrl, 'https://example.com/group-qr.png')
  assert.equal(modalArgs.showClose, false, '无需关闭叉叉按钮')
  assert.equal(modalArgs.showFooter, false, '无需底部按钮')

  // Case C: 当 heishiweixin 为空但学校配置了 communityQrCode 时自动读取
  const { setSchoolCatalog } = require('../miniprogram/config/schools')
  setSchoolCatalog([{
    id: 'test_school',
    name: '测试大学',
    status: 'active',
    communityQrCode: 'https://example.com/school-community.png'
  }])
  let schoolModalOpened = false
  let schoolModalArgs = null
  const pageInstanceWithSchool = {
    data: { heishiweixin: '', ss_xx: { schoolId: 'test_school' } },
    setData(update) { Object.assign(this.data, update) },
    selectComponent(selector) {
      if (selector === '#custom-modal') {
        return {
          openDrawer(opts) {
            schoolModalOpened = true
            schoolModalArgs = opts
            return Promise.resolve({ confirm: true })
          },
          openModal(opts) {
            schoolModalOpened = true
            schoolModalArgs = opts
            return Promise.resolve({ confirm: true })
          }
        }
      }
      return null
    },
    noticet: capturedPageConfig.noticet,
    _openGroupChatModal: capturedPageConfig._openGroupChatModal
  }
  await pageInstanceWithSchool.noticet()
  assert.equal(schoolModalOpened, true, '必须成功读取学校专属 communityQrCode')
  assert.equal(schoolModalArgs.imageUrl, 'https://example.com/school-community.png')
  assert.equal(pageInstanceWithSchool.data.heishiweixin, 'https://example.com/school-community.png')

  // Case D: 冷启动场景（内存无数据），异步向云端检索兜底并自动弹出
  const schoolService = require('../miniprogram/services/school-service')
  // 模拟微信云数据库
  global.wx.cloud = {
    database: () => ({
      collection: (col) => ({
        doc: (id) => ({
          get: async () => ({
            data: {
              _id: 'cold_school',
              id: 'cold_school',
              name: '冷启动大学',
              status: 'active',
              communityQrCode: 'https://example.com/cold-start-qr.png'
            }
          })
        })
      })
    })
  }

  let coldModalOpened = false
  let coldModalArgs = null
  const pageInstanceColdStart = {
    data: { heishiweixin: '', ss_xx: { schoolId: 'cold_school' } },
    setData(update) { Object.assign(this.data, update) },
    selectComponent(selector) {
      if (selector === '#custom-modal') {
        return {
          openDrawer(opts) {
            coldModalOpened = true
            coldModalArgs = opts
            return Promise.resolve({ confirm: true })
          },
          openModal(opts) {
            coldModalOpened = true
            coldModalArgs = opts
            return Promise.resolve({ confirm: true })
          }
        }
      }
      return null
    },
    noticet: capturedPageConfig.noticet,
    _openGroupChatModal: capturedPageConfig._openGroupChatModal
  }

  await pageInstanceColdStart.noticet()
  assert.equal(coldModalOpened, true, '冷启动异步拉取成功后必须自动呼出弹窗')
  assert.equal(coldModalArgs.imageUrl, 'https://example.com/cold-start-qr.png')
  assert.equal(pageInstanceColdStart.data.heishiweixin, 'https://example.com/cold-start-qr.png')

  global.getApp = origGetApp
})

test('4. schoolService.getSchoolById 提供三级降级缓存与云端回写机制', async () => {
  const schoolService = require('../miniprogram/services/school-service')
  const { getSchool, setSchoolCatalog } = require('../miniprogram/config/schools')

  setSchoolCatalog([{
    id: 'test_school',
    name: '测试大学',
    status: 'active',
    communityQrCode: 'https://example.com/school-community.png'
  }], true)

  // Case 1: 内存命中
  const cachedSchool = await schoolService.getSchoolById('test_school')
  assert.ok(cachedSchool)
  assert.equal(cachedSchool.id, 'test_school')
  assert.equal(cachedSchool.communityQrCode, 'https://example.com/school-community.png')

  // Case 2: 内存未命中但云端存在，自动格式化并回写内存
  global.wx.cloud = {
    database: () => ({
      collection: () => ({
        doc: (id) => ({
          get: async () => ({
            data: {
              _id: 'cloud_school_99',
              name: '云端大学',
              status: 'active',
              communityQrCode: 'https://example.com/cloud-qr.png'
            }
          })
        })
      })
    })
  }

  const fetched = await schoolService.getSchoolById('cloud_school_99')
  assert.ok(fetched)
  assert.equal(fetched.id, 'cloud_school_99')
  assert.equal(fetched.name, '云端大学')
  assert.equal(fetched.communityQrCode, 'https://example.com/cloud-qr.png')

  // 验证是否已成功回写至内存 getSchool()
  const inMemory = getSchool('cloud_school_99')
  assert.ok(inMemory, '云端拉取后必须自动注入内存 schoolCatalog')
  assert.equal(inMemory.communityQrCode, 'https://example.com/cloud-qr.png')
})
