import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const output = (file: string) => readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8');

describe('public page asset boundaries', () => {
  it.each(['index.html', 'posts/index.html', 'tags/index.html', 'about/index.html', 'archive/index.html'])(
    'keeps math fonts and styles off %s',
    async (file) => {
      const html = await output(file);
      const cssPaths = [...html.matchAll(/href="\/(_astro\/[^"]+\.css)"/g)].map((match) => match[1]!);
      const css = [html, ...await Promise.all(cssPaths.map(output))].join('\n');
      expect(css).toContain('--ink-color');
      expect(css).not.toMatch(/@font-face\s*\{[^}]*KaTeX/);
    },
  );

  it('preserves the original homepage and keeps local search on the writing index', async () => {
    const html = await output('index.html');
    expect(html).toContain('Personal log / Since 2026');
    expect(html).toContain('00 / INTRO');
    expect(html).toContain('href="/posts/"');
    expect(html).toContain('href="/archive/"');
    expect(html).toContain('href="/rss.xml"');
    const index = await output('posts/index.html');
    expect(index).toContain('data-post-search');
    expect(index).toContain('搜索文章标题、摘要或标签');
  });
});
