import rss from '@astrojs/rss';
import { SITE } from '../config';
import { sortPostsNewestFirst } from './content';

import type { PublicPost } from './runtime-content';

export function renderRss(posts: PublicPost[], site?: URL) {
  return rss({
    title: SITE.title,
    description: SITE.description,
    site: site ?? SITE.url,
    items: sortPostsNewestFirst(posts).map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.publishedAt,
      link: `/posts/${post.id}/`,
      categories: post.data.tags,
    })),
  });
}
