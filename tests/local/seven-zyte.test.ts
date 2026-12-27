import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { runCli } from '../../src/cli.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { createLocalSevenService } from '../../src/local/storeSources.js';
import { sevenZyteDirectory } from '../../src/local/sevenZyte.js';
import * as keys from '../../src/local/zyteKey.js';

const url = 'https://www.7-eleven.co.kr/util/storeLayerPop.asp';
const html =
  '<input id="storeText" value="강남"><div class="list_stroe type02"><ul>' +
  '<li><a href="javascript:markerClick(3,37.5,127)"><span>강남점</span>' +
  '<span>서울 강남구 강남대로 1</span></a></li></ul></div>';
const reply = { url, statusCode: 200, httpResponseBody: Buffer.from(html).toString('base64') };
const fetchCli = createLocalCliFetch(() => ({ DAISO_SEVEN_STORE_SOURCE: 'website' }));
const prefix = DEFAULT_BASE_URL + '/api/';
const stores = 'seveneleven/stores?source=zyte&keyword=강남';

function mock() {
  vi.spyOn(keys, 'loadZyteKey').mockReturnValue('example-key');
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json(reply));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

async function command(args: string[]) {
  const lines: string[] = [];
  const write = (s: string) => lines.push(s);
  const status = await runCli(['seveneleven-stores', ...args], {
    fetchImpl: fetchCli,
    writeOut: write,
    writeErr: write,
  });
  return { status, text: lines.join('') };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('CLI와 로컬 MCP는 명시적 요청마다 공식 점포찾기에 필요한 값만 Zyte로 한 번 전송한다', async () => {
  const fetch = mock();
  const cli = await command(['강남', '--source', 'zyte', '--limit', '1', '--json']);
  expect(cli.status).toBe(0);
  const body = JSON.parse(cli.text).data;
  expect(body).toMatchObject({
    count: 1,
    stores: [{ storeName: '강남점', storeCode: '', latitude: 37.5 }],
  });
  expect(body.storeNotice).toMatch(/Zyte.*재고용/);
  const client = new Client({ name: 'directory', version: '1' });
  const server = createLocalMcpServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(a), server.connect(b)]);
    const args = { service: 'seveneleven', source: 'zyte', keyword: '강남', limit: 1 };
    const result = await client.callTool({ name: 'find_stores', arguments: args });
    expect(result.structuredContent).toMatchObject(body);
    for (const p of [{ service: 'cu' }, { limit: 0 }, { keyword: ' ' }]) {
      const error = await client.callTool({ name: 'find_stores', arguments: { ...args, ...p } });
      expect(error.isError).toBe(true);
    }
  } finally {
    await client.close();
    await server.close();
  }
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [target, init] of fetch.mock.calls) {
    expect(target).toBe('https://api.zyte.com/v1/extract');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      redirect: 'manual',
      headers: {
        Authorization: 'Basic ' + Buffer.from('example-key:').toString('base64'),
      },
    });
    expect(JSON.parse(String(init.body))).toEqual({
      url,
      httpRequestMethod: 'POST',
      httpResponseBody: true,
      followRedirect: false,
      customHttpRequestHeaders: [
        { name: 'Content-Type', value: 'application/x-www-form-urlencoded' },
      ],
      httpRequestText: new URLSearchParams({ storeText: '강남', hiddentext: 'none' }).toString(),
    });
  }
  expect(cli.text).not.toContain('example-key');
});

