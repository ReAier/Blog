# Content / System Release Separation Implementation Plan

**Goal:** 后台只发布内容，npm run upgrade 更新整个系统且不发布待审编辑。
**Architecture:** 公开版本关联私有内容快照；升级只读取该快照。共享部署锁和系统版本标识防止旧构建回写。
**Tech Stack:** TypeScript, Node.js, Bash, Vitest, Astro, systemd.

## Global Constraints
- 不上传本地私有内容、不执行真实生产升级。
- shell 文件使用 UTF-8 / LF，保留现有 npm 与 SSH 入口。
- 失败不得将未发布编辑内容上线。

## Task 1: 内容基线和构建身份
- [x] 新增 tests/system-content.test.ts：快照优先、基线哈希匹配、缺失/损坏/不一致拒绝、编辑内容不变。
- [x] 运行测试确认失败，然后实现 admin/server/publish/system-content.ts 和 admin/cli/prepare-system-content.ts。
- [x] 修复 snapshot.ts 对复制后内容计算哈希，并保存真实代码版本标识；增加测试。

## Task 2: 部署事务
- [x] 更新 tests/admin-deployment-scripts.test.ts 的旧职责断言，添加锁、私有快照、版本校验与回滚断言，确认失败。
- [x] 修改 deployment/install-code.sh：共享锁、准备已发布内容、前后台构建、编辑内容迁移备份、后台健康检查、最后切换公开站点、安装新助手。
- [x] 修改 deployment/publish-release.sh：共享锁、旧构建拒绝、私有快照及哈希校验、失败回滚、快照清理。
- [x] 保留 worker 请求格式，确认服务权限支持私有快照路径。

## Task 3: 文案、运维与验证
- [x] 更新后台发布说明、README、AGENTS 及部署文档，说明首次迁移与回滚。
- [x] 执行定向测试、全部 Vitest、admin:check、admin:build、build 与 upgrade --dry-run。
- [x] 评审事务顺序、并发与内容泄露风险；记录验证边界。

## Verification record

- 2026-09-20: 94 Vitest files / 567 tests passed.
- Linux/WSL isolated Bash transaction suite: 18 passed (real flock/filesystem, external services and Node/npm stubbed).
- admin:check, admin:build, build and upgrade --dry-run passed.
- Upgrade archive inspected: no src/content, .admin-data, .env files or .git entries.
- Bash syntax validation and git diff --check passed.
- No production SSH upload, systemd operation, real Nginx switch or live health check performed; these remain staging/production validation boundaries.
- Follow-up review findings reproduced and fixed: inherited FD 9 handoff and subshell ERR trap ownership. Regression scenarios pass.
