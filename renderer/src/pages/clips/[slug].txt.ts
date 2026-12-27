import type { APIRoute } from 'astro';
import { clipResponse } from '../../../../src/lib/clip-response';
import { getClips } from '../../content';

export const GET: APIRoute = ({ params }) => {
  const clip = getClips().find((item) => item.slug === params.slug);
  return clip ? clipResponse(clip) : new Response(null, { status: 404 });
};
