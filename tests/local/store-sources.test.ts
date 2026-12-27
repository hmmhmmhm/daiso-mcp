import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { runCli } from '../../src/cli.js';
import { renderApiEnvelope } from '../../src/cliRenderer.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { parseCuWebStores } from '../../src/services/cu/website.js';
import {
  parseSevenStoreDirectory,
  localSevenDirectory,
} from '../../src/local/sevenStoreDirectory.js';
import { sevenStockSummary } from '../../src/services/seveneleven/stockSummary.js';
import type { SevenElevenStockResult } from '../../src/services/seveneleven/types.js';
import { clearSevenElevenReadCache } from '../../src/services/seveneleven/readCache.js';

const cu =
  '<tr><td><span class="name">강남푸르지오점</span><span class="tel">02-000-0000</span></td>' +
  "<td><address><a onclick=\"searchLatLng('주소', '12345')\">서울 강남구 테헤란로4길 6, 1층</a></address>" +
  '<li class="sevice01"><img src="/images/store/small_01_hour.png" alt="24시간"></li>' +
  '<li class="sevice02 on"><img src="/images/store/small_02_delivery.png" alt="24시간"></li>' +
  '<li class="sevice07 on"><img src="/images/store/small_11_battery.png" alt="24시간"></li>' +
  '<li class="sevice99 on"><img src="/images/store/small_99_new.png" alt="24시간"></li></td></tr>';
const seven =
  '<input id="storeText" value="강남"><div class="list_stroe type02"><ul>' +
  '<li><a href="javascript:markerClick(3,37.5,127)"><span>강남점 <!-- <img src="ico_basket.png"> -->' +
  '<img src="/front/img/util/new/ico_24h.png"><img src="ico_reserve.png"><img src="ico_unknown.png">' +
  '</span><span>서울 강남구 강남대로 1</span></a></li></ul></div>';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  clearSevenElevenReadCache();
});

function install() {
  vi.stubEnv('DAISO_CU_STORE_SOURCE', '');
  vi.stubEnv('DAISO_SEVEN_STORE_SOURCE', '');
  const fetch = vi.fn(async (url: string) => {
    if (url.startsWith('https://cu.bgfretail.com/store/list_Ajax.do?')) return new Response(cu);
    if (url === 'https://www.7-eleven.co.kr/util/storeLayerPop.asp') return new Response(seven);
    if (url.endsWith('/search/goods'))
      return Response.json({ data: { content: [{ itemCd: '123', itemOnm: '과자' }] } });
    throw new Error('예상하지 않은 조회');
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

async function command(args: string[]) {
  const lines: string[] = [];
  const write = (s: string) => lines.push(s);
  const status = await runCli(args, {
    fetchImpl: createLocalCliFetch(() => ({})),
    writeOut: write,
    writeErr: write,
  });
  return { status, text: lines.join('') };
}

it('CU의 택배 표시를 픽업이나 배달로 해석하지 않고, 명시적인 결과 없음만 수용한다', () => {
  expect(parseCuWebStores(cu)[0]).toMatchObject({
    services: ['택배 서비스'],
    deliveryYn: null,
    pickupYn: null,
    stock: null,
  });
  expect(parseCuWebStores('<tr><td>등록된 게시물이 없습니다.</td></tr>')).toEqual([]);
  expect(parseCuWebStores('<!-- ' + cu + ' -->' + cu)).toHaveLength(1);
  for (const invalid of [
    '',
    '<table><tbody></tbody></table>',
    '<script>' + cu + '</script>',
    cu.replace('강남푸르지오점', ' '),
    '접근 제한' + cu,
  ]) {
    expect(() => parseCuWebStores(invalid)).toThrow('CU 공식 웹');
  }
});

it('세븐일레븐에서 아이콘이 보이지 않는 서비스를 이용 불가로 단정하지 않는다', async () => {
  const result = parseSevenStoreDirectory(seven, '강남', 1);
  expect(result.stores[0]).toMatchObject({
    services: ['24시간', '사전예약'],
    pickupEnabled: null,
    deliveryEnabled: null,
  });
  const direct = vi.fn();
  await expect(localSevenDirectory(true)('', 1, 5000, direct)).rejects.toThrow('1~100');
  expect(direct).not.toHaveBeenCalled();
});

it('CLI와 MCP의 선택 옵션만으로 공식 점포찾기를 사용하고 재고 수량을 구분한다', async () => {
  const fetch = install();
  const client = new Client({ name: 'store-source', version: '1' });
  const server = createLocalMcpServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(a), server.connect(b)]);
    for (const [service, args, cmd] of [
      ['cu', { keyword: '강남 푸르지오' }, ['cu-stores', '강남', '푸르지오']],
      [
        'cu',
        { latitude: 37.4979, longitude: 127.0276, limit: 1 },
        ['cu-stores', '--lat', '37.4979', '--lng', '127.0276', '--limit', '1'],
      ],
      ['seveneleven', { keyword: '강남' }, ['seveneleven-stores', '강남']],
    ] as const) {
      const result = await command([...cmd, '--source', 'website', '--json']);
      expect(result.status).toBe(0);
      const body = JSON.parse(result.text).data;
      const mcp = await client.callTool({
        name: 'find_stores',
        arguments: { service, ...args, source: 'website' },
      });
      expect(mcp.isError).not.toBe(true);
      expect(mcp.structuredContent).toMatchObject({
        stores: body.stores,
        storeSource: 'official_website',
      });
      if (service === 'cu') {
        expect(body.coordinateSource).toBe('seoul_oa_16483');
        expect(body.stores[0]).toMatchObject({
          latitude: 37.49793,
          longitude: 127.02881,
          stock: null,
        });
      } else expect(body.stores[0].storeCode).toBe('');
    }
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get('searchWord')).toBe('강남 푸르지오');
    const args = [
      'seveneleven-inventory',
      '과자',
      '--storeKeyword',
      '강남',
      '--storeSource',
      'website',
    ];
    const response = await command([...args, '--json']);
    const mcp = await client.callTool({
      name: 'check_inventory',
      arguments: {
        service: 'seveneleven',
        keyword: '과자',
        storeKeyword: '강남',
        storeSource: 'website',
      },
    });
    expect(mcp.isError).not.toBe(true);
    for (const data of [JSON.parse(response.text).data, mcp.structuredContent]) {
      expect(data).toMatchObject({
        stockAvailable: false,
        inventory: {
          confirmedStoreCount: 0,
          unknownStoreCount: 1,
          unavailableReason: 'store_code_unavailable',
          stores: [{ stockQuantity: -1, services: ['24시간', '사전예약'] }],
        },
      });
    }
    const readable = await command(args);
    expect(readable.text).toContain('수량 확인 0곳, 미확인 1곳');
    expect(readable.text).toContain('24시간 · 사전예약');
    const cuResult = await command(['cu-stores', '강남', '--source', 'website']);
    expect(cuResult.text).toContain('전화 02-000-0000');
    expect(cuResult.text).toContain('택배 서비스');
    expect(
      fetch.mock.calls.every(([url]) => /bgfretail|storeLayerPop|search\/goods/.test(url)),
    ).toBe(true);
    const error = await client.callTool({
      name: 'check_inventory',
      arguments: { service: 'seveneleven', keyword: '과자', storeSource: 'website' },
    });
    expect(error.isError).toBe(true);
    expect(JSON.stringify(error)).toContain('1~100');
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
});

