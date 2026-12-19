import { afterEach, expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli.js';
import { createFindInventoryByNameTool } from '../../src/services/daiso/tools/findInventoryByName.js';
import * as inventory from '../../src/services/daiso/tools/checkInventory.js';
import { createMockProductResponse } from '../api/testHelpers.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function cli(args: string[]) {
  const lines: string[] = [];
  const code = await runCli(args, {
    writeOut: (line) => lines.push(line),
    writeErr: (line) => lines.push(line),
  });
  return { code, text: lines.join('\n') };
}

const byName = ['inventory', '--name', '수납박스'];
function matches() {
  vi.stubEnv('ZYTE_API_KEY', '');
  const response = createMockProductResponse(
    [
      { PD_NO: '101', PDNM: '수납박스 대형', PD_PRC: '5000' },
      { PD_NO: '102', PDNM: '수납박스', PD_PRC: '3000' },
    ],
    2,
  );
  const fetch = vi.fn(async (_url: string) => Response.json(response));
  vi.stubGlobal('fetch', fetch);
  const online = vi.spyOn(inventory, 'fetchOnlineStock').mockResolvedValue(0);
  const stores = vi
    .spyOn(inventory, 'fetchStoreInventory')
    .mockResolvedValue({ totalCount: 0, stores: [] });
  return { fetch, online, stores };
}

it('한 번의 상품 검색으로 CLI와 MCP가 같은 상품과 좌표를 선택한다', async () => {
  const { fetch, online, stores } = matches();
  const result = await cli([
    ...byName,
    '--productLimit',
    '2',
    '--lat',
    '37.5',
    '--lng',
    '127',
    '--keyword',
    '강남',
    '--page',
    '2',
    '--pageSize',
    '3',
    '--json',
  ]);
  expect(result.code).toBe(0);
  expect(fetch).toHaveBeenCalledOnce();
  expect(new URL(fetch.mock.calls[0][0]).searchParams.get('cntPerPage')).toBe('2');
  expect(online).toHaveBeenCalledExactlyOnceWith('102');
  expect(stores).toHaveBeenCalledExactlyOnceWith('102', 37.5, 127, 2, 3, '강남');
  const data = JSON.parse(result.text).data;
  expect(data.selectedProduct.id).toBe('102');
  expect(data.onlineStock).toBe(0);
  const mcp = await createFindInventoryByNameTool().handler({
    query: '수납박스',
    productLimit: 2,
    latitude: 37.5,
    longitude: 127,
    storeQuery: '강남',
    page: 2,
    pageSize: 3,
  });
  expect(JSON.parse(mcp.content[0].text)).toEqual(data);
});

it('화면에 선택 상품과 후보 수, 기본 위치를 보여준다', async () => {
  matches();
  const result = await cli(byName);
  expect(result.code).toBe(0);
  expect(result.text).toContain('수납박스 [102]');
  expect(result.text).toContain('후보 2개');
  expect(result.text).toContain('서울 기본 위치');
});

it('후보가 없으면 위치 검색과 재고 조회를 생략한다', async () => {
  const { fetch, online, stores } = matches();
  fetch.mockImplementation(async () => Response.json(createMockProductResponse([], 0)));
  const result = await cli([...byName, '--keyword', '강남']);
  expect(result.code).toBe(0);
  expect(result.text).toContain('상품 후보가 없어');
  expect(result.text).not.toContain('온라인 재고');
  expect(fetch).toHaveBeenCalledOnce();
  expect(online).not.toHaveBeenCalled();
  expect(stores).not.toHaveBeenCalled();
});

it.each([
  ['inventory', '--name'],
  ['inventory', '--name='],
  ['inventory', '123', '--name', '박스'],
  ['inventory', '123', '--productLimit', '5'],
  ['inventory', '123', '456'],
  [...byName, '--productLimit', '0'],
  [...byName, '--page', '1.2'],
  [...byName, '--lat', '37.5'],
  ['get', '/api/daiso/inventory-by-name'],
  ['get', '/api/daiso/inventory-by-name', '--name', '박스', '--productId', '123'],
])('모호한 재고 요청은 상품 조회 전에 거절한다 %#', async (...argv) => {
  const { fetch } = matches();
  const result = await cli([...argv, '--json']);
  expect(result.code).toBe(1);
  expect(JSON.parse(result.text).success).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it('원본의 상품 목록을 확인할 수 없으면 명확하게 실패한다', async () => {
  const { fetch, online } = matches();
  fetch.mockImplementation(async () => Response.json({}));
  const result = await cli([...byName, '--json']);
  expect(result.code).toBe(1);
  expect(JSON.parse(result.text).error.code).toBe('DAISO_PRODUCT_SEARCH_UNCONFIRMED');
  expect(online).not.toHaveBeenCalled();
});
