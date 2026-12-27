import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enumerateOutputs } from '../admin/server/publish/dependencies';
import * as serverSettings from '../admin/server/config';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('portable site settings', () => {
  it('uses the Vite origin for local editor writes without affecting production or an explicit origin', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ADMIN_PUBLIC_ORIGIN', undefined);
    expect(serverSettings.createAdminConfig().publicOrigin).toBe('http://localhost:4322');
    vi.stubEnv('ADMIN_PUBLIC_ORIGIN', 'http://localhost:5100');
    expect(serverSettings.createAdminConfig().publicOrigin).toBe('http://localhost:5100');
  });

  it('uses only the two validated HTTPS origins from a service environment file', () => {
    const read = serverSettings.deploymentOrigins;
    expect(read('OTHER=ignore\nBLOG_SITE_ORIGIN="https://BLOG.EXAMPLE.ORG/"\nADMIN_PUBLIC_ORIGIN=https://desk.example.org'))
      .toEqual({ site: 'https://blog.example.org', admin: 'https://desk.example.org' });
    expect(read('BLOG_SITE_ORIGIN=https://notes.example.org').admin).toBe('https://admin.notes.example.org');
    expect(() => read('BLOG_SITE_ORIGIN=http://plain.example.org')).toThrow();
    expect(() => read('BLOG_SITE_ORIGIN=https://same.test\nADMIN_PUBLIC_ORIGIN=https://same.test')).toThrow();
    expect(() => read('ADMIN_PUBLIC_ORIGIN=https://example.org:1234')).toThrow();
    expect(() => read('ADMIN_PUBLIC_ORIGIN=https://example.org/other')).toThrow();
  });

  it('uses the destination origin in public and admin code without copying another domain’s registrations', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('BLOG_SITE_ORIGIN', 'https://notes.example.org/');
    vi.stubEnv('ADMIN_PUBLIC_ORIGIN', undefined);
    const { SITE } = await import('../src/config');
    const { createAdminConfig } = await import('../admin/server/config');
    expect(SITE.url).toBe('https://notes.example.org');
    expect(SITE.registrations).toEqual([]);
    expect(createAdminConfig().siteOrigin).toBe(SITE.url);
    expect(createAdminConfig().publicOrigin).toBe('https://admin.notes.example.org');
  });

  it.each(['https://example.org/path', 'https://user@example.org', 'file:///tmp', 'https://a.example/?x=1'])(
    'rejects malformed public origin %s', async (url) => {
      vi.stubEnv('BLOG_SITE_ORIGIN', url);
      await expect(import('../src/config')).rejects.toThrow('BLOG_SITE_ORIGIN');
    },
  );

  it('includes a site-specific robots file and sitemap even on a first empty release', async () => {
    const root = await mkdtemp(join(tmpdir(), 'empty-site-'));
    try {
      for (const subdir of ['blog', 'clips', 'images']) await mkdir(join(root, subdir));
      const outputs = await enumerateOutputs(root, 'https://notes.example.org');
      expect(outputs.find(({ path }) => path === 'robots.txt')?.text)
        .toBe('User-agent: *\nAllow: /\n\nSitemap: https://notes.example.org/sitemap-index.xml\n');
      expect(outputs.find(({ path }) => path === 'sitemap-0.xml')?.text)
        .toContain('<loc>https://notes.example.org/</loc>');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
