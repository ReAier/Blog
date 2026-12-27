import { SITE } from '../../../src/config';

// 这里控制后台的标题、登录页、导航和各页简介。路由和权限仍由应用管理。
const brand = `${SITE.author} Blog`;
export const ADMIN_COPY = {
  brand,
  windowTitle: `${brand} 后台`,
  startTitle: `编辑部工作台 · ${brand}`,
  description: `${brand} 编辑部管理后台`,
  login: {
    wordmark: SITE.author,
    watermark: Array.from(SITE.mark)[0] ?? '',
    separator: '.',
    suffix: 'Blog',
    edition: 'PRIVATE EDITION',
    seal: '编',
    eyebrow: `${brand} · 编辑工作区`,
    headline: '继续写',
    accent: '。',
    formLabel: 'Key sign in',
    formTitle: '进入编辑部',
    submit: '打开工作台',
  },
  navigation: {
    dashboard: '工作台', dashboardShort: '首页',
    posts: '文章', clips: '剪切板', images: '图片库',
    publish: '发布与日志', publishShort: '发布',
    postEditor: '文章编辑', clipEditor: '剪切板编辑',
  },
  settings: { trash: '回收站', backups: '备份', security: '密钥与安全' },
  dashboard: {
    newPost: '＋ 新建文章',
    stats: { posts: '全部文章', clips: '剪切板', images: '图片资产', publish: '最近发布' },
    recentTitle: '最近稿件',
    recentLabel: 'Recent desk',
    allPosts: '查看全部 →',
    noPosts: '还没有稿件。从第一篇文章开始。',
    publishTitle: '发布脉搏',
    publishLabel: 'Production',
    noRelease: '准备好后前往发布台生成新版本。',
    openPublish: '打开发布台',
  },
  pages: {
    dashboard: { eyebrow: 'Morning edition', title: '今日编辑台', description: '从草稿到上线，所有内容工作在一处完成。' },
    posts: { eyebrow: 'Story desk', title: '文章', description: '维护 frontmatter、正文、预览与每一次修订。' },
    clips: { eyebrow: 'Code library', title: '剪切板', description: '管理可独立复用的代码与文本剪切内容。' },
    images: { eyebrow: 'Visual archive', title: '图片库', description: '支持 JPEG、PNG 和 WebP。上传后会自动校正方向并压缩为 WebP。' },
    publish: { eyebrow: 'Production room', title: '发布与日志', description: '仅发布文章、图片、代码剪切板及重定向变更。前后台系统更新统一使用 npm run upgrade。' },
    backups: { eyebrow: 'Archive room', title: '备份', description: '导出或验证包含文章、Clips、图片和重定向清单的全量 ZIP。' },
    trash: { eyebrow: 'Recovery', title: '回收站', description: '统一查看并恢复已删除的文章、剪切内容和图片。' },
    security: { eyebrow: '访问控制', title: '密钥管理', description: '分别管理后台登录和自动化访问。' },
  },
};
