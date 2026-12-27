# 部署与运维

本文同时覆盖当前生产服务器的系统升级与后台发布流程，以及不绑定具体服务器的静态托管方式。项目构建和目录说明见[项目 README](../README.md)与[架构说明](architecture.md)。

## 静态部署契约

项目在 `astro.config.ts` 中使用 `output: 'static'`。任何部署平台都应遵循同一契约：

| 项目 | 值 |
| --- | --- |
| 依赖安装 | `npm install` |
| 生产构建 | `npm run build` |
| 发布目录 | `dist` |
| 运行时服务 | 无 |
| 必需数据库 | 无 |
| SPA 回退 | 不需要 |

构建会生成目录式页面，例如 `/posts/welcome/` 对应 `dist/posts/welcome/index.html`。托管服务应直接提供生成文件，并在不存在的路径上返回 404，而不是把所有请求重写到首页。

部署前统一运行：

```powershell
npm run check
npm test -- --run
npm run build
```

可使用以下命令本地预览构建结果：

```powershell
npm run preview
```

`dist/` 是可删除、可重新生成的产物，不应手工修改或提交。

## 当前生产系统升级与后台发布

生产环境严格分离两条链路：

- `npm run upgrade` 通过 SSH 升级 `/opt/aier-blog/current` 中的前后台系统，并以已发布内容重建、切换 `/var/www/aier-blog/current`。
- 管理后台“发布台”只负责新的文章类内容：验证内容、使用当前系统构建静态站点，再通过受限特权助手切换公开版本。

SSH 升级同时更新前后台系统，用最近成功发布的内容快照构建并切换公开站点；不需要再到后台发布一次。后台发布只负责文章类内容变更。

Mermaid 使用锁定 npm 包中的预构建 ESM 资源，构建时复制到公开站点和后台的 `/_mermaid/<版本>/` 目录。模块及其相对引用使用 `.js` 扩展名，兼容现有 Nginx MIME 配置；浏览器仅在页面包含图表时加载。服务器无需重新编译图表引擎，也无需提高 Node 默认堆上限。

### SSH 系统升级流程

`scripts/upgrade.ts` 在 Windows、macOS 和 Linux 上执行以下流程：

```text
本地检查、测试和构建验证
      │
      ▼
创建不含私有内容、依赖和生成产物的源码归档
      │
      ▼
通过 scp 上传到服务器 /tmp/
      │
      ▼
获取共享部署锁，安装锁定依赖并构建管理后台
      │
      ▼
停止编辑，用已发布内容快照构建前台；备份、迁移并校验编辑内容
      │
      ▼
原子切换 /opt/aier-blog/current
      │
      ▼
重启并健康检查后台服务
      │
      ├── 成功：切换公开站点及重定向，保留对应私有内容快照
      └── 失败：恢复公开版本、代码、发布助手和迁移前内容
```

本地需要 Node.js、npm，以及 PATH 中可用的 `tar`、`scp` 和 `ssh`，并配置 SSH 别名 `aliyun`。Windows 会自动使用对应的 `.cmd` 或 `.exe` 命令。认证由本机 SSH 配置和密钥代理负责，不得写入仓库。

先执行演练：

```powershell
npm run upgrade -- --dry-run
```

演练会执行本地检查、测试、后台构建、内容校验和博客构建，并创建源码归档，但不会上传或切换代码。指定其他 SSH 别名：

```powershell
npm run upgrade -- --dry-run --ssh-host staging-blog
```

正式升级：

```powershell
npm run upgrade
```

升级成功后，公开版本应变为 `system-<系统版本号>`，内容仍为最近一次已发布状态：

```bash
readlink -f /var/www/aier-blog/current
```

安装器在服务器通过 sudo 以 root 运行，使用原有服务账户执行编辑内容迁移。后台健康检查通过后才切换前台；若前台切换失败，发布助手恢复公开链接与重定向，安装器再恢复原系统代码、发布助手和迁移前内容。升级会自动安装新版本的固定发布助手，不需要另行手工更新。

