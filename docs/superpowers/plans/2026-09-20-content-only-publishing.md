# 文章发布提速：系统预编译与内容静态生成分离计划

日期：2026-09-20

状态：已完成本地及隔离环境验收；未部署生产。

适用项目：D:/Blog，当前 Astro 7.2.1 / Node.js 24 / 静态站点与独立管理后台。

> 2026-11-20 实施进展：已实现并验证默认尝试 `render-delta`（无可信基线时自动全量渲染）；本地功能、权限、事务及隔离灰度已通过，100/1,000 篇正文场景达到性能门槛，六场景完整矩阵已复核。未执行生产升级或发布。详见[验证记录](./2026-11-20-content-publishing-verification.md)。

## 1. 结论与目标

**可以实现。目标不是让文章不经过渲染，而是让发布文章不再重新编译 Astro 页面模板、CSS、客户端 JavaScript 和系统依赖。**

推荐目标架构：**系统预编译渲染器 + 不可变内容快照 + 静态版本发布**。

- `npm run upgrade` 编译前台模板与资源、后台应用及内容渲染程序，负责系统升级。
- 后台“发布内容”调用当前系统版本已经编译好的渲染程序，读取本次文章快照，生成静态 HTML/XML/原始代码文件，不执行 Astro/Vite 系统构建。
- 访客仍然从 Nginx 读取完整静态版本；不改为访问时依赖 Node 服务生成页面。
- 第一阶段先实现“免系统编译的全量内容生成”；第二阶段再实现“只重新生成受到内容变化影响的页面”。两阶段分开验收，避免一次引入过多缓存失效逻辑。
- 首先做限定范围的技术验证。验证不通过，不直接改生产发布链路，也不把实验性方案写成已经可用的能力。

**不承诺固定秒数或倍数。** 当前没有服务器端阶段耗时基线；内容校验、快照复制、图片处理和最终发布复制仍有成本。

### 本轮范围与前提

1. 保留已有 URL、页面外观、SEO、RSS、标签、归档、Clip、图片、数学公式、代码高亮和 Mermaid 行为。
2. 不改变草稿和公开内容的判定规则，不引入新的定时发布逻辑。
3. 保留上一轮已实现的：已发布私有快照、系统与内容发布分离、共享部署锁、旧系统构建拦截、失败回滚、首次迁移哈希检查。
4. 上一轮工作区仍有未提交的修改。实施本计划前先评审并确认该基线，不能覆盖或回退这些修改。
5. 本文定义改造路线和验收门槛，不授权直接执行生产升级、发布或数据迁移。

## 2. 已核查的现状

| 位置 | 当前行为 | 对提速的影响 |
| --- | --- | --- |
| `D:/Blog/package.json` | `build` 执行 `astro check && astro build --force` | 后台完整构建会再次做系统检查，并强制构建 |
| `D:/Blog/admin/server/publish/runner.ts` | 发布依次运行 `npm run check`、`npm run build` | 当前存在两次 Astro 检查，且每次内容发布都会进入系统构建 |
| `D:/Blog/admin/server/publish/snapshot.ts` | 复制代码、内容，并逐项克隆依赖目录 | 每次发布都准备完整代码与依赖工作区；已修正为对复制后的内容计算哈希 |
| `D:/Blog/src/pages/posts/[...slug].astro` | `getCollection`、`getStaticPaths`、`render` | 文章当前依赖构建期内容集合，不能仅启动现有产物就假设它能读取新文章 |
| `D:/Blog/src/pages/index.astro` 等 | 在页面中读取集合并生成列表 | 内容变化还影响首页、列表、标签、归档及 RSS，不只是文章正文 |
| `D:/Blog/src/lib/clips.ts` | 模块顶层解析内容根目录 | 不可在同一个进程中切换全局环境变量混用多个内容快照 |
| `D:/Blog/src/integrations/managed-content.ts` | 构建完成时复制图片到 `media` | 内容发布脱离 Astro build 后需要显式的资源发布步骤 |
| `D:/Blog/src/integrations/mermaid.ts` | 构建完成时复制 Mermaid 静态模块 | 应改为系统产物的一部分，内容发布仅复用相同版本资源 |
| `D:/Blog/admin/server/routes/previews.ts` | 已使用 `createMarkdownProcessor` 和自定义插件渲染 Markdown | 可借鉴公共渲染管线，但预览 HTML 不能直接当作正式页面 |
| `D:/Blog/deployment/publish-release.sh` | 校验代码版本、保存私有内容快照、切换公开目录并健康检查 | 新方案继续复用这些安全边界，而不是直接改写在线目录 |

