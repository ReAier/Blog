export const thumbnailBounds = { width: 480, height: 360 } as const;

export function supportsThumbnail(file: string) {
  return /\.(?:jpe?g|png|webp)$/i.test(file);
}

// Share path matching between the editor and the dashboard's reference index.
// Absolute media links belong to this library only when the origin matches.
export function managedImagePath(value?: string, siteOrigin?: string): string | undefined {
  if (!value) return;
  try {
    let path = value.split(/[?#]/, 1)[0].replaceAll('\\', '/');
    if (/^https?:\/\//i.test(path)) {
      const url = new URL(path);
      if (!siteOrigin || url.origin !== new URL(siteOrigin).origin) return;
      path = url.pathname;
    }
    const prefix = /^(?:\/media\/|(?:\.\.?\/)?images\/)/.exec(path);
    if (!prefix) return;
    const parts = path.slice(prefix[0].length).split('/').map(decodeURIComponent);
    if (parts.some((part) => !part || part === '.' || part === '..' || /[\\/\0]/.test(part))) return;
    return parts.join('/');
  } catch {
    return;
  }
}
