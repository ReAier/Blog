import { readFile, readdir, lstat } from 'node:fs/promises';
import { resolve } from 'node:path';

interface ProcessSnapshot { rssKiB: number; children: number[] }

export async function sumProcessTreeRssKiB(pid: number, read: (pid: number) => Promise<ProcessSnapshot>) {
  let rss = 0;
  const visited = new Set<number>();
  const pending = [pid];
  while (pending.length) {
    const next = pending.pop()!;
    if (visited.has(next)) continue;
    visited.add(next);
    try {
      const entry = await read(next);
      rss += entry.rssKiB;
      pending.push(...entry.children);
    } catch (error) {
      // Linux can remove the process after opening /proc/PID/status, in which
      // case read fails with ESRCH rather than the ENOENT from opening it late.
      const { code } = error as NodeJS.ErrnoException;
      if (code !== 'ESRCH' && code !== 'ENOENT') throw error;
    }
  }
  return rss;
}

async function readLinuxProcess(pid: number): Promise<ProcessSnapshot> {
  const prefix = `/proc/${pid}`;
  const [status, threads] = await Promise.all([readFile(`${prefix}/status`, 'utf8'), readdir(`${prefix}/task`)]);
  const childLists = await Promise.all(threads.map((tid) => readFile(`${prefix}/task/${tid}/children`, 'utf8').catch(() => '')));
  const children = childLists.join(' ').trim().split(/\s+/).filter(Boolean).map(Number);
  return { rssKiB: Number(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? 0), children };
}

export function startPeakRss() {
  if (process.platform !== 'linux') return async () => undefined;
  let peak = 0;
  let read: Promise<void> | undefined;
  let failure: { cause: unknown } | undefined;
  const sample = () => {
    if (failure) return;
    read ??= sumProcessTreeRssKiB(process.pid, readLinuxProcess)
      .then((total) => { peak = Math.max(peak, total); })
      .catch((cause: unknown) => { failure = { cause }; })
      .finally(() => { read = undefined; });
  };
  sample();
  const timer = setInterval(sample, 100).unref();
  return async () => {
    clearInterval(timer);
    await read;
    if (failure) throw new Error('Could not sample publish process RSS.', failure);
    return peak || undefined;
  };
}

export async function workspaceAllocatedBytes(path: string): Promise<number | undefined> {
  if (process.platform !== 'linux') return undefined;
  const seen = new Set<string>();
  // Count allocated blocks once for each inode, the same convention as du.
  // This measures occupied blocks associated with the workspace, not additional
  // free space consumed: legacy node_modules can share hard-linked inodes.
  const walk = async (file: string): Promise<number> => {
    const info = await lstat(file);
    const key = `${info.dev}:${info.ino}`;
    if (seen.has(key)) return 0;
    seen.add(key);
    let bytes = info.blocks * 512;
    if (info.isDirectory()) for (const name of await readdir(file)) bytes += await walk(resolve(file, name));
    return bytes;
  };
  return walk(path);
}

interface Sample { elapsed: number; peakProcessTreeRssKiB?: number; workspaceAllocatedBytes?: number }

export function summarizeSamples(values: readonly Sample[]) {
  const elapsed = values.map((sample) => sample.elapsed).sort((a, b) => a - b);
  const n = elapsed.length;
  if (!n) throw new Error('Cannot summarize zero benchmark samples.');
  const peak = (name: 'peakProcessTreeRssKiB' | 'workspaceAllocatedBytes') =>
    values.reduce((max, sample) => Math.max(max, sample[name] ?? 0), 0);
  const peakRss = peak('peakProcessTreeRssKiB');
  const peakDisk = peak('workspaceAllocatedBytes');
  return {
    samples: n,
    medianMs: (elapsed[Math.floor((n - 1) / 2)]! + elapsed[Math.ceil((n - 1) / 2)]!) / 2,
    p95Ms: elapsed[Math.ceil(n * 0.95) - 1]!,
    ...(peakRss ? { peakProcessTreeRssKiB: peakRss } : {}),
    ...(peakDisk ? { peakWorkspaceAllocatedBytes: peakDisk } : {}),
  };
}