升级期间管理 API 写操作返回 HTTP 503（SYSTEM_UPGRADING），健康检查和读取保持可用；完成后自动解除。若进程被 SIGKILL 或服务器断电，需先人工确认前后台链接、重定向及迁移备份状态，再删除 /var/lib/aier-blog/system-upgrade 恢复编辑，不能盲目解除维护状态。

### 首次迁移与内容快照

- 私有快照位于 /var/lib/aier-blog-published/<公开版本号>/，root 所有、目录权限 0700，绝不放入公开 dist。公开版本的 .content-hash 关联其内容，.code-release 标记系统版本。
- 升级优先读取当前公开版本的私有快照，并在复制前后核对哈希；旧格式资源只在该独立副本中迁移，随后重新计算新版本哈希，原快照不变。编辑目录和本地内容不作为常规升级输入。
- 旧版本尚无快照时，只有服务器编辑内容哈希与当前公开 .content-hash 完全一致才允许初始化；哈希不同、元数据缺失或快照损坏都会终止升级。
- 首次升级因待发布内容被拒绝时：审核这些编辑，使用原后台完成一次内容发布，再运行升级。不要为绕过检查而修改哈希文件。已有快照损坏时应从可信备份恢复，不能退回编辑目录。
- 快照包含发布时完整内容树（包括当时的草稿，仍由公开路由过滤），与公开版本一起保留/清理；请将其加入私有备份。后台正常发布仍重建静态页面、索引等，并非仅复制 Markdown。
- 上传使用带 UUID 的独立版本名；解包前已获取锁，且拒绝覆盖已有版本目录。升级和内容切换共用 /run/lock/aier-blog-deployment.lock。升级选择基线前会暂停发布 path 并等待旧 worker 完成，完成或成功回滚后再恢复 path。冲突时任务失败并提示重试；旧系统版本构建的排队任务也会拒绝切换，升级完成后重新发起即可。

如果回滚本身失败（退出码 78），保留仍在使用的公开版本、私有快照、代码和重定向备份，维持维护模式及暂停的发布 path，必须人工恢复；不要反复执行升级试图覆盖现场。

Linux/WSL 可运行 python3 tests/deployment-transactions.py，使用临时目录和服务桩测试真实 Bash 的锁、切换及回滚，不操作生产。

### 后台认证迁移与恢复

部署分类型 Key 认证的版本会立即清除旧 `aier_pat_...` Token、旧浏览器会话，并停用密码、TOTP 和恢复码登录。升级完成后必须通过 SSH 在生产数据库中创建新的永久 Owner Key：

```bash
cd /opt/aier-blog/current
sudo -u aier-blog -- npm run admin:key -- create --data-root /var/lib/aier-blog --role owner --expires permanent --name "Primary owner"
```

命令必须输出 `Admin database: /var/lib/aier-blog/state/admin.sqlite`。如果输出的是项目目录下的 `.admin-data/state/admin.sqlite`，说明 Key 创建在开发数据库中，无法登录生产后台。明文 Key 只显示一次，应立即保存到安全的凭据管理器；若所有后台 Key 丢失，只能再次通过该 SSH 流程恢复。

### 后台公开发布流程

后台发布先固定系统产物和公开基线，再在 `/var/lib/aier-blog/jobs` 复制并校验内容快照。正常发布不复制项目源码或 `node_modules`，也不执行 Astro/Vite 构建、类型检查或依赖安装。它使用当前系统升级时生成的 `renderer/dist`（Node 24、锁文件及产物摘要均需匹配），以普通后台账户在临时回环端口渲染，然后组装为静态候选目录。渲染子进程只能读取必要的代码和本次快照，不能写文件；请求使用任务令牌，公开访客不依赖这个端口或进程。

默认无需配置即可使用增量。需要覆盖默认模式时，在服务端环境文件设置 `BLOG_CONTENT_PUBLISH_MODE` 后重启后台：

