import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { CommandFailure } from '../scripts/upgrade-runner';
import {
  createUpgradePlan,
  parseUpgradeArgs,
  runUpgrade,
} from '../scripts/upgrade';

class MemoryOutput extends Writable {
  value = '';
  isTTY = false;

  override _write(
    chunk: Buffer | string,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    this.value += chunk.toString();
    callback();
  }
}

describe('upgrade CLI arguments', () => {
  it('does not ship a production SSH destination and rejects a live run without one', () => {
    expect(() => parseUpgradeArgs([])).toThrow('--ssh-host');
    expect(parseUpgradeArgs([], { env: { BLOG_SSH_HOST: 'my-box' } }).sshHost).toBe('my-box');
  });

  it.each([
    [['--dry-run'], { dryRun: true, sshHost: '' }],
    [['-DryRun'], { dryRun: true, sshHost: '' }],
    [['--ssh-host', 'example'], { dryRun: false, sshHost: 'example' }],
    [['-SshHost', 'example'], { dryRun: false, sshHost: 'example' }],
  ])('parses %j', (args, expected) => {
    expect(parseUpgradeArgs(args)).toEqual(expected);
  });

  it('selects a private target, keeps an explicit host independent and sends both steps there', async () => {
    const root = await mkdtemp(join(tmpdir(), 'deploy-profile-'));
    try {
      const directory = join(root, '.deploy-targets');
      await mkdir(directory);
      const settings = { sshHost: 'deploy@other-box', site: 'https://Blog.Example.org/', admin: 'desk.example.org' };
      await writeFile(join(directory, 'garden.json'), JSON.stringify(settings));
      await writeFile(join(directory, 'default.json'), '{"sshHost":"default-box"}');
      expect(parseUpgradeArgs([], { root }).sshHost).toBe('default-box');
      expect(parseUpgradeArgs(['--ssh-host', 'box'], { root }).sshHost).toBe('box');
      const args = parseUpgradeArgs(['--init', '--target', 'garden'], { root });
      expect(args).toMatchObject({ init: true, sshHost: settings.sshHost, site: 'blog.example.org', admin: settings.admin });
      const plan = createUpgradePlan(args, { root, release: 'test-release', platform: 'linux' });
      expect(plan.steps.at(-2)?.args).toEqual([plan.archivePath, `${settings.sshHost}:${plan.remoteArchive}`]);
      const activation = plan.steps.at(-1)!;
      expect(activation.args[0]).toBe(settings.sshHost);
      const script = Buffer.from(activation.args[1]!.split(' ')[1]!, 'base64').toString();
      expect(script).toContain('deployment/bootstrap.sh');
      expect(script).toContain('blog.example.org');
      expect(script).toContain('desk.example.org');
      expect(script).not.toContain('admin:key');
      expect(plan.steps.find(({ file }) => file === 'tar')?.args).toContain('--exclude=.deploy-targets');
      expect(() => parseUpgradeArgs(['--init'], { root })).toThrow();
      expect(() => parseUpgradeArgs(['--target', '../garden'], { root })).toThrow();
      expect(() => parseUpgradeArgs(['--target', 'garden', '--ssh-host', 'other'], { root })).toThrow();
      expect(() => parseUpgradeArgs(['--target', 'missing'], { root })).toThrow('missing');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps init dry runs offline and supports a separate read-only host check', () => {
    const args = ['--init', '--ssh-host', 'box', '--site', 'example.org', '--admin', 'write.example.org', '--cert-name', 'example.org-0001'];
    const context = { root: '/repo', release: 'demo', platform: 'linux' as const };
    const dry = createUpgradePlan(parseUpgradeArgs([...args, '--dry-run']), context);
    expect(dry.steps.some(({ file }) => file === 'ssh' || file === 'scp')).toBe(false);
    const check = createUpgradePlan(parseUpgradeArgs([...args, '--check-server']), context);
    expect(check.steps.map(({ file }) => file)).toEqual(['ssh']);
    const script = Buffer.from(check.steps[0]!.args[1]!.split(' ')[1]!, 'base64').toString();
    expect(script).toContain('example.org-0001');
    expect(script).not.toMatch(/^\s*(?:mkdir |useradd |.*install-code\.sh|systemctl (enable|stop|start|restart))/m);
    expect(() => parseUpgradeArgs([...args, '--dry-run', '--check-server'])).toThrow();
  });

  it.each(['../server', 'a b', 'host:22', 'host|echo', 'box\\path', 'host;', 'root@-bad'])(
    'rejects invalid SSH destination %s', (host) => {
      expect(() => parseUpgradeArgs(['--ssh-host', host])).toThrow();
    },
  );

  it.each(['https://blog.test:123', 'bad.test/path', '', 'http://unsafe.org', 'admin.test', '*.test', 'a..test', 'x.test;echo'])(
    'rejects non-HTTPS, ambiguous or identical origins for setup: %s', (site) => {
      expect(() => parseUpgradeArgs(['--init', '--ssh-host', 'box', '--site', site, '--admin', 'admin.test'])).toThrow();
    },
  );

  it('rejects unknown or missing options', () => {
    expect(() => parseUpgradeArgs(['--unknown'])).toThrow('Unknown option: --unknown');
    expect(() => parseUpgradeArgs(['--ssh-host'])).toThrow('Missing value for --ssh-host');
  });

  it('prints argument errors once at the end of the CLI run', () => {
    const result = spawnSync(
      process.execPath,
      [join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'), 'scripts/upgrade.ts', '--unknown'],
      { cwd: process.cwd(), encoding: 'utf8' },
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Upgrade failed');
    expect(result.stderr).toContain('Unknown option: --unknown');
    expect(result.stderr.match(/Upgrade failed/g)).toHaveLength(1);
  });
});

describe('upgrade deployment plan', () => {
  it('preserves the release steps, archive exclusions, and remote permissions', () => {
    const root = join(tmpdir(), 'upgrade project');
    const plan = createUpgradePlan(
      { dryRun: false, sshHost: 'server-alias' },
      { root, release: '20260815T120000Z', platform: 'linux' },
    );

    expect(plan.release).toBe('20260815T120000Z');
    expect(plan.archiveName).toBe('aier-blog-code-20260815T120000Z.tar.gz');
    // The public build already runs Astro checks. Do not repeat them for the admin or rely on a stale dist/.
    expect(plan.steps.flatMap((step) => step.args)).not.toContain('admin:check');
    expect(plan.steps.findIndex((step) => step.label === 'Build public site'))
      .toBeLessThan(plan.steps.findIndex((step) => step.label === 'Run tests'));
    expect(plan.remoteArchive).toBe('/tmp/aier-blog-code-20260815T120000Z.tar.gz');
    expect(plan.steps.map((step) => step.label)).toEqual([
      'Check admin application',
      'Build admin client',
      'Compile internal renderer',
      'Validate content',
      'Build public site',
      'Run tests',
      'Create upgrade archive',
      'Upload upgrade archive',
      'Activate remote release',
    ]);

    const archiveStep = plan.steps.find((step) => step.label === 'Create upgrade archive');
    expect(archiveStep?.file).toBe('tar');
    expect(archiveStep?.args).toEqual(expect.arrayContaining([
      '--exclude=.git',
      '--exclude=.astro',
      '--exclude=.deploy',
      '--exclude=.dev.*',
      '--exclude=.homepage.png',
      '--exclude=.pnpm-store',
      '--exclude=.admin-data',
      '--exclude=.worktrees',
      '--exclude=.superpowers',
      '--exclude=.agents',
      '--exclude=.codex',
      '--exclude=AGENTS.md',
      '--exclude=*.log',
      '--exclude=.env*',
      '--exclude=.deploy-redirects.conf',
      '--exclude=node_modules',
      '--exclude=dist',
      '--exclude=admin/client/dist',
      '--exclude=src/content/blog',
      '--exclude=src/content/clips',
      '--exclude=src/content/images',
    ]));

    const activation = plan.steps.find((step) => step.label === 'Activate remote release');
    const encodedCommand = activation?.args.at(1)?.match(/^echo (.+) \| base64 -d \| sudo bash$/)?.[1];
    expect(encodedCommand).toBeTruthy();
    const remoteScript = Buffer.from(encodedCommand ?? '', 'base64').toString('utf8');
    expect(remoteScript).toContain('find "$new" -type d -exec chmod 0755 {} +');
    expect(remoteScript).toContain('find "$new" -type f -exec chmod 0644 {} +');
    expect(remoteScript).toContain('chmod 0755 "$new"/deployment/*.sh');
    expect(remoteScript).toContain('exec 9>/run/lock/aier-blog-deployment.lock');
    expect(remoteScript.indexOf('flock -n 9')).toBeLessThan(remoteScript.indexOf('mkdir -- "$new"'));
    expect(remoteScript).not.toContain('rm -rf');
    expect(remoteScript).toContain('bash deployment/install-code.sh "$release" "$archive"');
  });

  it('uses Windows executable names and stops dry runs before network commands', () => {
    const plan = createUpgradePlan(
      { dryRun: true, sshHost: 'server-alias' },
      {
        root: 'D:\\Blog',
        release: '20260815T120000Z',
        platform: 'win32',
        nodeExecutable: 'C:\\Node\\node.exe',
        npmCli: 'C:\\Node\\node_modules\\npm\\bin\\npm-cli.js',
      },
    );

    expect(plan.steps.at(0)).toMatchObject({
      file: 'C:\\Node\\node.exe',
      args: ['C:\\Node\\node_modules\\npm\\bin\\npm-cli.js', 'run', 'admin:types'],
    });
    expect(plan.steps.at(-1)?.label).toBe('Create upgrade archive');
    expect(plan.steps.at(-1)?.file).toBe('tar.exe');
    expect(plan.steps.map((step) => step.file)).not.toContain('scp.exe');
    expect(plan.steps.map((step) => step.file)).not.toContain('ssh.exe');
  });
});

describe('upgrade orchestration', () => {
  it('runs every step in order and prints a concise success summary', async () => {
    const root = await mkdtemp(join(tmpdir(), 'upgrade-script-'));
    const output = new MemoryOutput();
    const calls: string[] = [];
    const runCommand = vi.fn(async (options: { step: string }) => {
      calls.push(options.step);
    });

    const result = await runUpgrade(
      { dryRun: false, sshHost: 'server-alias' },
      {
        root,
        release: '20260815T120000Z',
        platform: 'linux',
        output,
        errorOutput: output,
        runCommand,
      },
    );

    expect(calls).toEqual([
      'Check admin application',
      'Build admin client',
      'Compile internal renderer',
      'Validate content',
      'Build public site',
      'Run tests',
      'Create upgrade archive',
      'Upload upgrade archive',
      'Activate remote release',
    ]);
    expect(result.release).toBe('20260815T120000Z');
    expect(output.value).toContain('System upgrade complete: 20260815T120000Z');
    expect(output.value).not.toContain('npm run check');
  });

  it('runs a dry upgrade without upload or activation', async () => {
    const root = await mkdtemp(join(tmpdir(), 'upgrade-script-'));
    const output = new MemoryOutput();
    const calls: string[] = [];

    await runUpgrade(
      { dryRun: true, sshHost: 'server-alias' },
      {
        root,
        release: '20260815T120000Z',
        platform: 'linux',
        output,
        errorOutput: output,
        runCommand: async (options) => {
          calls.push(options.step);
        },
      },
    );

    expect(calls.at(-1)).toBe('Create upgrade archive');
    expect(calls).not.toContain('Upload upgrade archive');
    expect(calls).not.toContain('Activate remote release');
    expect(output.value).toContain('Dry run complete');
    expect(output.value).toContain('Archive:');
    expect(output.value).toContain('Target: server-alias:/tmp/aier-blog-code-20260815T120000Z.tar.gz');
  });

  it('clears progress before printing one final error report and stops later steps', async () => {
    const root = await mkdtemp(join(tmpdir(), 'upgrade-script-'));
    const output = new MemoryOutput();
    const events: string[] = [];
    const progress = {
      start: (_index: number, _total: number, label: string) => events.push(`progress:start:${label}`),
      succeed: (message: string) => events.push(`progress:succeed:${message}`),
      clear: () => events.push('progress:clear'),
    };
    const failure = new CommandFailure(
      'Check admin application',
      'npm',
      ['run', 'admin:types'],
      2,
      'useful diagnostic',
      join(root, 'failure.log'),
      false,
    );

    await expect(runUpgrade(
      { dryRun: false, sshHost: 'server-alias' },
      {
        root,
        release: '20260815T120000Z',
        platform: 'linux',
        output,
        errorOutput: output,
        progress,
        runCommand: async (options) => {
          events.push(`command:${options.step}`);
          throw failure;
        },
      },
    )).rejects.toBe(failure);

    events.push('error:Check admin application');
    expect(events).toEqual([
      'progress:start:Check admin application',
      'command:Check admin application',
      'progress:clear',
      'error:Check admin application',
    ]);
    expect(output.value).toContain('Upgrade failed');
    expect(output.value).toContain('Step: Check admin application');
    expect(output.value).toContain('Exit code: 2');
    expect(output.value).toContain('useful diagnostic');
    expect(output.value.match(/Upgrade failed/g)).toHaveLength(1);
  });
});
