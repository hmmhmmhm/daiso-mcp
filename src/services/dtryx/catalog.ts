/**
 * 디트릭스 극장 카탈로그
 *
 * CGV·메가박스·롯데시네마와 같이 원본 목록 API 에서 극장을 가져와 한 시간 재사용합니다.
 * 목록 조회가 실패하면 내장 목록(`location.ts`)으로 대신해 시간표 조회가 계속되게 하고,
 * 같은 실패를 매 요청 반복하지 않도록 내장 목록을 짧게 재사용합니다.
 * 요청 사이에 진행 중인 조회 Promise 는 공유하지 않습니다.
 */

import { DTRYX_API } from './api.js';
import { fetchDtryxCinemaList } from './client.js';
import { DTRYX_CINEMAS } from './location.js';
import type { DtryxTransportOptions } from './transport.js';
import type { DtryxCinema, DtryxCinemaListItem } from './types.js';

const LIVE_TTL_MS = 60 * 60_000;
const FALLBACK_TTL_MS = 5 * 60_000;
/** 목록이 이보다 짧으면 원본 이상으로 보고 내장 목록을 씁니다. */
const MIN_LIVE_CINEMAS = 10;
export const DTRYX_CATALOG_TIMEOUT_MS = 5000;

/** 원본 `Region` 은 ISO 3166-2 코드입니다. 기존 `region` 검색과 맞추려고 광역명으로 바꿉니다. */
const REGION_NAMES: Readonly<Record<string, string>> = {
  'KR-11': '서울',
  'KR-26': '부산',
  'KR-27': '대구',
  'KR-28': '인천',
  'KR-29': '광주',
  'KR-30': '대전',
  'KR-31': '울산',
  'KR-41': '경기',
  'KR-42': '강원',
  'KR-43': '충북',
  'KR-44': '충남',
  'KR-45': '전북',
  'KR-46': '전남',
  'KR-47': '경북',
  'KR-48': '경남',
  'KR-49': '제주',
  'KR-50': '세종',
  'KR-51': '강원',
  'KR-52': '전북',
};

export interface DtryxCatalog {
  /** `live` 는 원본 목록, `builtin` 은 목록 조회 실패로 내장 목록을 쓴 경우입니다. */
  source: 'live' | 'builtin';
  cinemas: readonly DtryxCinema[];
}

let cached: { expiresAt: number; catalog: DtryxCatalog } | undefined;

export function clearDtryxCatalogCache(): void {
  cached = undefined;
}

type DtryxCinemaRow = DtryxCinemaListItem & { CinemaCd: string; BrandCd: string; CinemaNm: string };

function isCinemaRow(row: DtryxCinemaListItem): row is DtryxCinemaRow {
  return (
    typeof row.CinemaCd === 'string' &&
    /^\d{6}$/.test(row.CinemaCd) &&
    typeof row.BrandCd === 'string' &&
    /^[a-z][a-z0-9_-]{0,31}$/.test(row.BrandCd) &&
    typeof row.CinemaNm === 'string' &&
    row.CinemaNm.trim() !== '' &&
    row.BrandCd !== DTRYX_API.PLATFORM_BRAND_CODE &&
    row.CinemaCd !== DTRYX_API.PLATFORM_CINEMA_CODE
  );
}

/** 원본 목록 행을 카탈로그 항목으로 바꿉니다. 내장 목록에 있는 극장은 주소를 이어받습니다. */
export function toDtryxCinemas(rows: readonly DtryxCinemaListItem[]): DtryxCinema[] {
  const builtin = new Map(DTRYX_CINEMAS.map((cinema) => [cinema.cinemaCode, cinema]));
  const cinemas = new Map<string, DtryxCinema>();
  for (const row of rows.filter(isCinemaRow)) {
    const known = builtin.get(row.CinemaCd);
    cinemas.set(row.CinemaCd, {
      brandCode: row.BrandCd,
      cinemaCode: row.CinemaCd,
      cinemaName: row.CinemaNm.trim(),
      region: REGION_NAMES[String(row.Region)] ?? known?.region ?? '',
      address: known?.address ?? '',
    });
  }
  return [...cinemas.values()].sort((a, b) => a.cinemaCode.localeCompare(b.cinemaCode));
}

function remember(catalog: DtryxCatalog, ttl: number): DtryxCatalog {
  cached = { expiresAt: Date.now() + ttl, catalog };
  return catalog;
}

/** 캐시된 카탈로그를 돌려주고, 만료되었으면 원본 목록을 다시 조회합니다. */
export async function loadDtryxCatalog(
  options: DtryxTransportOptions,
  timeout = DTRYX_CATALOG_TIMEOUT_MS,
): Promise<DtryxCatalog> {
  if (cached && cached.expiresAt > Date.now()) return cached.catalog;
  try {
    const cinemas = toDtryxCinemas(await fetchDtryxCinemaList(options, timeout));
    if (cinemas.length < MIN_LIVE_CINEMAS)
      throw new Error('디트릭스 극장 목록이 비정상적으로 짧습니다.');
    return remember({ source: 'live', cinemas }, LIVE_TTL_MS);
  } catch {
    return remember({ source: 'builtin', cinemas: DTRYX_CINEMAS }, FALLBACK_TTL_MS);
  }
}
