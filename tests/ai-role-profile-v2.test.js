const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

const autoPost = require('../cloudfunctions/aiAutoPost/auto-post')
const aiComment = require('../cloudfunctions/aiAutoPost/ai-comment')
const aiReply = require('../cloudfunctions/aiAutoPost/ai-reply')
const communityCycle = require('../cloudfunctions/aiAutoPost/community-cycle')

const school = { _id: 'tjarts', status: 'active', name: '天津美术学院' }
const post = { _id: 'post-1', authorType: 'ai', aiRoleId: 'photo',
  authorId: 'ai:tjarts:photo', schoolId: 'tjarts', postType: 'post',
  status: 'active', moderationStatus: 'active', aiReview: { status: 'done' }, ss_xx: {
    schoolId: 'tjarts', nr: '照片暗部有点糊，怎么调？', choosetitle: '创作分享'
  } }
const root = { _id: 'root-1', level: 1, status: 'normal', authorType: 'ai',
  schoolId: 'tjarts', postId: 'post-1', aiRoleId: 'amo',
  authorUserId: 'ai:tjarts:amo', content: '先看看曝光。' }

test('default roles remain compatible, and one school config can add a fifth role', () => {
  const roles = autoPost.configuredRoles({ roles: { photo: {
    name: '小照', schoolId: 'tjarts', major: '摄影', grade: '大二', gender: '男',
    personality: '好奇但不急着表态', thinkingStyle: '先看具体例子',
    voice: '短句多，偶尔反问', emotionStyle: '兴奋时也克制',
    interests: '摄影、电影', examples: ['这张颜色有点怪。'],
    activeHours: [9, 20], cooldownMinutes: 60
  } } })
  assert.deepEqual(roles.slice(0, 4).map(role => role.id), ['amo', 'xiaoyu', 'mutou', 'qiqi'])
  assert.equal(roles[4].id, 'photo')
  assert.equal(roles[4].schoolId, 'tjarts')
  assert.equal(roles[4].grade, '大二')
  assert.equal(roles[4].enabled, true)
  assert.equal(roles[0].voice, autoPost.DEFAULT_ROLES[0].voice)
  const sparse = autoPost.configuredRoles({ roles: { photo: { name: '小照' } } })[4]
  assert.match(sparse.voice, /自然|话题/)
  assert.deepEqual(sparse.examples, [])
  assert.equal(autoPost.activeRoles({ roles: { photo: { name: '小照', enabled: false } } }).length, 4)
  assert.equal(autoPost.configuredRoles({ roles: { foreign: { name: '异校', schoolId: 'other' } } })[4].enabled, false)
})

test('post, comment, reply and browse use the same model-facing core profile', () => {
  const role = autoPost.configuredRoles({ roles: { photo: {
    name: '小照', major: '摄影', thinkingStyle: '先看具体例子',
    voice: '短句多', examples: ['这张颜色有点怪。'], activeHours: [9], cooldownMinutes: 30
  } } })[4]
  const expected = autoPost.promptProfile(role)
  const postContext = JSON.parse(autoPost.buildGenerationMessages({ role, school })[1].content)
  const commentContext = JSON.parse(aiComment.buildMessages({ role, post })[1].content)
  const replyContext = JSON.parse(aiReply.buildMessages({ role, post, root })[1].content)
  const browseContext = JSON.parse(communityCycle.buildBrowseMessages({ role, candidates: [post] })[1].content)
  assert.deepEqual(postContext.role, expected)
  assert.deepEqual(commentContext.role, expected)
  assert.deepEqual(replyContext.authorRole, expected)
  assert.deepEqual(browseContext.role, expected)
  assert.equal(JSON.stringify(expected).includes('cooldownMinutes'), false)
  assert.equal(JSON.stringify(expected).includes('activeHours'), false)
  assert.equal(JSON.stringify(expected).includes('enabled'), false)
})

test('new role can be a legal AI comment target and batch commenter without admitting human posts', () => {
  const roles = autoPost.configuredRoles({ roles: { photo: { name: '小照' } } })
  assert.equal(aiComment.eligiblePost(post, roles), true)
  assert.equal(aiComment.eligiblePost({ ...post, authorType: 'user' }, roles), false)
  assert.equal(aiComment.eligiblePost({ ...post, schoolId: 'other' }, roles), false)
  assert.equal(aiComment.eligiblePost({ ...post, status: 'hidden' }, roles), false)
  assert.equal(aiReply.eligibleRoot(root, post, roles), true)
  assert.equal(aiReply.eligibleRoot({ ...root, authorType: 'user' }, post, roles), false)
  const tasks = aiComment.selectBatchTasks([{ postId: 'post-1', roleId: 'amo' }], {}, () => 0, roles)
  assert.equal(tasks.length, 4)
  assert.equal(tasks.some(item => item.roleId === 'photo'), true)
  assert.equal(tasks.every(item => item.roleId !== 'amo'), true)
})

test('prompt strategy allows fragments and skipping without changing output contract', () => {
  const role = autoPost.configuredRoles({})[0]
  const postMessages = autoPost.buildGenerationMessages({ role, school })
  const commentMessages = aiComment.buildMessages({ role, post })
  const replyMessages = aiReply.buildMessages({ role, post, root })
  assert.match(postMessages[0].content, /短句或半句话/)
  assert.match(postMessages[0].content, /校园外话题/)
  assert.match(postMessages[0].content, /现实供需/)
  assert.match(postMessages[0].content, /跳过/)
  assert.match(commentMessages[0].content, /简短附和或反对/)
  assert.match(commentMessages[0].content, /publish=false/)
  assert.match(replyMessages[0].content, /不要求比一级评论短/)
  assert.match(replyMessages[0].content, /reply=false/)
  assert.equal(aiComment.acceptable('先看曝光。', []), true)
  assert.equal(aiReply.acceptableReply('暗部。', root), true)
})

test('HQ role picker reads enabled roles from existing config response', async () => {
  const filename = path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js')
  const originalLoad = Module._load
  const originalPage = global.Page
  let page
  Module._load = function (request, parent, isMain) {
    if (request === '../../../services/admin-service') return { aiAutoPost: async () => ({ config: {
      enabled: true, roles: [{ id: 'amo', name: '阿墨', enabled: true },
        { id: 'photo', name: '小照', enabled: true }, { id: 'off', name: '停用', enabled: false }]
    } }) }
    return originalLoad.call(this, request, parent, isMain)
  }
  global.Page = definition => { page = definition }
  delete require.cache[filename]
  try { require(filename) } finally {
    Module._load = originalLoad
    global.Page = originalPage
    delete require.cache[filename]
  }
  const state = { data: { isHq: true, aiPostRoleIds: [''], aiPostRoleIndex: 0 },
    setData(update) { Object.assign(this.data, update) } }
  await page.loadAiPostConfig.call(state)
  assert.deepEqual(state.data.aiPostRoleIds, ['', 'amo', 'photo'])
  assert.deepEqual(state.data.aiPostRoleNames, ['随机角色', '阿墨', '小照'])
  assert.equal(state.data.aiCommunityRoleNames, '阿墨、小照')
})
