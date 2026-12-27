import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateContentRoot } from '../admin/server/publish/runner';
import { createRendererFixture, fixtureImage, writeFixturePost } from './fixtures/renderer';

async function withRedirect(source: string, check: (validation: Promise<void>) => Promise<void>) {
  const root = await mkdtemp(resolve(tmpdir(), 'blog-publish-redirects-'));
  try {
    const contentRoot = resolve(root, 'content');
    await createRendererFixture(contentRoot, 'visible');
    await writeFixturePost(contentRoot, 'draft', 'Not a public route.', true);
    await writeFixturePost(contentRoot, 'destination', 'Another published article.');
    await writeFile(resolve(contentRoot, 'redirects.json'), JSON.stringify({ [source]: '/posts/destination/' }));
    await check(validateContentRoot({ contentRoot, outputPath: resolve(root, 'redirects.conf') }));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe('redirects in a publish snapshot', () => {
  it.each([
    '/posts/visible/', '/tags/开发/', '/archive/', '/rss.xml', '/clips/example.txt', `/media/${fixtureImage}`,
  ])('rejects a source which would shadow a real public route (%s)', async (source) => {
    await withRedirect(source, async (validation) => {
      await expect(validation).rejects.toThrow(`Redirect source conflicts with a published path: ${source}`);
    });
  });

  it.each(['/posts/draft/', '/posts/renamed/'])('still allows a source which has no public page (%s)', async (source) => {
    await withRedirect(source, async (validation) => {
      await expect(validation).resolves.toBeUndefined();
    });
  });
});