当前前台没有独立搜索索引路由。本计划不额外引入搜索功能；将来增加搜索索引时，必须把它纳入发布清单和内容依赖。

## 3. 方案比较与选择

| 方案 | 内容发布还执行系统构建吗 | 改动规模 | 主要限制 | 结论 |
| --- | --- | --- | --- | --- |
| A. 保留 Astro build，使用原生增量构建与持久缓存 | 是，仍进入构建流程，部分页面可跳过渲染 | 较小 | 实验性；需要持久缓存和准确 cacheKey；不满足严格的免系统编译目标 | 可作为较低成本替代方案，需单独确认 |
| B. 预编译渲染器生成静态发布版本 | 否；正常内容路径仅执行已编译程序 | 中到较大 | 需要拆分数据读取与页面视图，验证正式 Markdown 与资源行为 | **推荐，符合本次目标** |
| C. 前台直接改成在线 SSR 或浏览器动态读取内容 | 可不重编系统 | 较大 | 改变线上服务依赖、缓存、可用性和运维模型 | 本次不采用 |

### 原生增量构建的准确边界

已核查本地 Astro 7.2.1 源码和官方文档：

- `experimental.incrementalBuild` 是实验性功能；带 `cacheKey` 的 `getStaticPaths()` 页面可复用之前输出。
- 不带键的页面以及普通静态路由仍会渲染，不能理解为自动只重建改动的文章。
- `--force` 会忽略之前的增量缓存；现有每次新建快照且不复用 `.astro` 的做法也不会自然获得热缓存收益。
- 外部 Clip、图片、全局内容依赖必须正确计入失效判断；仅使用文章修改时间不足以确保正确。
- 当前官方限制还包括 `build.concurrency > 1` 时禁用该增量缓存、某些中间件变化不自动使页面缓存失效。

因此，不能通过“去掉 --force”或“开一个开关”就宣布已经完成本计划。A 可以提速，但与 B 的架构目标不同，本文后续实施任务采用 B。

## 4. 目标架构

```text
系统更新：npm run upgrade
  → 检查、测试、编译前后台代码
  → 生成版本固定的 renderer/server + renderer/client + artifact.json
  → 用最近已发布内容生成候选公开版本
  → 后台健康检查、公开版本原子切换

内容更新：后台发布
  → 固定当前系统版本、基线公开版本和本次内容快照
  → 内容、资源引用和重定向校验
  → 启动当前版本的已编译渲染器（无 Astro/Vite 编译）
  → 首期生成全部页面；后期只生成受影响页面
  → 组装完整静态候选目录、验证产物
  → 持锁复核系统版本与基线公开版本
  → 保存私有快照及发布清单、原子切换、健康检查

访客：Nginx → 当前静态目录（不访问渲染进程）
```

### 4.1 系统产物与兼容性

新增与当前 Astro/Node 兼容的官方 Node adapter，以独立配置构建“仅内部使用的渲染应用”。具体依赖版本在任务 1 的兼容性验证后固定到锁文件，不能直接使用浮动 latest 部署。

- 推荐新增 `D:/Blog/renderer/astro.config.ts` 与 `D:/Blog/renderer/src/pages/`，不立即替换当前静态构建配置。
- 抽取 `D:/Blog/src/views/` 的共享 Astro 视图；现有静态路由与新运行时路由均向视图传入同一数据结构。禁止复制两套完整页面模板长期各自维护。
- 新渲染应用采用官方支持的服务端产物，不依赖未公开的 Astro dist 内部导出，不将实验性 Container API 作为生产前提。
- 生成的 `renderer/dist/server`、`renderer/dist/client` 属于系统产物，不进入 Git。
- 产物清单包括系统版本、渲染器协议版本、Node 主版本、依赖锁哈希、配置/插件指纹、资源文件及 SHA-256。
- 渲染器必须从传入的只读内容快照读取数据，不从构建时嵌入的 `astro:content` 集合读取正文。
- CSS、客户端 JS、KaTeX 字体和 Mermaid 模块在系统构建时生成。必须验证内容中的代码语言等变化不会暗中要求再次生成系统 CSS 或脚本。

