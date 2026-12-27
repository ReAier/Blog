import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareSystemContent } from '../admin/server/publish/system-content';
import { applyIndependentAssetMigration } from '../admin/cli/migrate-independent-assets';
import { hashContentTree } from '../admin/server/publish/snapshot';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'system-content-'));
  roots.push(root);
  const liveRelease = join(root, 'public', 'release-1');
  const snapshotsRoot = join(root, 'private');
  const editingRoot = join(root, 'editing');
  const destination = join(root, 'new', 'src', 'content');
  await mkdir(liveRelease, { recursive: true });
  await mkdir(editingRoot, { recursive: true });
  await writeFile(join(editingRoot, 'post.md'), 'published');
  const hash = await hashContentTree(editingRoot);
  await writeFile(join(liveRelease, '.content-hash'), hash);
  return { liveRelease, snapshotsRoot, editingRoot, destination, hash };
}

describe('system upgrade content selection', () => {
  it('creates only an empty published tree for an explicit fresh installation', async () => {
    const f = await fixture();
    await rm(f.liveRelease, { recursive: true });
    await rm(join(f.editingRoot, 'post.md'));
    await expect(prepareSystemContent(f)).rejects.toThrow(/后台.*发布/);
    const hash = await prepareSystemContent({ ...f, initializeEmpty: true });
    expect(hash).toBe(await hashContentTree(f.editingRoot));
    expect((await readdir(f.destination)).sort()).toEqual(['blog', 'clips', 'images']);
  });

  it('protects existing releases, editor data, private snapshots and unpacked content from initialization', async () => {
    const f = await fixture();
    const run = () => prepareSystemContent({ ...f, initializeEmpty: true });
    await expect(run()).rejects.toThrow();
    await rm(f.liveRelease, { recursive: true });
    await expect(run()).rejects.toThrow();
    expect(await readFile(join(f.editingRoot, 'post.md'), 'utf8')).toBe('published');
    await rm(join(f.editingRoot, 'post.md'));
    await mkdir(f.snapshotsRoot);
    await expect(run()).rejects.toThrow();
    await rm(f.snapshotsRoot, { recursive: true });
    await mkdir(f.destination, { recursive: true });
    await writeFile(join(f.destination, 'local.md'), 'private');
    await expect(run()).rejects.toThrow();
  });

  it('uses the published private snapshot, never pending editor changes', async () => {
    const f = await fixture();
    await mkdir(join(f.snapshotsRoot, 'release-1'), { recursive: true });
    await writeFile(join(f.snapshotsRoot, 'release-1', 'post.md'), 'published');
    await writeFile(join(f.editingRoot, 'post.md'), 'pending edit');
    expect(await prepareSystemContent(f)).toBe(f.hash);
    expect(await readFile(join(f.destination, 'post.md'), 'utf8')).toBe('published');
    expect(await readFile(join(f.editingRoot, 'post.md'), 'utf8')).toBe('pending edit');
  });
  it('bootstraps a legacy release only when its content hash matches exactly', async () => {
    const f = await fixture();
    expect(await prepareSystemContent(f)).toBe(f.hash);
    expect(await readFile(join(f.destination, 'post.md'), 'utf8')).toBe('published');
  });
  it('refuses legacy initialization with unpublished changes', async () => {
    const f = await fixture();
    await writeFile(join(f.editingRoot, 'post.md'), 'pending');
    await expect(prepareSystemContent(f)).rejects.toThrow(/后台.*发布/);
  });
  it('refuses corrupt snapshots instead of falling back to editable content', async () => {
    const f = await fixture();
    await mkdir(join(f.snapshotsRoot, 'release-1'), { recursive: true });
    await writeFile(join(f.snapshotsRoot, 'release-1', 'post.md'), 'corrupt');
    await expect(prepareSystemContent(f)).rejects.toThrow(/hash|哈希/);
  });
  it('migrates only the verified legacy copy and leaves the original baseline untouched', async () => {
    const f = await fixture();
    for (const name of ['blog', 'clips', 'images']) await mkdir(join(f.editingRoot, name));
    await writeFile(join(f.editingRoot, 'images', 'legacy.webp'), 'legacy image bytes');
    const originalHash = await hashContentTree(f.editingRoot);
    await writeFile(join(f.liveRelease, '.content-hash'), originalHash);
    await prepareSystemContent(f);
    const plan = await applyIndependentAssetMigration({
      contentRoot: f.destination,
      backupRoot: join(f.snapshotsRoot, 'migration-backup'),
    });
    expect(plan.images).toHaveLength(1);
    expect(await hashContentTree(f.destination)).not.toBe(originalHash);
    expect(await hashContentTree(f.editingRoot)).toBe(originalHash);
    expect(await readFile(join(f.liveRelease, '.content-hash'), 'utf8')).toBe(originalHash);
    expect(await readFile(join(f.destination, 'images', plan.images[0]!.newPath), 'utf8')).toBe('legacy image bytes');
  });

  it('refuses missing release metadata', async () => {
    const f = await fixture();
    await rm(join(f.liveRelease, '.content-hash'));
    await expect(prepareSystemContent(f)).rejects.toThrow(/后台.*发布/);
  });
  it('refuses to merge into an existing content directory', async () => {
    const f = await fixture();
    await mkdir(f.destination, { recursive: true });
    await writeFile(join(f.destination, 'local.md'), 'must not go live');
    await expect(prepareSystemContent(f)).rejects.toThrow(/exist|存在/);
  });
});
