import type { OliveyoungProduct } from './types.js';

/** 조회를 생략한 상품과 실제 조회했지만 수량이 확인되지 않은 상품을 구분합니다. */
export function summarizeOliveyoungInventory(
  page: { totalCount: number; nextPage: boolean; products: OliveyoungProduct[] },
  result: { checkedCount: number; products: OliveyoungProduct[] },
) {
  const checked = result.products.filter((product) => product.stockSource === 'nearby_store');
  const count = (status: OliveyoungProduct['stockStatus']) =>
    checked.filter((product) => product.stockStatus === status).length;
  return {
    totalCount: page.totalCount,
    nextPage: page.nextPage,
    stockCheckedCount: result.checkedCount,
    stockUncheckedCount: Math.max(0, page.products.length - result.checkedCount),
    inStockCount: count('in_stock'),
    outOfStockCount: count('out_of_stock'),
    notSoldCount: count('not_sold'),
    unknownStockCount: count('unknown'),
    products: result.products,
  };
}
