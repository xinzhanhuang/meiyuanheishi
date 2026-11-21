const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('马甲管理弹窗与创建新马甲弹窗样式体系规范化与深色模式校验', () => {
  const commonWxssPath = path.join(__dirname, '../miniprogram/styles/common.wxss')
  const commonWxss = fs.readFileSync(commonWxssPath, 'utf8')

  // 0. 遮罩层规范：绝对不能包含粗暴的 [class*="-mask"] 全局属性选择器，以免误伤含有 mask 的业务组件
  assert.ok(!commonWxss.includes('[class*="-mask"]'), '绝不能包含 [class*="-mask"]，以免污染马甲组件')

  // 1. 马甲管理抽屉弹窗中的删除按钮 (.delete-mask-btn)
  // 必须拥有显式背景色与圆角胶囊样式，杜绝生硬发黑底块
  assert.ok(commonWxss.includes('.delete-mask-btn'), '必须定义 .delete-mask-btn')
  assert.ok(commonWxss.includes('#fff1f0'), '删除按钮浅色模式下必须具备浅粉红底色 #fff1f0')
  assert.ok(commonWxss.includes('#ffa39e') || commonWxss.includes('#ffccc7'), '删除按钮必须具备边框')
  assert.ok(commonWxss.includes('border-radius'), '删除按钮必须具备圆角胶囊')

  // 1.1 身份卡片中标签防挤压规范：必须设置 flex-shrink: 0 与 white-space: nowrap
  assert.ok(commonWxss.includes('.identity-tag'), '必须定义 .identity-tag')
  assert.ok(commonWxss.includes('flex-shrink: 0'), '身份标签必须设置 flex-shrink: 0 防长昵称挤压变形')
  assert.ok(commonWxss.includes('white-space: nowrap'), '身份标签必须设置 white-space: nowrap 防折行')

  // 2. 马甲管理抽屉弹窗中的“+ 获取新马甲”按钮 (.create-mask-trigger-btn)
  // 必须拥有浅蓝卡片底色，并且其文字与图标子节点必须锁定透明背景，消除局部深色块阴影
  assert.ok(commonWxss.includes('.create-mask-trigger-btn'), '必须定义 .create-mask-trigger-btn')
  assert.ok(commonWxss.includes('#f4f8ff'), '触发按钮必须具备浅蓝底色 #f4f8ff')
  assert.ok(commonWxss.includes('.create-mask-trigger-plus'), '必须具备加号样式')
  assert.ok(commonWxss.includes('.create-mask-trigger-text'), '必须具备文字样式')
  assert.ok(commonWxss.includes('background: transparent'), '按钮内文本必须声明透明背景以防黑块阴影污染')

  // 3. 创建新马甲居中弹窗 (.create-mask-modal-dialog)
  // 浅色模式必须锁定纯白底色 #ffffff 与高对比度文字，所有容器必须强制绑定同色背景消除泛灰阴影
  assert.ok(commonWxss.includes('.create-mask-modal-dialog'), '必须定义 .create-mask-modal-dialog')
  assert.ok(commonWxss.includes('.create-mask-modal-title'), '必须定义弹窗标题')
  assert.ok(commonWxss.includes('.create-mask-avatar-wrapper'), '必须定义头像区域')
  assert.ok(commonWxss.includes('.create-mask-modal-actions'), '必须定义操作栏容器')
  assert.ok(commonWxss.includes('.create-mask-input'), '必须定义昵称输入框')
  assert.ok(commonWxss.includes('.create-mask-btn'), '必须定义弹窗按钮')

  // 4. 深色模式暗黑全量适配 (.theme-dark)
  // 必须具备明确的黑曜石深色背景与亮白文字适配，杜绝黑底黑字看不清
  assert.ok(commonWxss.includes('.theme-dark .identity-sheet-dialog'), '深色模式下抽屉必须适配')
  assert.ok(commonWxss.includes('.theme-dark .create-mask-modal-dialog'), '深色模式下居中弹窗必须适配')
  assert.ok(commonWxss.includes('.theme-dark .create-mask-modal-title'), '深色模式下标题必须高亮适配')
  assert.ok(commonWxss.includes('.theme-dark .create-mask-avatar-wrapper'), '深色模式下头像容器必须适配')
  assert.ok(commonWxss.includes('.theme-dark .create-mask-input'), '深色模式下输入框必须适配')
  assert.ok(commonWxss.includes('.theme-dark .create-mask-trigger-btn'), '深色模式下新建按钮必须适配')
  assert.ok(commonWxss.includes('.theme-dark .delete-mask-btn'), '深色模式下删除按钮必须适配')
})

test('复用页面 (user-home, post, plate2) 马甲弹窗模板完整性校验', () => {
  const pages = [
    'miniprogram/pages/user-home/user-home.wxml',
    'miniprogram/package-post/pages/post/post.wxml',
    'miniprogram/pages/plate2/plate2.wxml'
  ]

  for (const relPath of pages) {
    const fullPath = path.join(__dirname, '..', relPath)
    const content = fs.readFileSync(fullPath, 'utf8')
    assert.ok(content.includes('identity-sheet-dialog'), `${relPath} 必须包含 identity-sheet-dialog`)
    assert.ok(content.includes('delete-mask-btn'), `${relPath} 必须包含 delete-mask-btn`)
    assert.ok(content.includes('create-mask-trigger-btn'), `${relPath} 必须包含 create-mask-trigger-btn`)
    assert.ok(content.includes('create-mask-modal-dialog'), `${relPath} 必须包含 create-mask-modal-dialog`)
  }
})
