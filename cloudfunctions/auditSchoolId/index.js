const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

// 一次性只读排查：确认是否还有文档缺失学校字段。
// 用于判断「取不到学校时的展示默认值」是否仍然可能被触发。

async function count(collection, where) {
  const result = await db.collection(collection).where(where).count()
  return Number(result && result.total) || 0
}

async function total(collection) {
  const result = await db.collection(collection).count()
  return Number(result && result.total) || 0
}

exports.main = async () => {
  const report = {}

  // 帖子：顶层 schoolId 与嵌套 ss_xx.schoolId 任一存在即视为已归属
  const ssTotal = await total('ss')
  const ssMissingTop = await count('ss', { schoolId: _.exists(false) })
  const ssMissingNested = await count('ss', { 'ss_xx.schoolId': _.exists(false) })
  report.ss = {
    total: ssTotal,
    missingTopLevelSchoolId: ssMissingTop,
    missingNestedSchoolId: ssMissingNested
  }

  // 评论
  const commentTotal = await total('post_comments')
  const commentMissing = await count('post_comments', { schoolId: _.exists(false) })
  report.post_comments = { total: commentTotal, missingSchoolId: commentMissing }

  // 用户：homeSchoolId 决定「读回退」是否可用
  const userTotal = await total('users')
  const userMissingHome = await count('users', { homeSchoolId: _.exists(false) })
  report.users = { total: userTotal, missingHomeSchoolId: userMissingHome }

  // 授权：v2 记录必须有 schoolId
  const roleTotal = await total('admin_roles')
  const roleMissing = await count('admin_roles', { schoolId: _.exists(false) })
  report.admin_roles = { total: roleTotal, missingSchoolId: roleMissing }

  report.generatedAt = Date.now()
  return { success: true, report }
}
