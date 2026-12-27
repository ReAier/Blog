import { getCollection } from 'astro:content';
import { renderRss } from '../lib/rss';

export async function GET(context: { site?: URL }) {
  return renderRss((await getCollection('blog')).filter((post) => !post.data.draft), context.site);
}
