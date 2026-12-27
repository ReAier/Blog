import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface UpgradeOptions {
  dryRun: boolean;
  sshHost: string;
  init?: boolean;
  checkServer?: boolean;
  site?: string;
  admin?: string;
  certName?: string;
}

type Target = Partial<Pick<UpgradeOptions, 'sshHost' | 'site' | 'admin' | 'certName'>>;
type Context = { root?: string; env?: NodeJS.ProcessEnv };
const fields: Record<string, keyof Target> = {
  '--ssh-host': 'sshHost', '-SshHost': 'sshHost', '--site': 'site', '--admin': 'admin', '--cert-name': 'certName',
};

function readTarget(root: string, name: string, optional: boolean): Target {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(name)) throw new Error('Invalid --target profile name.');
  const file = join(root, '.deploy-targets', name + '.json');
  if (optional && !existsSync(file)) return {};
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Cannot read .deploy-targets/' + name + '.json. Check the file and its JSON syntax.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.entries(value).some(([key, field]) => !Object.values(fields).includes(key as keyof Target)
      || typeof field !== 'string' || !field.trim())) {
    throw new Error('A target accepts only sshHost, site, admin and certName as non-empty strings.');
  }
  return value;
}

function domain(input: string, option: string) {
  const host = input.toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '');
  const labels = host.split('.');
  if (host.length > 253 || labels.length < 2 || !/^[a-z][a-z0-9-]+$/.test(labels.at(-1)!)
    || labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new Error(option + ' must be a DNS name or HTTPS origin without a port or path.');
  }
  return host;
}

export function parseUpgradeArgs(args: readonly string[], context: Context = {}): UpgradeOptions {
  const input: Target = {};
  let profile: string | undefined;
  let dryRun = false;
  let init = false;
  let checkServer = false;
  for (let index = 0; index < args.length; index++) {
    const flag = args[index]!;
    if (flag === '--dry-run' || flag === '-DryRun') { dryRun = true; continue; }
    if (flag === '--init') { init = true; continue; }
    if (flag === '--check-server') { checkServer = true; continue; }
    if (flag !== '--target' && !Object.hasOwn(fields, flag)) throw new Error('Unknown option: ' + flag);
    const value = args[++index];
    if (!value || value.startsWith('-')) throw new Error('Missing value for ' + flag);
    if (flag === '--target') {
      if (profile) throw new Error('Duplicate --target.');
      profile = value;
    } else {
      const field = fields[flag]!;
      if (input[field]) throw new Error('Duplicate option: ' + flag);
      input[field] = value;
    }
  }

  if (checkServer && (!init || dryRun)) throw new Error('--check-server requires deploy:init and cannot be combined with --dry-run.');
  if (profile && Object.keys(input).length) throw new Error('Choose either --target or explicit host options.');
  // An explicit destination must never pick up domains from another profile.
  const target = profile ? readTarget(context.root ?? process.cwd(), profile, false)
    : Object.keys(input).length || context.env?.BLOG_SSH_HOST || init || !context.root
      ? { ...input, sshHost: input.sshHost ?? context.env?.BLOG_SSH_HOST }
      : readTarget(context.root, 'default', true);
  const sshHost = target.sshHost ?? '';
  if (!sshHost && (init || !dryRun || profile)) {
    throw new Error('Select --ssh-host <alias> or --target <name>. See docs/deployment.md.');
  }
  if (sshHost && (sshHost.length > 255 || !/^(?:[A-Za-z0-9_][\w.-]*@)?[A-Za-z0-9_][\w.-]*$/.test(sshHost))) {
    throw new Error('Invalid --ssh-host. Use an SSH alias or user@host. Configure ports in your SSH config.');
  }
  const options: UpgradeOptions = { dryRun, sshHost };
  if (init) options.init = true;
  if (checkServer) options.checkServer = true;
  if (init || target.site || target.admin || target.certName) {
    if (!target.site || !target.admin) throw new Error('Provide both --site and --admin for the destination.');
    options.site = domain(target.site, '--site');
    options.admin = domain(target.admin, '--admin');
    if (options.site === options.admin) throw new Error('Public and admin domains must differ.');
    if (target.certName) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,252}$/.test(target.certName)) throw new Error('Invalid --cert-name.');
      options.certName = target.certName;
    }
  }
  return options;
}
