import { describe, expect, it } from 'vitest';
import { parsePublishMode } from '../admin/server/publish/mode';

describe('server-controlled publish mode', () => {
  it('defaults to precompiled incremental rendering and only accepts explicit literal overrides', () => {
    expect(parsePublishMode(undefined)).toBe('render-delta');
    expect(parsePublishMode('render-all')).toBe('render-all');
    expect(parsePublishMode('render-delta')).toBe('render-delta');
    expect(parsePublishMode('legacy-build')).toBe('legacy-build');
    expect(() => parsePublishMode('auto')).toThrow('BLOG_CONTENT_PUBLISH_MODE');
  });
});
