const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');

test('社区规范: app.json 页面注册与 wd.wxml 菜单入口检查', () => {
  const appJsonPath = path.join(projectRoot, 'miniprogram/app.json');
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  assert.ok(
    appJson.pages.includes('pages/my/community-guidelines/community-guidelines'),
    'app.json 中必须包含社区规范页面路径'
  );

  const wdWxmlPath = path.join(projectRoot, 'miniprogram/pages/my/wd/wd.wxml');
  const wdWxmlContent = fs.readFileSync(wdWxmlPath, 'utf8');
  assert.match(
    wdWxmlContent,
    /community-guidelines/,
    'wd.wxml 必须包含社区规范的跳转链接'
  );
  assert.match(
    wdWxmlContent,
    /社区规范/,
    'wd.wxml 必须包含“社区规范”文本入口'
  );
});

test('社区规范: 页面完整性与核心条款适配检查', () => {
  const baseDir = path.join(projectRoot, 'miniprogram/pages/my/community-guidelines');
  const wxmlPath = path.join(baseDir, 'community-guidelines.wxml');
  const wxssPath = path.join(baseDir, 'community-guidelines.wxss');
  const jsPath = path.join(baseDir, 'community-guidelines.js');
  const jsonPath = path.join(baseDir, 'community-guidelines.json');

  assert.ok(fs.existsSync(wxmlPath), 'wxml 文件必须存在');
  assert.ok(fs.existsSync(wxssPath), 'wxss 文件必须存在');
  assert.ok(fs.existsSync(jsPath), 'js 文件必须存在');
  assert.ok(fs.existsSync(jsonPath), 'json 文件必须存在');

  const content = fs.readFileSync(wxmlPath, 'utf8');

  // 1. 品牌名称验证
  assert.match(content, /集美Hi市/, '必须使用集美Hi市品牌');
  assert.match(content, /集美Hi市团队/, '必须使用集美Hi市团队');
  assert.doesNotMatch(content, /朵朵校友圈/, '不应包含朵朵校友圈原文');
  assert.doesNotMatch(content, /朵朵团队/, '不应包含朵朵团队原文');

  // 2. 八大违规界定标题
  assert.match(content, /违反法律法规/, '必须包含第1部分：违反法律法规');
  assert.match(content, /违反校规/, '必须包含第2部分：违反校规');
  assert.match(content, /违反发帖要求/, '必须包含第3部分：违反发帖要求');
  assert.match(content, /不友善的行为/, '必须包含第4部分：不友善的行为');
  assert.match(content, /发布垃圾信息、广告信息/, '必须包含第5部分：发布垃圾信息、广告信息');
  assert.match(content, /发布色情低俗信息/, '必须包含第6部分：发布色情低俗信息');
  assert.match(content, /被禁止的违规闲置类别/, '必须包含第7部分：被禁止的违规闲置类别');
  assert.match(content, /其他被禁止的行为/, '必须包含第8部分：其他被禁止的行为');

  // 3. 业务适配检查
  assert.match(content, /对应分类或活动板块/, '必须适配活动板块，不可遗留未定义的攒局板块');
  assert.match(content, /频繁骚扰他人/, '必须适配骚扰他人，不可遗留未定义的私聊');

  // 4. 处罚机制与封禁等级检查（严格对齐现有 4 级实际管控功能）
  assert.match(content, /用户违反社区规范后的处理/, '必须包含违规后的处理流程');
  assert.match(content, /1 级管控/, '必须包含1级管控');
  assert.match(content, /2 级管控/, '必须包含2级管控');
  assert.match(content, /3 级管控/, '必须包含3级管控');
  assert.match(content, /4 级管控/, '必须包含4级管控');
  assert.match(content, /禁止发布帖子与派单/, '必须包含禁止发帖派单');
  assert.match(content, /全平台封禁/, '必须包含全平台封禁说明');
  assert.match(content, /不会仅因多人举报自动封禁账号/, '必须明确不因多人举报自动封号');
  assert.match(content, /永久封禁/, '必须包含永久封禁时长档位');
  assert.match(content, /申诉/, '必须包含用户申诉权利说明');
  assert.match(content, /最终解释权/, '必须包含保留最终解释权声明');
});
