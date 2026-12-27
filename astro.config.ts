import { unified } from '@astrojs/markdown-remark';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';
import { katexFontDisplayIntegration } from './src/integrations/katex-font-display';
import { managedContentIntegration } from './src/integrations/managed-content';
import { mermaidIntegration } from './src/integrations/mermaid';
import { getContentPaths } from './src/lib/content-paths';
import { markdownOptions } from './src/lib/markdown-pipeline';
import { SITE } from './src/config';
import { SHIKI_CONFIG } from './src/lib/syntax-highlighting';

const contentPaths = getContentPaths();

export default defineConfig({
  site: SITE.url,
  output: 'static',
  cacheDir: './.astro',
  vite: {
    cacheDir: '.astro/vite',
  },
  integrations: [
    sitemap({ filter: (page) => !page.includes('/clips/') }),
    managedContentIntegration(contentPaths.images),
    katexFontDisplayIntegration(),
    mermaidIntegration(),
  ],
  markdown: {
    syntaxHighlight: 'shiki',
    shikiConfig: SHIKI_CONFIG,
    processor: unified(markdownOptions(contentPaths.clips)),
  },
});
