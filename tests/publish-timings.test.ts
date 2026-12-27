import { describe, expect, it } from 'vitest';
import { releaseStageTimings } from '../admin/server/publish/runner';
import { PublishCoordinator } from '../admin/server/publish/coordinator';

describe('publish stage timings', () => {
  it('reads named release stage durations without including paths, arbitrary labels or clock errors', () => {
    expect(releaseStageTimings('debug=private body\nrelease-copy-ms=210\nrelease-health-ms=3\n'))
      .toEqual({ 'release-copy': 210, 'release-health': 3 });
    expect(releaseStageTimings('release-copy-ms=-1\nrelease-health-ms=9999999999999999999\n')).toEqual({});
  });

  it.each([false, true])('records durations even when validation fails: %s', async (fail) => {
    const coordinator = new PublishCoordinator({
      snapshot: async (context) => context.measure('clone-dependencies', async () => ({ workspace: '', contentHash: 'hash' })),
      validate: async () => { if (fail) throw new Error('invalid'); },
      build: async () => {},
      switchRelease: async () => {},
      cleanup: async () => {},
    });
    const job = await coordinator.wait((await coordinator.publish()).id);
    expect(job?.status).toBe(fail ? 'failed' : 'succeeded');
    expect(Object.keys(job!.timings).sort()).toEqual([
      'cleanup', 'clone-dependencies', 'snapshot', 'total', 'validation',
      ...(!fail ? ['build', 'switch'] : []),
    ].sort());
    for (const duration of Object.values(job!.timings)) {
      expect(Number.isFinite(duration)).toBe(true);
      expect(duration).toBeGreaterThanOrEqual(0);
      expect(job!.timings.total).toBeGreaterThanOrEqual(duration!);
    }
  });
});
