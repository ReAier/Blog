import { createHash } from 'node:crypto';
import { scanClipReferences } from '../../admin/server/content/clips';
import { assertSafeArticleHtml, visitHtml } from './article-html';
import { postSchema } from './post-schema';
import { resolve } from 'node:path';
import { createContentRepository } from '../../admin/server/content/repository';
import { collectTags } from './content';
import { createPublicMarkdownProcessor } from './markdown-pipeline';

export async function loadPublicPosts(contentRoot: string) {
  const repository = createContentRepository({ root: contentRoot });
  const posts = (await repository.listPosts()).map((post) => ({
    id: post.slug,
    sourcePath: `blog/${post.fileName}`,
    body: post.body,
    data: postSchema.parse({
      title: post.title,
      description: post.description,
      publishedAt: new Date(post.publishedAt),
      updatedAt: post.updatedAt ? new Date(post.updatedAt) : undefined,
      tags: post.tags,
      draft: post.draft,
      featured: post.featured,
      cover: post.cover,
    }),
  })).filter((post) => !post.data.draft);
  for (const { name } of collectTags(posts)) {
    if (/[/\\<>:"|?*%\u0000-\u001f]|[. ]$/.test(name) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
      throw new Error(`Invalid tag route segment: ${name}.`);
    }
  }
  return posts;
}

type RuntimePost = Awaited<ReturnType<typeof loadPublicPosts>>[number];
export type PublicPost = Omit<RuntimePost, 'body' | 'sourcePath'> & { body?: string };

export function createPostRenderer(contentRoot: string) {
  const processor = createPublicMarkdownProcessor(resolve(contentRoot, 'clips'));
  return async (post: RuntimePost) => {
    const rendered = await (await processor).render(post.body);
    assertSafeArticleHtml(rendered.code);
    const images = new Set<string>();
    const record = (value?: string) => {
      const image = /^(?:\.\.\/images\/|images\/|\/media\/)([^/?#]+)(?:[?#]|$)/.exec(value ?? '');
      if (image) images.add(image[1]!);
    };
    record(post.data.cover);
    visitHtml(rendered.code, ({ attrs }) => record(attrs.find(({ name }) => name === 'src')?.value));
    return {
      entry: post,
      html: rendered.code,
      headings: rendered.metadata.headings,
      digest: createHash('sha256').update(post.body).digest('hex'),
      clipDependencies: [...new Set(scanClipReferences(post.body))].sort(),
      imageDependencies: [...images].sort(),
    };
  };
}
