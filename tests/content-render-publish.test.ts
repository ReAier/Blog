import { fork } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyIndependentAssetMigration } from '../admin/cli/migrate-independent-assets';
import { SITE } from '../src/config';
import { archive, posts, tags } from '../src/copy';
import { buildServer } from '../admin/server/app';
import { createAdminConfig } from '../admin/server/config';
import * as publishedBaseline from '../admin/server/publish/baseline';
import { materializeRelease } from '../admin/server/publish/materialize';
import { createContentSnapshot, hashContentTree } from '../admin/server/publish/snapshot';
import { prepareSystemContent } from '../admin/server/publish/system-content';
import { runCommand, runNpmCommand, validateContentSnapshot } from '../admin/server/publish/runner';
import { parse, serialize, type DefaultTreeAdapterTypes } from 'parse5';
import { createRendererFixture, fixtureImage, writeFixturePost } from './fixtures/renderer';

let temp: string;
const projectRoot = process.cwd();
const codeRelease = basename(projectRoot);
beforeAll(async () => {
  await mkdir(resolve('.deploy'), { recursive: true });
  temp = await mkdtemp(resolve('.deploy/blog-publish-test-'));
  await runNpmCommand({ args: ['run', 'renderer:build'], cwd: projectRoot, log: console.log });
}, 120_000);
afterAll(async () => { if (temp) await rm(temp, { recursive: true, force: true, maxRetries: 3 }); });

