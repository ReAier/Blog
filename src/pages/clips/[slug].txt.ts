import { getAllClips, type ClipRecord } from '../../lib/clips';
import { clipResponse } from '../../lib/clip-response';
﻿import type { APIRoute } from 'astro';

export function getStaticPaths() {
  return getAllClips().map((clip) => ({ params: { slug: clip.slug }, props: { clip } }));
}


export const GET: APIRoute = ({ props }) => clipResponse(props.clip as ClipRecord);