### 4.2 任务隔离与资源权限

- 每个发布任务使用独立进程；启动前固定 `BLOG_CONTENT_ROOT`、站点 origin 和系统产物版本。进程退出前不更换内容根目录。
- 内部渲染服务只监听回环地址，使用独立端口和任务令牌；请求路径仅来自已经校验的路由清单。绝不监听公网，不向外部用户开放任意文件/路径渲染接口。
- 渲染过程以后台普通账户运行，不以 root 执行 Markdown 渲染；继续禁止内容符号链接、路径穿越及未经批准的可执行内容。
- 源内容仍保留在任务目录的 `workspace/src/content`；保留 `workspace/dist`、`.code-release` 和 `.deploy-redirects.conf` 以兼容现有发布助手边界。
- 新快照模式仅复制内容，不复制源码和 node_modules；读取已经安装的只读系统依赖即可。
- 候选完整站点可以复制或 reflink 已发布文件。首版禁用可写硬链接与符号链接，以免修改候选时污染线上版本，也避免违反现有助手的符号链接策略。
- 私有快照及详细内容清单不放入公开目录。root-only 的发布记录若要被普通后台用于增量比较，应由固定助手导出经过校验的只读摘要到后台可读缓存；不得把整个私有快照目录改成公开可读。缓存可丢失，丢失时全量渲染。

### 4.3 渲染与 Markdown 一致性

新增运行时内容适配层与共享 Markdown 管线，沿用现有 frontmatter、草稿过滤、自定义围栏、图片 URL、Clip 引用与高亮行为。

数据接口草案（任务 2 完成后冻结；以下是计划接口，不是已实现的代码）：

```ts
export interface RenderedPost {
  slug: string;
  entry: {
    data: {
      title: string;
      description: string;
      publishedAt: Date;
      updatedAt?: Date;
      tags: string[];
      draft: boolean;
      featured: boolean;
      cover?: string;
    };
    body: string;
  };
  html: string;
  headings: Array<{ depth: number; slug: string; text: string }>;
  digest: string;
  clipDependencies: string[];
  imageDependencies: string[];
}
```

渲染后的正文作为受控 HTML 交给共享 Post 视图，不能直接把原始 Markdown 或不可信字段传给 `set:html`。统一确定 HTML 安全策略并做 XSS 回归；不能为了复用预览而静默删除原正式站点支持的格式。

完整性基线至少覆盖：目录锚点、代码复制、Clip 卡片及原始下载、KaTeX、Mermaid、图片、行内 HTML、SEO canonical、RSS、站内跳转、移动端布局和无动画偏好。

## 5. 增量范围：哪些页面必须重新生成

先以 `render-all` 对全部公开路由重新生成 HTML/XML、验证输出等价，不重新编译系统。当前默认 `render-delta`；无可信基线时自动退回 `render-all`。

| 内容变化 | 必须更新的输出 |
| --- | --- |
| 新增/删除文章、草稿与公开状态变化 | 新旧文章路径、首页、文章列表、归档、标签总览、新旧相关标签页、RSS、站点地图 |
| 修改文章正文 | 该文章页；所有实际依赖正文摘要、阅读时长等数据的聚合页。首版保守重建全部聚合页 |
| 修改标题、描述、标签、日期、精选状态、封面 | 该文章页及全部聚合页；删除消失的标签路由 |
| 修改/删除 Clip 或修改 Clip 元数据 | Clip 页面、原始下载及引用它的所有文章页；无效引用必须先拒绝发布 |
| 新增/删除/替换图片 | 受影响 `media` 输出、引用该图片的页面；删除前验证引用；失效策略与内容寻址规则保持一致 |
| 修改重定向 | 重定向 include、路径冲突检查；若同时改 slug，还要删除旧页面并生成新页面 |
| 更换系统版本、Markdown 插件或渲染协议 | 禁止跨版本复用，使用新系统产物全量内容渲染 |
| 全局渲染上下文改变 | 全量渲染，例如影响页脚年份的时间上下文、站点配置/语言/时区等；不能只看文件变动 |

没有内容变化时，只有“完整内容哈希、系统身份和渲染上下文均不变，且基线完整”才可返回无需发布。草稿编辑即使不改变公开 HTML，也应保存新的成功发布内容快照/记录，避免下一次系统升级使用错误基线。

