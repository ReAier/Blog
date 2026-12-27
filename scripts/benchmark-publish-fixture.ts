import { randomFillSync } from 'node:crypto';
import { readFile, writeFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { sha256 } from '../admin/server/publish/artifact';
import { createRendererFixture, fixtureBody, fixtureImage, writeFixturePost } from '../tests/fixtures/renderer';

// Synthetic WebPs contain substantial data rather than dozens of bytes of a
// flat color. Each asset is content-addressed and referenced by one article.
async function makeImage(root: string, id: string) {
  const width = 1024;
  const height = 640;
  const raw = randomFillSync(Buffer.alloc(width * height * 3));
  const bytes = await sharp(raw, { raw: { width, height, channels: 3 } }).webp({ quality: 75 }).toBuffer();
  const name = `${id}-${sha256(bytes).slice(0, 12)}.webp`;
  await writeFile(resolve(root, 'images', name), bytes);
  return name;
}

export async function makeBenchmarkContent(root: string, count: number) {
  await createRendererFixture(root, 'main', count);
  const clip = Array.from({ length: 250 }, (_, i) => `export const CLIP_ID_${i} = "fixture";`).join('\n');
  await writeFile(resolve(root, 'clips/example/main.ts'), `${clip}\n`);
  for (let i = 0; i < count; i += 10) {
    const slug = i === 0 ? 'main' : `fixture-${i}`;
    const image = await makeImage(root, `sample-${i}`);
    const body = `${fixtureBody.replace(fixtureImage, image)}\n${'An anonymous article paragraph used for measuring rendering and snapshot cost. '.repeat(20)}`;
    await writeFixturePost(root, slug, body);
  }
}

export async function changeClipAndImage(root: string) {
  const path = resolve(root, 'blog/main.md');
  const post = await readFile(path, 'utf8');
  const previous = /sample-0-[a-f0-9]{12}\.webp/.exec(post)?.[0];
  if (!previous) throw new Error('Fixture has no main managed image.');
  const next = await makeImage(root, 'sample-0-updated');
  await writeFile(path, post.replace(previous, next));
  await rm(resolve(root, 'images', previous));
  await writeFile(resolve(root, 'clips/example/main.ts'), 'export const changed = true;\n');
}