it('주소가 다르면 CU 매장명으로 좌표를 임의로 연결하지 않는다', async () => {
  install().mockResolvedValueOnce(new Response(cu.replace('4길 6,', '4길 6-1,')));
  const result = await command(['cu-stores', '강남', '--json']);
  expect(result.status).toBe(0);
  const data = JSON.parse(result.text).data;
  expect(data.coordinateSource).toBeUndefined();
  expect(data.stores[0]).toMatchObject({ latitude: null, longitude: null });
});

it('요청 출처와 지점 입력을 외부 요청 전에 검증한다', async () => {
  const fetch = install();
  for (const args of [
    ['cu-stores', '강남', '--source', 'invalid'],
    ['seveneleven-stores', '강남', '--source', 'invalid'],
    ['seveneleven-inventory', '과자', '--storeSource', 'website'],
    ['seveneleven-stores', '가'.repeat(101), '--source', 'website'],
  ])
    expect((await command(args)).status).toBe(1);
  expect(fetch).not.toHaveBeenCalled();
});

it('재고 미확인과 실제 0을 구분하고 형식이 맞지 않는 전화번호를 CLI에 표시하지 않는다', () => {
  const stores = [-1, 0, 1].map((stockQuantity) => ({ stockQuantity }));
  const summary = sevenStockSummary({ stores } as SevenElevenStockResult);
  expect(summary).toEqual({ confirmedStoreCount: 2, unknownStoreCount: 1 });
  const text = renderApiEnvelope(
    'emart24-stores',
    new URL(DEFAULT_BASE_URL + '/api/emart24/stores'),
    {
      success: true,
      data: {
        stores: [
          { storeName: '지점', phone: '02-0000-0001' },
          { storeName: '지점2', phone: '010-0000-0000', services: [] },
        ],
      },
    },
  );
  expect(text).toContain('전화 02-0000-0001');
  expect(text).not.toContain('010-');
});

it('다른 도구의 출처를 사용하면 기본 서비스에 키워드나 좌표를 전송하지 않는다', async () => {
  const fetch = install();
  const cli = createLocalCliFetch(() => ({}));
  for (const path of [
    'gs25/products?source=website&keyword=과자',
    'cu/inventory?storeSource=website&keyword=과자',
    'seveneleven/inventory?storeSource=website&storeSource=app',
    'cu/stores?source=website&source=app',
    'opinet/average?region=서울',
  ]) {
    const response = await cli(DEFAULT_BASE_URL + '/api/' + path);
    expect(response.status).toBe(400);
    expect(await response.text()).toContain('조회 출처');
  }
  const client = new Client({ name: 'selected-source', version: '1' });
  const server = createLocalMcpServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(a), server.connect(b)]);
    for (const [name, args] of [
      ['find_stores', { service: 'gs25', source: 'website', keyword: '강남' }],
      ['check_inventory', { service: 'cu', storeSource: 'website', keyword: '상품명' }],
      ['get_fuel_info', { operation: 'average', region: '서울' }],
    ] as const) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).toContain('지원하지 않는 조회 출처');
    }
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
  expect(fetch).not.toHaveBeenCalled();
});