### 清单和失效规则

建议在 `D:/Blog/admin/server/publish/manifest.ts` 定义：

```ts
export interface PublishManifest {
  version: 1;
  codeRelease: string;
  rendererAbi: number;
  rendererDigest: string;
  contentHash: string;
  renderContextHash: string;
  sourceFiles: Record<string, string>;
  outputs: Record<string, {
    kind: 'html' | 'xml' | 'text' | 'asset';
    sha256: string;
    dependencyDigest: string;
    dependencies: string[];
  }>;
}
export interface RenderPlan {
  mode: 'all' | 'delta' | 'unchanged';
  renderPaths: string[];
  reusePaths: string[];
  removePaths: string[];
  reason: string;
}
```

输入变化按文件内容 SHA-256 判断，不能只依赖修改时间。文件路径必须标准化并拒绝目录逃逸。输出清单不能只追加：删除、转草稿和重命名都必须从新候选中移除旧输出。

聚合页首版全部刷新；不急于证明首页前四项等细粒度排序依赖。清单缺失、损坏或不兼容时，降级为**同一个预编译渲染器的全量内容渲染**，而不是继续使用可疑缓存。

## 6. 实施任务与验证门槛

所有实现任务遵循：先写失败测试 → 运行确认失败 → 最小实现 → 定向测试 → 完整验证 → 评审。代码提交按任务拆分，由实施时的协作流程决定；本计划不自动提交当前工作区。

### 任务 0：建立耗时基线，不先猜瓶颈

涉及文件：
- 修改 `D:/Blog/admin/server/publish/coordinator.ts`、`D:/Blog/admin/server/publish/runner.ts`、`D:/Blog/admin/server/publish/snapshot.ts`。
- 新增 `D:/Blog/tests/publish-timings.test.ts`。
- 新增 `D:/Blog/scripts/benchmark-publish.ts`，仅对临时目录和测试环境工作，不触发生产切换。

步骤：
- [x] 写测试：成功和失败任务都记录完整阶段与总时长，不出现负数，不记录文章正文或凭据。
- [x] 记录准备快照、克隆依赖、内容校验、Astro check、系统打包、页面生成、复制、健康检查的独立耗时。
- [x] 使用匿名夹具建立约 100 篇、1,000 篇文章及真实规模资源样本；分别测冷启动、热启动、正文修改、带图片/Clip 的修改、删除和系统更新。
- [x] 每个场景测至少 10 次，报告中位数、P95、峰值内存与磁盘占用，注明硬件、Node、依赖和系统版本。

验证命令：`npm test -- --run tests/publish-timings.test.ts`。预期：全部通过；报告可解释总时间的主要组成。

### 任务 1：预编译渲染器技术验证（Go / No-Go）

涉及文件：
- 新增 `D:/Blog/renderer/astro.config.ts`、`D:/Blog/renderer/src/pages/probe/[slug].astro`。
- 新增 `D:/Blog/tests/renderer-artifact.test.ts`。
- 修改 `D:/Blog/package.json`、`D:/Blog/package-lock.json`，仅在批准实施后加入兼容的 Node adapter 和 `renderer:build` 命令。

步骤：
- [x] 写验收测试：编译一次渲染器，对快照 A 生成文章，再对不同进程中的快照 B 生成新文章；第二次不允许调用 Astro build、Vite 或 npm 安装。
- [x] 使用正式布局、Markdown 扩展、KaTeX、Clip 和 Mermaid 样例，不只验证一个简单 Hello 页面。
- [x] 验证 Node 24 启动、产物依赖可解析、外部 CSS/JS 和字体路径稳定、内部进程关闭时端口回收。
- [x] 验证内容数据不是构建时烘焙进去的：B 中新增 slug 必须在不重新编译的条件下可渲染。
- [x] 验证一个任务不能读取另一个任务的内容；渲染服务不监听公网。

运行：`npm run renderer:build`、`npm test -- --run tests/content-render-publish.test.ts`（包括原计划的产物与隔离用例）。

**通过门槛：**上述测试全部通过，正式功能样例与旧静态构建等价，内容生成无需任何系统编译命令。若不通过，停止后续改造，提交具体兼容性问题，重新选择方案 A 或调整设计；不依赖未公开内部接口强行上线。

