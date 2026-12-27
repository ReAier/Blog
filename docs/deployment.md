# 部署与运维

| 任务 | 入口 | 本次操作会发布什么 |
| --- | --- | --- |
| 给新 Linux 服务器安装前台和后台 | [首次安装](#首次安装) | 用当前系统生成一个空站 |
| 换机器执行部署，或同时维护测试站和正式站 | [配置部署目标](#配置部署目标) | 配置本身不执行部署 |
| 发布页面、文案或后台代码 | [日常升级](#日常升级) | 新系统和上次成功发布的内容 |
| 发布新文章、图片、Clip 或重定向 | [后台公开发布流程](#后台公开发布流程) | 后台审核后的内容快照 |
| 只需要静态网页 | [纯静态部署](#纯静态部署) | 本地或托管平台构建出的 `dist/` |

## 首次安装

以下示例使用 SSH 别名 `my-blog-box`，公开站 `notes.example.org`，后台 `edit.example.org`。用自己的地址替换。安装器面向**每台 Linux 主机一个实例**。不同机器各有独立的域名、数据库、内容和发布历史。两台机器不会自动同步。

### 准备机器

- **本机**需要 Git、Node.js 24.7 及以上的 24.x、npm、tar、ssh 和 scp。在仓库根目录运行 `npm ci`。Windows PowerShell、macOS 和 Linux 使用相同的 npm 命令。
- **远端**使用带 systemd 的 Linux。准备系统级 Node.js 24.x（至少 24.7）、npm、Python 3、Bash、tar、curl、OpenSSL、flock、cmp、getent、sudo、useradd 和 userdel。Node 应位于 `/usr/bin/node` 或 `/usr/local/bin/node`，使服务账户也能执行。远端需要能按锁文件下载依赖。
- **SSH** 在本机 `~/.ssh/config` 配好用户、端口和私钥。先手动执行 `ssh my-blog-box` 确认连接和主机身份。部署通过非交互式 sudo 运行安装器，需要有相应运维权限。不要把密钥、密码或 SSH 配置复制进项目。
- **域名和 HTTPS** 将两个独立域名指向此服务器。准备运行中的 Nginx，加载 `/etc/nginx/conf.d/*.conf`，提供标准 MIME 映射。让 80、443 对外提供服务，保留 `127.0.0.1:4310` 给后台。不要提前为相同域名建立重复虚拟主机。
- **证书** 默认分别读取 `/etc/letsencrypt/live/<域名>/fullchain.pem` 和 `privkey.pem`。已有覆盖两个域名的同一张证书时，用 `certName` 指向其目录名。证书签发和续期由服务器管理员负责，部署脚本只检查和引用证书。

在 Ubuntu 或 Debian 上可用下列命令准备常用系统工具。已配置好的服务器可直接检查版本和服务。请另行准备满足版本范围的系统级 Node.js、npm 和证书。

```sh
sudo apt-get update
sudo apt-get install -y nginx curl openssl ca-certificates python3 tar util-linux passwd diffutils
sudo systemctl enable --now nginx
node --version
npm --version
sudo nginx -t
```

### 配置部署目标

建站前先按[自定义站点](customization.md)换好昵称、联系方式和首页文案。域名从目标配置读取，修改域名不会自动改写作者信息。

在项目根目录建立 `.deploy-targets/`，将 [deployment/target.example.json](../deployment/target.example.json) 复制成 `.deploy-targets/demo.json`。每台机器单独保存一份，例如 `demo.json` 和 `production.json`。

```json
{
  "sshHost": "my-blog-box",
  "site": "notes.example.org",
  "admin": "edit.example.org"
}
```

| 字段 | 说明 |
| --- | --- |
| `sshHost` | SSH 别名或 `user@host`。非默认端口放在 SSH 配置里 |
| `site` | 公开域名，或形如 `https://notes.example.org` 的根地址 |
| `admin` | 后台域名，必须与 `site` 不同。两个域名都使用 HTTPS 443，不包含路径、参数或端口 |
| `certName` | 可选。两个域名共用证书时，填证书目录名，如 `notes.example.org-0001`。每个域名单独使用证书时省略 |

目标名使用英文字母、数字、下划线或短横线，命令中省略 `.json`。该目录由 Git 和打包脚本忽略。只放上述字段，密钥由 SSH 客户端管理。

### 执行并验证

依次执行以下命令，每步成功后再继续。

```sh
npm run deploy:init -- --target demo --dry-run
npm run deploy:init -- --target demo --check-server
npm run deploy:init -- --target demo
```

1. **本地演练** 校验后台类型，构建后台和内部渲染器，校验内容，构建并检查前台，运行 Vitest，最后在 `.deploy/` 生成源码归档。此步骤不使用 SSH。检查打印的目标和归档。可以用 `tar -tzf <归档路径>` 查看清单。
2. **远端预检** 仅连接指定主机做环境检查，不上传归档。检查依赖、端口、证书、Nginx 配置加载目录、同名虚拟主机和已有安装。预检不能与 `--dry-run` 同时使用。
3. **正式安装** 重做预检和本地验证，上传归档并取得共享锁。在锁内再次检查，创建服务账户、内容目录、Nginx 配置和 systemd 单元。生成空站后检查后台与两个 HTTPS 域名，核对公开首页与本次产物一致且后台健康接口返回成功。任何已有的站点、编辑区或快照都会阻止空站初始化。

也可以不保存目标文件，直接提供参数。下面是演练命令。

```sh
npm run deploy:init -- --ssh-host my-blog-box --site notes.example.org --admin edit.example.org --dry-run
```

若共用一张证书，追加 `--cert-name notes.example.org-0001`。把 `--dry-run` 换成 `--check-server` 可执行远端预检，去掉这两个开关才会正式安装。`--target` 和内联的地址参数不能混用。

从服务器以外的浏览器打开首页、`/posts/`、`/rss.xml` 和后台 `/login`。再在服务器上核对服务状态。

```sh
systemctl is-active nginx aier-blog-admin.service aier-blog-publish.path
curl -fsS http://127.0.0.1:4310/api/health
readlink -f /opt/aier-blog/current
readlink -f /var/www/aier-blog/current
```

### 创建管理员并迁入内容

在**服务器的私密 SSH 终端**执行，避免把输出写到自动部署日志。

```sh
cd /opt/aier-blog/current
sudo -u aier-blog -- npm run admin:key -- create --data-root /var/lib/aier-blog --role owner --expires permanent --name "Primary owner"
```

确认 `Admin database:` 指向 `/var/lib/aier-blog/state/admin.sqlite`。明文只显示一次，请直接保存到凭据管理器。登录后台后，新博客可直接创建文章。迁移旧博客时，在原站后台导出全量 ZIP，在新站「备份」里上传、校验并应用，核对草稿、文章、图片和重定向，最后在「发布与日志」点「发布内容」。备份不包含旧的登录密钥。参阅[管理后台与恢复](admin-backend.md)。

## 日常升级

已安装的机器按目标执行演练和升级。下面以 `demo` 为例。

```sh
npm run upgrade -- --target demo --dry-run
npm run upgrade -- --target demo
```

- 已有服务器可以只指定 `npm run upgrade -- --ssh-host my-blog-box`。新克隆的仓库没有默认服务器。无目标时 `npm run upgrade -- --dry-run` 仍可进行本地检查和打包。
- 上传与激活共用同一 SSH 目标。显式 `--target` 使用所选文件。未选目标文件时，依次使用 `--ssh-host`、本机 `BLOG_SSH_HOST`、`.deploy-targets/default.json`。已有机器可将默认文件写成 `{"sshHost":"my-blog-box"}`。首次安装需要明确的两个域名，不会从默认文件猜测。
- 服务器的 `/etc/aier-blog/admin.env` 提供 `BLOG_SITE_ORIGIN` 和 `ADMIN_PUBLIC_ORIGIN`。安装器只传递这两个公开地址给构建过程。目标文件带有域名时还会核对服务器实际配置，地址不符会停止。修改本机目标文件不会给已有站点改域名。
- **升级不包含编辑区里的待审修改。** 新版前台由最近一次成功发布的私有内容快照生成。系统会验证快照、备份并迁移编辑数据，后台健康检查通过后切换静态版本和重定向。成功时公开版本为 `system-<系统版本号>`，无需再点一次发布。
- 升级期间后台会短暂停止，维护标记存在时写请求返回 `503 SYSTEM_UPGRADING`。操作结束后自动恢复。系统升级和内容发布共用部署锁，请等待当前任务结束后再启动另一个任务。

### 旧站首次升级与恢复

| 检查结果 | 操作 |
| --- | --- |
| 当前公开版本有完整私有快照 | 正常升级。脚本复制快照并复核哈希，只迁移独立副本中的旧资源 |
| 旧版本没有快照，编辑内容与公开版本的 `.content-hash` 完全相同 | 脚本可以据此建立初始基线 |
| 没有快照且编辑内容存在差异 | 在原后台审核并发布确认要上线的修改，再重新演练升级。仍需保留草稿时先备份，避免为了升级误发布 |
| 已有快照损坏，或公开版本缺少必要元数据 | 从可信备份恢复，保留原始哈希，切勿用编辑目录替换损坏的快照 |
| 返回退出码 78 | 回滚未完成。保留当前链接、备份、快照和重定向，保持维护状态，按下文核对现场后人工恢复 |

公开目录中的 `.code-release` 指向系统版本。私有快照位于 `/var/lib/aier-blog-published/<公开版本号>/`，归 root 所有、权限为 `0700`。快照可能包含草稿，只有渲染后的公开文件可以放在网站根目录。请单独备份私有快照。

系统升级与内容切换共用 `/run/lock/aier-blog-deployment.lock`。上传使用独立版本号，解包前加锁。选择快照前会暂停 `aier-blog-publish.path`，等待已有任务结束。成功或完整回滚后恢复监听。如果排队中的任务属于旧系统版本，升级完成后再从后台发起一次内容发布。

仍使用旧密码或早期 Token 的站点，请在升级前阅读[密钥迁移与恢复](admin-backend.md#首次登录或找回权限)，准备通过 SSH 创建 Owner Key。已有有效后台 Key 的站点无需重复创建。

## 后台公开发布流程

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

## 纯静态部署

只托管前台时，无需 SSH 升级脚本、后台服务或数据库。新仓库不带私有文章，按[内容创作指南](content-authoring.md)准备本地内容，或在私有构建环境中恢复内容。

在 Bash 中执行以下命令。PowerShell 用户将第一行环境变量设置换成 `$env:BLOG_SITE_ORIGIN = 'https://notes.example.org'`。

```sh
export BLOG_SITE_ORIGIN=https://notes.example.org
npm ci
npm run build
npm test -- --run
npm run preview
```

把 `dist/` 的内容发布到站点根目录。托管服务应支持目录索引和真实 404 响应。不要将所有路由重写到首页。静态平台若从 Git 直接构建，请在构建环境设置同一个 `BLOG_SITE_ORIGIN`。

### 通用 Nginx 静态托管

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

实际生产环境建议使用版本目录或同步工具，避免复制过程中用户读到不完整文件。配置 TLS、缓存、压缩和权限时遵循服务器现有运维规范。

这个站点不是单页应用，不要配置 `try_files $uri /index.html` 一类全站首页回退，否则真正的 404 可能被错误返回为首页。

Nginx 指令细节以 [Nginx 官方文档](https://nginx.org/en/docs/)为准。

### Cloudflare Pages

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

### Netlify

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

`SITE.url` 由 `BLOG_SITE_ORIGIN` 覆盖。前台、后台链接、canonical、Open Graph、RSS、`robots.txt`、站点地图、内部渲染器和发布健康检查都使用目标的公开地址。换域名时还要核对 DNS、证书、Nginx 的 `server_name`、服务器的 `admin.env` 和本机目标文件，再重建系统。备案链接只对匹配的主机名显示，见[自定义站点](customization.md)。

HTML、RSS 和 sitemap 应允许及时刷新；带内容哈希的构建资源可以使用更长缓存。具体缓存策略由托管平台或 Nginx 配置管理，仓库当前不生成平台专用缓存规则。

## 部署故障排查

### 首次安装或预检失败

| 提示或现象 | 处理 |
| --- | --- |
| 找不到默认 SSH 目标 | 指定 `--target demo`，或使用 `--ssh-host`。不要把 SSH 主机写回脚本 |
| 目标已安装 | 检查机器和服务目录。已有系统使用 `upgrade`，迁移旧站先备份。不要删除数据来绕过检查 |
| 找不到证书或域名不匹配 | 确认证书覆盖对应域名。共用证书时确认 `certName` 目录，续期后重载 Nginx |
| Nginx 配置目录未加载或域名冲突 | 确认 `http` 配置块加载 `/etc/nginx/conf.d/*.conf`，并检查是否已有相同的 `server_name`。不要直接覆盖正在使用的站点 |
| 端口 4310 被占用 | 核对该机是否已有后台服务，避免覆盖正在运行的实例 |
| 目标域名与已安装站点不同 | 先确认 SSH 指向，再对照两个公开地址。不要在错误机器上重试 |
| 退出码 78 或存在恢复标记 | 暂停重试，按上面的恢复步骤检查代码、公开链接、重定向和私有快照 |

首次安装在切换前失败时会尝试撤销本次新建的服务配置，首次启动产生的数据保存在失败版本内的 `.failed-init/`。先核对恢复状态和错误日志，再决定是否重新安装。

### 本地检查或测试失败

不要上传。先按错误信息修复内容 schema、测试或构建问题。注意生产产物测试依赖已存在的 `dist/`；完整验证顺序应先构建，再运行最终测试，或按项目维护指南中的顺序执行并保证 `dist/` 已更新。

### `tar.exe`、`scp.exe` 或 `ssh.exe` 不存在

确认命令位于 `PATH`。Windows 可通过系统自带 OpenSSH 客户端提供 `scp.exe` 和 `ssh.exe`。

### SSH 别名无法连接

单独验证：

```powershell
ssh my-blog-box
```

检查本机 SSH 配置、密钥权限、网络和远端用户，不要把凭据改写到仓库脚本中。

### 远端解压失败

检查 `/tmp/` 与 `/opt/aier-blog/releases/` 的磁盘空间、目录权限和归档完整性。

### `nginx -t` 失败

服务器配置有语法或引用错误。脚本会尝试恢复旧 `current`，但仍应登录服务器检查 `nginx -t` 的完整输出。

### 健康检查失败

检查：

- Nginx `root` 是否指向 `/var/www/aier-blog/current`。
- 两个域名的解析、证书、Nginx 配置和 `/etc/aier-blog/admin.env` 是否一致。
- `current` 目标中是否存在 `index.html`。
- 文件权限是否允许 Nginx 读取。
- 公开首页是否直接返回 HTTP 200，内容是否与 `current/index.html` 相同。若 Nginx 有额外跳转、替换 HTML 或缓存，需先核对实际响应。
- 后台域名的 `/api/health` 是否直接返回 HTTP 200 和 `{"ok":true}`，回环地址 `127.0.0.1:4310` 是否可用。

### 平台构建失败

确认平台位于仓库根目录、按锁文件成功安装依赖、使用 `npm run build`，并将发布目录设置为 `dist`。然后将平台日志中的 Astro 或 TypeScript 错误在本地复现。

## 安全约束

- 不提交 `.env*`、部署归档、日志、SSH 配置、私钥或服务器凭据。
- `.deploy/` 只用于本地临时归档。
- clip 页面和原始文本是公开内容，不用于保存秘密。
- 正式部署前先执行 `--dry-run` 并检查 SSH 目标。
- 不使用 `npm audit fix --force` 等命令在部署过程中自动升级依赖；依赖升级应作为独立变更验证。

## 相关文档

- [项目 README](../README.md)
- [自定义站点](customization.md)
- [管理后台与恢复](admin-backend.md)
- [部署流程测试](maintenance.md#部署相关变更)
- [架构说明](architecture.md)
- [内容创作指南](content-authoring.md)
- [维护与测试指南](maintenance.md)
- [云剪切板使用说明](cloud-clipboard.md)
