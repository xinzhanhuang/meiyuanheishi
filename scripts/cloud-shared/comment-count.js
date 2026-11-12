'use strict'
/**
 * 云函数共享：评论计数（防止并发漂移）
 * ------------------------------------------------------------------
 * 背景：帖子上的评论总数 `ss_xx.huifunb` 有三种写法并存：
 *   1) 裸增量   `{ 'ss_xx.huifunb': _.inc(1) }`（fbpl / aiAutoPost / adminAction 的部分分支）
 *   2) 事务内"读-改-写"  `{ 'ss_xx.huifunb': nextHuifunb }`（delete / comment-governance 等）
 *   3) 初始化写 0（publishPost / 迁移脚本）
 *
 * 1 与 2 并发时会互相覆盖：RMW 读到旧值 A，期间裸增量把库里的值改成 A+1，
 * 随后 RMW 写回 A-1，那次 +1 就被吞掉了（反之亦然）。长期表现为评论数与实际不一致。
 *
 * 修复规则：所有写入统一为**原子增量**。RMW 调用方仍然在事务内读取快照用于
 * 可见性判断与边界校验（COUNTER_INCONSISTENT 等），但落库时只写 inc(delta)，
 * delta = next - current。这样既保留原有语义与校验，又不会被并发覆盖。
 *
 * 注意：本文件是源文件，位于 scripts/cloud-shared/。
 * 由 scripts/sync-cloud-shared.js 复制到 cloudfunctions/<fn>/lib/comment-count.js。
 */

const POST_COUNT_FIELD = 'ss_xx.huifunb'
const REPLY_COUNT_FIELD = 'replyCount'

function toNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

/**
 * 由事务内快照计算 delta 并生成原子写入片段。
 * @param {object} command db.command（或事务内可用的同名 command）
 * @param {number} current 事务内读到的当前值
 * @param {number} next 业务计算出的目标值
 * @returns {object} 可直接并入 update data 的补丁
 */
function postCommentCountPatch(command, current, next) {
  return { [POST_COUNT_FIELD]: command.inc(toNumber(next) - toNumber(current)) }
}

/**
 * 纯增量补丁（新增评论 +1、删除 -1 等无需读快照的场景）。
 */
function postCommentCountIncrement(command, delta) {
  return { [POST_COUNT_FIELD]: command.inc(toNumber(delta)) }
}

/**
 * 一级评论下的回复数（post_comments.replyCount）同样改为原子增量。
 */
function replyCountPatch(command, current, next) {
  return { [REPLY_COUNT_FIELD]: command.inc(toNumber(next) - toNumber(current)) }
}

module.exports = {
  POST_COUNT_FIELD,
  REPLY_COUNT_FIELD,
  postCommentCountPatch,
  postCommentCountIncrement,
  replyCountPatch
}
