import type { APIRoute } from 'astro';
import { renderRss } from '../../../src/lib/rss';
import { getPosts } from '../content';

export const GET: APIRoute = async ({ site }) => renderRss(await getPosts(), site);
