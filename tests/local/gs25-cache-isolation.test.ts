import { afterEach, expect, it, vi } from 'vitest';
import { clearGs25StoresCache, fetchGs25Stores } from '../../src/services/gs25/client.js';
import { Gs25UpstreamUnavailableError } from '../../src/services/gs25/errors.js';

afterEach(() => { clearGs25StoresCache(); vi.unstubAllGlobals(); });

it('does not hide a different local session authentication failure behind a prior cache entry', async () => {
  clearGs25StoresCache();
  const first = vi.fn().mockImplementation(async () => Response.json({ stores: [{ storeCode: 'A', storeName: 'A' }] }));
  const second = vi.fn().mockImplementation(async () => new Response('auth failure', { status: 401 }));
  expect((await fetchGs25Stores({}, { gs25StockFetch: first })).stores[0].storeCode).toBe('A');
  await expect(fetchGs25Stores({}, { gs25StockFetch: second })).rejects.toBeInstanceOf(Gs25UpstreamUnavailableError);
  expect(second).toHaveBeenCalledOnce();
});

it('does not return a cached first page for a different page', async () => {
  clearGs25StoresCache();
  const network = vi.fn().mockImplementation(async (input: string) => {
    const page = new URL(input).searchParams.get('pageNumber');
    return Response.json({ stores: [{ storeCode: `page-${page}`, storeName: 'test' }] });
  });
  vi.stubGlobal('fetch', network);
  expect((await fetchGs25Stores({ pageNumber: 1 })).stores[0].storeCode).toBe('page-1');
  expect((await fetchGs25Stores({ pageNumber: 2 })).stores[0].storeCode).toBe('page-2');
  expect(network).toHaveBeenCalledTimes(2);
});

it('does not reuse cached results across different explicit API keys', async () => {
  clearGs25StoresCache();
  const network = vi.fn().mockImplementation(async (_url: string, init: RequestInit) =>
    new Headers(init.headers).get('Api-Key') === 'first-key'
      ? Response.json({ stores: [{ storeCode: 'A', storeName: 'A' }] })
      : new Response('auth failure', { status: 401 }));
  vi.stubGlobal('fetch', network);
  await fetchGs25Stores({}, { apiKey: 'first-key' });
  await expect(fetchGs25Stores({}, { apiKey: 'second-key' })).rejects.toBeInstanceOf(Gs25UpstreamUnavailableError);
  expect(network).toHaveBeenCalledTimes(2);
});

it('separates real-time and non-real-time search options', async () => {
  clearGs25StoresCache();
  const network = vi.fn().mockImplementation(async (input: string) => {
    const mode = new URL(input).searchParams.get('realTimeStockYn');
    return Response.json({ stores: [{ storeCode: `mode-${mode}`, storeName: 'test' }] });
  });
  vi.stubGlobal('fetch', network);
  expect((await fetchGs25Stores({ realTimeStockYn: 'Y' })).stores[0].storeCode).toBe('mode-Y');
  expect((await fetchGs25Stores({ realTimeStockYn: 'N' })).stores[0].storeCode).toBe('mode-N');
  expect(network).toHaveBeenCalledTimes(2);
});

it('rechecks a changed session even when the same local transport remains installed', async () => {
  clearGs25StoresCache();
  const transport = vi.fn()
    .mockImplementationOnce(async () => Response.json({ stores: [{ storeCode: 'A', storeName: 'A' }] }))
    .mockImplementationOnce(async () => new Response('auth failure', { status: 401 }));
  await fetchGs25Stores({}, { gs25StockFetch: transport });
  await expect(fetchGs25Stores({}, { gs25StockFetch: transport })).rejects.toBeInstanceOf(Gs25UpstreamUnavailableError);
  expect(transport).toHaveBeenCalledTimes(2);
});

it('separates item codes, keywords, and page sizes while preserving identical unauthenticated caching', async () => {
  clearGs25StoresCache();
  const network = vi.fn().mockImplementation(async (input: string) => {
    const params = new URL(input).searchParams;
    const code = `${params.has('itemCode') ? 'item' : 'keyword'}-${params.get('pageCount')}`;
    return Response.json({ stores: [{ storeCode: code, storeName: 'test' }] });
  });
  vi.stubGlobal('fetch', network);
  expect((await fetchGs25Stores({ keyword: '123', pageCount: 10 })).stores[0].storeCode).toBe('keyword-10');
  expect((await fetchGs25Stores({ itemCode: '123', pageCount: 10 })).stores[0].storeCode).toBe('item-10');
  expect((await fetchGs25Stores({ itemCode: '123', pageCount: 20 })).stores[0].storeCode).toBe('item-20');
  expect((await fetchGs25Stores({ itemCode: '123', pageCount: 20 })).cacheHit).toBe(true);
  expect(network).toHaveBeenCalledTimes(3);
});
