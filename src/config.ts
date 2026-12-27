import { ACCENTS } from './lib/preferences';

// 本地构建的默认地址。部署时由目标机器的 BLOG_SITE_ORIGIN 覆盖。
declare const __BLOG_SITE_ORIGIN__: string;
const origin = typeof __BLOG_SITE_ORIGIN__ !== 'undefined' ? __BLOG_SITE_ORIGIN__
  : typeof process !== 'undefined' ? process.env.BLOG_SITE_ORIGIN : undefined;
const url = resolveSiteOrigin(origin ?? 'https://blog.reaier.top');

function resolveSiteOrigin(value: string) {
  try {
    const parsed = new URL(value);
    if (/^https?:$/.test(parsed.protocol) && !parsed.username && !parsed.password
      && parsed.href === parsed.origin + '/') return parsed.origin;
  } catch { /* Use the same actionable error for malformed URLs. */ }
  throw new Error('BLOG_SITE_ORIGIN must be an HTTP(S) origin without a path, credentials, query or fragment.');
}

// 按域名展示备案。没有备案的站点可直接保留空数组。
const registrations: { host: string; label: string; href: string }[] = [
  { host: 'blog.reaier.top', label: '赣ICP备2026016483号', href: 'https://beian.miit.gov.cn/' },
  { host: 'blog.reaier.top', label: '赣公网安备36012402000305号', href: 'https://www.beian.gov.cn/portal/registerSystemInfo?recordcode=36012402000305' },
];

export const SITE = {
  title: "Aier's blogs",
  mark: 'AIER.',
  description: 'Aier 的技术笔记、工程实践与独立思考。',
  tagline: '关于技术、AI 与持续构建',
  author: 'Aier',
  email: 're.aier@outlook.com',
  github: 'https://github.com/ReAier/',
  locale: 'zh-CN',
  url,
  registrations: registrations.filter(({ host }) => host === new URL(url).hostname),
  navigation: [
    { label: '首页', href: '/' },
    { label: '文章', href: '/posts/' },
    { label: '标签', href: '/tags/' },
    { label: '归档', href: '/archive/' },
    { label: '关于', href: '/about/' },
  ],
  accents: ACCENTS,
} as const;
