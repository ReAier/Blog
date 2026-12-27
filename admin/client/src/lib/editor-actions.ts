import { SITE } from '../../../../src/config';
import { managedImagePath, supportsThumbnail, thumbnailBounds } from '../../../shared/images';
import type { ImageAsset } from '../types';

export interface ImageMarkdownInput {
  alt: string;
  path: string;
  title?: string;
}

export function createImageMarkdown(input: ImageMarkdownInput) {
  const alt = input.alt.replaceAll('\\', '\\\\').replaceAll('[', '\\[').replaceAll(']', '\\]');
  const path = input.path.replaceAll('(', '%28').replaceAll(')', '%29');
  const title = input.title?.trim().replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return `![${alt}](${path}${title ? ` "${title}"` : ''})`;
}

// Keep the full-size URL for Markdown and the private media preview.
export function managedCoverUrl(value?: string, siteOrigin: string = SITE.url) {
  const path = managedImagePath(value, siteOrigin);
  return path && `/media/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export function imageAssetMatchesPath(asset: { markdownPath: string; relativePath?: string; url: string; publicUrl?: string }, value?: string) {
  if (!value) return false;
  if (value === asset.url || value === asset.publicUrl) return true;
  const target = managedImagePath(value, asset.publicUrl ?? SITE.url);
  return Boolean(target) && [asset.markdownPath, asset.relativePath].some((path) => managedImagePath(path) === target);
}

export function imageThumbnailUrl(image: Pick<ImageAsset, 'url' | 'name' | 'width' | 'height' | 'sha256'>) {
  if (!supportsThumbnail(image.name)
    || (image.width <= thumbnailBounds.width && image.height <= thumbnailBounds.height)) return image.url;
  const version = image.sha256 ? `&v=${image.sha256.slice(0, 12)}` : '';
  return `${image.url}?size=thumbnail${version}`;
}

export function normalizeCodeLanguage(value: string | undefined): string | undefined {
  const language = value?.trim().toLowerCase();
  if (!language) return undefined;
  const aliases: Record<string, string> = {
    c: 'cpp',
    'c++': 'cpp',
    cc: 'cpp',
    cxx: 'cpp',
    h: 'cpp',
    hpp: 'cpp',
    js: 'javascript',
    jsx: 'jsx',
    ts: 'typescript',
    tsx: 'tsx',
    py: 'python',
    py3: 'python',
    plaintext: 'text',
    plain: 'text',
  };
  return aliases[language] ?? language;
}
