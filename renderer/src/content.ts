import { loadClips } from '../../src/lib/clips';
import { resolve } from 'node:path';
import { createPostRenderer, loadPublicPosts } from '../../src/lib/runtime-content';

const contentRoot = process.env.BLOG_RENDER_CONTENT_ROOT!;
let posts: ReturnType<typeof loadPublicPosts> | undefined;
let renderer: ReturnType<typeof createPostRenderer> | undefined;
export const getPosts = () => posts ??= loadPublicPosts(contentRoot);
export const renderPost = (post: Parameters<ReturnType<typeof createPostRenderer>>[0]) =>
  (renderer ??= createPostRenderer(contentRoot))(post);

let clips: ReturnType<typeof loadClips> | undefined;
export const getClips = () => clips ??= loadClips(resolve(contentRoot, 'clips'), resolve(contentRoot, 'blog'));