### 任务 2：共用内容模型和页面视图

涉及文件：
- 新增 `D:/Blog/src/lib/runtime-content.ts`、`D:/Blog/src/lib/markdown-pipeline.ts`、`D:/Blog/src/views/`。
- 修改 `D:/Blog/src/pages/` 现有文章、列表、首页、归档、标签、Clip、RSS 路由。
- 修改 `D:/Blog/admin/server/routes/previews.ts`，复用公共 Markdown 能力，但保留预览专有资源地址。
- 新增 `D:/Blog/renderer/src/pages/` 对应内部服务端路由。
- 新增 `D:/Blog/tests/runtime-content.test.ts`、`D:/Blog/tests/renderer-parity.test.ts`。

步骤：
- [x] 为草稿过滤、日期排序、标签冲突、特殊字符 slug、Clip/图片依赖、错误 frontmatter 写失败测试。
- [x] 实现快照根目录显式传入的内容读取，返回统一的 `RenderedPost` 数据结构；共享视图不再直接调用 `getCollection`。
- [x] 将页面 HTML 模板抽为共享视图，旧静态路由仍能继续完成原 `npm run build`，作为可用回退与对照组。
- [x] 对完整夹具分别执行旧构建和新渲染，比较规范化 DOM、正文、目录、SEO、RSS、下载内容和资源引用；不只比较文件是否存在。
- [x] 样式与交互做桌面、移动端截图和浏览器验证；HTML 输出差异必须有解释。

运行：`npm test -- --run tests/runtime-content.test.ts tests/content-render-publish.test.ts`（包括静态/运行时输出对照）、`npm run build`、`npm run renderer:build`。

### 任务 3：实现免编译的全量内容发布

涉及文件：
- 新增 `D:/Blog/admin/server/publish/artifact.ts`、`D:/Blog/admin/server/publish/materialize.ts`。
- 修改 `D:/Blog/admin/server/publish/runner.ts`、`D:/Blog/admin/server/publish/snapshot.ts`、`D:/Blog/admin/server/routes/publish.ts`。
- 新增 `D:/Blog/tests/content-render-publish.test.ts`。
- 修改 `D:/Blog/renderer/astro.config.ts`、`D:/Blog/src/integrations/managed-content.ts`、`D:/Blog/src/integrations/mermaid.ts` 对应产物接入；不破坏旧静态模式。

约定入口：

```ts
export async function materializeRelease(options: {
  artifactRoot: string;
  contentRoot: string;
  outputRoot: string;
  codeRelease: string;
  mode: 'all' | 'delta';
  baseline?: PublishManifest;
}): Promise<{ manifest: PublishManifest; rendered: number; reused: number }>;
```

步骤：
- [x] 写失败测试：发布命令轨迹不得出现 `astro check`、`astro build`、Vite 构建、`npm ci` 或 `admin:build`。
- [x] 在生成内容快照前固定系统产物真实路径，验证 `artifact.json`、协议和资源哈希。缺少合格产物直接报错，不读取上一个系统版本的产物替代。
- [x] 添加轻量内容快照分支，不复制整个源码树或 node_modules；保留当前完整快照分支供 legacy 回退。
- [x] 启动短生命周期渲染进程、生成路由清单、获取所有页面并写入候选静态目录。所有读写只针对候选，不碰 current。
- [x] 显式生成 RSS、站点地图、404、Clip 原始文件及图片目录。服务端模式不能假设原 `@astrojs/sitemap` 会自动知道所有动态文章路径；排除 Clip 的现有 sitemap 规则必须保留。
- [x] 组装预编译 CSS/JS、KaTeX 字体、Mermaid 模块和公共文件；扫描 HTML 中本地资源引用，缺失则失败。
- [x] 保留全量内容与引用校验及产物验证。将代码类型检查移到系统升级入口，不把 schema 校验随之删除。

运行：`npm test -- --run tests/content-render-publish.test.ts`。验收：全部内容可正确上线，普通发布零系统编译，旧站在渲染失败时保持不变。

### 任务 4：加入增量清单和受影响页面计算

