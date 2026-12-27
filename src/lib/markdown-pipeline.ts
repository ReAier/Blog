import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import rehypeKatex from 'rehype-katex';
import remarkMath from 'remark-math';
import { remarkCalloutCards } from './remark-callout-card';
import { remarkClipCards } from './remark-clip-card';
import { remarkManagedImages } from './remark-managed-images';
import { remarkMermaid } from './remark-mermaid';
import { remarkProblemCards } from './remark-problem-card';
import { remarkReferenceCards } from './remark-reference-card';
import { SHIKI_CONFIG } from './syntax-highlighting';

export function markdownOptions(clipsRoot: string) {
  return {
    smartypants: false as const,
    remarkPlugins: [
      remarkMath, remarkManagedImages, [remarkClipCards, { clipsRoot }] as [typeof remarkClipCards, { clipsRoot: string }],
      remarkCalloutCards, remarkReferenceCards, remarkProblemCards, remarkMermaid,
    ],
    rehypePlugins: [rehypeKatex],
  };
}

export function createPublicMarkdownProcessor(clipsRoot: string) {
  return createMarkdownProcessor({ ...markdownOptions(clipsRoot), syntaxHighlight: 'shiki', shikiConfig: SHIKI_CONFIG });
}
