# auditSchoolId（一次性只读排查）

用途：统计各集合中缺失学校字段的文档数量，用于判断
「取不到学校时是否还会落到默认学校（tjarts）」。

## 用法

1. 开发者工具右键 `cloudfunctions/auditSchoolId` → **上传并部署：云端安装依赖**
2. 云开发控制台 → 云函数 → `auditSchoolId` → **测试**，入参填 `{}`，执行
3. 复制返回的 `report`
4. 排查完成后删除：控制台删除云函数 + 仓库内删除该目录

## 返回字段说明

| 字段 | 含义 | 期望 |
|---|---|---|
| `ss.missingTopLevelSchoolId` | 帖子顶层缺 `schoolId` | 可为 0；若 >0 但嵌套有值仍算已归属 |
| `ss.missingNestedSchoolId` | 帖子 `ss_xx.schoolId` 缺失 | 同上 |
| `post_comments.missingSchoolId` | 评论缺 `schoolId` | 应为 0 |
| `users.missingHomeSchoolId` | 用户缺 `homeSchoolId` | 若 >0，读回退不可用，展示默认值仍可能被触发 |
| `admin_roles.missingSchoolId` | 授权记录缺 `schoolId` | 应为 0（v2 记录必须有） |
