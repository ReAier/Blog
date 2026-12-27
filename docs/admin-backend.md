# 管理后台与恢复

首次安装、证书和多台机器的目标配置见[部署与运维](deployment.md#首次安装)。安装器会建立服务账户、持久目录、Nginx 虚拟主机和 systemd 单元，生成空站。**每台服务器需要单独创建首个后台 Key**。安装命令不会生成、打印或传输登录凭据。

## 本地调试

在项目根目录安装依赖后，先在私密终端创建一次本地 Key，再启动服务。

```sh
npm run admin:key -- create --role owner --expires 7 --name "Local editor"
npm run admin:server
```

另开终端，执行 `npm run admin:dev`，打开 [http://localhost:4322](http://localhost:4322)。Vite 将 API 请求转给 `127.0.0.1:4310`。开发环境默认只接受来自上述前端地址的写入。自定义前端地址时，在服务端同步设置 `ADMIN_PUBLIC_ORIGIN`，并检查浏览器实际使用的协议、主机名和端口。使用 PowerShell 时每条命令写在一行。

本地数据库默认位于 `.admin-data/state/admin.sqlite`，编辑区默认是 `src/content/`。如需隔离本机的真实内容，可以在启动服务前将 `BLOG_CONTENT_ROOT` 指向另一个含 `blog/`、`clips/`、`images/` 的目录。调试本地发布前先执行 `npm run renderer:build`。

## 首次登录或找回权限

在**目标服务器**的私密 SSH 终端中运行以下命令。已有站点只在需要新 Key 或恢复权限时执行。

```sh
cd /opt/aier-blog/current
sudo -u aier-blog -- npm run admin:key -- create --data-root /var/lib/aier-blog --role owner --expires permanent --name "Primary owner"
```

核对 `Admin database:` 后面的路径为 `/var/lib/aier-blog/state/admin.sqlite`。把只显示一次的 `er-` Key 存入凭据管理器，打开目标文件中的后台域名，例如 `https://edit.example.org/login`。登录后可在「密钥与安全」按用途创建权限更少、有效期更短的 Key。

也可以在同一 SSH 终端列出元数据或吊销指定 Key。第二条命令中的 `KEY_ID` 要换成列表里的实际 ID。吊销前先确认仍有可用的 Owner。

```sh
sudo -u aier-blog -- npm run admin:key -- list --data-root /var/lib/aier-blog
sudo -u aier-blog -- npm run admin:key -- revoke --data-root /var/lib/aier-blog --id KEY_ID
```

后台没有公开注册、找回密码或在线自助初始化入口。早期密码、TOTP、恢复码和 `aier_pat_` 凭据已停用。若全部 Owner Key 丢失，请通过 SSH 创建新 Key，验证登录后再吊销丢失的 Key。

## 两类 Key 和权限

| 类型 | 使用位置 | 用途 |
| --- | --- | --- |
| `er-` 后台 Key | 浏览器的 `POST /api/auth/login` | 兑换同源 HttpOnly 会话，后续写操作还要通过 CSRF 校验 |
| `ai-` 机器 Key | `/api/v1/*` 的 Bearer 认证 | 按 Scope 调用受限的内容接口，见 [AI REST API usage](ai-api.md) |

两类 Key 均由 32 个随机字节生成，前缀后接 43 个 Base64URL 字符。有效期可选 7、30、365 天或永久。数据库只保存哈希和识别前缀等元数据，列表可查到过期、最近使用和吊销状态。浏览器不会把明文 Key 写入本地存储。会话最长 7 天，连续 12 小时未使用会失效。每次请求都会复核 Key 的状态和权限。

| 后台模板 | 初始权限 |
| --- | --- |
| Viewer | 查看内容、历史、日志、回收站、备份和发布状态，下载文章、Clip 和备份 |
| Editor | 包含 Viewer，可编辑、导入、恢复历史、迁移 slug、关联代码、上传图片和预览 |
| Publisher | 包含 Editor，可删除、恢复和清空回收站、发布、创建和校验备份，默认不能应用整站备份 |
| Owner | 所有后台权限，包含应用整站备份及管理两类 Key |

模板决定初始勾选项，创建和调整时可以逐项设置。只能授予自己已有的权限，子 Key 有效期不能超过签发方的有效期。机器接口不提供发布、删除、恢复、迁移 slug、管理备份或管理密钥的能力。OpenAPI 文档位于受保护的 `/api/v1/openapi.json`。

## 迁移旧站内容

1. 在原后台导出全量 ZIP，单独保存服务器恢复所需的私有数据。
2. 在新机器[安装空站](deployment.md#首次安装)并创建新 Owner Key。
3. 打开新站的「备份」，上传并校验 ZIP。核对目标和内容后再应用。
4. 在编辑区检查文章、草稿、图片、代码片段和重定向，抽查文章预览。
5. 在「发布与日志」启动[内容发布](deployment.md#后台公开发布流程)。成功后再检查公开链接和 RSS。

全量 ZIP 只含 `blog/`、`clips/`、`images/`、`redirects.json`、版本清单和文件校验值。它不迁移登录 Key、机器 Key、会话、审计记录和历史记录。应用备份只改变编辑区，尚未审核发布的内容不会随系统升级上线。

## 服务与数据位置

| 路径或服务 | 职责 |
| --- | --- |
| `/etc/aier-blog/admin.env` | 该实例的 `BLOG_SITE_ORIGIN` 与 `ADMIN_PUBLIC_ORIGIN` |
| `/opt/aier-blog/current` | 指向当前代码和预编译渲染器 |
| `/var/www/aier-blog/current` | 指向 Nginx 提供的静态文件 |
| `/var/lib/aier-blog/` | 编辑内容 `content/`、数据库 `state/`、历史 `history/`、回收站 `trash/`、任务 `jobs/` 和发布请求 `publish-requests/` |
| `/var/lib/aier-blog-published/` | 各公开版本对应的私有内容快照，仅供恢复和系统升级使用 |
| `/etc/nginx/conf.d/aier-blog.conf` | 首次安装生成的公开站和后台虚拟主机，后台禁用代理缓冲以实时传递日志 |
| `/etc/nginx/snippets/aier-blog-redirects.conf` | 随内容发布切换的公开重定向 |
| `aier-blog-admin.service` | 以 `aier-blog` 用户运行 Fastify，只监听 `127.0.0.1:4310` |
| `aier-blog-publish.path`、`aier-blog-publish.service` | 监听请求目录并调用固定的发布助手。后台进程无需通用 sudo 权限 |

系统升级走[日常升级](deployment.md#日常升级)，同时更换前后台并从已发布快照重新渲染。后台内容发布默认使用 `render-delta`，无有效基线时完整渲染。发布台显示实际模式、耗时、输出数量和回退原因。服务端 `BLOG_CONTENT_PUBLISH_MODE` 还可设为 `render-all` 或 `legacy-build`。Markdown 会保留受支持的静态 HTML，拒绝活动脚本和不支持的标签。

请单独备份服务配置、数据库、持久目录和已发布快照。代码归档不包含它们。公开版本通常保留最近五份，另保护正在使用和回滚所需的版本。图片回收站保留 30 天，服务启动时清理过期项。

## 常见问题

| 症状 | 先检查 |
| --- | --- |
| 登录返回 401 | 使用 `er-` Key，核对列表中的前缀、有效期和吊销状态。登录失败不会区分这些原因 |
| 本机 Key 无法登录服务器 | 比对 `Admin database:` 和目标实例的数据目录。到目标服务器重新创建 Key，切勿用本机数据库覆盖服务器 |
| 可读但保存时提示来源校验失败 | 检查 `ADMIN_PUBLIC_ORIGIN` 是否与浏览器地址完全一致，以及反向代理的转发头。重新登录后重试 |
| 显示维护中或升级中断 | 先看[旧站首次升级与恢复](deployment.md#旧站首次升级与恢复)，保留现场和快照 |
| 页面无法打开或发布无进度 | 在服务器上检查下列状态、回环接口与日志，再检查证书及 Nginx |

```sh
systemctl is-active nginx aier-blog-admin.service aier-blog-publish.path
curl -fsS http://127.0.0.1:4310/api/health
sudo nginx -t
sudo journalctl -u aier-blog-admin.service -n 80 --no-pager
sudo journalctl -u aier-blog-publish.service -n 80 --no-pager
```