| 模式 | 用途 |
| --- | --- |
| `render-delta`（默认） | 按文章、Clip 依赖和资源摘要复用经哈希校验的公开文件；聚合页保守重算。首次发布或基线缺失、损坏、不兼容时自动退回 `render-all`，不执行编译。 |
| `render-all` | 运维可显式指定全量生成 HTML、RSS、sitemap、Clip、媒体文件，仍复用编译好的 CSS、脚本、字体与 Mermaid 资源。 |
| `legacy-build` | 运维明确指定的回退模式，恢复完整工作区及 Astro 构建；不会在渲染器异常时自动启用。 |

发布前校验重定向目标和循环，并拒绝会遮蔽现有文章、标签、Clip、媒体或核心聚合页的旧地址。root 发布助手在共享锁内复核系统版本、公开基线和候选内容哈希，再更新重定向及公开链接、重载 Nginx 并探测健康。基线改变时重新发起发布即可。可复用摘要在 `/var/lib/aier-blog-public-summaries`，只含公开输出路径和哈希，由助手验证后独立保存；不在 `dist` 中，删除摘要不会影响当前公开站点。私有快照仍保留在 root-only 目录。

如果切换或回滚中断，先检查 `/var/lib/aier-blog-publish-recovery/switch.txt` 和目录中的重定向备份。公开恢复目录存在时，内容切换和系统升级都会拒绝运行。人工验证正确版本、重定向与健康状态后才能移除恢复目录；若同时有 `system-upgrade` 标记，还应恢复代码及编辑数据后再解除后台维护。

新的文章、Clip、图片和重定向内容必须经过后台发布链路。博客模板、样式、脚本和管理后台系统更新统一使用 `npm run upgrade`；升级重新编译渲染器，并全量渲染最近成功发布的私有内容版本。

### 手动回滚公开版本

若必须紧急回滚，先登录服务器并检查版本：

```bash
ls -1dt /var/www/aier-blog/releases/*
readlink -f /var/www/aier-blog/current
```

回滚前必须获取同一部署锁，确认目标公开版本、同名私有快照及对应系统代码完整。按目标版本恢复系统链接和发布助手、公开链接以及对应重定向，再执行后台健康检查、nginx -t、reload 和站点健康检查。不要只切换公开链接而混用不同系统版本或重定向。正常内容更新不要使用 SSH 手工发布。

## 通用 Nginx 静态托管

如果不使用仓库自带的版本发布脚本，可以将 `dist/` 同步到任意目录并由 Nginx 直接提供。

示例：

```nginx
server {
    listen 80;
    server_name example.com;

    root /var/www/example-blog;
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }

    error_page 404 /404.html;
}
```

部署步骤示例：

```powershell
npm install
npm run build
scp -r .\dist\* user@example.com:/var/www/example-blog/
```

实际生产环境建议使用版本目录或同步工具，避免复制过程中用户读到不完整文件。配置 TLS、缓存、压缩和权限时遵循服务器现有运维规范。

这个站点不是单页应用，不要配置 `try_files $uri /index.html` 一类全站首页回退，否则真正的 404 可能被错误返回为首页。

