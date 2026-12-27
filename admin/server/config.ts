import { parseEnv } from 'node:util';
import { SITE } from '../../src/config';

export const adminDevPort = 4322;

// Read public endpoints as data. Never source the service environment as a shell program.
export function deploymentOrigins(source: string) {
  const env = parseEnv(source);
  const validate = (value: string) => {
    if (!/^https:\/\/[a-z0-9.-]+\/?$/i.test(value)) throw new Error('Expected an HTTPS origin on port 443.');
    return new URL(value).origin;
  };
  const site = validate(env.BLOG_SITE_ORIGIN ?? SITE.url);
  const admin = validate(env.ADMIN_PUBLIC_ORIGIN ?? `https://admin.${new URL(site).hostname}`);
  if (admin === site) throw new Error('Use different public and admin origins.');
  return { site, admin };
}

export interface AdminConfig {
  projectRoot: string;
  contentRoot: string;
  dataRoot: string;
  statePath: string;
  historyRoot: string;
  trashRoot: string;
  jobsRoot: string;
  previewsRoot: string;
  clientRoot: string;
  publicOrigin: string;
  siteOrigin: string;
  secureCookies: boolean;
  host: string;
  port: number;
  masterKey?: Buffer;
}

export function createAdminConfig(overrides: Partial<AdminConfig> = {}): AdminConfig {
  const projectRoot = overrides.projectRoot ?? process.cwd();
  const dataRoot = overrides.dataRoot ?? process.env.BLOG_ADMIN_DATA_ROOT ?? (process.env.NODE_ENV === 'production' ? '/var/lib/aier-blog' : `${projectRoot}/.admin-data`);
  const contentRoot = overrides.contentRoot ?? process.env.BLOG_CONTENT_ROOT ?? `${projectRoot}/src/content`;
  const keyText = process.env.ADMIN_MASTER_KEY;
  const siteOrigin = overrides.siteOrigin ?? SITE.url;
  const defaultAdminOrigin = process.env.NODE_ENV === 'production'
    ? `https://admin.${new URL(siteOrigin).hostname}`
    : `http://localhost:${adminDevPort}`;
  const masterKey = overrides.masterKey ?? (keyText ? Buffer.from(keyText, /^[a-f0-9]{64}$/i.test(keyText) ? 'hex' : 'base64') : undefined);
  return {
    projectRoot,
    contentRoot,
    dataRoot,
    statePath: overrides.statePath ?? `${dataRoot}/state/admin.sqlite`,
    historyRoot: overrides.historyRoot ?? `${dataRoot}/history/blobs`,
    trashRoot: overrides.trashRoot ?? `${dataRoot}/trash`,
    jobsRoot: overrides.jobsRoot ?? `${dataRoot}/jobs`,
    previewsRoot: overrides.previewsRoot ?? `${dataRoot}/previews`,
    clientRoot: overrides.clientRoot ?? `${projectRoot}/admin/client/dist`,
    publicOrigin: overrides.publicOrigin ?? process.env.ADMIN_PUBLIC_ORIGIN ?? defaultAdminOrigin,
    siteOrigin,
    secureCookies: overrides.secureCookies ?? process.env.NODE_ENV === 'production',
    host: overrides.host ?? process.env.ADMIN_HOST ?? '127.0.0.1',
    port: overrides.port ?? Number(process.env.ADMIN_PORT ?? 4310),
    masterKey,
  };
}
