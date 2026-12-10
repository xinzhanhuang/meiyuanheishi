const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('plate2 handles optimistic comment failure inline without generating dead comment_audit_fail notices', () => {
  const plate2Js = [
    'miniprogram/pages/plate2/plate2.js',
    'miniprogram/utils/plate2-comment-send.js',
    'miniprogram/utils/plate2-comment-manage.js',
    'miniprogram/utils/plate2-comment-recovery.js'
  ].map(rel => fs.readFileSync(path.join(root, rel), 'utf8')).join('\n');

  // Verify that _handleOptimisticCommentFailure receives replyContext and restores draft inline
  assert.ok(plate2Js.includes('_handleOptimisticCommentFailure(pendingId, isReply, targetPinned, parentIdx, text, imgs, reason, replyContext)'));
  assert.ok(plate2Js.includes('replyContextSnapshot'));
  assert.match(plate2Js, /that\._handleOptimisticCommentFailure\(pendingCommentId,\s*isReply,\s*targetPinned,\s*targetParentIdx,\s*text,\s*imgs,\s*[^,]+,\s*replyContextSnapshot\)/);
  assert.ok(!plate2Js.includes("type: 'comment_audit_fail'"));
});

test('comment_moderation reply label stays intact in message card UI while retired comment_audit_fail branches are gone', () => {
  const xiaoxiWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/message/xiaoxi/xiaoxi.wxml'), 'utf8');

  assert.ok(xiaoxiWxml.includes("item0.type==='comment_moderation' && (item0.isReply || item0.replyTargetName)"));
  assert.ok(!xiaoxiWxml.includes("item0.type==='comment_audit_fail'"));
  assert.ok(xiaoxiWxml.includes('@{{item0.replyTargetName || \'校园用户\'}}'));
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
