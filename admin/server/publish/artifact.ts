import { createHash } from 'node:crypto';
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { contentFiles } from './snapshot';

export const RENDERER_ABI = 1;
export const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');

async function describeArtifact(projectRoot: string) {
  const root = resolve(projectRoot, 'renderer');
  const paths = ['internal-server.mjs', ...(await contentFiles(resolve(root, 'dist'))).filter((path) => path !== 'artifact.json').map((path) => `dist/${path}`)];
  if (!paths.includes('dist/server/entry.mjs') || !paths.some((path) => path.startsWith('dist/client/_astro/'))) {
    throw new Error('Renderer server or client assets are missing.');
  }
  const files = Object.fromEntries(await Promise.all(paths.map(async (path) => {
    const file = resolve(root, path);
    if (!(await lstat(file)).isFile() || await realpath(file) !== file) throw new Error(`Invalid renderer file: ${path}`);
    return [path, sha256(await readFile(file))] as const;
  })));
  return { abi: RENDERER_ABI, codeRelease: basename(projectRoot), nodeMajor: process.versions.node.split('.')[0],
    lockHash: sha256(await readFile(resolve(projectRoot, 'package-lock.json'))), files };
}

export async function sealArtifact(projectRoot: string) {
  const pinnedRoot = await realpath(projectRoot);
  await writeFile(resolve(pinnedRoot, 'renderer/dist/artifact.json'), `${JSON.stringify(await describeArtifact(pinnedRoot))}\n`);
}

export async function verifyArtifact(projectRoot: string, codeRelease: string) {
  const pinnedRoot = await realpath(projectRoot);
  const manifestPath = resolve(pinnedRoot, 'renderer/dist/artifact.json');
  if (await realpath(manifestPath) !== manifestPath) throw new Error('The renderer manifest must not be a symbolic link.');
  const expected = JSON.parse(await readFile(manifestPath, 'utf8')) as object;
  const actual = await describeArtifact(pinnedRoot);
  if (actual.codeRelease !== codeRelease || JSON.stringify(expected) !== JSON.stringify(actual)) {
    throw new Error('Renderer artifact identity or integrity check failed; rebuild the system artifact.');
  }
  return { root: resolve(pinnedRoot, 'renderer'), digest: sha256(JSON.stringify(actual)) };
}
