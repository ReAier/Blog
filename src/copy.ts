import { SITE } from './config';

// 页面上的固定文字。只写纯文本，换行、强调色和链接由模板处理。
// 站名、作者、导航、联系方式、备案及域名在 src/config.ts。
export const home = {
  eyebrow: 'Personal log / Since 2026',
  line1: '记录思考，',
  line2: '持续',
  accent: '构建',
  ending: '。',
  introLabel: '00 / INTRO',
  intro: `${SITE.tagline}。在清晰与克制之间，保存真实的实践和想法。`,
  featuredLabel: 'Selected notes',
  featuredTitle: '精选文章',
  latestLabel: 'Latest writing',
  latestTitle: '最近更新',
  browseAll: '浏览全部 →',
};

export const posts = {
  title: '文章',
  eyebrow: 'All writing',
  description: `${SITE.author} 的全部文章。`,
  lead: '按时间排列的技术笔记、实践记录与个人思考。',
  empty: '暂时没有公开文章。',
  searchLabel: '搜索文章标题、摘要或标签',
  searchPlaceholder: '搜索标题、摘要或标签',
  noResults: '没有匹配的文章，换个关键词试试。',
  articleLabel: 'Article / Writing',
  returnToList: '← 返回文章列表',
  clipLabel: 'Cloud clipboard',
};

export const tags = {
  title: '标签',
  eyebrow: 'Topics',
  description: `按主题浏览 ${SITE.title}。`,
  lead: '从主题进入，寻找相关的记录与思考。',
  empty: '暂时没有公开标签。',
  topicLabel: 'Topic',
  topicDescription: (name: string) => `${SITE.title} 中标记为 ${name} 的文章。`,
  count: (total: number) => `共 ${total} 篇文章。`,
};

export const archive = {
  title: '归档',
  eyebrow: 'Timeline',
  description: `${SITE.title} 的文章时间线。`,
  lead: '沿着时间，重新查看已经写下的内容。',
  empty: '暂时没有可归档的文章。',
};

export const about = {
  title: '关于',
  eyebrow: 'About',
  description: `关于 ${SITE.author} 和这个博客。`,
  greeting: `你好，我是 ${SITE.author}。`,
  paragraphs: [
    '这里是我的个人博客，用来记录技术、AI、工程实践与持续构建过程中的思考。',
    '我相信真正有用的知识来自实践，也相信写作能够让经验变得清晰。这个站点保持轻量、开放和可持续：文章使用 Markdown 编写，由 Astro 构建为静态页面。',
  ],
  siteHeading: '关于本站',
  highlights: [
    '中文内容为主，保留必要的英文技术术语。',
    '没有跟踪脚本、广告和复杂账户系统。',
    '视觉可以切换深浅模式与强调色。',
  ],
  contactHeading: '联系我',
  emailLabel: '邮箱',
  closing: '关于我的更多信息会在这里持续补充。',
};

export const notFound = {
  title: '页面未找到',
  description: '你访问的页面不存在。',
  heading: '页面走丢了',
  lead: '可能是链接已经变化，也可能这篇文章还没有被写出来。',
  back: '返回首页',
};

export const footer = {
  note: 'Built with Astro · Keep building.',
  linksLabel: '网站备案与联系方式',
};
