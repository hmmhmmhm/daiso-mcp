import { afterEach, expect, it, vi } from 'vitest';
import app from '../../src/index.js';
import { __testOnlyClearOliveyoungCaches } from '../../src/services/oliveyoung/client.js';

afterEach(() => vi.unstubAllGlobals());

it.each([
  'products?keyword=cancel-test',
  'stores?keyword=cancel-test',
  'inventory?keyword=cancel-test',
  'today-deals',
])('cancels an in-flight %s relay request when the caller disconnects', async (route) => {
  let observedAborts = 0;
  let startedCalls = 0;
  const expectedCalls = route.startsWith('inventory') ? 2 : 1;
  let markStarted: () => void = () => {};
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const fetcher = vi.fn((_url: string, options: RequestInit) => new Promise<Response>((resolve, reject) => {
    const timer = setTimeout(() => resolve(Response.json({ status: 'SUCCESS', data: {} })), 150);
    options.signal?.addEventListener('abort', () => {
      observedAborts++;
      clearTimeout(timer);
      reject(new DOMException('cancelled', 'AbortError'));
    }, { once: true });
    if (++startedCalls === expectedCalls) markStarted();
  }));
  vi.stubGlobal('fetch', fetcher);
  const controller = new AbortController();
  const request = app.request('/api/oliveyoung/' + route, { signal: controller.signal }, {
    OY_RELAY_URL: 'https://relay.example', OY_RELAY_TOKEN: 'test-token',
  });
  await started;
  controller.abort();
  await request;
  expect(observedAborts).toBe(expectedCalls);
});

it.each([
  ['products', { serachList: [{ goodsNumber: 'A1' }] }],
  ['stores', { storeList: [{ storeCode: 'S1' }] }],
])('does not return stale %s data after the caller cancels', async (route, data) => {
  __testOnlyClearOliveyoungCaches();
  let markStarted: () => void = () => {};
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ status: 'SUCCESS', data }))
    .mockImplementation((_url: string, options: RequestInit) => new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(Response.json({ status: 'SUCCESS', data: {} })), 150);
      options.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new DOMException('cancelled', 'AbortError'));
      }, { once: true });
      markStarted();
    }));
  vi.stubGlobal('fetch', fetcher);
  const bindings = { OY_RELAY_URL: 'https://relay.example', OY_RELAY_TOKEN: 'test-token' };
  const url = '/api/oliveyoung/' + route + '?keyword=cancel-stale-test';
  expect((await app.request(url, undefined, bindings)).status).toBe(200);
  const controller = new AbortController();
  const request = app.request(url, { signal: controller.signal }, bindings);
  await started;
  controller.abort();
  expect((await request).status).not.toBe(200);
});

it.each(['stock-goods-info-v3', 'stock-stores'])('does not turn cancellation during %s into unchecked stock', async (step) => {
  __testOnlyClearOliveyoungCaches();
  let observedAbort = false;
  let markStarted: () => void = () => {};
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const fetcher = vi.fn((url: string, options: RequestInit) => {
    if (url.endsWith('/' + step)) {
      return new Promise<Response>((resolve, reject) => {
        const data = step === 'stock-stores' ? { storeList: [] } : { goodsInfo: { masterGoodsNumber: 'P1' } };
        const timer = setTimeout(() => resolve(Response.json({ status: 'SUCCESS', data })), 150);
        options.signal?.addEventListener('abort', () => {
          observedAbort = true;
          clearTimeout(timer);
          reject(new DOMException('cancelled', 'AbortError'));
        }, { once: true });
        markStarted();
      });
    }
    if (url.endsWith('/find-store')) return Promise.resolve(Response.json({ status: 'SUCCESS', data: { storeList: [] } }));
    if (url.endsWith('/product-search-v3')) return Promise.resolve(Response.json({ status: 'SUCCESS', data: { serachList: [{ goodsNumber: 'A1' }] } }));
    return Promise.resolve(Response.json({ status: 'SUCCESS', data: { goodsInfo: { masterGoodsNumber: 'P1' } } }));
  });
  vi.stubGlobal('fetch', fetcher);
  const controller = new AbortController();
  const request = app.request('/api/oliveyoung/inventory?keyword=cancel-inventory-test&stockCheckLimit=1', { signal: controller.signal }, {
    OY_RELAY_URL: 'https://relay.example', OY_RELAY_TOKEN: 'test-token',
  });
  await started;
  controller.abort();
  expect((await request).status).not.toBe(200);
  expect(observedAbort).toBe(true);
});

it('propagates a health check deadline to its in-flight relay request', async () => {
  let abortReason = '';
  const fetcher = vi.fn((url: string, options: RequestInit) => new Promise<Response>((resolve, reject) => {
    if (url.endsWith('/find-store') || url.endsWith('/product-search-v3')) {
      const data = url.endsWith('/find-store') ? { storeList: [] } : { serachList: [{ goodsNumber: 'A1' }] };
      setTimeout(() => resolve(Response.json({ status: 'SUCCESS', data })), 300);
      return;
    }
    const timer = setTimeout(() => resolve(Response.json({ status: 'SUCCESS', data: {} })), 1500);
    options.signal?.addEventListener('abort', () => {
      abortReason = options.signal?.reason?.name || '';
      clearTimeout(timer);
      reject(new DOMException('cancelled', 'AbortError'));
    }, { once: true });
  }));
  vi.stubGlobal('fetch', fetcher);
  const response = await app.request(
    '/api/health/checks?mode=full&check=oliveyoung.inventory&fresh=true&timeoutMs=800',
    { headers: { Authorization: 'Bearer test-secret', 'x-health-check-force-fresh': 'true' } },
    { HEALTH_CHECK_SECRET: 'test-secret', OY_RELAY_URL: 'https://relay.example', OY_RELAY_TOKEN: 'test-token' },
  );
  const result = await response.json() as { checks: Array<{ status: string }> };
  expect(result.checks[0]?.status).toBe('fail');
  expect(abortReason).toBe('TimeoutError');
});
