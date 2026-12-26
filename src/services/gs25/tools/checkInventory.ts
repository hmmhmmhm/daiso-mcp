import { selectGs25InventoryProduct } from '../productSelection.js';
import type { ConvenienceTransportOptions } from '../../../utils/convenienceTransport.js';
import { validKoreanCoordinates, type GeocodeOptions } from '../../../utils/geocode.js';
import { ServiceError } from '../../../core/errors.js';
/**
 * GS25 재고 확인 도구
 */
/* c8 ignore start */

import * as z from 'zod';
import type { McpToolResponse, ToolRegistration } from '../../../core/types.js';
import {
  attachDistanceToGs25Stores,
  fetchGs25SearchProducts,
  fetchGs25Stores,
  filterGs25StoresByKeyword,
  geocodeGs25Address,
  selectGs25StoresForKeyword,
  sortGs25Stores,
} from '../client.js';

function getProcessEnvValue(name: string): string | undefined {
  return typeof process !== 'undefined' ? process.env[name] : undefined;
}

interface CheckInventoryArgs extends ConvenienceTransportOptions {
  keyword: string;
  itemCode?: string;
  latitude?: number;
  longitude?: number;
  storeKeyword?: string;
  serviceCode?: string;
  storeLimit?: number;
  timeoutMs?: number;
  googleMapsApiKey?: string;
  kakaoRestApiKey?: string;
  naverClientId?: string;
  naverClientSecret?: string;
  zyteApiKey?: string;
  apiKey?: string;
  gs25StockFetch?: typeof fetch;
  prepareInventory?: () => Promise<typeof fetch | undefined>;
}

