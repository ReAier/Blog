import { resolve, basename } from 'node:path';
import { realpath, writeFile } from 'node:fs/promises';
import { materializeRelease } from '../server/publish/materialize';

const jobRoot = process.env.BLOG_SYSTEM_RENDER_JOB;
if (!jobRoot || !process.env.BLOG_CONTENT_ROOT) throw new Error('A system render job and isolated content root are required.');
if (process.getuid?.() === 0) throw new Error('Do not render articles as root.');
const projectRoot = await realpath(process.cwd());
const { manifest, rendered } = await materializeRelease({
  projectRoot,
  codeRelease: basename(projectRoot),
  contentRoot: resolve(process.env.BLOG_CONTENT_ROOT),
  outputRoot: resolve(jobRoot, 'dist'),
  mode: 'all',
});
if (manifest.contentHash !== process.env.BLOG_SYSTEM_EXPECTED_HASH) throw new Error('System renderer content hash does not match the verified private snapshot.');
await writeFile(resolve(jobRoot, '.render-summary.json'), `${JSON.stringify(manifest)}\n`, { flag: 'wx', mode: 0o600 });
process.stdout.write(`Rendered ${rendered} content outputs using the precompiled system renderer.\n`);
