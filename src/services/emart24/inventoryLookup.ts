/**
 * 이마트24 재고 조회 공통 로직
 */

import { ServiceError } from '../../core/errors.js';
import { HttpError } from '../../utils/http.js';
import { validKoreanCoordinates } from '../../utils/geocode.js';
import { matchEmart24Quantities } from './quantities.js';
import {
  calculateDistanceM,
  fetchEmart24StoreDetail,
  fetchEmart24Stores,
  searchEmart24Products,
  searchEmart24StockByStores,
  type RequestOptions,
} from './client.js';
import type { Emart24Product, Emart24Store, Emart24StoreInventory } from './types.js';

export interface Emart24InventoryLookupArgs extends RequestOptions {
  pluCd?: string;
  keyword?: string;
  latitude?: number;
  longitude?: number;
  storeKeyword?: string;
  area1?: string;
  area2?: string;
  service24h?: boolean;
  productPage?: number;
  productPageSize?: number;
  storeLimit?: number;
  timeoutMs?: number;
  bizNos?: string[];
  includeRequestedStoresWithoutQty?: boolean;
}

export interface Emart24InventoryLookupResult {
  keyword: string;
  pluCd: string;
  productCandidates: Emart24Product[];
  selectionReason: 'explicit_code' | 'exact_match' | 'first_candidate';
  location: { latitude: number; longitude: number } | null;
  storeFilters: {
    storeKeyword: string;
    appliedStoreKeyword: string;
    area1: string;
    area2: string;
    service24h: boolean;
    storeLimit: number;
    directBizNos: string[];
  };
  nearbyStores: {
    totalCount: number;
    stores: Emart24Store[];
  };
  inventory: {
    goodsInfo: unknown | null;
    summary: ReturnType<typeof matchEmart24Quantities>['summary'];
    count: number;
    stores: Emart24StoreInventory[];
    /** 원본 수량 목록에서 빠진 매장입니다. stores와 중복되지 않습니다. */
    missingStores: Emart24StoreInventory[];
  };
}

async function resolvePluCd(
  pluCd: string | undefined,
  keyword: string,
  productPage: number,
  productPageSize: number,
  timeoutMs: number,
  options: RequestOptions,
): Promise<{
  pluCd: string;
  products: Emart24Product[];
  selectionReason: Emart24InventoryLookupResult['selectionReason'];
}> {
  const normalizedPluCd = (pluCd || '').trim();
  if (normalizedPluCd.length > 0) {
    return {
      pluCd: normalizedPluCd,
      products: [],
      selectionReason: 'explicit_code',
    };
  }

  if (keyword.trim().length === 0) {
    throw new Error('pluCd 또는 keyword 중 하나는 반드시 입력해주세요.');
  }

  const productResult = await searchEmart24Products(
    {
      keyword,
      page: productPage,
      pageSize: productPageSize,
    },
    {
      ...options,
      timeout: timeoutMs,
    },
  );

  const firstProduct =
    productResult.products.find(
      (item) =>
        item.pluCd.trim().length > 0 &&
        item.goodsName.replace(/\s+/g, '').toLowerCase() ===
          keyword.replace(/\s+/g, '').toLowerCase(),
    ) ?? productResult.products.find((item) => item.pluCd.trim().length > 0);
  if (!firstProduct) {
    throw new Error('상품 검색 결과에서 PLU 코드를 찾을 수 없습니다.');
  }

  return {
    pluCd: firstProduct.pluCd,
    products: productResult.products,
    selectionReason:
      firstProduct.goodsName.replace(/\s+/g, '').toLowerCase() ===
      keyword.replace(/\s+/g, '').toLowerCase()
        ? 'exact_match'
        : 'first_candidate',
  };
}

function sortStoresByDistance(
  stores: Emart24Store[],
  latitude: number | undefined,
  longitude: number | undefined,
): Emart24Store[] {
  return [...stores]
    .map((store) => {
      if (
        typeof latitude !== 'number' ||
        typeof longitude !== 'number' ||
        store.latitude === 0 ||
        store.longitude === 0
      ) {
        return {
          store,
          sortDistance: Number.MAX_SAFE_INTEGER,
        };
      }

      const distanceM = calculateDistanceM(latitude, longitude, store.latitude, store.longitude);

      return {
        store: {
          ...store,
          distanceM,
        },
        sortDistance: distanceM,
      };
    })
    .sort((a, b) => a.sortDistance - b.sortDistance)
    .map((entry) => entry.store);
}

