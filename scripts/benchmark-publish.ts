import { appendFile, cp, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { cpus, platform, release, totalmem } from 'node:os';
import { basename, resolve } from 'node:path';
import { sealArtifact } from '../admin/server/publish/artifact';
import { materializeRelease, type PublishedBaseline } from '../admin/server/publish/materialize';
import { createBuildSnapshot, createContentSnapshot } from '../admin/server/publish/snapshot';
import { runCommand, runNpmCommand, validateContentSnapshot } from '../admin/server/publish/runner';
import { changeClipAndImage, makeBenchmarkContent } from './benchmark-publish-fixture';
import { startPeakRss, summarizeSamples, workspaceAllocatedBytes } from './benchmark-publish-metrics';

const [countArg = '100,1000', repeatsArg = '10', scenarioArg = 'body'] = process.argv.slice(2);
const counts = countArg.split(',').map(Number);
const repeats = Number(repeatsArg);
const scenarios = scenarioArg.split(',');
if (counts.some((value) => ![100, 1000].includes(value)) || !Number.isInteger(repeats) || repeats < 1 || repeats > 100
  || scenarios.some((scenario) => !['body', 'cold', 'warm', 'clip-image', 'delete', 'system'].includes(scenario))) {
  throw new Error('Usage: npm run benchmark:publish -- [100,1000] [repetitions] [body|cold|warm|clip-image|delete|system]');
}
const projectRoot = process.cwd();
await mkdir(resolve(projectRoot, '.deploy'), { recursive: true });
// Keep the temporary benchmark on the project filesystem so legacy dependency
// hard-linking is measured instead of accidentally forcing EXDEV copies.
const root = await mkdtemp(resolve(projectRoot, '.deploy/blog-publish-benchmark-'));
const seed = resolve(root, 'legacy-source');
const sealedProject = resolve(root, 'compiled-system');
const codeRelease = basename(sealedProject);
async function report(data: object) {
  const line = JSON.stringify(data);
  if (process.env.BLOG_BENCHMARK_JSONL) await appendFile(process.env.BLOG_BENCHMARK_JSONL, `${line}\n`);
  console.log(line);
}
const logError = (message: string) => process.stderr.write(message);

async function size(path: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = resolve(path, entry.name);
    if (entry.isDirectory()) total += await size(child);
    else if (entry.isFile()) total += (await stat(child)).size;
  }
  return total;
}