describe('content-only publish', () => {
  it('renders an empty first release with the selected site, copy and a reusable content hash', async () => {
    const root = resolve(temp, 'first-install');
    const editingRoot = resolve(root, 'editor');
    const contentRoot = resolve(root, 'system/src/content');
    const outputRoot = resolve(root, 'dist');
    await mkdir(editingRoot, { recursive: true });
    await prepareSystemContent({
      initializeEmpty: true, editingRoot, destination: contentRoot,
      liveRelease: resolve(root, 'current'), snapshotsRoot: resolve(root, 'snapshots'),
    });
    await applyIndependentAssetMigration({ contentRoot, backupRoot: resolve(root, 'backup') });
    const { manifest } = await materializeRelease({ projectRoot, codeRelease, contentRoot, outputRoot, mode: 'all' });
    expect(manifest.contentHash).toBe(await hashContentTree(contentRoot));
    const read = (file: string) => readFile(resolve(outputRoot, file), 'utf8');
    expect(await read('index.html')).toContain(`href="${SITE.url}/"`);
    expect(await readdir(resolve(outputRoot, 'posts'))).toEqual(['index.html']);
    const listing = await read('posts/index.html');
    expect(listing).not.toContain('data-post-search');
    const text = (node: DefaultTreeAdapterTypes.Node): string =>
      'value' in node ? node.value : 'childNodes' in node ? node.childNodes.map(text).join('') : '';
    expect(text(parse(listing))).toContain(posts.empty);
    expect(text(parse(await read('tags/index.html')))).toContain(tags.empty);
    expect(text(parse(await read('archive/index.html')))).toContain(archive.empty);
    expect(await read('robots.txt')).toContain(`Sitemap: ${SITE.url}/sitemap-index.xml`);
    expect(await read('sitemap-0.xml')).toContain(`<loc>${SITE.url}/</loc>`);
    expect(await read('rss.xml')).toContain(SITE.url);
    expect(await read('rss.xml')).not.toContain('<item>');
  }, 30_000);

  it('copies only content, then renders and verifies complete static output without running a build', async () => {
    const contentRoot = resolve(temp, 'workspace-input');
    await createRendererFixture(contentRoot, 'first');
    await writeFixturePost(contentRoot, 'secret-draft', 'PRIVATE', true);
    const snapshot = await createContentSnapshot({ projectRoot, contentRoot, jobsRoot: temp, id: 'job' });
    expect((await readdir(snapshot.workspace)).sort()).toEqual(['.code-release', 'src']);
    await validateContentSnapshot(snapshot);
    const outputRoot = resolve(snapshot.workspace, 'dist');
    const result = await materializeRelease({ projectRoot, codeRelease, contentRoot: resolve(snapshot.workspace, 'src/content'), outputRoot, mode: 'all' });
    expect(result.mode).toBe('all');
    for (const file of ['index.html', '404.html', 'posts/first/index.html', 'tags/开发/index.html', 'about/index.html', 'rss.xml', 'clips/example/index.html', 'clips/example.txt', 'robots.txt', 'sitemap-index.xml', 'sitemap-0.xml', 'media/fixture-0123456789ab.webp']) {
      expect((await readFile(resolve(outputRoot, file))).length, file).toBeGreaterThan(0);
    }
    expect(await readFile(resolve(outputRoot, 'sitemap-0.xml'), 'utf8')).not.toMatch(/secret-draft|\/clips\//);
    expect(await readdir(resolve(outputRoot, 'posts'))).toEqual(['first', 'index.html']);
    expect(await readdir(outputRoot)).not.toContain('artifact.json');
  }, 30_000);

  it('falls back to a full render without a baseline by default and preserves the release on renderer failure', async () => {
    const dataRoot = resolve(temp, 'admin-publish');
    const contentRoot = resolve(dataRoot, 'content');
    await createRendererFixture(contentRoot, 'fixture');
    const database = new DatabaseSync(':memory:');
    vi.stubEnv('BLOG_CONTENT_PUBLISH_MODE', undefined);
    vi.stubEnv('BLOG_PUBLISH_REQUEST_ROOT', undefined);
    vi.stubEnv('BLOG_PUBLISH_HELPER', undefined);
    const baselineLookup = vi.spyOn(publishedBaseline, 'readPublishedBaseline');
    const config = createAdminConfig({ projectRoot, dataRoot, contentRoot, secureCookies: false });
    const app = await buildServer({
      config,
      database,
      authOverride: async () => ({ adminId: 1, username: 'owner', csrfToken: 'csrf' }),
    });
    try {
      const publish = async () => {
        const response = await app.inject({ method: 'POST', url: '/api/publish',
          headers: { origin: config.publicOrigin, 'x-csrf-token': 'csrf' } });
        expect(response.statusCode).toBe(202);
        const id = response.json().id;
        const deadline = Date.now() + 20_000;
        while (Date.now() < deadline) {
          const result = (await app.inject({ method: 'GET', url: `/api/publish/${id}` })).json();
          if (['succeeded', 'failed'].includes(result.status)) return result;
          await wait(40);
        }
        throw new Error('Timed out waiting for the local test publish.');
      };
      const published = await publish();
      expect(published).toMatchObject({ status: 'succeeded', report: { mode: 'render-all', fallbackReason: 'missing-or-invalid-baseline', rendered: expect.any(Number) } });
      expect(published.log.join('\n')).not.toMatch(/npm |astro check|astro build|vite build/i);
      const current = resolve(dataRoot, 'current-release.json');
      // Supply the baseline lookup from a temporary release rather than the
      // production directories. The route, renderer and hashes stay real.
      const outputRoot = resolve(temp, 'route-baseline');
      const { manifest } = await materializeRelease({ projectRoot, codeRelease, contentRoot, outputRoot, mode: 'all' });
      baselineLookup.mockResolvedValue({ outputRoot, manifest });
      await writeFixturePost(contentRoot, 'fixture', 'A new paragraph.');
      const incremental = await publish();
      expect(incremental).toMatchObject({ status: 'succeeded', report: { mode: 'render-delta' } });
      expect(incremental.report.reused).toBeGreaterThan(0);
      expect(incremental.report.fallbackReason).toBeUndefined();
      expect(incremental.log.join('\n')).not.toMatch(/npm |astro check|astro build|vite build/i);
      const prior = await readFile(current, 'utf8');
      await writeFixturePost(contentRoot, 'fixture', '<script>alert(1)</script>');
      expect(await publish()).toMatchObject({ status: 'failed' });
      expect(await readFile(current, 'utf8')).toBe(prior);
    } finally {
      await app.close();
      database.close();
      baselineLookup.mockRestore();
      vi.unstubAllEnvs();
    }
  }, 50_000);

  it('preserves the static publication contract against an Astro build of the same fixture', async () => {
    const contentRoot = resolve(temp, 'parity-input');
    const legacy = resolve(temp, 'parity-legacy');
    const renderer = resolve(temp, 'parity-renderer');
    await createRendererFixture(contentRoot, 'same');
    await writeFixturePost(contentRoot, 'draft', 'Hidden', true);
    await runCommand({ command: process.execPath,
      args: [resolve('node_modules/astro/bin/astro.mjs'), 'build', '--force', '--outDir', legacy], cwd: projectRoot,
      env: { BLOG_CONTENT_ROOT: contentRoot, BLOG_BUILD_SNAPSHOT: '1' }, log: console.log });
    await materializeRelease({ projectRoot, codeRelease, contentRoot, outputRoot: renderer, mode: 'all' });
    for (const file of ['index.html', 'posts/index.html', 'archive/index.html', 'posts/same/index.html', 'tags/开发/index.html', 'clips/example/index.html', '404.html']) {
      const normalize = async (out: string) => {
        const document = parse(await readFile(resolve(out, file), 'utf8'));
        const find = (node: DefaultTreeAdapterTypes.Node, predicate: (element: DefaultTreeAdapterTypes.Element) => boolean): DefaultTreeAdapterTypes.Element | undefined => {
          if ('tagName' in node && predicate(node)) return node;
          if ('childNodes' in node) for (const child of node.childNodes) {
            const found = find(child, predicate);
            if (found) return found;
          }
          return undefined;
        };
        const main = find(document, (element) => element.tagName === 'main')!;
        const canonical = find(document, ({ tagName, attrs }) => tagName === 'link' && attrs.some(({ name, value }) => name === 'rel' && value === 'canonical'));
        return [serialize(find(document, (element) => element.tagName === 'title')!),
          canonical?.attrs.find(({ name }) => name === 'href')?.value,
          serialize(main).replace(/>\s+</g, '><').trim()];
      };
      expect(await normalize(renderer), file).toEqual(await normalize(legacy));
    }
    for (const file of ['rss.xml', 'clips/example.txt', 'media/fixture-0123456789ab.webp']) {
      expect(await readFile(resolve(renderer, file)), file).toEqual(await readFile(resolve(legacy, file)));
    }
    const sitemap = async (out: string) => [...(await readFile(resolve(out, 'sitemap-0.xml'), 'utf8')).matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]).sort();
    expect(await sitemap(renderer)).toEqual(await sitemap(legacy));
  }, 40_000);

  it('incremental outputs equal all outputs, including tags, redirects, deletions and Clip invalidation', async () => {
    const a = resolve(temp, 'baseline-input');
    const b = resolve(temp, 'delta-input');
    await createRendererFixture(a, 'first', 3);
    await writeFixturePost(a, 'unrelated', 'No dependencies.');
    const tagPost = (root: string) => resolve(root, 'blog/unrelated.md');
    const unrelated = await readFile(tagPost(a), 'utf8');
    await writeFile(tagPost(a), unrelated.replace('tags: [开发]', 'tags: [old-tag]'));
    await writeFile(resolve(a, 'redirects.json'), JSON.stringify({ '/former/': '/posts/first/' }));
    const unusedImage = 'unused-abcdef012345.webp';
    await cp(resolve(a, 'images', fixtureImage), resolve(a, 'images', unusedImage));
    await cp(a, b, { recursive: true });
    await rm(resolve(b, 'images', unusedImage));
    const inputs = { projectRoot, codeRelease, mode: 'all' as const };
    const old = await materializeRelease({ ...inputs, contentRoot: a, outputRoot: resolve(temp, 'old') });
    await writeFixturePost(b, 'renamed');
    await writeFixturePost(b, 'first', 'Now a draft.', true);
    await writeFile(tagPost(b), unrelated.replace('tags: [开发]', 'tags: [new-tag]'));
    await writeFile(resolve(b, 'redirects.json'), JSON.stringify({ '/former/': '/posts/renamed/' }));
    const snapshot = await createContentSnapshot({ projectRoot, contentRoot: b, jobsRoot: temp, id: 'redirect-job' });
    await validateContentSnapshot(snapshot);
    expect(await readFile(resolve(snapshot.workspace, '.deploy-redirects.conf'), 'utf8'))
      .toBe('location = /former/ { return 308 /posts/renamed/; }\n');
    await writeFile(resolve(b, 'clips/example/main.ts'), 'export const x = 2;\n');
    const baseline = { outputRoot: resolve(temp, 'old'), manifest: old.manifest };
    const next = await materializeRelease({ ...inputs, contentRoot: b, outputRoot: resolve(temp, 'delta'), mode: 'delta', baseline });
    const full = await materializeRelease({ ...inputs, contentRoot: b, outputRoot: resolve(temp, 'full') });
    expect(next.mode).toBe('delta');
    expect(next.reused).toBeGreaterThan(0);
    expect(next.manifest).toEqual(full.manifest);
    expect(next.manifest.outputs['posts/first/index.html']).toBeUndefined();
    expect(next.manifest.outputs[`media/${unusedImage}`]).toBeUndefined();
    expect(next.manifest.outputs['tags/old-tag/index.html']).toBeUndefined();
    expect(next.manifest.outputs['tags/new-tag/index.html']).toBeDefined();
    expect(next.removed).toBe(3);
    expect(next.manifest.outputs).not.toHaveProperty('.deploy-redirects.conf');
    expect(next.manifest.outputs['posts/fixture-1/index.html']?.dependencyDigest).not.toBe(old.manifest.outputs['posts/fixture-1/index.html']?.dependencyDigest);
    await writeFile(resolve(baseline.outputRoot, 'about/index.html'), 'tampered');
    const fallback = await materializeRelease({ ...inputs, contentRoot: b, outputRoot: resolve(temp, 'fallback'), mode: 'delta', baseline });
    expect(fallback.mode).toBe('all');
    expect(fallback.manifest).toEqual(full.manifest);
  }, 40_000);
});

