import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import {
  localSevenDirectory,
  parseSevenStoreDirectory,
} from '../../src/local/sevenStoreDirectory.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { runCli } from '../../src/cli.js';
import { HttpError } from '../../src/utils/http.js';
import { clearSevenElevenReadCache } from '../../src/services/seveneleven/readCache.js';

const page = (list: string) => `<input id="storeText" value="강남">
  <div class="list_stroe type02"><ul>${list}</ul></div>`;
const card = (
  name: string,
) => `<li><a href="javascript: document.mapifrmAction.markerClick(7,37.51,127.03);">
  <span>${name} <img src="ico_basket.png"></span><span>서울&nbsp;도로 1</span><span></span></a></li>`;
const html = page(card('강남 가점') + card('강남 가점') + card('강남 나점') + card('다른 지점'));
const website = 'https://www.7-eleven.co.kr/util/storeLayerPop.asp';
const forbidden = () => new HttpError(403, 'Forbidden', '');

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  clearSevenElevenReadCache();
});

it('공식 점포찾기 카드에서만 검증한 정보를 읽고 지도 순번과 중복 매장을 제외한다', () => {
  const result = parseSevenStoreDirectory(html, '강남', 1);
  expect(result).toMatchObject({
    totalCount: 2,
    storeSource: 'official_website',
    stores: [
      {
        storeCode: '',
        storeName: '강남 가점',
        address: '서울 도로 1',
        latitude: 37.51,
        longitude: 127.03,
        pickupEnabled: true,
        deliveryEnabled: null,
      },
    ],
  });
  expect(
    parseSevenStoreDirectory(
      page('<li class="no_data"><span>검색 결과가 없습니다.</span></li>'),
      '강남',
      10,
    ).stores,
  ).toEqual([]);
});

it.each([
  '<html>blocked</html>',
  html.replace('value="강남"', 'value="기본"'),
  html.replace('<ul>', ''),
  page('페이지 변경'),
  page(card('다른 지점')),
  page('<li>누락</li>'),
  html.replace('37.51', '0'),
  html.replace('</li>', ''),
  html.replace('강남 가점', ''),
  html.replace('서울&nbsp;도로 1', ''),
  page('<li>markerClick(1,37,127)<span>강남</span></li>'),
])('검색어나 원본 구조를 확인할 수 없을 때 정상 빈 결과를 만들지 않는다 %#', (body) => {
  expect(() => parseSevenStoreDirectory(body, '강남', 2)).toThrow('점포찾기');
});

it('앱 검색이 거부되면 매장명만 전송하고 같은 프로세스에서 5분간 앱 재호출을 막는다', async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(html));
  vi.stubGlobal('fetch', fetch);
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
  const direct = vi.fn().mockRejectedValueOnce(forbidden()).mockResolvedValue({ query: '앱' });
  const lookup = localSevenDirectory(false);
  expect((await lookup('강남', 2, 1000, direct)).stores.length).toBe(2);
  expect((await lookup('강남', 1, 1000, direct)).stores.length).toBe(1);
  expect(direct).toHaveBeenCalledOnce();
  const [url, request] = fetch.mock.calls[0];
  expect(url).toBe(website);
  expect(request).toMatchObject({ method: 'POST', redirect: 'manual' });
  expect(String(request.body)).toBe('storeText=%EA%B0%95%EB%82%A8&hiddentext=none');
  now.mockReturnValue(301001);
  expect((await lookup('강남', 1, 1000, direct)).query).toBe('앱');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('한도, 인증, 일반 오류를 다른 요청으로 우회하지 않는다', async () => {
  const lookup = localSevenDirectory(false);
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  for (const err of [new HttpError(429, '', ''), new HttpError(401, '', ''), new Error('오류')]) {
    await expect(lookup('강남', 1, 5000, vi.fn().mockRejectedValue(err))).rejects.toBe(err);
  }
  const unfiltered = vi.fn().mockResolvedValue({ query: '' });
  await lookup('', 1, 5000, unfiltered);
  await lookup('a'.repeat(101), 1, 5000, unfiltered);
  expect(unfiltered).toHaveBeenCalledTimes(2);
  expect(fetch).not.toHaveBeenCalled();
});

it('제한 시간, HTTP 오류, 비어 있거나 너무 큰 본문을 거절한다', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('private', { status: 302 }))
    .mockResolvedValueOnce(new Response(null))
    .mockResolvedValueOnce(new Response('x'.repeat(4 * 1024 * 1024 + 1)));
  vi.stubGlobal('fetch', fetch);
  const lookup = localSevenDirectory(true);
  await expect(lookup('강남', 1, 0, vi.fn())).rejects.toThrow('초과');
  await expect(lookup('강남', 1, 5000, vi.fn())).rejects.toThrow('302');
  await expect(lookup('강남', 1, 5000, vi.fn())).rejects.toThrow('점포찾기');
  await expect(lookup('강남', 1, 5000, vi.fn())).rejects.toThrow('점포찾기');
});

it('CLI와 MCP가 동일한 점포 정보를 제공하며 점포 코드 없이 재고를 요청하지 않는다', async () => {
  vi.stubEnv('DAISO_SEVEN_STORE_SOURCE', 'website');
  const fetch = vi.fn(async (url: string) => {
    if (url === website) return new Response(html);
    if (url.endsWith('/search/goods'))
      return Response.json({ data: { content: [{ itemCd: '123', itemOnm: '과자' }] } });
    throw new Error('예상하지 않은 원본 요청');
  });
  vi.stubGlobal('fetch', fetch);
  const cli = createLocalCliFetch();
  const lines: string[] = [];
  const deps = {
    fetchImpl: cli,
    writeOut: (v: string) => lines.push(v),
    writeErr: (v: string) => lines.push(v),
  };
  expect(await runCli(['seveneleven-stores', '강남'], deps)).toBe(0);
  expect(lines.join('')).toContain('공식 점포찾기');
  const client = new Client({ name: 'directory', version: '1' });
  const server = createLocalMcpServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(a), server.connect(b)]);
    for (const [name, args, command] of [
      ['find_stores', { keyword: '강남' }, ['seveneleven-stores', '강남']],
      [
        'check_inventory',
        { keyword: '과자', storeKeyword: '강남' },
        ['seveneleven-inventory', '과자', '--storeKeyword', '강남'],
      ],
    ] as const) {
      lines.length = 0;
      expect(await runCli([...command, '--json'], deps)).toBe(0);
      const data = JSON.parse(lines.join('')).data;
      const response = await client.callTool({
        name,
        arguments: { service: 'seveneleven', ...args },
      });
      const result = JSON.parse((response.content as { text: string }[])[0].text);
      expect(result.storeSource).toBe('official_website');
      expect(result.storeNotice).toBe(data.storeNotice);
      if (name === 'find_stores') expect(result.stores).toEqual(data.stores);
      else {
        expect(result.stockAvailable).toBe(false);
        expect(data.stockAvailable).toBe(false);
        expect(result.inventory.stores[0].stockQuantity).toBe(-1);
      }
    }
    expect(
      fetch.mock.calls.every(([url]) => url === website || url.endsWith('/search/goods')),
    ).toBe(true);
  } finally {
    await Promise.all([server.close(), client.close()]);
  }
});