try {
  await mkdir(seed);
  const legacyRef = process.env.BLOG_BENCHMARK_LEGACY_REF ?? 'cbfdd4a';
  const archive = resolve(root, 'legacy.tar');
  await runCommand({ command: 'git', args: ['archive', '--format=tar', `--output=${archive}`, legacyRef], cwd: projectRoot });
  await runCommand({ command: 'tar', args: ['-xf', archive, '-C', seed], cwd: projectRoot });
  await symlink(resolve(projectRoot, 'node_modules'), resolve(seed, 'node_modules'), 'junction');
  await runNpmCommand({ args: ['run', 'renderer:build'], cwd: projectRoot, log: logError });
  await mkdir(sealedProject);
  for (const path of ['renderer/internal-server.mjs', 'renderer/dist', 'package-lock.json', 'package.json']) {
    const target = resolve(sealedProject, path);
    if (path.startsWith('renderer/')) await mkdir(resolve(sealedProject, 'renderer'), { recursive: true });
    await cp(resolve(projectRoot, path), target, { recursive: true });
  }
  await symlink(resolve(projectRoot, 'node_modules'), resolve(sealedProject, 'node_modules'), 'junction');
  await sealArtifact(sealedProject);
  const lock = await readFile(resolve(projectRoot, 'package-lock.json'));
  await report({ environment: { platform: platform(), release: release(), node: process.versions.node,
    cpu: cpus()[0]?.model, logicalCores: cpus().length, ramBytes: totalmem(), astro: JSON.parse(lock.toString()).packages['node_modules/astro'].version,
    lockHash: (await import('../admin/server/publish/artifact')).sha256(lock) }, scenarios, repeats, legacyRef });
  for (const count of counts) {
    const base = resolve(root, `source-${count}`);
    await makeBenchmarkContent(base, count);
    await report({ count, fixtureBytes: await size(base) });
    const initial = await materializeRelease({ projectRoot: sealedProject, codeRelease, contentRoot: base, outputRoot: resolve(root, `baseline-${count}`), mode: 'all' });
    const baseline: PublishedBaseline = { outputRoot: resolve(root, `baseline-${count}`), manifest: initial.manifest };
    for (const scenario of scenarios) {
      const samples: Record<string, Parameters<typeof summarizeSamples>[0][number][]> = { legacy: [], 'render-all': [], 'render-delta': [] };
      const changed = resolve(root, `edited-${count}-${scenario}`);
      await cp(base, changed, { recursive: true });
      if (scenario === 'body') {
        const post = resolve(changed, 'blog/main.md');
        await writeFile(post, `${await readFile(post, 'utf8')}\nA changed paragraph.\n`);
      }
      if (scenario === 'delete') await rm(resolve(changed, 'blog/main.md'));
      if (scenario === 'clip-image') await changeClipAndImage(changed);
      for (let index = 0; index < repeats; index++) {
        for (const kind of index % 2 ? ['render', 'legacy'] : ['legacy', 'render']) {
          const id = `${count}-${index}-${kind}`;
          const endRss = startPeakRss();
          const start = performance.now();
          const timings: Record<string, number> = {};
          const measure = async <T>(stage: string, action: () => Promise<T>) => {
            const before = performance.now();
            try { return await action(); }
            finally { timings[stage] = Math.round(performance.now() - before); }
          };
          const workspace = await measure('snapshot', () => kind === 'legacy'
            ? createBuildSnapshot({ projectRoot: seed, contentRoot: changed, jobsRoot: root, id, measure })
            : createContentSnapshot({ projectRoot: sealedProject, contentRoot: changed, jobsRoot: root, id }));
          try {
            const outputRoot = resolve(workspace.workspace, 'dist');
            const contentRoot = resolve(workspace.workspace, 'src/content');
            const env = { BLOG_BUILD_SNAPSHOT: '1', BLOG_CONTENT_ROOT: contentRoot };
            await measure('validation', () => validateContentSnapshot(workspace));
            const npm = async (name: string) => {
              const messages: string[] = [];
              try { return await runNpmCommand({ args: ['run', name], cwd: workspace.workspace, env, log: (line) => messages.push(line) }); }
              catch (error) { logError(messages.join('')); throw error; }
            };
            let renderStats;
            let effectiveMode = 'legacy';
            if (kind === 'legacy') {
              if (scenario === 'system') await measure('admin-build', () => npm('admin:build'));
              else await measure('legacy-check', () => npm('check'));
              await measure('legacy-build', () => npm('build'));
            } else {
              if (scenario === 'system') {
                await measure('admin-build', () => runNpmCommand({ args: ['run', 'admin:build'], cwd: projectRoot }));
                await measure('renderer-build', async () => {
                  await runNpmCommand({ args: ['run', 'renderer:build'], cwd: projectRoot });
                  await cp(resolve(projectRoot, 'renderer/dist'), resolve(sealedProject, 'renderer/dist'), { recursive: true });
                  await sealArtifact(sealedProject);
                });
              }
              const delta = scenario !== 'cold' && scenario !== 'system';
              const { rendered, reused, mode } = await measure('materialize', () => materializeRelease({
                projectRoot: sealedProject, codeRelease, contentRoot, outputRoot, measure, mode: delta ? 'delta' : 'all', baseline: delta ? baseline : undefined,
              }));
              renderStats = { rendered, reused };
              effectiveMode = `render-${mode}`;
            }
            await measure('local-release-copy', () => cp(outputRoot, resolve(workspace.workspace, 'simulated-release'), { recursive: true }));
            const elapsed = Math.round(performance.now() - start);
            const peakProcessTreeRssKiB = await endRss();
            const sample = { elapsed, peakProcessTreeRssKiB, workspaceAllocatedBytes: await workspaceAllocatedBytes(workspace.workspace) };
            samples[effectiveMode]!.push(sample);
            await report({ count, index, scenario, kind, effectiveMode, ...sample, timings, ...renderStats, candidateBytes: await size(outputRoot) });
          } finally {
            await endRss();
            await rm(resolve(root, id), { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
          }
        }
      }
      for (const [mode, values] of Object.entries(samples)) {
        if (!values.length) continue;
        await report({ summary: true, count, scenario, mode, ...summarizeSamples(values) });
      }
      await rm(changed, { recursive: true, force: true });
    }
  }
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
}
