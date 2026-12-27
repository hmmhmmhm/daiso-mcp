/** 검색어를 쇼핑 사이트로 보내지 않고 당일 화면에 표시된 특가만 대조합니다. */
import { OLIVEYOUNG_API } from '../services/oliveyoung/api.js';
import {
  fetchOliveyoungTodayDeals,
  type OliveyoungTodayDeals,
} from '../services/oliveyoung/todayDeals.js';
import type { ListingQuery } from './oliveyoungListingPage.js';
import { withOliveyoungWindow } from './oliveyoungSession.js';

function normalize(text: string) {
  return text.normalize('NFC').replace(/\s+/g, '').toLowerCase();
}

export function matchOliveyoungDeals(deals: OliveyoungTodayDeals, query: ListingQuery) {
  const terms = query.keyword.split(/\s+/).map(normalize);
  const seen = new Set<string>();
  const matches = [];
  for (const item of [...deals.todayDeals, ...deals.brandDeals]) {
    if (seen.has(item.goodsNo)) continue;
    seen.add(item.goodsNo);
    if (item.soldOut && !query.includeSoldOut) continue;
    const fields = [item.name, item.brand, item.category, item.goodsNo].map(normalize);
    if (!terms.every((term) => fields.some((field) => field.includes(term)))) continue;
    if (
      /[\p{Cc}\p{Cf}<>]/u.test(item.name + item.brand) ||
      !Number.isSafeInteger(item.price) ||
      item.price <= 0
    )
      throw new Error('올리브영 오특 상품명이나 가격을 확인하지 못했습니다.');
    matches.push({
      goodsNumber: item.goodsNo,
      goodsName: item.name,
      brand: item.brand,
      priceToPay: item.price,
      priceFrom: item.priceFrom,
      originalPrice: item.originalPrice,
      discountRate: item.discountRate,
      onlineSoldOut: item.soldOut,
      stockSource: 'online_deal',
      stockStatus: 'unknown',
      inStock: null,
      o2oStockFlag: null,
      o2oRemainQuantity: null,
      productUrl: item.productUrl,
      storeAvailabilityUrl:
        'https://m.oliveyoung.co.kr/m/mtn/store/find-store?goodsNo=' + item.goodsNo,
    });
  }
  const products = matches.slice(0, query.limit);
  return {
    sourceType: 'oliveyoung_today_deals',
    keyword: query.keyword,
    sourceUrl: OLIVEYOUNG_API.BASE_URL + OLIVEYOUNG_API.TODAY_DEALS_PAGE_PATH,
    date: deals.date,
    partial: true,
    truncated: deals.truncated || matches.length > products.length,
    notice: [
      deals.date + ' 오특과 브랜드 특가에 표시된 상품만 검색했습니다.',
      deals.truncated ? '일부 특가 목록은 확인하지 못했습니다.' : '',
      '전체 상품 검색과 결과가 다를 수 있습니다. 매장 재고는 미확인입니다.',
    ]
      .filter(Boolean)
      .join(' '),
    totalCount: matches.length,
    count: products.length,
    products,
  };
}

export async function searchOliveyoungDeals(
  query: ListingQuery,
  timeout: number,
  signal?: AbortSignal,
) {
  const data = await withOliveyoungWindow((localRead) =>
    fetchOliveyoungTodayDeals({ localRead, timeout, signal, bypassCache: true }),
  );
  return matchOliveyoungDeals(data, query);
}
