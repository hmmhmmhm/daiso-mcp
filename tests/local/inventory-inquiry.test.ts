import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { runCli } from '../../src/cli.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { withInquiry } from '../../src/local/inquiryRoutes.js';
import * as inquiry from '../../src/local/inventoryInquiry.js';
import * as gs from '../../src/services/gs25/client.js';
import * as cu from '../../src/services/cu/client.js';
import * as emart from '../../src/services/emart24/client.js';
import * as seven from '../../src/services/seveneleven/client.js';
import * as deals from '../../src/local/oliveyoungDealSearch.js';
import * as seoul from '../../src/local/seoulOliveyoung.js';
import { HttpError } from '../../src/utils/http.js';

const net = vi.fn(async () => {
  throw Error('unplanned request');
});
const local = createLocalCliFetch(() => ({ DAISO_OLIVEYOUNG_SAFARI: '1' }));
const search = { keyword: '커피', storeKeyword: '강남', inquiry: true };
const branch = {
  storeName: '강남점',
  address: '서울 강남구',
  storeCode: '11',
  latitude: 37.5,
  longitude: 127,
  distanceM: null,
};
const gsProduct = {
  itemCode: '1111',
  itemName: '커피',
  shortItemName: '커피 짧은 이름',
  stockCheckEnabled: true,
  imageUrl: '',
  rating: 0,
};
const cuBranch = {
  ...branch,
  phone: '02-1234-5678',
  stock: 1,
  deliveryYn: null,
  reserveYn: null,
  pickupYn: null,
};
const cuList =
  '<div class="prodListWrap"><ul><li class="prod_list"><div class="name" onclick="view(10);"><p>커피</p></div>' +
  '<div class="price"><strong>1,000</strong></div></li></ul></div>';

async function cli(argv: string[]) {
  const lines: string[] = [];
  const write = (line: string) => lines.push(line);
  const code = await runCli(argv, { fetchImpl: local, writeOut: write, writeErr: write });
  return { code, text: lines.join('\n') };
}

