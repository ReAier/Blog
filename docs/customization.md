# 自定义站点

改标题、介绍和链接只需要编辑下面三个文件。默认值保留原站的文字、梅花背景和明暗配色。示例只展示要修改的字段。

| 想改的内容 | 文件 | 字段 |
| --- | --- | --- |
| 站名、导航角标、作者和简介 | [src/config.ts](../src/config.ts) | `SITE.title`、`mark`、`author`、`description`、`tagline` |
| 导航文字和顺序 | [src/config.ts](../src/config.ts) | `navigation` 中的 `label` 和数组顺序 |
| 邮箱、GitHub、按域名显示的备案 | [src/config.ts](../src/config.ts) | `email`、`github`、`registrations` |
| 首页标题、右侧介绍、精选和最近更新 | [src/copy.ts](../src/copy.ts) | `home` |
| 文章列表、搜索提示、空状态、文章和 Clip 页 | [src/copy.ts](../src/copy.ts) | `posts` |
| 标签、归档、关于、404 和页脚 | [src/copy.ts](../src/copy.ts) | `tags`、`archive`、`about`、`notFound`、`footer` |
| 后台名称、登录页、导航、设置菜单、页面介绍 | [admin/client/src/copy.ts](../admin/client/src/copy.ts) | `ADMIN_COPY` 里的 `brand`、`login`、`navigation`、`settings`、`dashboard`、`pages` |

## 换首页标题

在 `home` 中替换这几行。`line1` 是第一行，`line2`、`accent` 和 `ending` 拼成第二行。只有 `accent` 使用当前强调色。

```ts
eyebrow: 'Field notes / Since 2026',
line1: '路上所见，',
line2: '写成',
accent: '故事',
ending: '。',
introLabel: '00 / NOTES',
intro: '记录旅途、工具和生活里的小发现。',
```

`intro` 默认引用 `SITE.tagline`。如果换成上面的完整句子，以后改 `tagline` 就不会再影响这一段。保留模板中的换行，文字里无需写 HTML。中文标题尽量接近原来的长度，尤其要在窄屏检查是否多折了一行。

## 换关于页和联系方式

`about.paragraphs` 每一项是一段，`about.highlights` 每一项是一个列表项。把 `highlights` 改成 `[]` 会隐藏这整段列表，`closing` 留空会隐藏末段。

```ts
paragraphs: [
  '我住在海边，喜欢记录自然和软件。',
  '这里也放一些读书笔记。',
],
highlights: ['每月更新', '可以用 RSS 订阅'],
```

`SITE.email` 填邮箱地址，`SITE.github` 填完整的 HTTPS 主页地址。两个字段都可以设为 `''`。邮箱同时用于页脚和关于页。两个值都留空时，关于页隐藏联系区域。

`registrations` 的每一项由域名、展示文字和链接组成。`host` 只填域名，不含协议和路径。只有与当前站点主机名相符的条目会显示。若无需要展示的备案信息，可以把数组置空，保留前面的类型声明。

## 改后台

登录大标题由 `login.headline` 和带强调色的 `login.accent` 组成。后台的主标记跟随 `SITE.mark`，最后一个字符使用强调色。登录页的背景字母 `login.watermark` 默认使用标记的首字符，设成空字符串即可隐藏。左上角由 `wordmark`、`separator` 和 `suffix` 拼成。`navigation` 控制导航标签，`pages` 控制页面中的中英文标题和说明，短标签用于较窄的屏幕。`dashboard` 可以改统计卡片、最近稿件和发布入口的文字。改这些值不会移动路由或改变权限。

## 预览和上线

1. 在项目根目录运行 `npm run dev`，打开终端显示的地址。
2. 参照[本地调试](admin-backend.md#本地调试)启动后台服务和前端，打开 [http://localhost:4322](http://localhost:4322)。
3. 切换浅色、深色和手机宽度，检查标题换行、菜单和链接。执行 `npm run build` 后执行 `npm test -- --run`。
4. 文案属于系统源码。已有站点按[日常升级](deployment.md#日常升级)发布。只改文案无需额外发布文章。

域名由[部署目标](deployment.md#配置部署目标)或构建环境的 `BLOG_SITE_ORIGIN` 确定。切换主题的颜色、背景预设和资源地址在 [src/lib/preferences.ts](../src/lib/preferences.ts)。本页涉及的配置会进入网页或浏览器资源，请勿放入密钥。
