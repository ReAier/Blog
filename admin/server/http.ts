import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import type { FastifyRequest } from 'fastify';
import type { ImageService } from './images/service';
import type { ClipDocument, PostDocument } from '../shared/content-types';
import type { AdminPermission, AdminRole } from './auth/admin-keys';
import type { AdminConfig } from './config';
import type { ClipIndexEntry } from './content/clips';
import { listImageFiles } from './content/images';
import { mapContentFiles } from './content/storage';
import { ContentValidationError } from './content/errors';
import { resolveContentPath } from './content/paths';
import { combinedClipRevision } from './content/transactions';

export interface Authenticated {
  adminId: number;
  username: string;
  keyId?: string;
  role?: AdminRole;
  permissions?: AdminPermission[];
  csrfToken?: string;
  csrfTokenHash?: string;
  sessionId?: number;
}

export interface EditorPostInput {
  slug: string;
  frontmatter?: {
    title?: string;
    description?: string;
    publishedAt?: string;
    updatedAt?: string;
    tags?: string[];
    draft?: boolean;
    featured?: boolean;
    cover?: string;
  };
  title?: string;
  description?: string;
  publishedAt?: string;
  updatedAt?: string;
  tags?: string[];
  draft?: boolean;
  featured?: boolean;
  cover?: string;
  body?: string;
  expectedRevision?: string;
}

export function adminAuth(request: FastifyRequest): Authenticated {
  return (request as FastifyRequest & { adminAuth: Authenticated }).adminAuth;
}

export function expectedRevision(
  request: FastifyRequest,
  body?: Record<string, unknown>,
): string | undefined {
  const header = request.headers['if-match'];
  return (Array.isArray(header) ? header[0] : header)
    ?? body?.expectedRevision as string | undefined;
}

export function postFromEditorInput(
  input: EditorPostInput,
  slugOverride?: string,
): PostDocument {
  const frontmatter = input.frontmatter ?? input;
  return {
    slug: slugOverride ?? input.slug,
    title: String(frontmatter.title ?? ''),
    description: String(frontmatter.description ?? ''),
    publishedAt: String(frontmatter.publishedAt ?? ''),
    updatedAt: frontmatter.updatedAt ? String(frontmatter.updatedAt) : undefined,
    tags: Array.isArray(frontmatter.tags) ? frontmatter.tags.map(String) : [],
    draft: frontmatter.draft === true,
    featured: frontmatter.featured === true,
    cover: frontmatter.cover ? String(frontmatter.cover) : undefined,
    body: String(input.body ?? ''),
  };
}

export function paged<T>(items: T[], requestedPage = 1, pageSize = 50) {
  const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    total: items.length,
    page,
    pageSize,
  };
}

export function presentClip(clip: ClipDocument) {
  const { references: _references, ...presented } = clip;
  return {
    ...presented,
    revision: combinedClipRevision(clip),
  };
}

export async function presentClipPage(entries: ClipIndexEntry[], pageNumber: number, summary = false) {
  const page = paged(entries, pageNumber);
  const items = summary
    ? page.items.map(({ load: _load, references: _refs, metadataRevision: _revision, ...metadata }) => metadata)
    : await mapContentFiles(page.items, async (entry) => presentClip(await entry.load()));
  return { ...page, items };
}

export function imageId(path: string): string {
  return Buffer.from(path, 'utf8').toString('base64url');
}

export function imagePathFromId(id: string): string {
  const path = Buffer.from(id, 'base64url').toString('utf8');
  if (
    !path
    || path.includes('\\')
    || path.startsWith('/')
    || path.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new ContentValidationError('Invalid image identifier.');
  }
  return path;
}

export async function presentImagePage(config: AdminConfig, query: { query?: string; page?: string }, images: ImageService) {
  const paths = await listImageFiles(config.contentRoot);
  const search = query.query?.trim().toLowerCase();
  const matches = search ? paths.filter((path) => basename(path).toLowerCase().includes(search)) : paths;
  const page = paged(matches, Number(query.page ?? 1));
  return { ...page, items: await mapContentFiles(page.items, (path) => presentImage(config, path, images)) };
}

export async function presentImage(config: AdminConfig, path: string, images: ImageService) {
  const absolute = resolveContentPath(config.contentRoot, 'images', path);
  const metadata = await images.describe(absolute);
  const id = imageId(path);
  const name = basename(path);
  return {
    id,
    name,
    originalName: name,
    url: `/api/images/${encodeURIComponent(id)}/content`,
    markdownPath: `../images/${path}`,
    relativePath: `images/${path}`,
    publicUrl: new URL(`/media/${path.split('/').map(encodeURIComponent).join('/')}`, config.siteOrigin).toString(),
    ...metadata,
  };
}

export function sha256(value: Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}
