import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { home, posts } from '../src/copy';
import { parse, type DefaultTreeAdapterTypes } from 'parse5';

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
    const text = (node: DefaultTreeAdapterTypes.ChildNode): string =>
      'value' in node ? node.value : 'childNodes' in node ? node.childNodes.map(text).join('') : '';
    const content = parse(html).childNodes.map(text).join('');
    expect(content).toContain(home.eyebrow);
    expect(content).toContain(home.introLabel);
    expect(content).toContain(home.line1 + home.line2 + home.accent + home.ending);
    expect(html).toContain('href="/posts/"');
    expect(html).toContain('href="/archive/"');
    expect(html).toContain('href="/rss.xml"');
    const index = await output('posts/index.html');
    const indexText = parse(index).childNodes.map(text).join('');
    if (index.includes('class="post-list-item"')) {
      expect(index).toContain('data-post-search');
      expect(indexText).toContain(posts.searchLabel);
    } else {
      expect(indexText).toContain(posts.empty);
      expect(index).not.toContain('data-post-search');
    }
  });
});
