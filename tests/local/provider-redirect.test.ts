import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { searchNaverLocalPlaces } from '../../src/services/places/client.js';
import { fetchOpinetAveragePrices } from '../../src/services/opinet/client.js';
import { fetchGs25StoreStockResponse } from '../../src/services/gs25/storeStockTransport.js';

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))));
});
async function listen(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

it.each(['naver', 'opinet', 'gs25'] as const)('does not follow %s provider redirects with credentials', async (provider) => {
  let destinationCalls = 0;
  let sourceCalls = 0;
  const destination = await listen(createServer((_request, response) => { destinationCalls++; response.end('{}'); }));
  const source = await listen(createServer((_request, response) => { sourceCalls++; response.writeHead(302, { Location: `${destination}/other` }); response.end('redirect'); }));
  const fetchImpl: typeof fetch = (input, init) => {
    const original = new URL(input instanceof Request ? input.url : String(input));
    const local = new URL(source);
    local.pathname = original.pathname;
    local.search = original.search;
    return fetch(local, init);
  };
  if (provider === 'naver') {
    await expect(searchNaverLocalPlaces({ keyword: 'test', naverClientId: 'dummy-id', naverClientSecret: 'dummy-secret', fetchImpl })).rejects.toThrow('302');
  } else if (provider === 'opinet') {
    await expect(fetchOpinetAveragePrices({ apiKey: 'dummy-key', fetchImpl })).rejects.toThrow('302');
  } else {
    await expect(fetchGs25StoreStockResponse('https://b2c-bff.woodongs.com/test', { apiKey: 'dummy-key', gs25StockFetch: fetchImpl }, {})).rejects.toThrow('302');
  }
  expect(sourceCalls).toBe(1);
  expect(destinationCalls).toBe(0);
});
