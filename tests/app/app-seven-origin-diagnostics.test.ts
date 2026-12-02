import { afterEach, expect, it, vi } from 'vitest';
import app from '../../src/index.js';

afterEach(() => vi.unstubAllGlobals());

it.each([
  [undefined, undefined],
  ['403', 403],
  ['502', 502],
] as const)('세븐 매장 릴레이의 원본 상태 %s를 정확히 표시한다', async (header, expected) => {
  vi.stubGlobal('fetch', async () => new Response('private upstream body', {
    status: 502,
    headers: header === undefined ? {} : { 'x-relay-upstream-status': header },
  }));
  const response = await app.request('/api/seveneleven/stores?keyword=synthetic&limit=1', undefined, {
    CONVENIENCE_RELAY_URL: 'https://relay.example',
    CONVENIENCE_RELAY_TOKEN: 'test-token',
  });
  expect(response.status).toBe(502);
  const text = await response.text();
  const body = JSON.parse(text);
  expect(body).toMatchObject({ success: false, diagnostics: { status: 502, retryable: true } });
  expect(body.diagnostics.upstreamStatus).toBe(expected);
  expect(text).not.toContain('private upstream body');
});