涉及文件：
- 新增 `D:/Blog/admin/server/publish/manifest.ts`、`D:/Blog/admin/server/publish/dependencies.ts`、`D:/Blog/admin/server/publish/diff.ts`。
- 修改 `D:/Blog/admin/server/publish/materialize.ts`。
- 新增 `D:/Blog/tests/publish-diff.test.ts`、`D:/Blog/tests/incremental-output.test.ts`。

约定纯函数：

```ts
export function planRender(previous: PublishManifest | undefined,
  next: PublishManifest): RenderPlan;
```

步骤：
- [x] 测试：只改一篇正文，重渲染该文章和保守聚合页，其他文章复用。
- [x] 测试：Clip 修改让全部引用文章失效；删除/转草稿/改 slug 确实删除旧文件；标签改名同时刷新新旧标签路径。
- [x] 测试：同一内容在不同系统版本、协议版本、渲染上下文下不可复用；基线缺失或损坏退化为全量渲染。
- [x] 实现按输入内容和依赖图计算指纹；在候选目录复用文件时验证输出哈希，不信任随意编辑的缓存清单。
- [x] 清单中的删除仅作用于候选目录；以相同新快照做全量渲染，要求“增量候选与全量候选”的文件清单和规范化输出一致。

验收测试示例：

```ts
expect(planRender(oldManifest, changedBodyManifest).renderPaths)
  .toContain('/posts/example/');
expect(planRender(oldManifest, changedBodyManifest).reusePaths)
  .toContain('/posts/untouched/');
expect(planRender(oldManifest, newSystemManifest).mode).toBe('all');
```

运行：`npm test -- --run tests/publish-diff.test.ts tests/content-render-publish.test.ts`（包括增量/全量候选一致性）。

### 任务 5：接入系统升级与安全切换

涉及文件：
- 修改 `D:/Blog/scripts/upgrade.ts`、`D:/Blog/deployment/install-code.sh`。
- 修改 `D:/Blog/deployment/publish-release.sh`、`D:/Blog/deployment/publish-worker.sh`。
- 修改 `D:/Blog/admin/server/publish/runner.ts` 请求数据与清单处理。
- 扩展 `D:/Blog/tests/admin-deployment-scripts.test.ts`、`D:/Blog/tests/upgrade-script.test.ts`、`D:/Blog/tests/deployment-transactions.py`。

步骤：
- [x] 新测试覆盖系统升级编译渲染器、使用已发布内容生成静态站点、待审内容不上线。
- [x] 保留当前升级暂挂发布 path、等待 worker、共享 flock、锁描述符继承与主 shell 回滚保护。
- [x] 保持已有请求字段及严格白名单；基线使用 `.base-release` sidecar，旧任务缺少基线时拒绝切换，明确要求重试。
- [x] 切换锁内不仅复核 `.code-release`，还复核任务开始时的基线公开 release，防止两个内容任务基于不同时间点覆盖。基线变化则明确拒绝并允许重试。
- [x] 发布助手把 root-only 内容快照、版本身份、公开目录和摘要纳入同一发布事务；摘要仅包含公开输出的路径与哈希，可丢失，不成为内容真相。
- [x] 注入内容校验、渲染进程、磁盘写入、Nginx、健康检查和回滚本身失败；不得破坏在线目录，不得清理仍被 current 引用的版本。

运行：`npm test -- --run tests/admin-deployment-scripts.test.ts tests/upgrade-script.test.ts`、Linux/WSL 下 `python3 tests/deployment-transactions.py`，然后 `npm run upgrade -- --dry-run`。此阶段仍不自动连接生产执行升级。

### 任务 6：可观测性、灰度与性能验收

涉及文件：
- 修改 `D:/Blog/admin/client/src/pages/PublishPage.tsx`、`D:/Blog/admin/client/src/types.ts`。
- 修改 `D:/Blog/admin/server/publish/coordinator.ts` 和相关 API schema。
- 新增 `D:/Blog/tests/publish-mode-ui.test.tsx`。
- 更新 `D:/Blog/README.md`、`D:/Blog/docs/deployment.md`、`D:/Blog/docs/admin-backend.md`。

运行模式由服务器配置决定，不允许普通内容发布请求指定任意渲染程序。没有配置时默认使用 `render-delta`：

```text
BLOG_CONTENT_PUBLISH_MODE=legacy-build | render-all | render-delta
```