async function checkInventory(input: CheckInventoryArgs): Promise<McpToolResponse> {
  const {
    keyword,
    itemCode: providedItemCode,
    latitude,
    longitude,
    storeKeyword = '',
    serviceCode = '01',
    storeLimit = 20,
    timeoutMs = 20000,
    googleMapsApiKey = getProcessEnvValue('GOOGLE_MAPS_API_KEY'),
    zyteApiKey = getProcessEnvValue('ZYTE_API_KEY'),
    apiKey = getProcessEnvValue('GS25_API_KEY'),
  } = input;

  if (!keyword || keyword.trim().length === 0) {
    throw new Error('상품 검색어(keyword)를 입력해주세요.');
  }

  const args = input.prepareInventory
    ? { ...input, gs25StockFetch: await input.prepareInventory() }
    : input;
  let resolvedLatitude = latitude;
  let resolvedLongitude = longitude;
  let geocodeUsed = false;
  let itemCodeUsed = false;
  let resolvedItemCode: string | null = null;

  // 좌표가 없고 storeKeyword가 있으면 지오코딩 시도
  if (
    (typeof resolvedLatitude !== 'number' || typeof resolvedLongitude !== 'number') &&
    storeKeyword.trim().length > 0
  ) {
    const baseStores = await fetchGs25Stores(
      {
        serviceCode,
      },
      {
        ...args,
        timeout: timeoutMs,
        zyteApiKey,
        apiKey,
      },
    );
    const candidates = filterGs25StoresByKeyword(baseStores.stores, storeKeyword);
    const firstStore =
      candidates.find((store) => validKoreanCoordinates(store.latitude, store.longitude)) ||
      candidates.find((store) => store.address.trim().length > 0);
    if (firstStore && validKoreanCoordinates(firstStore.latitude, firstStore.longitude)) {
      resolvedLatitude = firstStore.latitude;
      resolvedLongitude = firstStore.longitude;
    } else if (firstStore?.address.trim()) {
      const geocoded = await geocodeGs25Address(firstStore.address, {
        ...args,
        timeout: timeoutMs,
        googleMapsApiKey,
      });
      if (geocoded) {
        resolvedLatitude = geocoded.latitude;
        resolvedLongitude = geocoded.longitude;
        geocodeUsed = true;
      }
    }
  }

  // 카탈로그에 지역 매장이 없거나 주소 변환이 실패하면 지역 자체를 검색합니다.
  if (storeKeyword.trim() && !validKoreanCoordinates(resolvedLatitude ?? NaN, resolvedLongitude ?? NaN) &&
      typeof latitude !== 'number' && typeof longitude !== 'number') {
    const geocoded = await geocodeGs25Address(storeKeyword, { ...args, timeout: timeoutMs, googleMapsApiKey });
    if (geocoded) {
      resolvedLatitude = geocoded.latitude;
      resolvedLongitude = geocoded.longitude;
      geocodeUsed = true;
    }
  }

  if (storeKeyword.trim() && !validKoreanCoordinates(resolvedLatitude ?? NaN, resolvedLongitude ?? NaN))
    throw new ServiceError('GS25_LOCATION_UNRESOLVED',
      '요청한 지역의 위치를 확인하지 못했습니다. 좌표를 지정하거나 잠시 후 다시 조회해주세요.', 503, true);

  // 지역 요청이 없고 좌표가 없으면 기본 좌표 (서울 강남) 사용
  // itemCode 기반 재고 조회는 좌표가 필수
  if (typeof resolvedLatitude !== 'number' || typeof resolvedLongitude !== 'number') {
    resolvedLatitude = 37.4979;
    resolvedLongitude = 127.0276;
  }

  let stockResult: {
    totalCount: number;
    stores: Awaited<ReturnType<typeof fetchGs25Stores>>['stores'];
  };
  let firstProduct: Awaited<ReturnType<typeof fetchGs25SearchProducts>>[number] | undefined;

  // itemCode가 직접 제공된 경우 totalSearch 단계 건너뛰기
  if (providedItemCode && providedItemCode.trim().length > 0) {
    resolvedItemCode = providedItemCode.trim();
    itemCodeUsed = true;

    stockResult = await fetchGs25Stores(
      {
        serviceCode,
        itemCode: resolvedItemCode,
        realTimeStockYn: 'Y',
        latitude: resolvedLatitude,
        longitude: resolvedLongitude,
        useCache: false,
      },
      {
        ...args,
        timeout: timeoutMs,
        zyteApiKey,
        apiKey,
      },
    );
  } else {
    // itemCode가 없으면 totalSearch API로 키워드 → itemCode 변환
    const searchProducts = await fetchGs25SearchProducts(keyword, {
      ...args,
      timeout: timeoutMs,
      zyteApiKey,
    });
    firstProduct = selectGs25InventoryProduct(searchProducts, keyword);

    if (firstProduct) {
      resolvedItemCode = firstProduct.itemCode;
      itemCodeUsed = true;

      stockResult = await fetchGs25Stores(
        {
          serviceCode,
          itemCode: resolvedItemCode,
          realTimeStockYn: 'Y',
          latitude: resolvedLatitude,
          longitude: resolvedLongitude,
          useCache: false,
        },
        {
          ...args,
          timeout: timeoutMs,
          zyteApiKey,
          apiKey,
        },
      );
    } else {
      // itemCode가 없으면 기존 keyword 방식 fallback
      stockResult = await fetchGs25Stores(
        {
          serviceCode,
          keyword,
          realTimeStockYn: 'Y',
          latitude: resolvedLatitude,
          longitude: resolvedLongitude,
          useCache: false,
        },
        {
          ...args,
          timeout: timeoutMs,
          zyteApiKey,
          apiKey,
        },
      );
    }
  }

  const selectedByStoreKeyword = selectGs25StoresForKeyword(stockResult.stores, storeKeyword, {
    relaxWhenEmpty: typeof resolvedLatitude === 'number' && typeof resolvedLongitude === 'number',
  });
  const filteredByStoreKeyword = selectedByStoreKeyword.stores;
  const withDistance = attachDistanceToGs25Stores(
    filteredByStoreKeyword,
    resolvedLatitude,
    resolvedLongitude,
  );
  const stores = sortGs25Stores(withDistance).slice(0, storeLimit);

  const totalInStockCount = filteredByStoreKeyword.filter(
    (item) => (item.realStockQuantity ?? 0) > 0,
  ).length;
  const knownStockStores = filteredByStoreKeyword.filter((item) => item.realStockQuantity !== null);
  const unknownStockStoreCount = filteredByStoreKeyword.length - knownStockStores.length;
  const totalStockQuantity = knownStockStores.length === 0 ? null : knownStockStores.reduce(
    (sum, item) => sum + Math.max(item.realStockQuantity ?? 0, 0),
    0,
  );

  // searchProducts에서 상품 정보 사용
  const firstProductName = firstProduct?.itemName || firstProduct?.shortItemName || null;
  const firstProductPrice =
    filteredByStoreKeyword.find((item) => item.searchItemSellPrice !== null)?.searchItemSellPrice ??
    null;

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(
          {
            serviceCode,
            keyword,
            itemCodeUsed,
            itemCode: resolvedItemCode,
            storeKeyword,
            geocodeUsed,
            filterRelaxed: selectedByStoreKeyword.filterRelaxed,
            ...(unknownStockStoreCount > 0 ? { note: `수량 미확인 매장 ${unknownStockStoreCount}곳은 재고 합계에 포함되지 않습니다. 수량이 null이면 isSoldOut=false여도 재고 유무를 알 수 없습니다.` } : {}),
            location: {
              latitude: resolvedLatitude,
              longitude: resolvedLongitude,
            },
            product: {
              name: firstProductName,
              sellPrice: firstProductPrice,
              imageUrl: firstProduct?.imageUrl || null,
              rating: firstProduct?.rating || null,
            },
            inventory: {
              totalStoreCount: stockResult.totalCount,
              matchedStoreCount: filteredByStoreKeyword.length,
              inStockStoreCount: totalInStockCount,
              totalStockQuantity,
              unknownStockStoreCount,
              count: stores.length,
              stores,
            },
          },
          null,
          2,
        ),
      },
    ],
  };
}

