import { randomUUID } from 'node:crypto';
import type { ContentPublishMode } from './mode';

export type PublishStatus = 'preparing' | 'queued' | 'validating' | 'building' | 'switching' | 'succeeded' | 'failed';

export interface PublishReport {
  mode: ContentPublishMode;
  rendered?: number;
  reused?: number;
  removed?: number;
  fallbackReason?: string;
}

export interface PublishJob {
  id: string;
  status: PublishStatus;
  releaseId?: string;
  contentHash: string;
  log: string;
  timings: Record<string, number>;
  report?: PublishReport;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface PublishSnapshot {
  workspace: string;
  contentHash: string;
}

export interface PublishContext {
  jobId: string;
  log(message: string): void;
  report(result: PublishReport): void;
  duration(stage: string, milliseconds: number): void;
  measure<T>(stage: string, operation: () => Promise<T>): Promise<T>;
}

interface PublishDependencies {
  snapshot(context: PublishContext): Promise<PublishSnapshot>;
  validate(snapshot: PublishSnapshot, context: PublishContext): Promise<unknown>;
  build(
    snapshot: PublishSnapshot,
    context: PublishContext,
  ): Promise<{ releaseId?: string } | void>;
  switchRelease(
    snapshot: PublishSnapshot,
    build: { releaseId?: string } | void,
    context: PublishContext,
  ): Promise<{ releaseId?: string } | void>;
  cleanup(snapshot: PublishSnapshot, context: PublishContext): Promise<unknown>;
}

type PublishListener = (job: PublishJob) => void;

export class PublishCoordinator {
  private readonly jobs = new Map<string, PublishJob>();
  private readonly running = new Map<string, Promise<void>>();
  private readonly listeners = new Map<string, Set<PublishListener>>();
  private queue = Promise.resolve();

  constructor(private readonly dependencies: PublishDependencies, private readonly mode?: ContentPublishMode) {}

  private emit(job: PublishJob): void {
    for (const listener of this.listeners.get(job.id) ?? []) listener({ ...job, timings: { ...job.timings } });
  }

  private setStatus(job: PublishJob, status: PublishStatus): void {
    job.status = status;
    if (status === 'validating') job.startedAt = new Date().toISOString();
    if (status === 'succeeded' || status === 'failed') job.finishedAt = new Date().toISOString();
    this.emit(job);
  }

  private append(job: PublishJob, message: string): void {
    const normalized = message.replace(/\r\n?/g, '\n').replace(/\n+$/g, '');
    if (!normalized) return;
    job.log += `${normalized}\n`;
    this.emit(job);
  }

  async publish(): Promise<PublishJob> {
    const job: PublishJob = {
      id: randomUUID(),
      status: 'preparing',
      contentHash: '',
      log: '',
      timings: {},
      report: this.mode ? { mode: this.mode } : undefined,
      createdAt: new Date().toISOString(),
    };
    this.jobs.set(job.id, job);
    const started = performance.now();
    const context: PublishContext = {
      jobId: job.id,
      log: (message) => this.append(job, message),
      report: (result) => { job.report = result; this.emit(job); },
      duration: (stage, milliseconds) => { job.timings[stage] = milliseconds; },
      measure: async (stage, operation) => {
        const start = performance.now();
        try {
          return await operation();
        } finally {
          job.timings[stage] = performance.now() - start;
        }
      },
    };
    this.emit(job);

    const predecessor = this.queue;
    const snapshotPromise = Promise.resolve().then(async () => {
      context.log('Preparing content snapshot.');
      return context.measure('snapshot', () => this.dependencies.snapshot(context));
    });
    const run = (async () => {
      let snapshot: PublishSnapshot | undefined;
      let succeeded = false;
      try {
        snapshot = await snapshotPromise;
        job.contentHash = snapshot.contentHash;
        this.setStatus(job, 'queued');
        await predecessor;
        this.setStatus(job, 'validating');
        context.log('Validating content snapshot.');
        await context.measure('validation', () => this.dependencies.validate(snapshot!, context));
        this.setStatus(job, 'building');
        context.log(`Generating the static candidate (${this.mode ?? 'default'}).`);
        const build = await context.measure('build', () => this.dependencies.build(snapshot!, context));
        this.setStatus(job, 'switching');
        context.log('Switching the public release.');
        const switched = await context.measure('switch', () => this.dependencies.switchRelease(snapshot!, build, context));
        job.releaseId = switched?.releaseId ?? build?.releaseId;
        context.log(`Published ${job.releaseId ?? job.contentHash.slice(0, 12)}.`);
        succeeded = true;
      } catch (error) {
        this.append(job, error instanceof Error ? error.stack ?? error.message : String(error));
      } finally {
        if (snapshot) {
          try {
            await context.measure('cleanup', () => this.dependencies.cleanup(snapshot!, context));
          } catch (error) {
            this.append(job, `Cleanup failed: ${String(error)}`);
          }
        }
        job.timings.total = performance.now() - started;
        this.append(job, `Stage timings (ms): ${JSON.stringify(Object.fromEntries(
          Object.entries(job.timings).map(([stage, value]) => [stage, Math.round(value)]),
        ))}`);
        this.setStatus(job, succeeded ? 'succeeded' : 'failed');
      }
    })();

    this.running.set(job.id, run);
    this.queue = run.catch(() => undefined);
    void run.finally(() => this.running.delete(job.id));
    return { ...job, timings: { ...job.timings } };
  }
  get(id: string): PublishJob | undefined {
    const job = this.jobs.get(id);
    return job ? { ...job, timings: { ...job.timings } } : undefined;
  }

  list(): PublishJob[] {
    return [...this.jobs.values()]
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .map((job) => ({ ...job, timings: { ...job.timings } }));
  }

  subscribe(id: string, listener: PublishListener): () => void {
    const listeners = this.listeners.get(id) ?? new Set<PublishListener>();
    listeners.add(listener);
    this.listeners.set(id, listeners);
    const current = this.jobs.get(id);
    if (current) listener({ ...current, timings: { ...current.timings } });
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.listeners.delete(id);
    };
  }

  async wait(id: string): Promise<PublishJob | undefined> {
    await this.running.get(id);
    return this.get(id);
  }
}
