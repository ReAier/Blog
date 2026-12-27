import { cp, lstat, mkdir, readFile, realpath } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { hashContentTree } from './snapshot';

const initializationMessage = '缺少可验证的已发布内容基线。请先审核服务器内容并在后台完成一次发布，再重新运行 npm run upgrade；不会自动上线未发布修改。';

export async function prepareSystemContent(options: {
  liveRelease: string;
  snapshotsRoot: string;
  editingRoot: string;
  destination: string;
}): Promise<string> {
  let release: string;
  let expectedHash: string;
  try {
    release = await realpath(options.liveRelease);
    expectedHash = (await readFile(resolve(release, '.content-hash'), 'utf8')).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new Error(initializationMessage);
  }
  if (!/^[a-f0-9]{64}$/.test(expectedHash)) throw new Error(initializationMessage);
  const snapshot = resolve(options.snapshotsRoot, basename(release));
  let source = snapshot;
  try {
    const info = await lstat(snapshot);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Invalid published content snapshot.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    source = resolve(options.editingRoot);
  }
  // Validate before copying (including symlink rejection), then hash the copied tree too.
  if (await hashContentTree(source) !== expectedHash) {
    throw new Error(source === snapshot ? 'Published content snapshot hash mismatch.' : initializationMessage);
  }
  const destination = resolve(options.destination);
  await mkdir(dirname(destination), { recursive: true });
  await mkdir(destination); // Never merge local files into a system build.
  await cp(source, destination, { recursive: true });
  if (await hashContentTree(destination) !== expectedHash) {
    throw new Error('Copied published content hash mismatch; content changed during preparation.');
  }
  return expectedHash;
}
