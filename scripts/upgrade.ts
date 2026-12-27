import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CommandFailure,
  ProgressReporter,
  formatCommand,
  resolveExecutable,
  runCommand as runCapturedCommand,
  type RunCommandOptions,
} from './upgrade-runner';

import { parseUpgradeArgs, type UpgradeOptions } from './deployment-target';

export { parseUpgradeArgs, type UpgradeOptions };

export interface UpgradeContext {
  root: string;
  release: string;
  platform: NodeJS.Platform;
  nodeExecutable?: string;
  npmCli?: string;
}

export interface UpgradeStep {
  label: string;
  file: string;
  args: readonly string[];
  env?: NodeJS.ProcessEnv;
}

export interface UpgradePlan {
  release: string;
  archiveName: string;
  archivePath: string;
  remoteArchive: string;
  steps: readonly UpgradeStep[];
}

type OutputStream = NodeJS.WritableStream & { isTTY?: boolean };
type CommandRunner = (options: RunCommandOptions) => Promise<void>;
type Progress = Pick<ProgressReporter, 'start' | 'succeed' | 'clear'>;

export interface UpgradeDependencies {
  root?: string;
  release?: string;
  platform?: NodeJS.Platform;
  output?: OutputStream;
  errorOutput?: OutputStream;
  progress?: Progress;
  runCommand?: CommandRunner;
}

export interface UpgradeResult {
  release: string;
  archivePath: string;
  remoteArchive: string;
  dryRun: boolean;
}

export const archiveExclusions = [
  '--exclude=.git',
  '--exclude=.astro',
  '--exclude=.deploy',
  '--exclude=.deploy-targets',
  '--exclude=.site-origin',
  '--exclude=.admin-origin',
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
  '--exclude=src/content',
  '--exclude=src/content/blog',
  '--exclude=src/content/clips',
  '--exclude=src/content/images',
] as const;

function hostArgs(options: UpgradeOptions): string {
  const fields = options.init ? [options.site, options.admin, options.certName] : [options.site, options.admin];
  return fields.map((value) => {
    if (value && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) throw new Error('Invalid target value.');
    return `'${value ?? ''}'`;
  }).join(' ');
}

function createRemoteScript(release: string, remoteArchive: string, options: UpgradeOptions): string {
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(release)) throw new Error('Invalid release id.');
  return [
    'set -Eeuo pipefail',
    `release='${release}'`,
    `archive='${remoteArchive}'`,
    'new=/opt/aier-blog/releases/$release',
    'exec 9>/run/lock/aier-blog-deployment.lock',
    'flock -n 9 || { echo "Another deployment is in progress." >&2; exit 75; }',
    options.init
      ? '[[ ! -e /opt/aier-blog/current && ! -L /opt/aier-blog/current ]] || { echo "Already installed. Use npm run upgrade." >&2; exit 65; }'
      : '[[ -d /opt/aier-blog/current ]] || { echo "No installation. Use npm run deploy:init." >&2; exit 65; }',
    'mkdir -p /opt/aier-blog/releases',
    'mkdir -- "$new"',
    'tar -xzf "$archive" -C "$new"',
    'find "$new" -type d -exec chmod 0755 {} +',
    'find "$new" -type f -exec chmod 0644 {} +',
    'chmod 0755 "$new"/deployment/*.sh',
    'cd "$new"',
    options.init
      ? `bash deployment/bootstrap.sh "$release" "$archive" ${hostArgs(options)}`
      : `bash deployment/install-code.sh "$release" "$archive"${options.site ? ' ' + hostArgs(options) : ''}`,
  ].join('; ');
}

export function createUpgradePlan(
  options: UpgradeOptions,
  context: UpgradeContext,
): UpgradePlan {
  const archiveName = `aier-blog-code-${context.release}.tar.gz`;
  const archivePath = join(context.root, '.deploy', archiveName);
  const remoteArchive = `/tmp/${archiveName}`;
  const npmFile = context.platform === 'win32'
    ? context.nodeExecutable ?? process.execPath
    : resolveExecutable('npm', context.platform);
  const npmArgs = context.platform === 'win32'
    ? [context.npmCli ?? process.env.npm_execpath].filter((value): value is string => Boolean(value))
    : [];
  if (context.platform === 'win32' && npmArgs.length === 0) {
    throw new Error('Unable to locate npm-cli.js; run this command through npm run upgrade.');
  }
  const tar = resolveExecutable('tar', context.platform);
  const scp = resolveExecutable('scp', context.platform);
  const ssh = resolveExecutable('ssh', context.platform);
  const remoteScript = createRemoteScript(context.release, remoteArchive, options);
  const remote = (label: string, script: string): UpgradeStep => ({
    label, file: ssh,
    args: [options.sshHost, `echo ${Buffer.from(script, 'utf8').toString('base64')} | base64 -d | sudo bash`],
  });
  const preflight = options.init && !options.dryRun
    ? [remote('Check destination server', `set -- ${hostArgs(options)}\n`
      + readFileSync(new URL('../deployment/check-host.sh', import.meta.url), 'utf8'))]
    : [];

  const localSteps: UpgradeStep[] = [
    // npm run build runs astro check once. Build before Vitest so a clean clone also has dist/.
    { label: 'Check admin application', file: npmFile, args: [...npmArgs, 'run', 'admin:types'] },
    { label: 'Build admin client', file: npmFile, args: [...npmArgs, 'run', 'admin:build'] },
    { label: 'Compile internal renderer', file: npmFile, args: [...npmArgs, 'run', 'renderer:build'] },
    { label: 'Validate content', file: npmFile, args: [...npmArgs, 'run', 'admin:validate-content'] },
    { label: 'Build public site', file: npmFile, args: [...npmArgs, 'run', 'build'] },
    { label: 'Run tests', file: npmFile, args: [...npmArgs, 'test', '--', '--run'] },
    {
      label: 'Create upgrade archive',
      file: tar,
      args: [
        '-czf',
        archivePath,
        ...archiveExclusions,
        '-C',
        context.root,
        '.',
      ],
    },
  ];

  if (options.site && options.admin) {
    for (const step of localSteps) {
      if (step.file === npmFile) step.env = {
        BLOG_SITE_ORIGIN: `https://${options.site}`,
        ADMIN_PUBLIC_ORIGIN: `https://${options.admin}`,
      };
    }
  }

  const remoteSteps: UpgradeStep[] = [
    {
      label: 'Upload upgrade archive',
      file: scp,
      args: [archivePath, `${options.sshHost}:${remoteArchive}`],
    },
    remote(options.init ? 'Initialize new server' : 'Activate remote release', remoteScript),
  ];

  return {
    release: context.release,
    archiveName,
    archivePath,
    remoteArchive,
    steps: options.checkServer ? preflight : options.dryRun ? localSteps : [...preflight, ...localSteps, ...remoteSteps],
  };
}

