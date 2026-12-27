import { resolve } from 'node:path';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { applyIndependentAssetMigration } from './migrate-independent-assets';
import { hashContentTree } from '../server/publish/snapshot';
import { prepareSystemContent } from '../server/publish/system-content';

const initializeEmpty = process.argv[2] === '--empty';
await prepareSystemContent({
  initializeEmpty,
  liveRelease: '/var/www/aier-blog/current',
  snapshotsRoot: '/var/lib/aier-blog-published',
  editingRoot: '/var/lib/aier-blog/content',
  destination: resolve('src/content'),
});
await chmod(resolve('src/content'), 0o700);
await mkdir(resolve('.published-migration'), { mode: 0o700 });
// Migrate the verified isolated copy, never substitute pending editor content.
await applyIndependentAssetMigration({
  contentRoot: resolve('src/content'),
  backupRoot: resolve('.published-migration'),
});
const hash = await hashContentTree(resolve('src/content'));
await writeFile('.published-content-hash', `${hash}\n`, 'utf8');
process.stdout.write(initializeEmpty
  ? '已准备空站。首次导入内容请使用后台发布台。\n'
  : '已准备最近成功发布的内容；未发布编辑不会上线。\n');
