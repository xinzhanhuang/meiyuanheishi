const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { normalizeSchool } = require('../miniprogram/config/schools');
const { getGroupedSections, rebuildGroupsFromRecords } = require('../miniprogram/services/section-service');

test('School enabledTopics 专项验证', async (t) => {
  await t.test('1. normalizeSchool 保留 enabledTopics', () => {
    const raw = {
      id: 'tjarts',
      name: '天津美术学院',
      status: 'active',
      enabledTopics: ['身边趣事', '日常生活']
    };
    const norm = normalizeSchool(raw);
    assert.deepEqual(norm.enabledTopics, ['身边趣事', '日常生活']);
  });

  await t.test('2. getGroupedSections 基于 schoolOptions.enabledTopics 精确白名单过滤', () => {
    const filtered = getGroupedSections('tjarts', [], {
      enabledTopics: ['身边趣事', '日常生活']
    });
    const topicNames = [];
    filtered.forEach(g => g.list.forEach(item => topicNames.push(item.name)));
    assert.deepEqual(topicNames, ['身边趣事', '日常生活']);
  });

  await t.test('3. docs/schools_import_for_wxcloud.json 格式符合微信云开发标准', () => {
    const content = fs.readFileSync('docs/schools_import_for_wxcloud.json', 'utf8').trim().split('\n');
    assert.equal(content.length, 4);
    content.forEach(line => {
      const obj = JSON.parse(line);
      assert.ok(obj._id);
      assert.ok(obj.name);
      assert.ok(Array.isArray(obj.enabledTopics));
      assert.equal(obj.enabledTopics.length, 27);
    });
  });
});