Nginx 指令细节以 [Nginx 官方文档](https://nginx.org/en/docs/)为准。

## Cloudflare Pages

Cloudflare Pages 可以直接从 Git 仓库构建静态站点。创建项目时使用：

| 设置 | 值 |
| --- | --- |
| Framework preset | Astro（若界面提供） |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | 仓库根目录 |

部署流程：

1. 将仓库连接到 Pages 项目。
2. 设置构建命令与输出目录。
3. 触发首次构建并检查日志。
4. 在预览域名检查首页、文章、标签、RSS、sitemap、404 和 clip 下载。
5. 验证后绑定自定义域名。

项目是纯静态输出，不需要为 Pages 添加 Astro SSR adapter 或 Pages Functions。不要给 `/clips/` 添加公开列表；这些页面虽然带 `noindex`，但仍可通过 URL 访问。

Cloudflare 控制台和构建环境可能调整，实施时应核对 [Cloudflare Pages 的 Astro 指南](https://developers.cloudflare.com/pages/framework-guides/deploy-an-astro-site/)和当前构建日志，不在仓库中固化套餐限制或控制台截图。

## Netlify

在 Netlify 创建 Git 项目时使用：

| 设置 | 值 |
| --- | --- |
| Build command | `npm run build` |
| Publish directory | `dist` |
| Base directory | 仓库根目录 |

项目不需要 SPA 重写规则，也不需要运行 Astro 服务端 adapter。部署后至少验证：

- `/`
- `/posts/`
- 一篇文章路径
- `/tags/`
- `/archive/`
- `/rss.xml`
- `/sitemap-index.xml`
- `/404.html`
- 一个 `/clips/<slug>/` 和对应 `.txt`

平台配置方式和 Astro 集成可能变化，实施时以 [Netlify Astro 文档](https://docs.netlify.com/frameworks/astro/)为准。

## 域名、SEO 与缓存

部署到不同正式域名时，必须同步修改：

- `astro.config.ts` 中的 `site`。
- `src/config.ts` 中的 `SITE.url`。
- Nginx 健康检查或平台自定义域名配置。

否则 canonical、Open Graph URL 和 sitemap 可能继续指向旧域名。

HTML、RSS 和 sitemap 应允许及时刷新；带内容哈希的构建资源可以使用更长缓存。具体缓存策略由托管平台或 Nginx 配置管理，仓库当前不生成平台专用缓存规则。

## 部署故障排查

### 本地检查或测试失败

不要上传。先按错误信息修复内容 schema、测试或构建问题。注意生产产物测试依赖已存在的 `dist/`；完整验证顺序应先构建，再运行最终测试，或按项目维护指南中的顺序执行并保证 `dist/` 已更新。

### `tar.exe`、`scp.exe` 或 `ssh.exe` 不存在

确认命令位于 `PATH`。Windows 可通过系统自带 OpenSSH 客户端提供 `scp.exe` 和 `ssh.exe`。

### SSH 别名无法连接

单独验证：

```powershell
ssh aliyun
```

检查本机 SSH 配置、密钥权限、网络和远端用户，不要把凭据改写到仓库脚本中。

### 远端解压失败

检查 `/tmp/` 与 `/var/www/aier-blog/releases/` 的磁盘空间、目录权限和归档完整性。

### `nginx -t` 失败

服务器配置有语法或引用错误。脚本会尝试恢复旧 `current`，但仍应登录服务器检查 `nginx -t` 的完整输出。

### 健康检查失败

检查：

- Nginx `root` 是否指向 `/var/www/aier-blog/current`。
- Host 名称是否仍为 `blog.reaier.top`。
- `current` 目标中是否存在 `index.html`。
- 文件权限是否允许 Nginx 读取。
- 本机 HTTP 监听地址和端口是否与脚本一致。

### 平台构建失败

确认平台位于仓库根目录、成功执行 `npm install`、使用 `npm run build`，并将发布目录设置为 `dist`。然后将平台日志中的 Astro 或 TypeScript 错误在本地复现。

## 安全约束

- 不提交 `.env*`、部署归档、日志、SSH 配置、私钥或服务器凭据。
- `.deploy/` 只用于本地临时归档。
- clip 页面和原始文本是公开内容，不用于保存秘密。
- 正式部署前先执行 `--dry-run` 并检查 SSH 目标。
- 不使用 `npm audit fix --force` 等命令在部署过程中自动升级依赖；依赖升级应作为独立变更验证。

## 相关文档

- [项目 README](../README.md)
- [架构说明](architecture.md)
- [内容创作指南](content-authoring.md)
- [维护与测试指南](maintenance.md)
- [云剪切板使用说明](cloud-clipboard.md)
