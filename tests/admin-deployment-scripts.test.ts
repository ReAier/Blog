import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('deployment shell safety', () => {
  it('keeps deployment shell scripts in Unix-compatible UTF-8 format', async () => {
    for (const path of [
      'deployment/check-host.sh',
      'deployment/bootstrap.sh',
      'deployment/install-code.sh',
      'deployment/publish-worker.sh',
      'deployment/publish-release.sh',
    ]) {
      const bytes = await readFile(path);
      expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
      expect(bytes.includes(0x0d), `${path} must use LF line endings`).toBe(false);
    }
  });
  it('exposes SSH system upgrades without retaining the old deploy command', async () => {
    const packageJson = JSON.parse(await readFile('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(packageJson.scripts.upgrade).toBe('tsx scripts/upgrade.ts');
    expect(packageJson.scripts['deploy:init']).toBe('tsx scripts/upgrade.ts --init');
    expect(packageJson.scripts).not.toHaveProperty('deploy');
    expect(packageJson.scripts.test).toBe('vitest --configLoader runner');
  });

  it('guards previous-release resolution and removes the first-install link on rollback', async () => {
    const script = await readFile('deployment/install-code.sh', 'utf8');
    expect(script).toContain('PREVIOUS=""');
    expect(script).toMatch(/if \[\[ -L "\$CURRENT" \]\]; then\s+PREVIOUS=/);
    expect(script).toContain('"$PREVIOUS" != "$CURRENT"');
    expect(script).toContain('rm -f -- "$CURRENT"');
  });

  it('excludes local worktrees, agent metadata, logs, and environment files from code releases', async () => {
    const script = await readFile('scripts/upgrade.ts', 'utf8');
    for (const excluded of [
      '--exclude=.worktrees',
      '--exclude=.superpowers',
      '--exclude=*.log',
      '--exclude=.env*',
      '--exclude=.deploy-redirects.conf',
    ]) {
      expect(script).toContain(excluded);
    }
  });

  it('migrates persistent server content before validating it', async () => {
    const script = await readFile('deployment/install-code.sh', 'utf8');
    const migration = script.indexOf('admin:migrate-independent-assets');
    const validation = script.indexOf('BLOG_CONTENT_ROOT="$CONTENT_ROOT" npm run admin:validate-content');
    expect(migration).toBeGreaterThan(-1);
    expect(validation).toBeGreaterThan(migration);
    expect(script).toContain('BLOG_ADMIN_DATA_ROOT=/var/lib/aier-blog');
    expect(script).toContain('sudo systemctl stop aier-blog-admin.service');
    expect(script).toContain('sudo cp -a -- "$CONTENT_ROOT" "$CONTENT_BACKUP"');
    expect(script).toContain('sudo cp -a -- "$CONTENT_BACKUP" "$CONTENT_ROOT.restore"');
  });
  it('normalizes copied public release ownership and permissions before switching', async () => {
    const script = await readFile('deployment/publish-release.sh', 'utf8');
    const copy = script.indexOf('cp -a -- "$DIST/." "$DESTINATION/"');
    const ownership = script.indexOf('chown -R root:root -- "$DESTINATION"');
    const directoryMode = script.indexOf('find "$DESTINATION" -type d -exec chmod 0755 {} +');
    const fileMode = script.indexOf('find "$DESTINATION" -type f -exec chmod 0644 {} +');
    const switchLink = script.lastIndexOf('mv -Tf -- "$NEXT_LINK" "$CURRENT_LINK"');

    expect(copy).toBeGreaterThan(-1);
    expect(ownership).toBeGreaterThan(copy);
    expect(directoryMode).toBeGreaterThan(ownership);
    expect(fileMode).toBeGreaterThan(directoryMode);
    expect(switchLink).toBeGreaterThan(fileMode);
  });
  it('upgrades both applications using only previously published content', async () => {
    const installer = await readFile('deployment/install-code.sh', 'utf8');
    const worker = await readFile('deployment/publish-worker.sh', 'utf8');
    expect(installer).toContain('npm run renderer:build');
    expect(installer).toContain('node --import tsx admin/cli/render-system-content.ts');
    expect(installer).toContain('BLOG_CONTENT_ROOT="$SYSTEM_RENDER_JOB/content"');
    expect(installer).toContain('admin/cli/prepare-system-content.ts');
    expect(installer).toContain('BLOG_CONTENT_ROOT="$NEW/src/content"');
    expect(installer).not.toContain('admin:content-hash');
    expect(installer).toContain('deployment/publish-release.sh');
    expect(worker).toContain('SWITCH_HELPER=/usr/local/sbin/aier-blog-publish-release');
  });

  it('waits for a slow admin startup before declaring the deployment unhealthy', async () => {
    const script = await readFile('deployment/install-code.sh', 'utf8');
    expect(script).toContain('for attempt in {1..30}');
    expect(script).toContain('ADMIN_HEALTHY=1');
    expect(script).toContain('[[ "$ADMIN_HEALTHY" == 1 ]]');
  });

  it('normalizes Windows archive permissions before running server installation', async () => {
    const script = await readFile('scripts/upgrade.ts', 'utf8');
    expect(script).toContain('-type d -exec chmod 0755 {} +');
    expect(script).toContain('-type f -exec chmod 0644 {} +');
    expect(script).toContain('/deployment/*.sh');
  });

  it('keeps Astro and Vite caches outside the shared node_modules tree', async () => {
    const config = await readFile('astro.config.ts', 'utf8');
    expect(config).toMatch(/output:\s*['"]static['"],\s*cacheDir:\s*['"]\.\/\.astro['"]/);
    expect(config).toMatch(/vite:\s*\{\s*cacheDir:\s*['"]\.astro\/vite['"]/);
    expect(config).not.toContain('node_modules/.astro');
    expect(config).not.toContain('node_modules/.vite');
  });
});

describe('first install contract', () => {
  it('does not embed a personal destination in reusable deployment assets', async () => {
    for (const file of [
      'scripts/upgrade.ts', 'scripts/deployment-target.ts', 'deployment/aier-blog-admin.service',
      'deployment/publish-release.sh', 'deployment/nginx-admin.conf', 'deployment/nginx-site.conf',
    ]) {
      expect(await readFile(file, 'utf8'), file).not.toMatch(/reaier\.top|aliyun/);
    }
  });

  it('keeps an empty initialization explicit and leaves account creation to the owner', async () => {
    const script = await readFile('deployment/bootstrap.sh', 'utf8');
    expect(script).toContain('check-host.sh');
    expect(script).toContain('install-code.sh');
    expect(script).toContain('--init');
    expect(script).not.toMatch(/admin:key|ADMIN_MASTER_KEY/);
    const install = await readFile('deployment/install-code.sh', 'utf8');
    expect(install).toContain('BLOG_SITE_ORIGIN');
    expect(install).toContain('--empty');
    expect(install).toContain('prepare-system-content.ts');
  });

  it('installs both HTTPS hosts and keeps private markers outside HTTP responses', async () => {
    const site = await readFile('deployment/nginx-site.conf', 'utf8');
    expect(site).toContain('root /var/www/aier-blog/current;');
    expect(site).toContain('include /etc/nginx/snippets/aier-blog-redirects.conf;');
    expect(site).toContain('location ~ /\\.');
    expect(site).toContain('try_files $uri $uri/ =404');
    const admin = await readFile('deployment/nginx-admin.conf', 'utf8');
    expect(admin).toContain('proxy_pass http://127.0.0.1:4310');
    expect(admin).toContain('proxy_buffering off;');
    for (const template of [site, admin]) {
      expect(template).toContain('ssl_certificate_key');
      expect(template).toContain('server_name __HOST__');
    }
  });
});


describe('content and system release safety', () => {
  it('shares a root deployment lock and rejects stale content builds', async () => {
    const installer = await readFile('deployment/install-code.sh', 'utf8');
    const helper = await readFile('deployment/publish-release.sh', 'utf8');
    for (const script of [installer, helper]) {
      expect(script).toContain('/run/lock/aier-blog-deployment.lock');
      expect(script).toContain('flock -n');
      expect(script).toContain('/proc/$$/fd/9');
      expect(script).toContain('BASH_SUBSHELL > 0');
    }
    expect(helper).toContain('.code-release');
    expect(helper).toContain('stale system version');
  });
  it('retains source snapshots outside the public web root and verifies their hash', async () => {
    const helper = await readFile('deployment/publish-release.sh', 'utf8');
    expect(helper).toContain('SNAPSHOTS_ROOT=/var/lib/aier-blog-published');
    expect(helper).toContain('admin/cli/content-hash.ts');
    expect(helper).toContain('snapshot hash mismatch');
    expect(helper).toContain('chmod 0700');
  });
  it('checks admin health before switching the public site and upgrades fixed helpers', async () => {
    const installer = await readFile('deployment/install-code.sh', 'utf8');
    expect(installer.indexOf('[[ "$ADMIN_HEALTHY" == 1 ]]')).toBeLessThan(installer.indexOf('bash deployment/publish-release.sh'));
    expect(installer).toContain('/usr/local/sbin/aier-blog-publish-release');
    expect(installer).toContain('/usr/local/sbin/aier-blog-publish-worker');
  });
});

it('uses published redirects even after validating unpublished editor content', async () => {
  const installer = await readFile('deployment/install-code.sh', 'utf8');
  const editedValidation = installer.indexOf('BLOG_CONTENT_ROOT="$CONTENT_ROOT" npm run admin:validate-content');
  expect(installer.lastIndexOf('BLOG_CONTENT_ROOT="$NEW/src/content" npm run admin:validate-content')).toBeGreaterThan(editedValidation);
});

it('drains the legacy worker before selecting content and migrates only the verified copy', async () => {
  const installer = await readFile('deployment/install-code.sh', 'utf8');
  const prepare = await readFile('admin/cli/prepare-system-content.ts', 'utf8');
  expect(installer.indexOf('systemctl stop aier-blog-publish.path')).toBeGreaterThan(-1);
  expect(installer.indexOf('systemctl show -p ActiveState')).toBeLessThan(installer.indexOf('node --import tsx admin/cli/prepare-system-content.ts'));
  expect(prepare).toContain('await applyIndependentAssetMigration(');
  expect(prepare.indexOf('await applyIndependentAssetMigration(')).toBeGreaterThan(prepare.indexOf('await prepareSystemContent('));
  expect(prepare).toContain('await hashContentTree(');
});
