import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { scanClipReferences } from '../content/clips';
import { loadClips } from '../../../src/lib/clips';
import { collectTags } from '../../../src/lib/content';
import { loadPublicPosts } from '../../../src/lib/runtime-content';
import { robotsText } from '../../../src/lib/robots';
import { sha256 } from './artifact';
import { contentFiles } from './snapshot';

export interface RenderOutput {
  path: string;
  dependencyDigest: string;
  request?: string;
  source?: string;
  text?: string;
}

export async function enumerateOutputs(contentRoot: string, site: string): Promise<RenderOutput[]> {
  const posts = await loadPublicPosts(contentRoot);
  const clips = loadClips(resolve(contentRoot, 'clips'), resolve(contentRoot, 'blog'));
  const sources = await contentFiles(contentRoot);
  const digests = new Map<string, string>();
  // No more than one source file is buffered at once (images may be large).
  for (const path of sources) digests.set(path, sha256(await readFile(resolve(contentRoot, path))));
  const digest = (paths: string[]) => sha256(JSON.stringify(paths.map((path) => [path, digests.get(path)])));
  const sharedImages = sources.filter((path) => path.startsWith('images/'));
  const clipFiles = new Map(clips.map((clip) => [clip.slug, [`clips/${clip.slug}/meta.json`, `clips/${clip.slug}/${clip.file}`, `clips/${clip.file}`]]));
  const aggregate = digest([...posts.map((post) => post.sourcePath), ...sharedImages]);
  const page = (request: string, path: string, dependencyDigest: string): RenderOutput => ({ request, path, dependencyDigest });
  const outputs: RenderOutput[] = [
    page('/', 'index.html', aggregate), page('/posts/', 'posts/index.html', aggregate),
    page('/archive/', 'archive/index.html', aggregate), page('/tags/', 'tags/index.html', aggregate),
    page('/rss.xml', 'rss.xml', aggregate), page('/about/', 'about/index.html', sha256('about')),
    page('/404.html', '404.html', sha256('404')),
  ];
  for (const { name } of collectTags(posts)) {
    outputs.push(page(`/tags/${encodeURIComponent(name)}/`, `tags/${name}/index.html`, aggregate));
  }
  // Include every image hash conservatively: raw HTML and reference-style images
  // are not fully represented by the editor's Markdown reference scanner.
  const imageContext = digest(sharedImages);
  for (const post of posts) {
    const clipPaths = [...new Set(scanClipReferences(post.body))].sort().flatMap((slug) => clipFiles.get(slug) ?? []);
    const dependency = sha256(`${digest([post.sourcePath, ...clipPaths])}:${imageContext}`);
    outputs.push(page(`/posts/${post.id}/`, `posts/${post.id}/index.html`, dependency));
  }
  for (const clip of clips) {
    const dependency = digest(clipFiles.get(clip.slug)!);
    outputs.push(page(`/clips/${clip.slug}/`, `clips/${clip.slug}/index.html`, dependency));
    outputs.push(page(`/clips/${clip.slug}.txt`, `clips/${clip.slug}.txt`, dependency));
  }
  for (const source of sharedImages) {
    const file = source.slice('images/'.length);
    if (!/^[a-z0-9][a-z0-9-]*-[a-f0-9]{12}\.webp$/.test(file)) throw new Error(`Invalid managed image path: ${file}`);
    outputs.push({ path: `media/${file}`, source, dependencyDigest: digests.get(source)! });
  }
  const prefix = '<?xml version="1.0" encoding="UTF-8"?>';
  const namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9';
  const sitemapRoutes = outputs.flatMap(({ request }) => request?.endsWith('/') && !request.startsWith('/clips/') ? [request] : []);
  const textOutput = (path: string, text: string) => ({ path, text, dependencyDigest: sha256(text) });
  outputs.push(textOutput('robots.txt', robotsText(site)));
  const index: string[] = [];
  for (let i = 0; i < sitemapRoutes.length; i += 45_000) {
    const path = `sitemap-${index.length}.xml`;
    const urls = sitemapRoutes.slice(i, i + 45_000).map((route) => `<url><loc>${new URL(route, site).href}</loc></url>`);
    outputs.push(textOutput(path, `${prefix}<urlset xmlns="${namespace}">${urls.join('')}</urlset>`));
    index.push(`<sitemap><loc>${new URL(path, site).href}</loc></sitemap>`);
  }
  outputs.push(textOutput('sitemap-index.xml', `${prefix}<sitemapindex xmlns="${namespace}">${index.join('')}</sitemapindex>`));
  return outputs;
}
