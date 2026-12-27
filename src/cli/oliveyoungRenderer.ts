/** 전체 검색 결과를 특정 지점의 재고로 오해하지 않도록 표시합니다. */
import { isRecord, toText } from '../utils/cliInteractiveHelpers.js';

const labels: Record<string, string> = {
  in_stock: '재고 있음',
  out_of_stock: '품절',
  not_sold: '미판매',
};

function rows(value: unknown) {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

export function oliveyoungProducts(data: Record<string, unknown>) {
  const inventory = isRecord(data.inventory) ? data.inventory : undefined;
  const products = rows((inventory ?? data).products);
  const lines = [`상품 ${products.length}개`];
  const deals = data.sourceType === 'oliveyoung_today_deals';
  if (deals || data.sourceType === 'oliveyoung_website') lines.push(toText(data.notice));
  if (inventory) {
    lines.push(
      `매장 조회 ${toText(inventory.stockCheckedCount)}개 중 재고 미확인 ${toText(inventory.unknownStockCount)}개, 매장 조회 생략 ${toText(inventory.stockUncheckedCount)}개`,
    );
  }
  for (const product of products.slice(0, 5)) {
    if (deals) {
      const price = toText(product.priceToPay) + (product.priceFrom ? '원부터' : '원');
      const sold = product.onlineSoldOut ? ' / 온라인 일시품절' : '';
      lines.push(
        `- ${toText(product.goodsName)} [${toText(product.goodsNumber)}] / ${price}${sold}`,
        `  구매 가능 매장 확인 ${toText(product.storeAvailabilityUrl)}`,
      );
      continue;
    }
    const scope = product.stockSource === 'nearby_store' ? '조회 매장' : '전체 검색';
    const status = labels[toText(product.stockStatus)] ?? '재고 미확인';
    lines.push(
      `- ${toText(product.goodsName)} [${toText(product.goodsNumber)}] / ${toText(product.priceToPay)}원 / ${scope} 기준 ${status}`,
    );
    if (data.sourceType === 'oliveyoung_website')
      lines.push(`  구매 가능 매장 확인 ${toText(product.storeAvailabilityUrl)}`);
    if (!isRecord(product.storeInventory)) continue;
    const stores = rows(product.storeInventory.stores);
    if (!stores.length) lines.push('  재고를 확인한 매장이 없습니다.');
    // 수량이 확인된 매장을 먼저 보여주되 원본 JSON의 거리순은 유지합니다.
    stores.sort(
      (a, b) => Number(b.stockStatus === 'in_stock') - Number(a.stockStatus === 'in_stock'),
    );
    for (const store of stores.slice(0, 5))
      lines.push(`  ${toText(store.storeName)} / ${toText(store.stockLabel) || '재고 미확인'}`);
    if (stores.length > 5) lines.push(`  매장 ${stores.length}곳 중 5곳 표시`);
  }
  if (products.length > 5) lines.push('상품 목록은 5개까지 표시합니다.');
  return lines;
}
