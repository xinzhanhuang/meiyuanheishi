const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('Post 发帖页面 UI 2.0 优化与派单隔离专项测试', async (t) => {
  const wxmlPath = path.resolve(__dirname, '../miniprogram/package-post/pages/post/post.wxml')
  const wxssPath = path.resolve(__dirname, '../miniprogram/package-post/pages/post/post.wxss')

  const wxml = fs.readFileSync(wxmlPath, 'utf8')
  const wxss = fs.readFileSync(wxssPath, 'utf8')

  await t.test('1. 发帖页面 WXML 关键事件与表单绑定完整保留', () => {
    // 检查核心表单提交与输入绑定
    assert.match(wxml, /bindsubmit="tijiao"/, '表单提交事件 tijiao 必须保留')
    assert.match(wxml, /name="wbnr"/, '正文 textarea name 属性必须保留')
    assert.match(wxml, /bindinput="wbnr"/, '正文输入事件 bindinput="wbnr" 必须保留')
    assert.match(wxml, /value=['"]\{\{wbnr\}\}['"]/, '正文 value 绑定必须保留')
    assert.match(wxml, /maxlength="599"/, '正文字数上限 599 必须保留')

    // 检查图片操作事件
    assert.match(wxml, /bindtap="chooseImg"/, '选图事件 bindtap="chooseImg" 必须保留')
    assert.match(wxml, /bindtap="deleteImg"/, '删图事件 bindtap="deleteImg" 必须保留')
    assert.match(wxml, /data-index=['"]\{\{index0\}\}['"]/, '删图索引 dataset 传递必须保留')

    // 检查投票操作事件
    assert.match(wxml, /bindtap="votebutton"/, '投票开关 bindtap="votebutton" 必须保留')
    assert.match(wxml, /bindinput="bindInput"/, '投票选项输入事件 bindinput="bindInput" 必须保留')
    assert.match(wxml, /bindtap="addVoteOption"/, '添加投票选项事件 bindtap="addVoteOption" 必须保留')
    assert.match(wxml, /bindtap="deleteVoteOption"/, '删除投票选项事件 bindtap="deleteVoteOption" 必须保留')

    // 检查身份切换与发布按钮
    assert.match(wxml, /bindtap="openIdentitySheet"/, '身份切换弹窗入口 bindtap="openIdentitySheet" 必须保留')
    assert.match(wxml, /form-type="submit"/, '发布按钮 form-type="submit" 必须保留')
  })

  await t.test('2. 发帖模式视觉优化专有类名生效且派单结构零破坏', () => {
    // 顶部提示保留原来默认风格
    assert.match(wxml, /class="notice-bar-default"/, '顶部提示条必须保留原版 notice-bar-default 类名')

    // 发帖模式专有类名与朵朵图标复用
    assert.match(wxml, /icon_add_pic\.png/, '图片按钮必须复用朵朵 icon_add_pic.png 图标')
    assert.match(wxml, /icon_vote\.png/, '未激活投票按钮必须复用朵朵 icon_vote.png 图标')
    assert.match(wxml, /icon_vote_on\.png/, '已激活投票按钮必须复用朵朵 icon_vote_on.png 图标')
    assert.match(wxml, /<view bindtap="chooseImg" wx:if="\{\{neworder\}\}">\s*<text class="upload-text">图片<\/text><\/view>/, '发帖模式必须去掉“图片”文字，仅派单模式保留')
    assert.doesNotMatch(wxml, /<text class="vote-text">/, '发帖模式必须去掉“投票”文字')

    // 主内容输入与图片网格、发布按钮专有类
    assert.match(wxml, /post-desc-section/, '输入区域发帖专有类必须存在')
    assert.match(wxml, /post-textarea-box/, '卡片化文本框发帖专有类必须存在')
    assert.match(wxml, /post-image-grid/, '图片九宫格发帖专有类必须存在')
    assert.match(wxml, /(duo-vote-module-container|vote-box-post)/, '投票卡片发帖专有类必须存在')
    assert.match(wxml, /submitsend-post/, '发布按钮发帖专有类必须存在')

    // 发帖提交直接唤起订阅并进入发布流程（不再弹二次确认弹窗）
    const jsContent = [
      '../miniprogram/package-post/pages/post/post.js',
      '../miniprogram/package-post/utils/post-submit-flow.js',
      '../miniprogram/package-post/utils/post-image-flow.js'
    ].map(rel => fs.readFileSync(path.resolve(__dirname, rel), 'utf8')).join('\n')
    assert.match(jsContent, /publishSchoolName/, '发帖页仍保留 publishSchoolName 状态')
    assert.match(jsContent, /Promise\.resolve\(subPromise\)/, '点击发布后应等待订阅完成再触发 tijiao2 提交')

    // 派单字段与结构完全未被破坏
    assert.match(wxml, /name="lianxi"/, '派单联系电话字段保留')
    assert.match(wxml, /name="weixin"/, '派单微信号字段保留')
    assert.match(wxml, /name="starPOINT"/, '派单起点字段保留')
    assert.match(wxml, /name="endPOINT"/, '派单终点字段保留')
    assert.match(wxml, /name="ordertitle"/, '派单标题字段保留')
    assert.match(wxml, /name="jg"/, '派单赏金字段保留')
    assert.match(wxml, /notice-bar-warning/, '派单警告条样式类保留')
  })

  await t.test('3. WXSS 样式定义满足视觉升级与品牌色规范', () => {
    // 品牌色使用：梅院蓝与渐变
    assert.match(wxss, /#384f8f/, '发布按钮与重点高亮必须使用梅院品牌主色 #384f8f')
    assert.match(wxss, /\.submitsend\.submitsend-post/, '发帖专有发布按钮样式必须正确定义')

    // 严禁旧版荧光绿字体污染发帖按钮
    const postSubmitBlock = wxss.substring(wxss.indexOf('.submitsend.submitsend-post'))
    assert.doesNotMatch(postSubmitBlock, /#29f700/, '发帖发布按钮绝不能带有旧版荧光绿')

    // 九宫格 1:1 自适应比例
    assert.match(wxss, /padding-bottom:\s*100%/, '九宫格必须采用 1:1 自适应 padding-bottom 保证各屏幕对齐')

    // 底部安全区适配
    assert.match(wxss, /env\(safe-area-inset-bottom\)/, '底部操作栏必须适配全面屏底部安全区')

    // 派单基础样式保留
    assert.match(wxss, /\.oderdetail/, '派单详情基础类保留')
    assert.match(wxss, /\.section-container/, '派单分段容器基础类保留')
  })

  await t.test('4. WXML 标签必须 100% 严格平衡且无缺失闭合标签', () => {
    const tagRe = /<!--[\s\S]*?-->|<(\/)?([a-zA-Z0-9_-]+)((?:\s+[^>]*?)?)(\/)?>/g
    let m
    const stack = []
    const lines = wxml.split('\n')

    function getLine(idx) {
      let count = 0
      for (let i = 0; i < lines.length; i++) {
        count += lines[i].length + 1
        if (count > idx) return i + 1
      }
      return lines.length
    }

    const errors = []
    while ((m = tagRe.exec(wxml)) !== null) {
      if (m[0].startsWith('<!--')) continue
      const isClosing = m[1] === '/'
      const tagName = m[2]
      const isSelf = m[4] === '/'
      const line = getLine(m.index)

      if (isSelf) continue

      if (isClosing) {
        if (stack.length === 0) {
          errors.push(`Extra closing tag </${tagName}> at line ${line}`)
        } else {
          const top = stack.pop()
          if (top.tagName !== tagName) {
            errors.push(`Tag mismatch at line ${line}: expected </${top.tagName}> (opened at ${top.line}), but got </${tagName}>`)
          }
        }
      } else {
        stack.push({ tagName, line })
      }
    }

    if (stack.length > 0) {
      errors.push(`Unclosed tags: ${stack.map(s => `<${s.tagName}> at line ${s.line}`).join(', ')}`)
    }

    assert.deepEqual(errors, [], `WXML 必须没有任何未闭合或不匹配的标签错误: ${errors.join('; ')}`)
  })

  await t.test('5. 朵朵 1:1 发帖页面全新布局与工具栏全要素验证', () => {
    // 1. 顶部板块选择栏与分割横杆
    assert.match(wxml, /duo-post-topic-bar/, '顶部板块选择栏容器类名必须存在')
    assert.match(wxml, /duo-post-menu-icon/, '顶部板块三条杠菜单图标必须存在')
    assert.match(wxml, /duo-post-divider/, '板块下方浅灰分割横杆必须存在')
    assert.match(wxml, /板块格式说明/, '板块格式说明副标题必须保留')

    // 2. 主内容区域两列排布：左侧正文，右侧马甲与浅灰工具长条
    assert.match(wxml, /duo-post-main-row/, '正文与右侧栏的主行容器必须存在')
    assert.match(wxml, /duo-post-textarea/, '左侧主正文输入框 textarea 类名必须存在')
    assert.match(wxml, /placeholder="在此处输入正文"/, '正文 placeholder 必须对齐朵朵文案')
    assert.match(wxml, /duo-post-aside-col/, '右侧工具栏容器类名必须存在')
    assert.match(wxml, /duo-avatar-btn/, '右侧圆形马甲头像切换按钮必须存在')
    assert.match(wxml, /duo-vertical-capsule/, '右侧浅灰长条胶囊功能区必须存在')

    // 3. 复用朵朵工具条 4 个功能图标：定位、投票、表情、抽奖（替换无用麦克风）
    assert.match(wxml, /icon_position\.png/, '右侧功能区必须包含朵朵定位图标')
    assert.match(wxml, /icon_face(_on)?\.png/, '右侧功能区必须包含朵朵表情图标')
    assert.match(wxml, /icon_gift(_on)?\.png/, '右侧功能区必须包含朵朵抽奖/礼物图标')
    assert.match(wxml, /icon_vote(_on)?\.png/, '右侧功能区必须包含朵朵投票图标')

    // 4. 正文下方媒体添加区：单虚线方框仅添加照片，无添加视频
    assert.match(wxml, /duo-media-dash-row/, '媒体虚线方框行容器必须存在')
    assert.match(wxml, /添加照片/, '媒体方框中必须包含“添加照片”文案')
    assert.match(wxml, /duo-dash-box-single/, '必须使用单照片虚线框类名')
    assert.doesNotMatch(wxml, /添加视频/, '发帖页面中不得包含“添加视频”功能')
    assert.doesNotMatch(wxml, /icon_add_video\.png/, '发帖页面中不得引用添加视频图标')

    // 5. 底部固定发布大按钮 (Fixed at bottom，不随页面滑动)
    assert.match(wxml, /duo-post-bottom-placeholder/, '底部必须包含防止内容遮挡的占位符')
    assert.match(wxml, /duo-large-publish-btn/, '底部大号圆角发布按钮类名必须存在')
    assert.match(wxss, /\.duo-post-footer-bar\s*\{[^}]*position:\s*fixed/s, '底部发布栏必须使用 position: fixed 固定在视口底部')
    assert.match(wxss, /\.duo-large-publish-btn/, '底部发布大按钮样式必须正确定义')

    // 6. 右侧工具栏垂直严格同轴对齐
    assert.match(wxss, /\.duo-post-aside-col\s*\.duo-capsule-item[^}]*margin:\s*0/s, '胶囊子项必须清除任何外边距干扰保证居中')
  })

  await t.test('6. 派单底部栏图标与类型字体大小调整', () => {
    // 检查派单发图图标已替换为 duo_icon_image.png
    assert.match(wxml, /src="\/images\/icon\/duo_icon_image\.png"/, '派单发图图标必须使用 /images/icon/duo_icon_image.png')
    assert.doesNotMatch(wxml, /src="\/images\/上传图\.png"/, '旧的 上传图.png 必须被替换')

    // 检查派单类型文字大小对齐其他标题
    assert.match(wxss, /\.type-value\s*\{[^}]*font-size:\s*28rpx/, '请选择派单类型的字体必须调整为 28rpx 与其他标题一致')
    assert.match(wxss, /\.type-label\s*\{[^}]*font-size:\s*28rpx/, '类型标签的字体必须为 28rpx')

    // 检查派单底部栏样式升级与安全区适配
    assert.match(wxss, /\.input-panel\.input-panel-bottom\s*\{[^}]*safe-area-inset-bottom/, '派单底部栏必须适配安全区')
    assert.match(wxss, /\.input-panel\.input-panel-bottom\s*\{[^}]*flex-direction:\s*row\s*!important/, '派单底部栏必须强制为 row 防止被全局评论输入框样式覆盖')
    assert.match(wxss, /\.submit-btn-wrapper-new\s+\.submitsend/, '派单发布按钮必须具备现代胶囊样式')
  })
})
