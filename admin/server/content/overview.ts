import { readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { indexImageReferences, isImageFile } from './images';
import type { ContentRepository } from './repository';
import { mapContentFiles } from './storage';

async function measureStorage(root: string) {
  const images: string[] = [];
  const usage = { storageBytes: 0, clipStorageBytes: 0, imageStorageBytes: 0 };

  async function visit(directory: string, prefix: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    const directories = entries.filter((entry) => entry.isDirectory());
    await mapContentFiles(entries.filter((entry) => entry.isFile()), async (entry) => {
      const path = resolve(directory, entry.name);
      const name = prefix + entry.name;
      const { size } = await stat(path);
      usage.storageBytes += size;
      if (name.startsWith('clips/')) usage.clipStorageBytes += size;
      if (name.startsWith('images/')) {
        usage.imageStorageBytes += size;
        if (isImageFile(name)) images.push(name.slice('images/'.length));
      }
    });
    for (const directoryEntry of directories) {
      await visit(resolve(directory, directoryEntry.name), prefix + directoryEntry.name + '/');
    }
  }

  await visit(root, '');
  return { images, usage };
}

export async function readContentOverview(repository: ContentRepository, siteOrigin: string) {
  // Reuse the same post snapshot for both reference indexes. The dashboard
  // only needs image names and sizes, never their contents or revisions.
  const postsReady = repository.listPosts();
  const [posts, clips, { images, usage }] = await Promise.all([
    postsReady,
    postsReady.then((posts) => repository.listClipIndex(posts)),
    measureStorage(repository.root),
  ]);
  const references = indexImageReferences(posts, siteOrigin);
  return {
    counts: {
      posts: posts.length,
      drafts: posts.filter((post) => post.draft).length,
      clips: clips.length,
      images: images.length,
    },
    orphanClips: clips.filter((clip) => !clip.references.length).map(({ file, slug }) => ({ file, slug })),
    unreferencedImages: images.filter((path) => !references.has(path)).sort((a, b) => a.localeCompare(b)),
    recentPosts: posts
      .toSorted((a, b) => (b.updatedAt ?? b.publishedAt).localeCompare(a.updatedAt ?? a.publishedAt))
      .slice(0, 8)
      .map(({ body: _body, ...post }) => post),
    ...usage,
  };
}