beforeEach(() => {
  vi.stubGlobal('fetch', net);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('CU 상품과 문의할 지점을 구분하고, 명령행 및 MCP에서 실제 수량과 품절 여부를 만들지 않는다', async () => {
  const lookup = vi
    .spyOn(cu, 'fetchCuStores')
    .mockResolvedValue({ totalCount: 2, stores: [cuBranch, cuBranch] });
  const post = vi.fn(async () => new Response(cuList));
  vi.stubGlobal('fetch', post);
  const args = { service: 'cu', category: '음료', storeLimit: 1, ...search };
  const argv = [
    'cu-inventory',
    '--inquiry',
    '커피',
    '--storeKeyword',
    '강남',
    '--category',
    '음료',
    '--storeLimit',
    '1',
  ];
  const human = await cli(argv);
  expect(human.text).toMatch(/재고 미확인.*공식 상품안내/);
  expect(human.text).toContain('커피 [10] / 1000원');
  expect(human.text).toContain('전화 02-1234-5678');
  expect(human.text).not.toMatch(/품절|수량 1/);
  const body = JSON.parse((await cli([...argv, '--json'])).text).data;
  expect(body).toMatchObject({
    stockChecked: false,
    partial: true,
    mode: 'inventory_inquiry',
    productSource: 'cu_catalog',
  });
  expect(body.stores).toEqual([
    { storeName: '강남점', phone: cuBranch.phone, address: branch.address },
  ]);
  expect(body.products).toEqual([{ name: '커피', id: '10', price: 1000 }]);
  const server = createLocalMcpServer();
  const client = new Client({ name: 'inquiry', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(a), server.connect(b)]);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(9);
    expect(
      tools.filter((t) => 'inquiry' in (t.inputSchema.properties ?? {})).map((t) => t.name),
    ).toEqual(['check_inventory']);
    const result = await client.callTool({ name: 'check_inventory', arguments: args });
    expect(result.structuredContent).toMatchObject({
      ...body,
      standard: { products: [{ code: '10', price: 1000 }] },
    });
    for (const bad of [
      { inquiry: false },
      { service: 'daiso' },
      { service: 'gs25' },
      { storeLimit: 6 },
      { storeSource: 'website' },
      { latitude: 37.5 },
      { category: undefined },
      { inquiry: undefined },
    ]) {
      expect(
        (await client.callTool({ name: 'check_inventory', arguments: { ...args, ...bad } }))
          .isError,
      ).toBe(true);
    }
  } finally {
    await client.close();
    await server.close();
  }
  expect(lookup).toHaveBeenCalledTimes(3);
  expect(lookup).toHaveBeenCalledWith({ searchWord: '강남' }, { timeout: 15000 });
  expect(post).toHaveBeenCalledTimes(3);
});

it('기존 check_inventory와 별도 처리하고 선택하지 않은 경우에는 원래 핸들러를 호출한다', async () => {
  const handler = vi.fn(async () => ({ content: [] }));
  const wrapped = withInquiry({
    handler,
    name: 'check_inventory',
    metadata: { title: '', description: '', inputSchema: {} },
  });
  for (const args of [null, 'bad', { service: 'gs25' }]) await wrapped.handler(args);
  expect(handler).toHaveBeenCalledTimes(3);
  expect(net).not.toHaveBeenCalled();
});

it('GS25 문의 시 세션이나 수량을 읽지 않고 대표번호 이외의 번호를 제외한다', async () => {
  const list = vi
    .spyOn(gs, 'fetchGs25SearchProducts')
    .mockResolvedValue([gsProduct, { ...gsProduct, itemName: '' }, gsProduct, gsProduct]);
  const lookup = vi.spyOn(gs, 'fetchGs25WebStores').mockResolvedValue({
    totalCount: 1,
    stores: [
      {
        ...branch,
        serviceCode: '01',
        realStockQuantity: 10,
        pickupStockQuantity: 4,
        deliveryStockQuantity: 9,
        phone: '010-1234-5678',
        isSoldOut: false,
        searchItemName: '',
        searchItemSellPrice: 1000,
        propertyNames: [],
        properties: [],
      },
    ],
  });
  const data = await inquiry.inventoryInquiry({ ...search, service: 'gs25' }, false);
  expect(data.products).toHaveLength(3);
  expect(data.products[1]).toEqual({ name: '커피 짧은 이름', id: '1111', price: null });
  expect(data.stores).toEqual([{ storeName: '강남점', address: '서울 강남구', phone: null }]);
  expect(lookup).toHaveBeenCalledWith('강남', { timeout: 15000 });
  list.mockResolvedValueOnce([]);
  expect(await inquiry.inventoryInquiry({ ...search, service: 'gs25' }, false)).toMatchObject({
    storeSource: null,
    stores: [],
    notice: expect.stringContaining('매장은 검색하지 않았습니다'),
  });
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(net).not.toHaveBeenCalled();
});

it('이마트24 주어진 후보만 표시하고, 세븐일레븐은 공식 점포찾기만 사용한다', async () => {
  vi.spyOn(emart, 'searchEmart24Products').mockResolvedValue({
    totalCount: 1,
    products: [
      { goodsName: '커피', pluCd: '012', originPrice: 1200, viewPrice: 0, category: '', kind: '' },
    ],
  });
  vi.spyOn(emart, 'fetchEmart24Stores').mockResolvedValue({
    totalCount: 0,
    appliedKeyword: '강남',
    stores: [],
  });
  expect(await inquiry.inventoryInquiry({ ...search, service: 'emart24' }, false)).toMatchObject({
    products: [{ name: '커피', id: '012', price: null }],
    notice: expect.stringContaining('일치하는 지점이 없습니다'),
  });
  vi.spyOn(seven, 'searchSevenElevenProducts').mockResolvedValue({
    totalCount: 1,
    query: '커피',
    products: [
      {
        ...gsProduct,
        productNo: '012',
        salePrice: 800,
        originalPrice: 1200,
        eventName: '',
        itemType: '',
        makerName: '',
        reviewScore: null,
        reviewCount: 0,
      },
    ],
    collectionIds: [],
  });
  const lookup = vi.spyOn(seven, 'fetchSevenElevenStoresByKeyword').mockResolvedValue({
    query: '강남',
    totalCount: 1,
    stores: [{ ...branch, pickupEnabled: null, deliveryEnabled: null, closeYn: '' }],
    storeSource: 'official_website',
    storeNotice: '서비스 미확인',
  });
  expect(
    await inquiry.inventoryInquiry({ ...search, service: 'seveneleven' }, false),
  ).toMatchObject({
    products: [{ price: 800 }],
    stores: [{ phone: null }],
    notice: expect.stringContaining('서비스 미확인'),
  });
  expect(lookup).toHaveBeenCalledWith(
    { keyword: '강남', limit: 2 },
    { timeout: 15000, localStoreDirectory: expect.any(Function) },
  );
  expect(net).not.toHaveBeenCalled();
});

it('올리브영은 사용자가 Safari를 설정할 때만 오특과 서울시 자료를 대조한다', async () => {
  const url = 'https://m.oliveyoung.co.kr/m/mtn/store/find-store?goodsNo=A000000000001';
  const get = vi.spyOn(deals, 'searchOliveyoungDeals').mockResolvedValue({
    sourceType: 'oliveyoung_today_deals',
    keyword: '선크림',
    sourceUrl: '',
    date: '2026-11-11',
    partial: true,
    truncated: false,
    totalCount: 1,
    count: 1,
    notice: '오특 상품',
    products: [
      {
        goodsNumber: 'A000000000001',
        goodsName: '선크림',
        brand: '브랜드',
        priceToPay: 3000,
        priceFrom: true,
        originalPrice: 5000,
        discountRate: 40,
        onlineSoldOut: false,
        stockSource: 'online_deal',
        stockStatus: 'unknown',
        inStock: null,
        o2oStockFlag: null,
        o2oRemainQuantity: null,
        productUrl: '',
        storeAvailabilityUrl: url,
      },
    ],
  });
  vi.spyOn(seoul, 'seoulOliveyoung').mockResolvedValue({
    storeSource: 'seoul_oa_16070',
    storeNotice: '인허가 자료',
    sourceUrl: '',
    fetchedAt: '',
    partial: true,
    radiusM: null,
    totalCount: 1,
    count: 1,
    stores: [
      {
        ...branch,
        storeCode: null,
        pickupYn: null,
        o2oRemainQuantity: null,
        licenseUpdatedAt: '2026-11-09 00:00:00',
      },
    ],
  });
  await expect(
    inquiry.inventoryInquiry({ ...search, service: 'oliveyoung' }, false),
  ).rejects.toThrow('setup oliveyoung safari');
  expect(get).not.toHaveBeenCalled();
  const argv = ['oliveyoung-inventory', '선크림', '--storeKeyword=강남', '--inquiry=true'];
  const human = await cli(argv);
  expect(human.text).toContain('구매 가능 매장 확인 ' + url);
  expect(human.text).toContain('옵션별 최저가');
  expect(human.text).toContain('인허가 자료');
  expect(net).not.toHaveBeenCalled();
});

it('옵션 누락·중복·잘못된 조회 조건은 CLI와 로컬 GET 모두 외부 호출 전에 거절한다', async () => {
  const prefix = DEFAULT_BASE_URL + '/api/';
  for (const extra of [
    ['--storeKeyword', '다른 지점'],
    ['--lat', '37.5'],
    ['추가'],
    ['--storeLimit', '2.0'],
    ['--category', '음료'],
    ['--inquiry=false'],
  ])
    expect(
      (await cli(['gs25-inventory', '커피', '--storeKeyword', '서울', '--inquiry', ...extra])).code,
    ).toBe(1);
  for (const extra of [[], ['--storeKeyword'], ['--storeKeyword', '서울', '--inquiry=false']])
    expect((await cli(['cu-inventory', '커피', '--inquiry', ...extra])).code).toBe(1);
  for (const fragment of [
    'cu/stores?inquiry=true',
    'gs25/inventory?inquiry=false',
    'cu/inventory?category=음료',
    'cu/inventory?inquiry=true&service=gs25',
    'cu/inventory?inquiry=true&keyword=A&keyword=B',
    'daiso/inventory?inquiry=true',
    'cu/inventory?keyword=커피&storeKeyword=강남&inquiry=true',
    'gs25/inventory?inquiry=true&keyword=커피&storeKeyword=강남&storeLimit=0',
    'gs25/inventory?inquiry=true&keyword=커피&storeKeyword=강남&itemCode=1',
  ])
    expect((await local(prefix + fragment)).status).toBe(400);
  expect((await local(prefix + 'gs25/inventory?inquiry=true', { method: 'POST' })).status).toBe(
    400,
  );
  expect((await cli(['cu-inventory', '--inquiry', '--help'])).text).toContain('생활용품');
  expect((await cli(['help', 'oliveyoung-inventory'])).text).toContain('오특과 서울');
  expect((await cli(['help', 'gs25-inventory'])).text).toContain('문의');
  expect(net).not.toHaveBeenCalled();
});

it('선택이 잘못된 경우와 원본 오류를 구분하고 민감한 응답과 미확인 수량은 출력하지 않는다', async () => {
  const call = vi
    .spyOn(gs, 'fetchGs25SearchProducts')
    .mockRejectedValueOnce(new HttpError(403, '', 'private'))
    .mockResolvedValueOnce([
      { ...gsProduct, itemName: '\\u001b[31m'.replace('\\u001b', String.fromCharCode(27)) },
    ])
    .mockResolvedValueOnce([gsProduct]);
  const stores = vi.spyOn(gs, 'fetchGs25WebStores').mockRejectedValue(new Error('private'));
  const argv = ['gs25-inventory', '커피', '--inquiry', '--storeKeyword', '강남', '--json'];
  const failed = await cli(argv);
  expect(failed.code).toBe(1);
  expect(failed.text).toContain('HTTP 403');
  expect(failed.text).not.toContain('private');
  expect((await cli(argv)).text).toContain('상품 목록');
  expect(stores).not.toHaveBeenCalled();
  expect((await cli(argv)).text).toContain('매장 목록');
  expect(stores).toHaveBeenCalledTimes(1);
  await expect(
    inquiry.inventoryInquiry({ ...search, service: 'gs25' }, false, AbortSignal.abort()),
  ).rejects.toThrow('상품 목록');
  expect(call).toHaveBeenCalledTimes(3);
  vi.spyOn(inquiry, 'inventoryInquiry').mockRejectedValue(new Error('unexpected'));
  await expect(local(DEFAULT_BASE_URL + '/api/gs25/inventory?inquiry=true')).rejects.toThrow(
    'unexpected',
  );
  expect(net).not.toHaveBeenCalled();
});