export function createCheckInventoryTool(
  googleMapsApiKey?: string,
  zyteApiKey?: string,
  apiKey?: string,
  geocodeOptions: GeocodeOptions & ConvenienceTransportOptions &
    Pick<CheckInventoryArgs, 'gs25StockFetch' | 'prepareInventory'> = {},
): ToolRegistration {
  return {
    name: 'gs25_check_inventory',
    metadata: {
      title: 'GS25 재고 확인',
      description: '상품 키워드 기준으로 GS25 매장별 재고를 조회합니다.',
      inputSchema: {
        keyword: z.string().describe('상품 검색어 (예: 오감자, 삼각김밥, 커피)'),
        itemCode: z
          .string()
          .optional()
          .describe(
            '상품 코드 (gs25_search_products로 조회한 정확한 코드, 제공 시 keyword 검색 건너뜀)',
          ),
        latitude: z
          .number()
          .optional()
          .describe('위도 (선택, 미입력 시 storeKeyword 지오코딩 시도)'),
        longitude: z
          .number()
          .optional()
          .describe('경도 (선택, 미입력 시 storeKeyword 지오코딩 시도)'),
        storeKeyword: z
          .string()
          .optional()
          .describe('매장명/주소 키워드 필터 (예: 강남, 안산 중앙역)'),
        serviceCode: z.string().optional().default('01').describe('서비스 코드 (기본값: 01=GS25)'),
        storeLimit: z.number().optional().default(20).describe('반환할 매장 수 (기본값: 20)'),
        timeoutMs: z
          .number()
          .optional()
          .default(20000)
          .describe('요청 제한 시간(ms, 기본값: 20000)'),
      },
    },
    handler: ((args: CheckInventoryArgs) =>
      checkInventory({
        ...args,
        ...geocodeOptions,
        googleMapsApiKey: args.googleMapsApiKey || googleMapsApiKey,
        zyteApiKey: args.zyteApiKey || zyteApiKey,
        apiKey: args.apiKey || apiKey,
      })) as (args: unknown) => Promise<McpToolResponse>,
  };
}
/* c8 ignore stop */
