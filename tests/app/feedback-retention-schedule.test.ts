import { beforeEach, expect, it, vi } from 'vitest';

const jobs = vi.hoisted(() => ({ retention: vi.fn(), routes: vi.fn() }));
vi.mock('../../src/services/feedback/retention.js', () => ({ purgeExpiredFeedback: jobs.retention }));
vi.mock('../../src/utils/routeProbes.js', () => ({ refreshRouteChecks: jobs.routes }));
import worker from '../../src/index.js';

beforeEach(() => {
  vi.resetAllMocks();
  jobs.retention.mockResolvedValue(undefined);
  jobs.routes.mockResolvedValue(undefined);
});

it('keeps the five-minute route check separate from hourly retention', async () => {
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) } as unknown as ExecutionContext;
  const env = { FEEDBACK_RETENTION_ENABLED: 'true' };
  worker.scheduled({ cron: '*/5 * * * *' } as ScheduledController, env, ctx);
  worker.scheduled({ cron: '17 * * * *' } as ScheduledController, env, ctx);
  await Promise.all(pending);
  expect(jobs.routes).toHaveBeenCalledTimes(1);
  expect(jobs.retention).toHaveBeenCalledTimes(1);
  expect(jobs.retention).toHaveBeenCalledWith(env);
});

it('reports a retention failure through the scheduled event', async () => {
  jobs.retention.mockRejectedValueOnce(new Error('retention failed'));
  const pending: Promise<unknown>[] = [];
  worker.scheduled({ cron: '17 * * * *' } as ScheduledController, {}, {
    waitUntil: (p: Promise<unknown>) => pending.push(p),
  } as unknown as ExecutionContext);
  await expect(pending[0]).rejects.toThrow('retention failed');
  expect(jobs.routes).not.toHaveBeenCalled();
});
