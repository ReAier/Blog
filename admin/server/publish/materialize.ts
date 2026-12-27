import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { SITE } from '../../../src/config';
import { visitHtml } from '../../../src/lib/article-html';
import { sha256, verifyArtifact } from './artifact';
import { enumerateOutputs } from './dependencies';
import { planRender } from './diff';
import type { PublishContext } from './coordinator';
import { manifestSchema, type PublishManifest } from './manifest';
import { contentFiles, hashContentTree } from './snapshot';

export interface PublishedBaseline { outputRoot: string; manifest: PublishManifest }

type Artifact = Awaited<ReturnType<typeof verifyArtifact>>;
type Render = (path: string) => Promise<Uint8Array>;

async function withRenderer<T>(artifact: Artifact, contentRoot: string, allowed: Set<string>, operation: (render: Render) => Promise<T>): Promise<T> {
  const dependencyRoot = resolve(artifact.root, '../node_modules');
  const resolvedDependencies = await realpath(dependencyRoot);
  const token = randomBytes(32).toString('hex');
  const child = fork(resolve(artifact.root, 'internal-server.mjs'), [], {
    execArgv: [
      '--permission',
      // Newer local Node versions gate networking separately from filesystem access.
      ...(process.allowedNodeEnvironmentFlags.has('--allow-net') ? ['--allow-net'] : []),
      `--allow-fs-read=${artifact.root}`,
      `--allow-fs-read=${dependencyRoot}`,
      ...(dependencyRoot !== resolvedDependencies ? [`--allow-fs-read=${resolvedDependencies}`] : []),
      `--allow-fs-read=${resolve(artifact.root, '../package.json')}`,
      `--allow-fs-read=${contentRoot}`,
    ],
    cwd: artifact.root,
    // Do not transmit application secrets, NODE_OPTIONS or rendering flags from the admin process.
    env: {
      TZ: process.env.TZ, SystemRoot: process.env.SystemRoot, BLOG_SITE_ORIGIN: SITE.url,
      BLOG_RENDER_CONTENT_ROOT: contentRoot, BLOG_RENDER_TOKEN: token,
    },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  const closed = once(child, 'close').catch(() => undefined);
  const deadline = new AbortController();
  try {
    const [ready] = await Promise.race([
      once(child, 'message'),
      closed.then(() => { throw new Error('Internal renderer exited before readiness.'); }),
      wait(15_000, undefined, { signal: deadline.signal }).then(() => { throw new Error('Internal renderer did not start in time.'); }),
    ]) as [{ address?: string; port?: number }];
    if (ready.address !== '127.0.0.1' || !Number.isInteger(ready.port) || !ready.port) throw new Error('Invalid renderer readiness response.');
    return await operation(async (path) => {
      if (!allowed.has(path)) throw new Error('Request is not in the renderer route inventory.');
      const response = await fetch(`http://127.0.0.1:${ready.port}${path}`, {
        redirect: 'error', headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`Internal renderer failed for ${path} (HTTP ${response.status}).`);
      return new Uint8Array(await response.arrayBuffer());
    });
  } finally {
    deadline.abort();
    child.kill();
    await closed;
  }
}

async function batch<T>(items: T[], run: (item: T) => Promise<void>) {
  // Drain in-flight writers before reporting a failure and cleaning the candidate.
  for (let i = 0; i < items.length; i += 12) {
    const results = await Promise.allSettled(items.slice(i, i + 12).map(run));
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
}

function verifyHtmlAssets(html: string, route: string, paths: Set<string>) {
  const check = (value: string) => {
    const url = new URL(value, new URL(route, SITE.url));
    if (url.origin !== new URL(SITE.url).origin) return;
    const path = decodeURIComponent(url.pathname).slice(1);
    if (!paths.has(path)) throw new Error(`Missing local resource ${path} on ${route}.`);
  };
  visitHtml(html, ({ tagName, attrs }) => {
    const get = (key: string) => attrs.find(({ name }) => name === key)?.value;
    const src = get('src');
    if (src && ['img', 'script', 'source', 'video', 'audio'].includes(tagName)) check(src);
    const srcset = get('srcset');
    if (srcset && ['img', 'source'].includes(tagName) && !srcset.startsWith('data:')) {
      for (const entry of srcset.split(',')) check(entry.trim().split(/\s+/, 1)[0]!);
    }
    const href = get('href');
    if (href && tagName === 'link' && /\b(?:stylesheet|icon|preload|modulepreload|apple-touch-icon)\b/.test(get('rel') ?? '')) check(href);
    const content = get('content');
    if (content && tagName === 'meta' && ['og:image', 'twitter:image'].includes(get('property') ?? get('name') ?? '')) check(content);
  });
}

export async function materializeRelease(options: {
  projectRoot: string;
  codeRelease: string;
  contentRoot: string;
  outputRoot: string;
  mode: 'all' | 'delta';
  baseline?: PublishedBaseline;
  artifact?: Artifact;
  contentHash?: string;
  measure?: PublishContext['measure'];
}) {
  const measure: PublishContext['measure'] = options.measure ?? ((_stage, operation) => operation());
  const artifact = options.artifact ?? await measure('artifact', () => verifyArtifact(options.projectRoot, options.codeRelease));
  const contentRoot = await realpath(options.contentRoot);
  const outputRoot = resolve(options.outputRoot);
  const client = resolve(artifact.root, 'dist/client');
  const context = () => sha256(JSON.stringify([SITE.url, Intl.DateTimeFormat().resolvedOptions(), new Date().getFullYear()]));
  const assets = await contentFiles(client);
  const outputs = await measure('route-inventory', () => enumerateOutputs(contentRoot, SITE.url));
  const inventory = new Map(outputs.map((output) => [output.path, output]));
  const paths = new Set([...assets, ...inventory.keys()]);
  if (new Set([...paths].map((path) => path.toLowerCase())).size !== assets.length + outputs.length) {
    throw new Error('Static output path collision.');
  }
  const manifest: PublishManifest = {
    version: 1, codeRelease: options.codeRelease, rendererDigest: artifact.digest,
    renderContextHash: context(), contentHash: options.contentHash ?? await hashContentTree(contentRoot),
    outputs: Object.fromEntries(outputs.map(({ path, dependencyDigest }) => [path, { dependencyDigest, sha256: '' }])),
  };
  const baseline = options.mode === 'delta' ? options.baseline : undefined;
  const previous = manifestSchema.safeParse(options.baseline?.manifest).data;
  let plan = planRender(baseline ? previous : undefined, manifest);
  const removed = previous && Object.keys(previous.outputs).filter((path) => !inventory.has(path)).length;
  let fallbackReason = options.mode === 'delta' && plan.mode === 'all'
    ? previous ? 'incompatible-baseline' : 'missing-or-invalid-baseline'
    : undefined;
  await mkdir(outputRoot);
  const write = async (path: string, bytes: Uint8Array | string) => {
    const target = resolve(outputRoot, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
    manifest.outputs[path]!.sha256 = sha256(bytes);
  };
  if (previous && baseline && plan.reusePaths.length) {
    try {
      const baselineRoot = await realpath(baseline.outputRoot);
      await measure('reuse-copy', () => batch(plan.reusePaths, async (path) => {
        const file = resolve(baselineRoot, path);
        if (!(await lstat(file)).isFile() || await realpath(file) !== file) throw new Error('Invalid baseline file.');
        const bytes = await readFile(file);
        if (sha256(bytes) !== previous.outputs[path]?.sha256) throw new Error('Baseline hash mismatch.');
        await write(path, bytes);
      }));
    } catch {
      // Every output will be overwritten by the verified renderer below. No old
      // files outside the new route inventory have been copied.
      plan = planRender(undefined, manifest);
      fallbackReason = 'baseline-output-integrity';
    }
  }
  await measure('system-assets', () => batch(assets, async (path) => {
    const target = resolve(outputRoot, path);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(resolve(client, path), target);
  }));
  const requests = new Set<string>();
  for (const path of plan.renderPaths) {
    const output = inventory.get(path)!;
    if (output.request) requests.add(output.request);
    else await write(path, output.source ? await readFile(resolve(contentRoot, output.source)) : output.text!);
  }
  if (requests.size) {
    await measure('page-generation', () => withRenderer(artifact, contentRoot, requests, async (render) => {
      await batch(plan.renderPaths, async (path) => {
        const route = inventory.get(path)!.request;
        if (!route) return;
        const bytes = await render(route);
        if (!bytes.length) throw new Error(`Renderer returned an empty response for ${route}.`);
        if (path.endsWith('.html')) verifyHtmlAssets(Buffer.from(bytes).toString('utf8'), route, paths);
        await write(path, bytes);
      });
    }));
  }
  if (await hashContentTree(contentRoot) !== manifest.contentHash) throw new Error('Content snapshot changed during rendering.');
  if (context() !== manifest.renderContextHash) throw new Error('Rendering context changed mid-publish; retry the job.');
  return { manifest, mode: plan.mode, rendered: plan.renderPaths.length, reused: plan.reusePaths.length, removed, fallbackReason };
}
