import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPostRenderer, loadPublicPosts } from '../src/lib/runtime-content';
import { createRendererFixture, writeFixturePost } from './fixtures/renderer';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(resolve(tmpdir(), 'blog-runtime-'));
  await createRendererFixture(root, 'fixture');
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

describe('runtime content', () => {
  it('rejects executable HTML instead of silently changing published content', async () => {
    await writeFixturePost(root, 'bad', '<img src="/favicon.png" onerror="alert(1)">');
    const post = (await loadPublicPosts(root)).find((item) => item.id === 'bad')!;
    await expect(createPostRenderer(root)(post)).rejects.toThrow('Unsafe');
  });

  it('rejects ambiguous route segments and the same invalid cover as the static schema', async () => {
    const path = resolve(root, 'blog/fixture.md');
    const document = '---\ntitle: Fixture\ndescription: Fixture\npublishedAt: 2026-09-20\ntags: ["a/b"]\ndraft: false\nfeatured: false\n---\n';
    await writeFile(path, document);
    await expect(loadPublicPosts(root)).rejects.toThrow('tag');
    await writeFile(path, document.replace('"a/b"', '"C++"').replace('featured: false', 'featured: false\ncover: not-a-managed-or-public-image'));
    await expect(loadPublicPosts(root)).rejects.toThrow('cover');
  });

  it('returns the formal headings, Clip and image dependencies without exporting drafts', async () => {
    await writeFixturePost(root, 'hidden', 'DRAFT', true);
    const posts = await loadPublicPosts(root);
    expect(posts.map((post) => post.id)).toEqual(['fixture']);
    const rendered = await createPostRenderer(root)(posts[0]!);
    expect(rendered.headings[0]?.slug).toBe('标题-heading');
    expect(rendered.clipDependencies).toEqual(['example']);
    expect(rendered.imageDependencies).toEqual(['fixture-0123456789ab.webp']);
  });
});
