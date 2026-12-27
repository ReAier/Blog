import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

describe('tag article list contract', () => {
  it('uses the same semantic list and article component as the posts index', async () => {
    for (const path of ['src/views/Tag.astro', 'src/views/PostIndex.astro']) {
      const page = await read(path);

      expect(page).toContain("import PostListItem from '../components/PostListItem.astro'");
      expect(page).toMatch(/<ol class="post-list">\s*\{posts\.map\(\(post\) => <PostListItem post=\{post\} \/>\)\}\s*<\/ol>/);
      expect(page).not.toContain('PostCard');
      expect(page).not.toContain('post-grid');
    }
  });

  it('retains tag headings, article counts, filtering and newest-first sorting', async () => {
    const route = await read('src/pages/tags/[tag].astro');
    const page = await read('src/views/Tag.astro');

    expect(route).toContain('collectTags(posts).map((tag) =>');
    expect(route).toContain('!post.data.draft');
    expect(page).toContain('<h1 class="page-title">#{tag}</h1>');
    expect(page).toContain('{copy.count(posts.length)}');
    expect(page).toContain('const posts = sortPostsNewestFirst(');
    expect(page).toContain('post.data.tags.some(');
    expect(page).toContain("item.toLocaleLowerCase('zh-CN') === tag.toLocaleLowerCase('zh-CN')");
  });

  it('keeps featured cards on the homepage and topic links on the tags index', async () => {
    const home = await read('src/views/Home.astro');
    const tags = await read('src/views/TagIndex.astro');

    expect(home).toContain('<div class="post-grid">{featured.map((post) => <PostCard');
    expect(tags).toContain('<ul class="tag-list">');
    expect(tags).toContain('href={`/tags/${encodeURIComponent(tag.name)}/`}');
  });
});
