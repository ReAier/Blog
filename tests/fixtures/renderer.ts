import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

export const fixtureImage = 'fixture-0123456789ab.webp';
export const fixtureBody = [
  '## 标题 *heading*', '', 'Math $x^2$ and <kbd>Ctrl</kbd>.', '',
  '```ts', 'const example = true;', '```', '',
  '```clip', 'slug: example', '```', '',
  '```mermaid', 'graph TD; A --> B', '```', '',
  `![Fixture](../images/${fixtureImage})`, '',
].join('\n');

export async function writeFixturePost(root: string, slug: string, body = fixtureBody, draft = false) {
  await writeFile(resolve(root, 'blog', `${slug}.md`), `---\ntitle: ${slug}\ndescription: Renderer test fixture\npublishedAt: 2026-09-20\ntags: [开发]\ndraft: ${draft}\nfeatured: false\n---\n\n${body}\n`);
}

export async function createRendererFixture(root: string, slug: string, count = 1) {
  const clip = resolve(root, 'clips/example');
  const images = resolve(root, 'images');
  await Promise.all([resolve(root, 'blog'), clip, images].map((path) => mkdir(path, { recursive: true })));
  await writeFile(resolve(clip, 'meta.json'), JSON.stringify({
    version: 1, title: 'Example Clip', language: 'ts', file: 'main.ts', createdAt: '2026-09-20',
  }));
  await writeFile(resolve(clip, 'main.ts'), 'export const example = "fixture";\n');
  await sharp({ create: { width: 64, height: 64, channels: 3, background: '#336699' } })
    .webp().toFile(resolve(images, fixtureImage));
  await writeFixturePost(root, slug);
  for (let i = 1; i < count; i++) await writeFixturePost(root, `fixture-${i}`, fixtureBody.replace('example = true', `example = ${i}`));
}
