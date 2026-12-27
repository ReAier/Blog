import { z } from 'astro/zod';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const manifestSchema = z.strictObject({
  version: z.literal(1),
  codeRelease: z.string(),
  rendererDigest: digest,
  renderContextHash: digest,
  contentHash: digest,
  outputs: z.record(z.string(), z.strictObject({ dependencyDigest: digest, sha256: digest })),
});

// This is the public-output-only cache summary. It never contains Markdown,
// internal source paths, unpublished slugs, tokens, or private snapshot paths.
export type PublishManifest = z.infer<typeof manifestSchema>;
