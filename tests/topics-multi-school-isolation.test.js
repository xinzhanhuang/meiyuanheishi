const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('多院校板块体系与云数据库隔离架构专项测试', async (t) => {
  const sectionService = require('../miniprogram/services/section-service')
  const jsonLines = fs.readFileSync(path.join(__dirname, '../docs/topics_import_for_wxcloud.json'), 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line))

  await t.test('1. 导入文件 topics_import_for_wxcloud.json 中每条记录均打上 schoolId: "global"', () => {
    assert.strictEqual(jsonLines.length, 27, '基础板块必须为 27 个')
    jsonLines.forEach(item => {
      assert.strictEqual(item.schoolId, 'global', `${item.name} 必须打上 schoolId: "global"`)
    })
  })

  await t.test('2. sectionService.fetchCloudTopics 支持按 schoolId 多校区隔离查询与拉取', () => {
    assert.strictEqual(typeof sectionService.fetchCloudTopics, 'function')
    // 检查源码是否包含 schoolId 隔离查询逻辑与缓存键
    const source = fs.readFileSync(path.join(__dirname, '../miniprogram/services/section-service.js'), 'utf8')
    assert.ok(source.includes('targetSchoolId'), '源码必须具备 targetSchoolId 识别')
    assert.ok(source.includes('topics_cloud_cache_v2_'), '必须支持按学校隔离的本地存储缓存键')
    assert.ok(source.includes("schoolId === targetSchoolId"), '必须优先判定当前院校专属记录')
  })

  await t.test('3. 院校专属特色板块与自定义版规覆盖验证 (Merge 逻辑)', () => {
    // 模拟天津美院自定义板块与专属租房合租版规
    const mockTjartsRecords = [
      {
        name: '画材颜料',
        groupId: 'zhuanye',
        groupName: '美院特供',
        groupColor: '#FF5722',
        desc: '油画、国画、雕塑画材工具互助',
        introduction: '天津美院画材互助版规...',
        schoolId: 'school_tjarts',
        order: 1
      },
      {
        name: '租房合租',
        groupId: 'xianzhi',
        groupName: '闲置 · 讨论 · 求购',
        desc: '天美天纬路校区周边合租',
        introduction: '天美天纬路校区周边短租合租注意事项...',
        schoolId: 'school_tjarts',
        order: 26
      }
    ]

    const prevWx = global.wx
    try {
      global.wx = {
        getStorageSync: (key) => {
          if (key === 'topics_cloud_cache_v2_school_tjarts') {
            return mockTjartsRecords
          }
          return null
        }
      }

      // 获取天津美院板块
      const groups = sectionService.getGroupedSections('school_tjarts')
      assert.ok(Array.isArray(groups))

      // 验证美院特供板块存在
      const allItems = groups.flatMap(g => g.list)
      const huacai = allItems.find(x => x.name === '画材颜料')
      assert.ok(huacai, '天津美院专属板块“画材颜料”必须被成功加载')
      assert.strictEqual(huacai.desc, '油画、国画、雕塑画材工具互助')

      // 验证重写的租房合租板块使用美院专属介绍
      const zfhg = allItems.find(x => x.name === '租房合租')
      assert.ok(zfhg)
      assert.strictEqual(zfhg.introduction, '天美天纬路校区周边短租合租注意事项...')
    } finally {
      global.wx = prevWx
    }
  })

  await t.test('4. 新开学校支持冷启动白名单模式：仅开放指定精简板块，其余自动隐藏', () => {
    // 模拟新开某校 school_newbie，初期只开 3 个精简板块
    const mockNewbieRecords = [
      {
        _type: 'school_topic_control',
        schoolId: 'school_newbie',
        enabledTopics: ['身边趣事', '日常生活', '寻物招领']
      }
    ]

    const prevWx = global.wx
    try {
      global.wx = {
        getStorageSync: (key) => {
          if (key === 'topics_cloud_cache_v2_school_newbie') {
            return mockNewbieRecords
          }
          return null
        }
      }

      const groups = sectionService.getGroupedSections('school_newbie')
      const allItems = groups.flatMap(g => g.list)
      assert.strictEqual(allItems.length, 3, '冷启动新校必须严格只开放白名单中 3 个板块')
      const names = allItems.map(x => x.name)
      assert.ok(names.includes('身边趣事'))
      assert.ok(names.includes('日常生活'))
      assert.ok(names.includes('寻物招领'))
      assert.ok(!names.includes('全职'), '未在白名单中的板块必须自动在该校隐藏')
    } finally {
      global.wx = prevWx
    }
  })

  await t.test('5. 某学校支持针对单个板块单独禁用下线 (status: "disabled")', () => {
    const mockRecords = [
      {
        name: '票卡服务',
        schoolId: 'school_demo',
        status: 'disabled'
      }
    ]

    const prevWx = global.wx
    try {
      global.wx = {
        getStorageSync: (key) => {
          if (key === 'topics_cloud_cache_v2_school_demo') {
            return mockRecords
          }
          return null
        }
      }

      const groups = sectionService.getGroupedSections('school_demo')
      const allItems = groups.flatMap(g => g.list)
      const found = allItems.find(x => x.name === '票卡服务')
      assert.strictEqual(found, undefined, '被标记为 disabled 的板块在该校必须不可见')
    } finally {
      global.wx = prevWx
    }
  })
})
