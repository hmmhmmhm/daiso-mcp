/** 포켓CU에서 재고 요청이 거절되면 매장명이나 좌표를 다른 곳에 전송하지 않습니다. */
import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { runCli } from '../../src/cli.js';
import { lookupCuInventory } from '../../src/services/cu/inventoryLookup.js';
import { fetchCuStock } from '../../src/services/cu/client.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const inputs = {
  keyword: '확인상품',
  storeKeyword: '테스트점',
  latitude: 37.4979,
  longitude: 127.0276,
};
const display = 'https://www.pocketcu.co.kr/api/search/display/stock';
const main = 'https://www.pocketcu.co.kr/api/search/rest/stock/main';

function block(status: number, prime: boolean) {
  const fetch = vi.fn(async (url: string, _init: RequestInit) => {
    if (!prime && url === display) return Response.json({ areaList: [] });
    if (url !== display && url !== main) throw Error('unexpected request');
    return new Response('private', { status });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

async function command(json: boolean) {
  const lines: string[] = [];
  const write = (s: string) => lines.push(s);
  const status = await runCli(
    [
      'cu-inventory',
      inputs.keyword,
      '--storeKeyword',
      inputs.storeKeyword,
      '--lat',
      '37.4979',
      '--lng',
      '127.0276',
      ...(json ? ['--json'] : []),
    ],
    {
      fetchImpl: createLocalCliFetch(() => ({})),
      writeErr: write,
      writeOut: write,
    },
  );
  expect(status).toBe(0);
  return lines.join('\n');
}

it.each([401, 403, 429])('첫 요청이 %i이면 상품명과 위치를 전송하지 않는다', async (status) => {
  const fetch = block(status, true);
  const result = await lookupCuInventory(inputs, {});
  expect(result.inventory.available).toBe(false);
  expect(result.inventory.unavailableReason).toContain(String(status));
  expect(result.nearbyStores).toMatchObject({
    available: false,
    count: 0,
    stockItemCode: null,
    stores: [],
  });
  expect(result.locationSource).toBe('skipped');
  expect(JSON.stringify(result)).not.toContain('private');
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][0]).toBe(display);
  expect(fetch.mock.calls[0][1].body).toBe('{}');
});

it.each([true, false])(
  '준비 단계 거절 여부가 %s일 때 CLI와 MCP의 매장 생략과 전송 항목이 같다',
  async (prime) => {
    const fetch = block(403, prime);
    const body = JSON.parse(await command(true)).data;
    expect(body).toMatchObject({
      locationSource: 'skipped',
      inventory: { available: false, unavailableReason: expect.stringContaining('403') },
      nearbyStores: {
        available: false,
        unavailableReason: expect.stringContaining('daiso cu-stores'),
        stores: [],
      },
    });
    const text = await command(false);
    expect(text).toContain('재고 조회 불가');
    expect(text).toContain('매장 조회를 생략했습니다');
    expect(text).not.toMatch(/재고 있음 0곳|품절|private/);
    const client = new Client({ name: 'cu-stop', version: '1' });
    const server = createLocalMcpServer();
    const [a, b] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([client.connect(a), server.connect(b)]);
      const result = await client.callTool({
        name: 'check_inventory',
        arguments: { service: 'cu', ...inputs },
      });
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({
        nearbyStores: body.nearbyStores,
        inventory: body.inventory,
      });
      expect(JSON.stringify(result)).not.toContain('private');
    } finally {
      await client.close();
      await server.close();
    }
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(
      Array.from({ length: 3 }, () => (prime ? [display] : [display, main])).flat(),
    );
    for (const [url, init] of fetch.mock.calls) {
      const sent = String(init.body);
      expect(sent).not.toContain(inputs.storeKeyword);
      expect(sent).not.toMatch(/37\.4979|127\.0276/);
      expect(sent.includes(inputs.keyword)).toBe(url === main);
    }
  },
);

it('중계 설정 오류에서는 원본을 직접 호출하지 않는다', async () => {
  const fetch = block(403, true);
  await expect(
    fetchCuStock(
      { keyword: '확인상품', limit: 1, offset: 0, searchSort: 'recom' },
      { convenienceRelayToken: 'invalid' },
    ),
  ).rejects.toMatchObject({ code: 'CONVENIENCE_RELAY_CONFIG_ERROR' });
  expect(fetch).not.toHaveBeenCalled();
});
