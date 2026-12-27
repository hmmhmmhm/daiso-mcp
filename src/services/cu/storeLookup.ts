/** 매장 검색에서 좌표 한쪽만 서울 기본값으로 대체하지 않도록 검사합니다. */
import { hasConvenienceRelay } from '../../utils/convenienceTransport.js';
import type { CuDirectoryResult } from './types.js';
import { validKoreanCoordinates } from '../../utils/geocode.js';
import { fetchCuStores, type CuRequestOptions } from './client.js';

export function validCuLocation(latitude?: number, longitude?: number) {
  return (
    (latitude === undefined && longitude === undefined) ||
    (latitude !== undefined &&
      longitude !== undefined &&
      validKoreanCoordinates(latitude, longitude))
  );
}

export class CuStoreInputError extends Error {
  constructor(
    readonly code: 'INVALID_COORDINATES' | 'INVALID_LIMIT',
    message: string,
  ) {
    super(message);
  }
}

interface CuStoreArgs {
  latitude?: number;
  longitude?: number;
  keyword?: string;
  limit?: number;
}

export async function lookupCuStores(args: CuStoreArgs, options: CuRequestOptions) {
  const { latitude, longitude, limit = 20 } = args;
  const keyword = args.keyword?.trim() ?? '';
  if (!validCuLocation(latitude, longitude)) {
    throw new CuStoreInputError('INVALID_COORDINATES', '국내 위도와 경도를 함께 입력해주세요.');
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new CuStoreInputError('INVALID_LIMIT', 'limit은 1부터 100까지의 정수로 입력해주세요.');
  }
  const direct = () => fetchCuStores({ latitude, longitude, searchWord: keyword }, options);
  const listed: CuDirectoryResult =
    options.localCuDirectory &&
    !hasConvenienceRelay(options) &&
    (latitude !== undefined || !keyword)
      ? await options.localCuDirectory(
          { latitude, longitude, keyword, limit, timeout: options.timeout ?? 15000 },
          direct,
        )
      : await direct();
  const page = { ...listed, stores: listed.stores.slice(0, limit) };
  const result =
    latitude === undefined &&
    keyword &&
    options.localCuDirectory?.enrichKeyword &&
    !hasConvenienceRelay(options) &&
    page.storeSource === 'official_website'
      ? await options.localCuDirectory.enrichKeyword(page)
      : page;
  const { stores } = result;
  const location =
    latitude === undefined || longitude === undefined ? null : { latitude, longitude };
  const locationSource = location ? 'coordinates' : keyword ? 'store_keyword' : 'default_seoul';
  return {
    location,
    locationSource,
    keyword,
    ...result,
    count: stores.length,
    stores,
  };
}
