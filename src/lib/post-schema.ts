import { z } from 'astro/zod';

const managedContentImage = z.string().regex(
  /^(?:\.\.\/images\/|images\/)[a-z0-9][a-z0-9-]*-[a-f0-9]{12}\.webp$/,
  'Managed cover images must point to images/<name>-<hash>.webp.',
);
const publicImagePath = z.string().regex(/^\/(?!\/)[^\r\n]+$/, 'Public cover paths must start with /.');
const absoluteImageUrl = z.url().refine(
  (value) => value.startsWith('https://') || value.startsWith('http://'),
  'Remote cover images must use HTTP or HTTPS.',
);

export const postSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  publishedAt: z.coerce.date(),
  updatedAt: z.coerce.date().optional(),
  tags: z.array(z.string().min(1)).default([]),
  draft: z.boolean().default(false),
  featured: z.boolean().default(false),
  cover: z.union([managedContentImage, publicImagePath, absoluteImageUrl]).optional(),
}).strict();
