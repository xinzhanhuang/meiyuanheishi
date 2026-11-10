const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('plate2 correctly includes replyContext and isReply flags in comment_audit_fail notices', () => {
  const plate2Js = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.js'), 'utf8');

  // Verify that _handleOptimisticCommentFailure receives replyContext
  assert.ok(plate2Js.includes('_handleOptimisticCommentFailure(pendingId, isReply, targetPinned, parentIdx, text, imgs, reason, replyContext)'));
  assert.ok(plate2Js.includes('isReply: Boolean(isReply)'));
  assert.ok(plate2Js.includes('replyTargetName: targetName'));
  assert.ok(plate2Js.includes('rootCommentId: (replyContext && replyContext.rootCommentId) || \'\''));
  assert.ok(plate2Js.includes('replyToCommentId: (replyContext && replyContext.replyToCommentId) || \'\''));
  assert.ok(plate2Js.includes('replyContext: replyContext || null'));

  // Verify that fasong constructs replyContextSnapshot and passes it to _handleOptimisticCommentFailure
  assert.ok(plate2Js.includes('replyContextSnapshot'));
  assert.ok(plate2Js.includes('that._handleOptimisticCommentFailure(pendingCommentId, isReply, targetPinned, targetParentIdx, text, imgs, failReason, replyContextSnapshot)'));
});

test('message navigation to plate2 passes full reply parameters for comment_audit_fail drafts', () => {
  const msgIndexJs = fs.readFileSync(path.join(root, 'miniprogram/pages/message/index/index.js'), 'utf8');
  const msgXiaoxiJs = fs.readFileSync(path.join(root, 'miniprogram/pages/message/xiaoxi/xiaoxi.js'), 'utf8');

  for (const [name, content] of [['message/index', msgIndexJs], ['message/xiaoxi', msgXiaoxiJs]]) {
    assert.ok(content.includes('raw.isReply || raw.replyContext') || content.includes('msgItem.isReply || msgItem.replyContext'), `${name} must check isReply`);
    assert.ok(content.includes('&isReply=1'), `${name} must append isReply=1`);
    assert.ok(content.includes('replyTargetName='), `${name} must pass replyTargetName`);
    assert.ok(content.includes('rootCommentId='), `${name} must pass rootCommentId`);
    assert.ok(content.includes('replyToCommentId='), `${name} must pass replyToCommentId`);
    assert.ok(content.includes('replyContext='), `${name} must pass replyContext`);
    assert.ok(content.includes('_pendingReplyDraftContext'), `${name} must cache pending reply draft in app`);
  }
});

test('plate2 lifecycle correctly restores reply state, placeholder, xx, and huifub on draft resume', () => {
  const lifecycleJs = fs.readFileSync(path.join(root, 'miniprogram/utils/plate2-lifecycle.js'), 'utf8');

  assert.ok(lifecycleJs.includes('options.draftText'));
  assert.ok(lifecycleJs.includes('options.isReply') || lifecycleJs.includes('options.replyContext'));
  assert.ok(lifecycleJs.includes('draftState.input = \'回复 \' + targetDisplayName'));
  assert.ok(lifecycleJs.includes('draftState.xx ='));
  assert.ok(lifecycleJs.includes('draftState.huifub ='));
  assert.ok(lifecycleJs.includes('_pendingDraftReplyContext'));
});

test('plate2 data loading calibrates parent comment index and activeReplyId from pending reply draft context', () => {
  const dataJs = fs.readFileSync(path.join(root, 'miniprogram/utils/plate2-data.js'), 'utf8');

  assert.ok(dataJs.includes('_pendingDraftReplyContext'));
  assert.ok(dataJs.includes('draftUpdates.index = foundParentIdx') || dataJs.includes('draftUpdates.index = \'pinned\''));
  assert.ok(dataJs.includes('draftUpdates.activeReplyId ='));
});

test('message card UI displays reply target label in draft violation card', () => {
  const xiaoxiWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/message/xiaoxi/xiaoxi.wxml'), 'utf8');

  assert.ok(xiaoxiWxml.includes('item0.type===\'comment_audit_fail\' && (item0.isReply || item0.replyTargetName)'));
  assert.ok(xiaoxiWxml.includes('@{{item0.replyTargetName || \'校园用户\'}}'));
});
