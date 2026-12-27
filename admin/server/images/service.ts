import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import sharp from 'sharp';
import { thumbnailBounds } from '../../shared/images';

export interface ImageServiceOptions {
  contentRoot: string;
  maxBytes?: number;
  maxPixels?: number;
  maxEdge?: number;
  quality?: number;
}

function slugFileName(value: string): string {
  const stem = basename(value)
    .replace(/\.[^.]+$/, '')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  return stem || 'image';
}

async function describeImage(path: string, createdAt: string) {
  const bytes = await readFile(path);
  const { width, height } = await sharp(bytes).metadata();
  return {
    width: width ?? 0,
    height: height ?? 0,
    byteSize: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    createdAt,
  };
}

export class ImageService {
  readonly options: Required<ImageServiceOptions>;
  private readonly metadata = new Map<string, { version: string; details: ReturnType<typeof describeImage> }>();
  private activeThumbnails = 0;
  private readonly thumbnailQueue: Array<() => void> = [];

  constructor(options: ImageServiceOptions) {
    this.options = {
      maxBytes: 12 * 1024 * 1024,
      maxPixels: 30_000_000,
      maxEdge: 2560,
      quality: 82,
      ...options,
    };
  }

  async describe(path: string) {
    // Only cache the small display fields. Recheck file identity and timestamps
    // on every use so replacing or restoring a file invalidates its old row.
    const info = await stat(path, { bigint: true });
    const version = [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
    const previous = this.metadata.get(path);
    this.metadata.delete(path);
    if (previous?.version === version) {
      this.metadata.set(path, previous);
      return previous.details;
    }
    const details = describeImage(path, info.birthtime.toISOString());
    this.metadata.set(path, { version, details });
    if (this.metadata.size > 512) this.metadata.delete(this.metadata.keys().next().value!);
    try {
      return await details;
    } catch (error) {
      if (this.metadata.get(path)?.details === details) this.metadata.delete(path);
      throw error;
    }
  }

  async thumbnail(path: string) {
    // Bound memory across concurrent grid requests. Passing a buffer keeps
    // libvips from holding the original file open after the request on Windows.
    if (this.activeThumbnails >= 3) {
      await new Promise<void>((resume) => this.thumbnailQueue.push(resume));
    } else {
      this.activeThumbnails++;
    }
    try {
      return await sharp(await readFile(path), { limitInputPixels: this.options.maxPixels })
        .rotate()
        .resize({ ...thumbnailBounds, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 78 })
        .toBuffer();
    } finally {
      const next = this.thumbnailQueue.shift();
      if (next) next();
      else this.activeThumbnails--;
    }
  }

  async upload(input: { originalName: string; bytes: Buffer; ownerPostSlug?: string }) {
    if (input.bytes.byteLength === 0 || input.bytes.byteLength > this.options.maxBytes) {
      throw new Error('Image exceeds the upload limit.');
    }
    const image = sharp(input.bytes, {
      limitInputPixels: this.options.maxPixels,
      failOn: 'warning',
    }).rotate();
    const source = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(source.format ?? '')) {
      throw new Error('Only JPEG, PNG and WebP images are accepted.');
    }
    const bytes = await image
      .resize({
        width: this.options.maxEdge,
        height: this.options.maxEdge,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: this.options.quality })
      .toBuffer();
    const metadata = await sharp(bytes).metadata();
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const imagesRoot = resolve(this.options.contentRoot, 'images');
    await mkdir(imagesRoot, { recursive: true });
    const hashSuffix = `-${sha256.slice(0, 12)}.webp`;
    const existing = (await readdir(imagesRoot, { withFileTypes: true }))
      .find((entry) => entry.isFile() && entry.name.endsWith(hashSuffix));
    const file = existing?.name ?? `${slugFileName(input.originalName)}${hashSuffix}`;
    const relativePath = `images/${file}`;
    const outputPath = resolve(this.options.contentRoot, relativePath);
    await writeFile(outputPath, bytes, { flag: 'wx', mode: 0o600 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
    return {
      id: sha256,
      relativePath,
      width: metadata.width!,
      height: metadata.height!,
      byteSize: bytes.byteLength,
      sha256,
      references: [],
    };
  }
}
