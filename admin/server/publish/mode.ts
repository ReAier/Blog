export type ContentPublishMode = 'legacy-build' | 'render-all' | 'render-delta';

export function parsePublishMode(value: string | undefined): ContentPublishMode {
  if (value === undefined) return 'render-delta';
  if (value === 'legacy-build' || value === 'render-all' || value === 'render-delta') return value;
  throw new Error('BLOG_CONTENT_PUBLISH_MODE must be legacy-build, render-all, or render-delta.');
}
