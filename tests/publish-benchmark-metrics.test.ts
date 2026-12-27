import { describe, expect, it } from 'vitest';
import { sumProcessTreeRssKiB, summarizeSamples } from '../scripts/benchmark-publish-metrics';

describe('publish benchmark metrics', () => {
  it('measures simultaneous RSS for descendants without counting an unrelated process', async () => {
    const rss = new Map([[1, 200], [2, 100], [3, 300], [4, 500]]);
    const children = new Map([[1, [2]], [2, [3]], [3, [2]]]);
    expect(await sumProcessTreeRssKiB(1, async (pid) => ({
      rssKiB: rss.get(pid) ?? 0, children: children.get(pid) ?? [],
    }))).toBe(600);
  });

  it.each(['ENOENT', 'ESRCH'])('keeps sampling when a child exits during its /proc read (%s)', async (code) => {
    await expect(sumProcessTreeRssKiB(1, async (pid) => {
      if (pid === 2) throw Object.assign(new Error('child exited'), { code });
      return pid === 1 ? { rssKiB: 200, children: [2, 3] } : { rssKiB: 300, children: [] };
    })).resolves.toBe(500);
  });

  it('reports medians, nearest-rank P95 and sample maxima separately', () => {
    const samples = Array.from({ length: 20 }, (_, index) => ({
      elapsed: 20 - index, peakProcessTreeRssKiB: index * 2, workspaceAllocatedBytes: index * 100,
    }));
    expect(summarizeSamples(samples)).toEqual({
      samples: 20, medianMs: 10.5, p95Ms: 19, peakProcessTreeRssKiB: 38, peakWorkspaceAllocatedBytes: 1900,
    });
    expect(summarizeSamples([{ elapsed: 15 }])).toEqual({ samples: 1, medianMs: 15, p95Ms: 15 });
  });
});