步骤：
- [x] UI 显示模式、各阶段耗时、生成/复用/删除文件数及退化原因；不能仍笼统显示“完整构建”而隐藏实际行为。
- [x] 先在测试环境运行 `render-all` 对照旧流程；内容和页面功能一致后，再开启 `render-delta`。
- [x] 清单问题可自动由 delta 退化为 all，仍不编译系统；渲染器本身失败则保留旧站并报错。
- [x] 回退 `legacy-build` 必须由运维明确配置并记录。它会恢复完整构建，不能静默执行后仍声称发布零编译。
- [x] 用任务 0 的相同样本和环境复测。目标：100/1,000 篇样本单篇正文更新的中位耗时至少降低 40%，P95 不高于原流程；这是验收目标，不是未经测量的承诺。
- [x] 已记录快照与复制耗时；进一步存储优化单独评估，本次未放松完整性或权限校验。

## 7. 最终验收清单

- [x] 正常内容发布不执行 Astro/Vite/后台构建，也不安装依赖；从调用轨迹和日志验证。
- [x] 同一系统版本支持任意合法新文章，不依赖其在系统编译时已经存在。
- [x] 系统升级仍只使用最近成功发布的内容；待发布编辑不会旁路上线。
- [x] 增量输出与相同快照的全量输出等价，包含删除、草稿、标签、Clip、图片、RSS、sitemap 与重定向。
- [x] 普通后台账户可读取所需系统资源和增量摘要，但不能读取 root-only 私有快照，也不能写系统产物。
- [x] 草稿、原始 Markdown、详细私有清单和任务令牌不出现在公开产物中。
- [x] 前台外观和交互不退化，内部渲染端口不对公网开放，访客不依赖渲染进程存活。
- [x] 升级/发布冲突、基线变更、进程失败和回滚失败均有测试，保留旧版本及恢复现场。
- [x] 全部 Vitest、前后台检查和构建、Linux 部署事务测试、升级 dry-run 通过。
- [x] 记录真实性能报告；未达到目标时说明瓶颈，不以“已分离职责”替代提速证据。

## 8. 风险与不做事项

1. **最大风险是正式页面与现有 Markdown 管线不一致。** 技术验证和输出对比是进入生产前的硬门槛。
2. **这不是只删掉一条 npm 命令。** 构建期集合、运行时内容读取、图片/字体/Mermaid 资源和 sitemap 都要迁移或显式接管。
3. **内容快照与产物组装仍可能是 O(N)。** 增量渲染不会自动把整个发布事务变成 O(1)。先测量，不承诺秒发。
4. **不共享跨任务可变的全局内容缓存。** 模块级路径和高亮/渲染器缓存必须限定在同一系统与快照上下文。
5. **不直接修改 current，不允许可写硬链接污染旧版本，不把私有内容放进静态资源缓存。**
6. **不同时做前台在线 SSR、全文搜索、数据库迁移、模板重设计或 CDN 改造。**
7. 在任务 1 通过前，不能把架构可行性当作本项目兼容性已经得到证明。

## 9. 资料与验证边界

核查日期：2026-09-20。

本地主要依据：
- `D:/Blog/node_modules/astro/dist/types/public/config.d.ts` 的 `experimental.incrementalBuild` 定义。
- `D:/Blog/node_modules/astro/dist/core/build/incremental.js` 的缓存加载、force、页面依赖与失效实现。
- 本文第 2 节所列项目源码及当前发布助手。

已读取的官方资料地址（只作为接口与限制依据；不代表本项目已完成验证）：

```text
https://docs.astro.build/en/reference/experimental-flags/incremental-build/
https://docs.astro.build/en/guides/on-demand-rendering/
https://docs.astro.build/en/guides/integrations-guide/node/
```

官方 Node adapter 能输出服务端运行程序；将它用于“内部渲染后保存为静态发布目录”是本文提出的项目设计，不是 Astro 原生的一键离线增量发布承诺。

## 10. 建议执行顺序

**先批准方案 B 的方向，再执行任务 0 和任务 1。** 两项结果形成第一道决策门槛。通过后依次实施任务 2、3、5，以 `render-all` 完成“发文章不编译系统”；随后实施任务 4 与任务 6，开启真正的按变化增量生成。

若希望控制改动范围，可另行选择方案 A，但其验收目标必须改为“原有构建流程提速”，不能与本计划的“内容发布零系统编译”混为一谈。