it('키와 관계없이 일반 조회, 무료 웹과 재고 명령을 유료 요청으로 바꾸지 않는다', async () => {
  const fetch = mock()
    .mockResolvedValueOnce(new Response(html))
    .mockResolvedValueOnce(new Response(html));
  expect((await command(['강남', '--source', 'website'])).text).not.toContain('Zyte');
  expect((await command(['강남'])).status).toBe(0);
  expect(fetch.mock.calls.map(([u]) => u)).toEqual([url, url]);
  expect(keys.loadZyteKey).not.toHaveBeenCalled();
  for (const path of [
    'seveneleven/inventory?storeSource=zyte&storeKeyword=강남&keyword=커피',
    'cu/stores?source=zyte&keyword=강남',
    stores + '&limit=0',
    stores + '&limit=1&limit=2',
    stores + '&keyword=다른지점',
  ])
    expect((await fetchCli(prefix + path)).status).toBe(400);
  for (const argv of [
    ['강남', '--source=website', '--source', 'zyte'],
    ['강남', '--keyword', '다른지점', '--source', 'zyte'],
    ['--source', 'zyte', '--keyword'],
  ])
    expect((await command(argv)).status).toBe(1);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('비공개 정보나 지원하지 않는 인수, 키 누락 시 검색하지 않는다', async () => {
  const fetch = mock();
  const direct = vi.fn();
  for (const name of ['https://example.invalid', '강남010-1234-5678', '나'.repeat(51), '12345'])
    await expect(sevenZyteDirectory(name, 1, 3000, direct)).rejects.toThrow('개인정보');
  for (const t of [1.5, 0, 120001])
    await expect(sevenZyteDirectory('강남', 1, t, direct)).rejects.toThrow('시간');
  vi.mocked(keys.loadZyteKey).mockReturnValue(undefined);
  const noKey = await command(['강남', '--source', 'zyte']);
  expect(noKey.status).toBe(1);
  expect(noKey.text).toContain('daiso setup zyte');
  const tool = createLocalSevenService()
    .getTools()
    .find((t) => t.name === 'seveneleven_search_stores')!;
  await expect(tool.handler({ keyword: '강남', source: 'zyte' })).rejects.toThrow('키가 없습니다');
  expect(fetch).not.toHaveBeenCalled();
  expect(direct).not.toHaveBeenCalled();
});

it.each([
  [401, '인증'],
  [403, '인증'],
  [402, '한도'],
  [429, '한도'],
  [520, 'HTTP 520'],
] as const)('Zyte 자체 HTTP %i 응답의 내용을 숨기고 재요청하지 않는다', async (status, reason) => {
  const fetch = mock().mockResolvedValue(new Response('private', { status }));
  const result = await command(['강남', '--source', 'zyte']);
  expect(result.status).toBe(1);
  expect(result.text).toContain(reason);
  expect(result.text).not.toMatch(/private|example-key/);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('원본 거절, 다른 경로, 잘못된 본문, 크기 초과를 별도 요청으로 전환하지 않는다', async () => {
  const fetch = mock();
  const direct = vi.fn();
  const read = () => sevenZyteDirectory('강남', 1, 2000, direct);
  fetch.mockResolvedValueOnce(Response.json({ ...reply, statusCode: 403 }));
  await expect(read()).rejects.toThrow('공식 점포찾기가 HTTP 403');
  const invalid = [
    { url: url + '?mismatch' },
    { statusCode: '200' },
    { statusCode: 99 },
    { statusCode: 600 },
    { httpResponseBody: null },
    { httpResponseBody: 'not valid!' },
    { httpResponseBody: '//8=' },
    { httpResponseBody: Buffer.from('private').toString('base64') },
    { httpResponseBody: Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64') },
  ];
  for (const row of invalid) {
    fetch.mockResolvedValueOnce(Response.json({ ...reply, ...row }));
    await expect(read()).rejects.toThrow('결과를 확인하지 못했습니다');
  }
  fetch.mockRejectedValueOnce(new Error('private'));
  await expect(read()).rejects.toThrow('결과를 확인하지 못했습니다');
  const timeout = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
  fetch.mockImplementationOnce(async () => {
    timeout.abort();
    throw new Error('private');
  });
  await expect(read()).rejects.toThrow('시간이 초과');
  expect(fetch).toHaveBeenCalledTimes(invalid.length + 3);
  expect(direct).not.toHaveBeenCalled();
});

it('키워드 후보를 좌표 3km 이내로 대조한 뒤에만 limit을 적용하고 좌표를 전송하지 않는다', async () => {
  const fetch = mock();
  const candidates = html.replace(
    '</ul>',
    [
      '<li><a href="javascript:markerClick(4,37.47,127.0276)"><span>강남외곽점</span><span>서울 강남대로 2</span></a></li>',
      '<li><a href="javascript:markerClick(5,37.5012,127.03)"><span>강남대로점</span><span>서울 강남대로 3</span></a></li>',
      '<li><a href="javascript:markerClick(6,37.4979,127.0276)"><span>강남역점</span><span>서울 강남대로 4</span></a></li></ul>',
    ].join(''),
  );
  const paid = () =>
    Response.json({ ...reply, httpResponseBody: Buffer.from(candidates).toString('base64') });
  fetch
    .mockResolvedValueOnce(new Response(candidates))
    .mockResolvedValueOnce(paid())
    .mockResolvedValueOnce(paid());
  const expected = { totalCount: 3, stores: [{ storeName: '강남역점', distanceM: 0 }] };
  for (const source of ['website', 'zyte']) {
    const output = await command([
      '강남',
      '--lat',
      '37.4979',
      '--lng',
      '127.0276',
      '--source',
      source,
      '--limit',
      '1',
      '--json',
    ]);
    expect(JSON.parse(output.text).data).toMatchObject(expected);
  }
  const tool = createLocalSevenService()
    .getTools()
    .find((x) => x.name === 'seveneleven_search_stores')!;
  const mcp = await tool.handler({
    keyword: '강남',
    source: 'zyte',
    latitude: 37.4979,
    longitude: 127.0276,
    limit: 1,
  });
  expect(JSON.parse(mcp.content[0].text)).toMatchObject(expected);
  for (const [url, init] of fetch.mock.calls)
    expect(String(url) + String(init.body)).not.toMatch(/37\.4979|127\.0276/);
  for (const suffix of [
    '&lat=37.5',
    '&lng=126',
    '&lat=33&lng=1',
    '&lat=oops&lng=127',
    '&lat=37.5&latitude=37.5&lng=127',
  ])
    expect((await fetchCli(prefix + stores + suffix)).status).toBe(400);
  expect((await command(['강남', '--lat', '37.5', '--lng', '127'])).status).toBe(1);
  expect(fetch).toHaveBeenCalledTimes(3);
});
