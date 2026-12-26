import { expect, it, vi } from 'vitest';
import { responseTitle } from '../../src/cli/responseTitle.js';
import { runCli } from '../../src/cli.js';

it.each([
  ['gs25', { inventory: { unknownStockStoreCount: 1 } }],
  ['emart24', { summary: { unknownStockCount: 1 } }],
  ['cu', { inventory: { available: false } }],
  ['cu', { nearbyStores: { available: false } }],
  ['cu', { nearbyStores: { summary: { unknownStockCount: 2 } } }],
  ['seveneleven', { stockAvailable: false }],
  ['seveneleven', { stockError: {} }],
  ['seveneleven', { inventory: { stores: [{ stockQuantity: null }] } }],
  ['seveneleven', { inventory: { stores: [{ stockQuantity: -1 }] } }],
  ['oliveyoung', { inventory: { stockUncheckedCount: 1 } }],
  ['oliveyoung', { inventory: { unknownStockCount: 1 } }],
] as const)('%s의 미확인 수량을 요청 성공과 구분한다', (service, data) => {
  expect(responseTitle('get', `/api/${service}/inventory`, data)).toBe(
    '재고 일부 또는 전체 미확인',
  );
});

it('빈 결과, 부분 결과, 조회 성공의 제목을 구별한다', () => {
  const title = (service: string, data: unknown) => responseTitle('get', '/api/' + service, data);
  expect(title('cu/stores', { partial: true })).toBe('매장 일부 조회');
  expect(title('cu/inventory', { nearbyStores: { summary: { unknownStockCount: 0 } } })).toBe(
    '요청 성공',
  );
  expect(title('oliveyoung/today-deals', { truncated: true })).toBe('특가 일부 조회');
  expect(title('seveneleven/inventory', { inventory: { stores: [{ stockQuantity: 0 }] } })).toBe(
    '요청 성공',
  );
  expect(title('seveneleven/inventory', {})).toBe('요청 성공');
  expect(title('seveneleven/stores', null)).toBe('요청 성공');
  expect(responseTitle('compare', '/api/compare/products', { errors: ['오류'] })).toBe(
    '일부 서비스 조회 실패',
  );
});

it.each([{ keywords: [] }, { keywords: ['과자', '도시락'] }])(
  '인기 검색어 목록 또는 빈 목록 안내를 첫 화면에 표시한다 (%s)',
  async ({ keywords }) => {
    const out: string[] = [];
    const data = {
      available: keywords.length > 0,
      keywords,
      note: '현재 원본에 인기 검색어가 없습니다.',
    };
    expect(
      await runCli(['seveneleven-popwords'], {
        fetchImpl: vi.fn(async () => Response.json({ success: true, data })),
        writeOut: (line) => out.push(line),
      }),
    ).toBe(0);
    const text = out.join('\n');
    if (keywords.length) {
      expect(text).toContain('인기 검색어: 2건');
      expect(text).toContain('과자');
      expect(text).toContain('도시락');
    } else {
      expect(text).toContain('인기 검색어 미제공');
      expect(text).toContain(data.note);
      expect(text).not.toContain('요청 성공');
    }
  },
);
it('카탈로그의 상품과 기획전 이름 및 가격을 CLI에서 표시한다', async () => {
  const out: string[] = [];
  const data = {
    pages: { items: [{ itemName: '과자', salePrice: 1500 }] },
    issues: { items: [{ itemName: '삼각김밥', salePrice: 1200 }] },
    exhibitions: { items: [{ exhibitionName: '주말 특가' }] },
  };
  expect(
    await runCli(['seveneleven-catalog'], {
      fetchImpl: vi.fn(async () => Response.json({ success: true, data })),
      writeOut: (line) => out.push(line),
    }),
  ).toBe(0);
  const text = out.join('\n');
  expect(text).toContain('과자 / 1500원');
  expect(text).toContain('삼각김밥 / 1200원');
  expect(text).toContain('주말 특가');
});
