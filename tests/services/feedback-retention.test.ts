import { afterEach, describe, expect, it, vi } from 'vitest';
import { purgeExpiredFeedback } from '../../src/services/feedback/retention.js';

afterEach(() => vi.unstubAllGlobals());

describe('feedback retention', () => {
  it('deletes only records older than 90 days using an authenticated filtered request', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetcher);
    await purgeExpiredFeedback({
      FEEDBACK_RETENTION_ENABLED: 'true',
      SUPABASE_URL: 'https://example.test',
      SUPABASE_SERVICE_ROLE_KEY: 'test-key',
    }, new Date('2026-12-03T04:00:00.000Z'));
    const [address, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const url = new URL(address);
    expect(url.pathname).toBe('/rest/v1/agent_requests');
    expect(url.searchParams.get('created_at')).toBe('lt.2026-09-04T04:00:00.000Z');
    expect(init).toMatchObject({ method: 'DELETE', redirect: 'error' });
    expect(new Headers(init.headers).get('prefer')).toBe('return=minimal');
    expect(new Headers(init.headers).get('content-profile')).toBe('public');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer test-key');
    expect(new Headers(init.headers).get('apikey')).toBe('test-key');
  });
  it('does not delete while disabled', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await purgeExpiredFeedback({}, new Date('2026-12-03T04:00:00.000Z'));
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('fails without a valid destination or key and does not disclose a response body', async () => {
    await expect(purgeExpiredFeedback({ FEEDBACK_RETENTION_ENABLED: 'true' }, new Date())).rejects.toThrow();
    const fetcher = vi.fn(async () => new Response('private data', { status: 500 }));
    vi.stubGlobal('fetch', fetcher);
    await expect(purgeExpiredFeedback({
      FEEDBACK_RETENTION_ENABLED: 'true', SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'test-key',
    }, new Date())).rejects.toThrow('Feedback retention failed');
  });
  it.each(['not a url', 'http://example.test', 'https://user:secret@example.test',
    'https://example.test/?secret=value', 'https://example.test/#secret'])(
    'rejects unsafe destinations without making a request', async (destination) => {
      const fetcher = vi.fn();
      vi.stubGlobal('fetch', fetcher);
      await expect(purgeExpiredFeedback({
        FEEDBACK_RETENTION_ENABLED: 'true', SUPABASE_URL: destination, SUPABASE_SERVICE_ROLE_KEY: 'key',
      }, new Date())).rejects.toThrow('Feedback retention configuration invalid');
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it('sanitizes connection failures and rejects invalid time', async () => {
    const env = { FEEDBACK_RETENTION_ENABLED: 'true', SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'key' };
    await expect(purgeExpiredFeedback(env, new Date(NaN))).rejects.toThrow('Feedback retention configuration invalid');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('secret body')));
    await expect(purgeExpiredFeedback(env, new Date())).rejects.toThrow('Feedback retention failed');
  });
  it.each([200, 202])('does not treat unexpected status %s as confirmed deletion', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })));
    await expect(purgeExpiredFeedback({
      FEEDBACK_RETENTION_ENABLED: 'true', SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'key',
    }, new Date())).rejects.toThrow('Feedback retention failed');
  });
});
