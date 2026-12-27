# Aier's blogs

一个以中文内容为主的 Astro 静态博客，用于记录技术、AI、工程实践与持续构建过程中的思考。站点采用极简科技视觉、克制的毛玻璃效果、深浅主题、可选强调色和渐进增强的动效。

访问[博客](https://blog.reaier.top/)，或从下面选择你的任务。

| 想做什么 | 从哪里开始 |
| --- | --- |
| 在本机看效果 | [快速开始](#快速开始) |
| 换站名、首页文案、关于页、备案或后台标题 | [自定义站点](docs/customization.md) |
| 在一台新服务器安装前后台 | [首次安装](docs/deployment.md#首次安装) |
| 在多台服务器之间选择部署目标 | [配置部署目标](docs/deployment.md#配置部署目标) |
| 更新已安装的系统 | [日常升级](docs/deployment.md#日常升级) |
| 只发布文章、图片或代码片段 | [后台公开发布流程](docs/deployment.md#后台公开发布流程) |
| 只托管生成的静态网页 | [纯静态部署](docs/deployment.md#纯静态部署) |

## 核心能力

- 公开站点由 Astro 7 静态生成，无数据库和运行时服务依赖；管理后台独立运行 Fastify、React 与 SQLite。
- Markdown 内容集合，构建时校验文章元数据。
- 文章列表、标签、归档、RSS、sitemap 与规范链接。
- KaTeX 数学公式和 Shiki 代码高亮。
- `callout`、`reference`、`clip` 三种自定义 Markdown 围栏。
- 独立代码剪切板页面和原始文本下载。
- 深浅主题、五种强调色、移动端适配和减少动态效果支持。
- 跨平台 Node.js + SSH 升级前后台系统；文章类内容由管理后台独立发布。
- 提供使用独立 Bearer Token、Scope、revision 并发控制和 OpenAPI 3.1 的受限 AI REST API。
- Vitest 覆盖内容工具、Markdown 扩展、UI 契约、动效策略和生产构建产物。

## 技术栈

- [Astro](https://astro.build/) 7
- TypeScript 严格模式
- Markdown / Remark / Rehype
- KaTeX
- Vitest
- 完整部署使用 Node.js、SSH、systemd 和 Nginx。纯静态托管只需提供生成的文件。

## 快速开始

### 环境要求

使用 **Node.js 24.7 及以上的 24.x 版本**、npm 和 Git。依赖版本由 `package-lock.json` 固定。

```powershell
git clone https://github.com/ReAier/Blog.git
cd Blog
npm ci
npm run dev
```

打开终端显示的地址。新克隆的仓库可以直接预览空站，无需先复制文章。

首页标题和介绍在 [src/copy.ts](src/copy.ts)，站名、作者、导航与联系信息在 [src/config.ts](src/config.ts)，后台文字在 [admin/client/src/copy.ts](admin/client/src/copy.ts)。

### 选择部署方式

完整部署使用本机的 SSH 别名和目标文件。请先按[首次安装指南](docs/deployment.md#首次安装)准备域名、证书和服务器，将 [target.example.json](deployment/target.example.json) 复制到 `.deploy-targets/demo.json`，换成自己的值。

```sh
npm run deploy:init -- --target demo --dry-run
npm run deploy:init -- --target demo --check-server
npm run deploy:init -- --target demo
```

第一条只在本地演练，第二条通过 SSH 检查机器，第三条才执行安装。首次安装生成空站。登录后台后可写第一篇文章或恢复内容，审核后从发布台上线。

已经安装过的机器用 `npm run upgrade -- --target demo --dry-run` 演练，再用 `npm run upgrade -- --target demo` 更新。仓库不附带默认 SSH 目标。

### 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm ci` | 按 `package-lock.json` 安装干净依赖 |
| `npm run dev` | 启动 Astro 开发服务器 |
| `npm run check` | 运行 Astro 与 TypeScript 校验 |
| `npm test -- --run` | 单次运行全部 Vitest 测试，先执行 `npm run build` 生成待验页面 |
| `npm test` | 以监听模式运行测试 |
| `npm run build` | 校验并生成生产站点到 `dist/` |
| `npm run renderer:build` | 本地编译并校验系统内用渲染器产物 |
| `npm run preview` | 本地预览 `dist/` 生产构建 |
| `npm run admin:types` | 单独校验管理后台客户端类型 |
| `npm run admin:check` | 校验后台 TypeScript 与 Astro 源码 |
| `npm run admin:dev` | 启动后台前端开发服务器，另开终端运行 `npm run admin:server` |
| `npm run admin:build` | 构建 React 管理后台 |
| `npm run admin:server` | 启动 Fastify 管理服务 |
| `npm run admin:key -- create --role owner --expires permanent --name "Primary owner"` | 在当前数据目录创建后台登录 Key |
| `npm run admin:key -- list` | 列出当前数据目录中的后台 Key 元数据 |
| `npm run admin:key -- revoke --id <key-id>` | 吊销指定后台 Key |
| `npm run deploy:init -- --help` | 查看首次安装、预检和目标参数 |
| `npm run upgrade -- --dry-run` | 演练 SSH 系统升级流程，不上传或切换代码版本 |
| `npm run upgrade` | 更新前后台系统，并用已发布内容重建前台，不发布待审编辑 |

升级命令会在交互式终端显示单行进度条，在 CI 或重定向日志中每个阶段只显示一行。各子命令的正常输出会被隐藏；如果失败，进度显示会先结束，然后在最后统一输出失败阶段、退出码、诊断日志尾部和完整日志路径。Windows、macOS 和 Linux 使用相同命令。

生产输出位于 `dist/`。该目录以及 `.astro/`、`.deploy/` 都是生成内容，不应直接编辑或提交。

### 后台 Key 登录

管理后台不再使用用户名、密码、TOTP 或恢复码。浏览器登录仅接受 `er-...` 后台 Key，并将其兑换为 HttpOnly Cookie 会话；AI 和自动化客户端仅使用 `ai-...` Bearer Key 调用 `/api/v1/*`，两种 Key 不能混用。

**本地预览后台**可在项目根目录运行 `npm run admin:key -- create --role owner --expires 7 --name "Local editor"`。然后分别启动 `npm run admin:server` 和 `npm run admin:dev`，打开 [http://localhost:4322](http://localhost:4322)。本地数据库默认是 `.admin-data/state/admin.sqlite`。更多选项见[本地调试](docs/admin-backend.md#本地调试)。

**生产环境**使用独立数据库。请在目标服务器的私密 SSH 终端中执行以下命令，指定服务实际读取的数据目录。

```bash
cd /opt/aier-blog/current
sudo -u aier-blog -- npm run admin:key -- create --data-root /var/lib/aier-blog --role owner --expires permanent --name "Primary owner"
```

CLI 会先打印 `Admin database:`。只有该路径与目标后台服务实际读取的数据库一致，生成的 Key 才能登录。PowerShell 命令请写在一行；反斜杠 `\` 不是 PowerShell 续行符。明文 Key 只显示一次，不要写入仓库、日志、文章或聊天记录。完整权限模板、有效期、SSH 恢复和排障流程见[管理后台部署](docs/admin-backend.md)。

## 内容存储策略

`src/content/` 的目录骨架由 Git 保留，但文章、代码剪切板和文章图片的内容仅保存在本机，不进入后续 Git 提交：

```text
src/content/
├── blog/.gitkeep
├── clips/.gitkeep
└── images/.gitkeep
```

实际文件分别放入 `src/content/blog/`、`src/content/clips/` 和 `src/content/images/`。`.gitignore` 会忽略这些目录中除 `.gitkeep` 外的所有文件。 Git 仅跟踪 `src/content/blog/.gitkeep`、`src/content/clips/.gitkeep` 和 `src/content/images/.gitkeep`。

本地预览可以将自己的内容放入这些目录。完整部署只上传系统源码，首次迁入生产内容请在后台「备份」中验证并应用 ZIP，然后使用发布台。旧 Git 历史可能保留已经提交过的文章。

## 创建第一篇文章

在 `src/content/blog/` 新建 Markdown 文件，例如 `my-first-post.md`：

```markdown
---
title: '文章标题'
description: '用于列表和 SEO 的简短摘要'
publishedAt: 2026-08-11
tags:
  - Astro
draft: false
featured: false
---

正文从这里开始。
```

保存后运行：

```powershell
npm run check
npm run dev
```

完整字段、写作约定、数学公式以及自定义围栏语法见[内容创作指南](docs/content-authoring.md)。

## Markdown 扩展概览

文章除普通 Markdown 外，还支持数学公式，以及三种自定义围栏。

可折叠提示卡片：

````markdown
```callout
title: 为什么需要这样配置？

这里填写普通 Markdown 正文。
```
````

卡片默认折叠；`title` 和正文均为必填。

外部引用卡片：

````markdown
```reference
url: https://example.com/article
title: 示例文章标题
description: 可选摘要。
```
````

引用 URL 仅支持绝对的 `http` 或 `https` URL，标题与摘要由作者手动维护。

云剪切板使用 `clip` 围栏引用 `src/content/clips/` 中的大段源码，并生成独立只读页面和原始文本下载。完整字段、验证规则和数学公式示例见[内容创作指南](docs/content-authoring.md)；clip 的文件组织与安全限制见[云剪切板使用说明](docs/cloud-clipboard.md)。

## 项目结构

```text
.
├── admin/                  # React 编辑端、Fastify 服务与运维 CLI
├── deployment/             # 安装、切换、Nginx 和 systemd 模板
├── renderer/               # 按内容生成静态页面的内部渲染器
├── public/                 # 原样复制的静态资源
├── scripts/                # 部署脚本
├── src/
│   ├── components/         # Astro UI 组件
│   ├── content/blog/       # 本地 Markdown 文章（Git 仅保留 .gitkeep）
│   ├── content/clips/      # 本地云剪切板源码（Git 仅保留 .gitkeep）
│   ├── views/              # 公开构建和后台发布共用的页面
│   ├── layouts/            # 页面与文章布局
│   ├── lib/                # 内容、Markdown、动效等共享逻辑
│   ├── pages/              # 文件路由与静态端点
│   ├── scripts/            # 浏览器端渐进增强脚本
│   └── styles/global.css   # 全局样式、主题和响应式规则
├── tests/                  # Vitest 测试
├── astro.config.ts         # Astro、sitemap 与 Markdown 管线配置
├── src/content.config.ts   # 文章集合 schema
└── src/config.ts           # 站点名称、导航和公共元数据
```

详细模块边界和内容生成链路见[架构说明](docs/architecture.md)。

## 配置入口

[自定义站点](docs/customization.md)收录文案、导航、备案、域名和外观示例。文章结构见 `src/content.config.ts`，Markdown 扩展见 `src/lib/markdown-pipeline.ts`，部署目标放在本机的 `.deploy-targets/`。

## 检查与发布

提交变更前至少运行：

```powershell
npm run check
npm run build
npm test -- --run
```

系统升级会用最近成功发布的私有快照重建公开页面。待发布的编辑留在后台。新内容由发布台生成静态文件，默认复用校验通过且没有变化的页面。操作步骤和恢复说明见[部署与运维](docs/deployment.md)。

## 文档导航

| 文档 | 适用场景 |
| --- | --- |
| [架构说明](docs/architecture.md) | 理解模块边界、路由、内容生成和浏览器增强 |
| [内容创作指南](docs/content-authoring.md) | 新建文章、维护 frontmatter、使用 Markdown 扩展 |
| [部署与运维](docs/deployment.md) | 多目标安装、系统升级、内容发布、回滚和静态托管 |
| [管理后台部署](docs/admin-backend.md) | 分类型 Key、权限、SSH 恢复、持久内容、systemd、Nginx 与发布助手 |
| [AI REST API](docs/ai-api.md) | AI Key 生命周期、Scope、OpenAPI、并发更新、限流与安全边界 |
| [维护与测试指南](docs/maintenance.md) | AI 或人工修改项目、选择测试和排查故障 |
| [云剪切板使用说明](docs/cloud-clipboard.md) | 保存和引用不适合直接放入正文的大段代码 |

`docs/superpowers/` 保存历史设计与实施计划，用于了解决策背景，不作为日常操作手册。

## 维护原则

- 保持 TypeScript 严格模式和现有代码风格。
- 不直接修改或提交生成目录。
- 内容、功能、测试和文档保持同步。
- 系统升级前先执行 `npm run upgrade -- --dry-run`；公开内容只从后台发布台上线。
- 不在文章、clip、日志、文档或 Git 历史中提交凭据与敏感信息。

更完整的 AI 维护约束、变更地图和测试选择见[维护与测试指南](docs/maintenance.md)。
