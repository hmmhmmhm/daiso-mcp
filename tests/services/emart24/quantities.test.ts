import { describe, expect, it } from 'vitest';
import { matchEmart24Quantities } from '../../../src/services/emart24/quantities.js';

describe('이마트24 점포별 재고 대조', () => {
  it('요청 중복, 순서 변경, 미응답과 요청하지 않은 매장을 구분한다', () => {
    const { quantities, summary } = matchEmart24Quantities(['01', '01', '02', '03', '04'], 'P', {
      storeGoodsInfo: { pluCd: 'P' },
      storeGoodsQty: [
        { BIZNO: '03', BIZQTY: '4' },
        { BIZNO: '01', BIZQTY: 0 },
        { BIZNO: '02', BIZQTY: -1 },
        { BIZNO: '03 ', BIZQTY: 4 },
        { BIZNO: '99', BIZQTY: 15 },
        { BIZQTY: 16 },
      ],
    });
    expect([...quantities]).toEqual([
      ['03', 4],
      ['01', 0],
      ['02', null],
    ]);
    expect(summary).toEqual({
      requestedStoreCount: 4,
      confirmedStoreCount: 2,
      inStockCount: 1,
      outOfStockCount: 1,
      unknownStockCount: 2,
      unknownStoreCodes: ['02', '04'],
    });
  });
  it('같은 점포 수량이 서로 다르면 재고를 확정하지 않는다', () => {
    const { quantities, summary } = matchEmart24Quantities(['A'], 'P', {
      storeGoodsQty: [1, 0, 1].map((BIZQTY) => ({ BIZNO: 'A', BIZQTY })),
    });
    expect(quantities.get('A')).toBeNull();
    expect(summary.confirmedStoreCount).toBe(0);
  });
  it('점포별 응답이 없으면 전부 미확인이다', () => {
    expect(matchEmart24Quantities(['A', 'B'], 'P', {}).summary.unknownStockCount).toBe(2);
  });
  it('다른 상품의 수량을 표시하지 않는다', () => {
    expect(() =>
      matchEmart24Quantities(['A'], 'P', { storeGoodsInfo: { pluCd: 'OTHER' } }),
    ).toThrow('상품 코드');
  });
});