export async function lookupEmart24Inventory(
  args: Emart24InventoryLookupArgs,
): Promise<Emart24InventoryLookupResult> {
  const {
    pluCd,
    keyword = '',
    latitude,
    longitude,
    storeKeyword = '',
    area1 = '',
    area2 = '',
    service24h = false,
    productPage = 1,
    productPageSize = 10,
    storeLimit = 10,
    timeoutMs = 15000,
    bizNos = [],
    includeRequestedStoresWithoutQty = false,
  } = args;

  if (
    (latitude !== undefined || longitude !== undefined) &&
    (latitude === undefined ||
      longitude === undefined ||
      !validKoreanCoordinates(latitude, longitude))
  ) {
    throw new Error('국내 위도(latitude)와 경도(longitude)를 함께 입력해주세요.');
  }
  const resolved = await resolvePluCd(
    pluCd,
    keyword,
    productPage,
    productPageSize,
    timeoutMs,
    args,
  );
  const normalizedBizNos = [
    ...new Set(bizNos.map((value) => value.trim()).filter((value) => value.length > 0)),
  ];

  let nearbyStores: Emart24Store[] = [];
  let nearbyTotalCount = normalizedBizNos.length;
  let appliedStoreKeyword = storeKeyword;

  if (normalizedBizNos.length === 0) {
    const nearbyStoreResult = await fetchEmart24Stores(
      {
        keyword: storeKeyword,
        area1,
        area2,
        service24h,
        page: 1,
      },
      {
        ...args,
        timeout: timeoutMs,
      },
    );

    appliedStoreKeyword = nearbyStoreResult.appliedKeyword;
    nearbyTotalCount = nearbyStoreResult.totalCount;
    nearbyStores = sortStoresByDistance(nearbyStoreResult.stores, latitude, longitude).slice(
      0,
      storeLimit,
    );
  }

  const requestedBizNos =
    normalizedBizNos.length > 0
      ? normalizedBizNos
      : [...new Set(nearbyStores.map((store) => store.storeCode.trim()).filter(Boolean))];
  const stockResult = await searchEmart24StockByStores(
    {
      pluCd: resolved.pluCd,
      bizNos: requestedBizNos,
    },
    {
      ...args,
      timeout: timeoutMs,
    },
  );

  const { quantities, summary } = matchEmart24Quantities(
    requestedBizNos,
    resolved.pluCd,
    stockResult,
  );
  // 기존 검색 응답은 원본이 반환한 매장 순서를 유지합니다. 누락된 매장도 요약에 포함합니다.
  const inventoryBizNos = includeRequestedStoresWithoutQty
    ? requestedBizNos
    : [...quantities.keys()];
  const nearbyStoreByCode = new Map(nearbyStores.map((store) => [store.storeCode, store]));
  const details = await resolveStoreDetails(inventoryBizNos, nearbyStoreByCode, args, timeoutMs);

  const storeRow = (bizNo: string): Emart24StoreInventory => {
    const detailInfo = details.get(bizNo);
    const nearby = nearbyStoreByCode.get(bizNo);

    return {
      bizNo,
      bizQty: quantities.get(bizNo) ?? null,
      storeName: detailInfo?.storeNm || nearby?.storeName || '',
      address: detailInfo?.storeAddr || nearby?.address || '',
      phone: detailInfo?.tel || nearby?.phone || '',
      distanceM: nearby?.distanceM ?? null,
    };
  };
  const stores = inventoryBizNos.map(storeRow);
  // 검색 결과의 이름과 주소를 재사용합니다. 누락 매장의 수량을 임의로 만들거나 재요청하지 않습니다.
  const missingStores = includeRequestedStoresWithoutQty ? [] :
    summary.unknownStoreCodes.filter((code) => !quantities.has(code)).map(storeRow);

  return {
    keyword,
    pluCd: resolved.pluCd,
    productCandidates: resolved.products,
    selectionReason: resolved.selectionReason,
    location:
      typeof latitude === 'number' && typeof longitude === 'number'
        ? { latitude, longitude }
        : null,
    storeFilters: {
      storeKeyword,
      appliedStoreKeyword,
      area1,
      area2,
      service24h,
      storeLimit,
      directBizNos: normalizedBizNos,
    },
    nearbyStores: {
      totalCount: nearbyTotalCount,
      stores: nearbyStores,
    },
    inventory: {
      goodsInfo: stockResult.storeGoodsInfo || null,
      summary,
      count: stores.length,
      stores,
      missingStores,
    },
  };
}

/** 매장 목록에 정보가 충분하면 상세 호출을 생략하고 남은 요청도 한 번에 네 개로 제한합니다. */
async function resolveStoreDetails(
  codes: string[],
  nearby: Map<string, Emart24Store>,
  options: RequestOptions,
  timeout: number,
) {
  type Info = NonNullable<Awaited<ReturnType<typeof fetchEmart24StoreDetail>>['storeInfo']>;
  const details = new Map<string, Info>();
  const requested = codes.filter((code) => {
    const store = nearby.get(code);
    return !(store?.storeName && store.address && store.phone);
  });
  const deadline = Date.now() + timeout;
  const queue = requested.values();
  let blocked = false;
  await Promise.all(
    Array.from({ length: Math.min(4, requested.length) }, async () => {
      for (const code of queue) {
        const remaining = deadline - Date.now();
        if (blocked || remaining <= 0) break;
        try {
          const result = await fetchEmart24StoreDetail(code, { ...options, timeout: remaining });
          if (result.storeInfo) details.set(code, result.storeInfo);
        } catch (error) {
          // 거절된 뒤에는 이미 진행 중인 요청만 마치고 대기 중인 점포를 건너뜁니다.
          const status = error instanceof HttpError ? error.status :
            error instanceof ServiceError ? error.upstreamStatus ?? error.status : undefined;
          if (status === 401 || status === 403 || status === 429) blocked = true;
          // 상세 정보 오류가 이미 조회된 재고 수량을 지우지 않도록 매장 목록의 값을 사용합니다.
        }
      }
    }),
  );
  return details;
}