const token = 'test-only-token';
async function withRenderer(contentRoot: string, run: (base: string) => Promise<void>) {
  const child = fork(resolve('renderer/internal-server.mjs'), [], {
    env: { ...process.env, BLOG_RENDER_CONTENT_ROOT: contentRoot, BLOG_RENDER_TOKEN: token },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const exit = once(child, 'exit');
  let base: string | undefined;
  try {
    const ready = await Promise.race([once(child, 'message'), exit.then(() => { throw new Error('Renderer exited before ready.'); })]);
    const address = ready[0] as { address: string; port: number };
    expect(address.address).toBe('127.0.0.1');
    base = `http://${address.address}:${address.port}`;
    await run(base);
  } finally {
    if (child.connected) child.disconnect();
    const deadline = setTimeout(() => child.kill(), 3_000);
    try {
      await exit;
    } finally {
      clearTimeout(deadline);
    }
  }
  await expect(fetch(base!, { signal: AbortSignal.timeout(1_000) })).rejects.toMatchObject({
    cause: { code: 'ECONNREFUSED' },
  });
}

describe('precompiled Astro renderer artifact', () => {
  it('renders two isolated snapshots after one build, with the formal article layout and Markdown extensions', async () => {
    const a = resolve(temp, 'a');
    const b = resolve(temp, 'b');
    await createRendererFixture(a, 'first');
    const headers = { authorization: `Bearer ${token}` };
    await withRenderer(a, async (base) => {
      expect((await fetch(`${base}/posts/first/`)).status).toBe(403);
      const response = await fetch(`${base}/posts/first/`, { headers });
      expect(response.status).toBe(200);
      const html = await response.text();
      for (const marker of ['article-title', 'toc', 'astro-code', 'katex', 'clip-card', 'data-mermaid', '<kbd>Ctrl</kbd>', '/media/fixture-', 'rel="canonical"']) {
        expect(html).toContain(marker);
      }
      expect((await fetch(`${base}/posts/new-post/`, { headers })).status).toBe(404);
    });
    await createRendererFixture(b, 'new-post');
    await writeFixturePost(b, 'secret-draft', 'PRIVATE', true);
    await withRenderer(b, async (base) => {
      expect((await fetch(`${base}/posts/first/`, { headers })).status).toBe(404);
      expect((await fetch(`${base}/posts/secret-draft/`, { headers })).status).toBe(404);
      expect(await (await fetch(`${base}/posts/new-post/`, { headers })).text()).toContain('new-post');
    });
  }, 30_000);
});
