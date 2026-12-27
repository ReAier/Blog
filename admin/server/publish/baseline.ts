import { readFile, realpath } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { manifestSchema } from './manifest';

const publicRoot = '/var/www/aier-blog';
const summariesRoot = '/var/lib/aier-blog-public-summaries';

export async function pinPublicRelease() {
  try {
    const outputRoot = await realpath(resolve(publicRoot, 'current'));
    const releaseId = basename(outputRoot);
    if (dirname(outputRoot) !== resolve(publicRoot, 'releases') || !/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(releaseId)) {
      throw new Error('Invalid public release location.');
    }
    return { releaseId, outputRoot };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function readPublishedBaseline(release: Awaited<ReturnType<typeof pinPublicRelease>>) {
  if (!release) return undefined;
  try {
    const path = resolve(summariesRoot, `${release.releaseId}.json`);
    if (await realpath(path) !== path) return undefined;
    const manifest = manifestSchema.parse(JSON.parse(await readFile(path, 'utf8')));
    const actualHash = (await readFile(resolve(release.outputRoot, '.content-hash'), 'utf8')).trim();
    const actualCodeRelease = (await readFile(resolve(release.outputRoot, '.code-release'), 'utf8')).trim();
    if (manifest.contentHash === actualHash && manifest.codeRelease === actualCodeRelease) return { outputRoot: release.outputRoot, manifest };
  } catch {
    // Summary/cache loss is recoverable using render-all, not a legacy rebuild.
  }
  return undefined;
}
