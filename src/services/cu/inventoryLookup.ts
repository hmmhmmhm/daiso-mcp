/** CLI와 MCP가 같은 상품, 매장, 수량 판정 기준을 사용합니다. */
import { ServiceError } from '../../core/errors.js';
import { validCuLocation } from './storeLookup.js';
import { fetchCuStock, fetchCuStores, geocodeCuAddress, type CuRequestOptions } from './client.js';
import { selectCuStockItem, cuStockSelectionReason } from './productSelection.js';
import type { CuStockItem, CuStore } from './types.js';

export interface CuInventoryArgs {
  keyword: string;
  latitude?: number;
  longitude?: number;
  storeKeyword?: string;
  size?: number;
  offset?: number;
  searchSort?: string;
  storeLimit?: number;
}

type Location = { latitude: number; longitude: number };

async function findStores(
  location: Location | null,
  storeKeyword: string,
  item: CuStockItem | null,
  options: CuRequestOptions,
) {
  let source = location ? 'coordinates' : 'default_seoul';
  if (!location && storeKeyword) {
    const firstPage = await fetchCuStores({ searchWord: storeKeyword }, options);
    const address = firstPage.stores.find((store) => store.address.trim())?.address;
    if (address) location = await geocodeCuAddress(address, options);
    // 주소를 좌표로 확인할 수 없으면 다른 지역이나 서울 기본 위치에서 수량을 가져오지 않습니다.
    if (!location) return { ...firstPage, location, source: 'store_keyword' };
    source = 'store_address';
  }

  const result = await fetchCuStores(
    {
      ...location,
      searchWord: storeKeyword,
      itemCd: item?.itemCode || '',
      onItemNo: item?.onItemNo || '',
      jipCd: item?.itemCode || '',
      isRecommend: item ? 'Y' : '',
      recommendId: item ? 'stock' : '',
      pageType: item ? 'search_improve stock_sch_improve' : 'search_improve',
    },
    options,
  );
  return { ...result, location, source };
}

function summarize(stores: CuStore[]) {
  const confirmed = stores.filter((store) => store.stock !== null);
  const outOfStockCount = confirmed.filter((store) => store.stock === 0).length;
  return {
    confirmedStoreCount: confirmed.length,
    inStockCount: confirmed.length - outOfStockCount,
    outOfStockCount,
    unknownStockCount: stores.length - confirmed.length,
  };
}

export async function lookupCuInventory(args: CuInventoryArgs, options: CuRequestOptions) {
  const {
    keyword,
    latitude,
    longitude,
    size = 20,
    offset = 0,
    searchSort = 'recom',
    storeLimit = 10,
  } = args;
  const storeKeyword = args.storeKeyword?.trim() ?? '';
  if (!keyword || !keyword.trim()) throw new Error('상품 검색어(keyword)를 입력해주세요.');
  if (!validCuLocation(latitude, longitude)) {
    throw new Error('국내 위도(latitude)와 경도(longitude)를 함께 입력해주세요.');
  }
  if (
    !Number.isInteger(storeLimit) ||
    storeLimit < 0 ||
    !Number.isInteger(size) ||
    size < 1 ||
    !Number.isInteger(offset) ||
    offset < 0
  ) {
    throw new Error('size는 양의 정수, offset과 storeLimit은 0 이상의 정수로 입력해주세요.');
  }
  const inventory = await fetchCuStock({ keyword, limit: size, offset, searchSort }, options);
  const item = selectCuStockItem(inventory.items, keyword);
  const input = latitude === undefined || longitude === undefined ? null : { latitude, longitude };
  let location = input;
  let locationSource = 'skipped';
  let stores: CuStore[] = [];
  let totalCount = 0;
  let unavailableReason: string | null = null;

  if (storeLimit > 0 && !inventory.available) {
    unavailableReason =
      '상품 확인이 불가능해 매장 조회를 생략했습니다. 매장 정보는 daiso cu-stores 매장명 --source website로 확인하세요.';
  } else if (storeLimit > 0) {
    try {
      const result = await findStores(input, storeKeyword, item, options);
      location = result.location;
      locationSource = result.source;
      totalCount = result.totalCount;
      // 추천 매장 응답에 수량이 있어도 선택된 상품 코드가 없다면 재고로 간주하지 않습니다.
      const page = result.stores.slice(0, storeLimit);
      stores = item ? page : page.map((store) => ({ ...store, stock: null }));
    } catch (error) {
      if (error instanceof ServiceError) throw error;
      locationSource = 'unavailable';
      unavailableReason =
        error instanceof Error ? error.message : 'CU 매장 조회 중 알 수 없는 오류가 발생했습니다.';
    }
  }

  return {
    keyword,
    searchOptions: { size, offset, searchSort, storeKeyword },
    location,
    locationSource,
    nearbyStores: {
      available: unavailableReason === null,
      unavailableReason,
      totalCount,
      count: stores.length,
      stockItemCode: item?.itemCode || null,
      stockItemName: item?.itemName || null,
      selectionReason: cuStockSelectionReason(item, keyword),
      stores,
      summary: summarize(stores),
    },
    inventory: { ...inventory, count: inventory.items.length },
  };
}
