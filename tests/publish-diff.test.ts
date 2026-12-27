import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { enumerateOutputs } from '../admin/server/publish/dependencies';
import { planRender } from '../admin/server/publish/diff';
import { manifestSchema, type PublishManifest } from '../admin/server/publish/manifest';
import { createRendererFixture, fixtureBody, writeFixturePost } from './fixtures/renderer';

const hash = 'a'.repeat(64);
const output = (dependencyDigest: string, sha256 = hash) => ({ dependencyDigest, sha256 });
const manifest = (outputs: PublishManifest['outputs']): PublishManifest => ({
  version: 1, codeRelease: 'system-a', rendererDigest: hash, renderContextHash: hash, contentHash: hash, outputs,
});

describe('publish render planning', () => {
  it('only reuses unaffected outputs and computes removal from the new route set', () => {
    const previous = manifest({ 'index.html': output('old'), 'posts/a/index.html': output('old'), 'posts/b/index.html': output('same'), 'tags/old/index.html': output('tag') });
    const next = manifest({ 'index.html': output('new'), 'posts/a/index.html': output('new'), 'posts/b/index.html': output('same'), 'tags/new/index.html': output('tag') });
    expect(planRender(previous, next)).toEqual({
      mode: 'delta', renderPaths: ['index.html', 'posts/a/index.html', 'tags/new/index.html'], reusePaths: ['posts/b/index.html'], removePaths: ['tags/old/index.html'],
    });
  });

  it('rejects unknown summary protocols before planning and renders all without a usable baseline', () => {
    const next = manifest({ 'index.html': output(hash) });
    const obsolete = manifestSchema.safeParse({ ...next, version: 2 });
    expect(obsolete.success).toBe(false);
    expect(planRender(obsolete.data, next)).toMatchObject({ mode: 'all', renderPaths: ['index.html'], reusePaths: [] });
  });

  it('never reuses across a system, renderer or context change', () => {
    const next = manifest({ 'index.html': output(hash) });
    for (const previous of [undefined, { ...next, codeRelease: 'other' }, { ...next, rendererDigest: 'other' }, { ...next, renderContextHash: 'other' }]) {
      expect(planRender(previous, next)).toMatchObject({ mode: 'all', renderPaths: ['index.html'], reusePaths: [] });
    }
  });
});

describe('managed-content dependencies', () => {
  async function compareAfterEdit(edit: (root: string) => Promise<void>) {
    const root = await mkdtemp(resolve(tmpdir(), 'blog-output-dependencies-'));
    try {
      await createRendererFixture(root, 'first', 2);
      await writeFixturePost(root, 'unrelated', 'No Clip or image references.');
      const inventory = async () => manifest(Object.fromEntries(
        (await enumerateOutputs(root, 'https://example.com/')).map(({ path, dependencyDigest }) => [path, output(dependencyDigest)]),
      ));
      const previous = await inventory();
      await edit(root);
      return planRender(previous, await inventory());
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }

  it('invalidates one edited article and the aggregate pages, not other articles or Clips', async () => {
    const plan = await compareAfterEdit((root) => writeFixturePost(root, 'first', `${fixtureBody}\nA changed paragraph.\n`));
    expect(plan.renderPaths.sort()).toEqual([
      'archive/index.html', 'index.html', 'posts/first/index.html', 'posts/index.html', 'rss.xml',
      'tags/index.html', 'tags/开发/index.html',
    ].sort());
    expect(plan.reusePaths).toEqual(expect.arrayContaining([
      'posts/fixture-1/index.html', 'posts/unrelated/index.html', 'clips/example/index.html', 'clips/example.txt',
    ]));
  });

  it('invalidates Clip output and all referring articles when only the Clip changes', async () => {
    const plan = await compareAfterEdit((root) => writeFile(resolve(root, 'clips/example/main.ts'), 'export const changed = true;\n'));
    expect(plan.renderPaths.sort()).toEqual([
      'clips/example.txt', 'clips/example/index.html', 'posts/first/index.html', 'posts/fixture-1/index.html',
    ]);
    expect(plan.reusePaths).toContain('posts/unrelated/index.html');
  });
});
