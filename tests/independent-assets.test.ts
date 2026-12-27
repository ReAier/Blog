import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createContentRepository } from '../admin/server/content/repository';
import { attachClipToPostTransaction } from '../admin/server/content/transactions';
import { ImageService } from '../admin/server/images/service';
import type { PostDocument } from '../admin/shared/content-types';

const temporaryDirectories: string[] = [];

async function createRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'blog-independent-assets-'));
  temporaryDirectories.push(root);
  await Promise.all([
    mkdir(join(root, 'blog'), { recursive: true }),
    mkdir(join(root, 'clips'), { recursive: true }),
    mkdir(join(root, 'images'), { recursive: true }),
  ]);
  return root;
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((root) => rm(root, {
    recursive: true,
    force: true,
  })));
});

function post(slug: string, body: string): PostDocument {
  return {
    slug,
    title: slug,
    description: slug,
    publishedAt: '2026-08-14',
    tags: [],
    draft: false,
    featured: false,
    body,
  };
}

describe('independent image assets', () => {
  it('shares only display metadata and detects changed or removed originals', async () => {
    const root = await createRoot();
    const service = new ImageService({ contentRoot: root });
    const sharp = (await import('sharp')).default;
    const path = join(root, 'images', 'gallery.png');
    const png = (width: number) => sharp({
      create: { width, height: 5, channels: 3, background: '#c83d70' },
    }).png().toBuffer();
    await writeFile(path, await png(40));
    const [first, concurrent] = await Promise.all([service.describe(path), service.describe(path)]);
    expect(first).toBe(concurrent);
    expect(first).toBe(await service.describe(path));
    expect(first).toMatchObject({ width: 40, height: 5 });
    expect(Object.values(first).some(Buffer.isBuffer)).toBe(false);
    await writeFile(path, await png(640));
    const replaced = await service.describe(path);
    expect(replaced.width).toBe(640);
    expect(replaced.sha256).not.toBe(first.sha256);
    await rm(path);
    await expect(service.describe(path)).rejects.toMatchObject({ code: 'ENOENT' });
    await writeFile(path, 'unreadable');
    await expect(service.describe(path)).rejects.toThrow();
    await writeFile(path, await png(200));
    expect((await service.describe(path)).width).toBe(200);
  });

  it('uploads without an article slug and deduplicates by normalized content hash', async () => {
    const root = await createRoot();
    const service = new ImageService({ contentRoot: root });
    const sharp = (await import('sharp')).default;
    const source = await sharp({
      create: { width: 4, height: 4, channels: 3, background: '#c83d70' },
    }).png().toBuffer();

    const first = await service.upload({ originalName: 'Example image.png', bytes: source });
    const second = await service.upload({ originalName: 'Different name.png', bytes: source });

    expect(first.relativePath).toMatch(/^images\/example-image-[a-f0-9]{12}\.webp$/);
    expect(second.relativePath).toBe(first.relativePath);
    expect(first).not.toHaveProperty('ownerPostSlug');
  });
});

describe('independent reusable clips', () => {
  it('creates a clip without a post and discovers references from multiple posts', async () => {
    const root = await createRoot();
    const repository = createContentRepository({ root });

    await repository.createClip('shared-answer', {
      title: 'Shared answer',
      description: 'Reusable source.',
      language: 'typescript',
      file: 'answer.ts',
      createdAt: '2026-08-14',
    }, 'export const answer = 42;\n');
    await repository.createPost(post('first', '```clip\nslug: shared-answer\n```\n'.repeat(2)));
    await repository.createPost(post('second', '```clip\nslug: shared-answer\n```\n'));

    const clip = await repository.readClip('shared-answer');
    expect(clip.references).toEqual([
      { postSlug: 'first', kind: 'body' },
      { postSlug: 'second', kind: 'body' },
    ]);
    expect(clip.metadataRevision).toMatch(/^[a-f0-9]{64}$/);
    expect(clip.codeRevision).toMatch(/^[a-f0-9]{64}$/);
    await expect(readFile(join(root, 'clips', 'shared-answer', 'meta.json'), 'utf8'))
      .resolves.toContain('"version": 1');
  });

  it('opens only the requested source while still validating every source on a full scan', async () => {
    const root = await createRoot();
    const repository = createContentRepository({ root });
    for (const slug of ['first', 'second']) {
      await repository.createClip(slug, {
        title: slug, language: 'python', file: `${slug}.py`, createdAt: '2026-08-14',
      }, 'print(42)\n');
    }
    await rm(join(root, 'clips', 'second', 'second.py'));
    expect((await repository.listClipIndex()).map(({ slug }) => slug)).toEqual(['first', 'second']);
    await expect(repository.readClip('first')).resolves.toMatchObject({ code: 'print(42)\n' });
    await expect(repository.listClips()).rejects.toThrow(/second.*source file/);
  });

  it('allows referenced clips to be removed so publish validation can report the broken reference', async () => {
    const root = await createRoot();
    const repository = createContentRepository({ root });
    await repository.createClip('standalone', {
      title: 'Standalone',
      language: 'cpp',
      file: 'main.cpp',
      createdAt: '2026-08-14',
    }, 'int main() {}\n');

    expect((await repository.readClip('standalone')).references).toEqual([]);
    await repository.createPost(post('owner', '```clip\nslug: standalone\n```\n'));
    await repository.deleteClip('standalone');
    await expect(repository.listClips()).resolves.toEqual([]);
  });

  it('keeps normal clip listing available when an article references a missing clip', async () => {
    const root = await createRoot();
    const repository = createContentRepository({ root });
    await repository.createPost(post('broken', '```clip\nslug: missing\n```\n'));
    await expect(repository.listClips()).resolves.toEqual([]);
  });

  it('returns the updated article when attaching a Clip at a validated offset', async () => {
    const root = await createRoot();
    const repository = createContentRepository({ root });
    const before = await repository.createPost(post('owner', 'before\n\nafter\n'));
    await repository.createClip('shared-answer', {
      title: 'Shared answer',
      language: 'typescript',
      file: 'answer.ts',
      createdAt: '2026-08-17',
    }, 'export const answer = 42;\n');

    const updated = await attachClipToPostTransaction(
      repository,
      'owner',
      'shared-answer',
      { expectedPostRevision: before.revision, insertOffset: 7 },
    );

    expect(updated.body).toBe('before\n```clip\nslug: shared-answer\n```\nafter\n');
    expect(updated.revision).not.toBe(before.revision);
  });

});