function createRelease(now = new Date()): string {
  return `${now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')}-${randomUUID()}`;
}

function writeFailure(error: unknown, output: OutputStream): void {
  output.write('\nUpgrade failed\n');
  if (!(error instanceof CommandFailure)) {
    output.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return;
  }

  output.write(`Step: ${error.step}\n`);
  output.write(`Command: ${formatCommand(error.file, error.args)}\n`);
  if (error.exitCode === null) {
    const cause = error.cause instanceof Error ? error.cause.message : 'Unable to start command';
    output.write(`Spawn error: ${cause}\n`);
  } else {
    output.write(`Exit code: ${error.exitCode}\n`);
  }
  if (error.outputTail) {
    output.write('\nCommand output:\n');
    output.write(`${error.outputTail}\n`);
  }
  output.write(`Full log: ${error.logPath}\n`);
}

export async function runUpgrade(
  options: UpgradeOptions,
  dependencies: UpgradeDependencies = {},
): Promise<UpgradeResult> {
  const root = dependencies.root ?? resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const release = dependencies.release ?? createRelease();
  const platform = dependencies.platform ?? process.platform;
  const output = dependencies.output ?? process.stdout;
  const errorOutput = dependencies.errorOutput ?? process.stderr;
  const progress = dependencies.progress ?? new ProgressReporter(output);
  const commandRunner = dependencies.runCommand ?? runCapturedCommand;
  const plan = createUpgradePlan(options, { root, release, platform });
  const deployDirectory = join(root, '.deploy');
  const logDirectory = join(deployDirectory, 'logs', `upgrade-${release}`);

  await mkdir(logDirectory, { recursive: true });
  await rm(plan.archivePath, { force: true });

  try {
    if (options.sshHost) output.write(`SSH target: ${options.sshHost}${options.site ? ' (' + options.site + ', ' + options.admin + ')' : ''}\n`);
    for (const [index, step] of plan.steps.entries()) {
      progress.start(index + 1, plan.steps.length, step.label);
      await commandRunner({
        ...step,
        step: step.label,
        cwd: root,
        logDirectory,
      });
    }

    await rm(logDirectory, { recursive: true, force: true });
    if (options.checkServer) {
      progress.succeed('Server checks passed. No upload or installation performed.');
    } else if (options.dryRun) {
      progress.succeed('Dry run complete');
      output.write(`Archive: ${plan.archivePath}\n`);
      if (options.sshHost) output.write(`Target: ${options.sshHost}:${plan.remoteArchive}\n`);
    } else if (options.init) {
      progress.succeed(`Server initialized: ${release}`);
      output.write(`Public: https://${options.site}/\nAdmin: https://${options.admin}/\n`);
      output.write('Create the first Owner key in a private SSH session. See docs/deployment.md.\n');
    } else {
      progress.succeed(`System upgrade complete: ${release}`);
    }

    return {
      release,
      archivePath: plan.archivePath,
      remoteArchive: plan.remoteArchive,
      dryRun: options.dryRun,
    };
  } catch (error) {
    progress.clear();
    writeFailure(error, errorOutput);
    throw error;
  }
}

async function main(): Promise<void> {
  if (process.argv.includes('--help')) {
    console.log('npm run deploy:init -- --target <name> [--dry-run | --check-server]\n'
      + 'npm run deploy:init -- --ssh-host <alias> --site <domain> --admin <domain> [--cert-name <name>]\n'
      + 'npm run upgrade -- [--target <name> | --ssh-host <alias>] [--dry-run]\n'
      + 'Profiles: .deploy-targets/<name>.json. See docs/deployment.md.');
    return;
  }
  let options: UpgradeOptions;
  try {
    options = parseUpgradeArgs(process.argv.slice(2), { root: process.cwd(), env: process.env });
  } catch (error) {
    writeFailure(error, process.stderr);
    process.exitCode = 1;
    return;
  }

  try {
    await runUpgrade(options);
  } catch {
    process.exitCode = 1;
  }
}

const entryPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (entryPath === import.meta.url) {
  void main();
}
