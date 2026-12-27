import { fetchProviderJson } from '../../utils/providerJson.js';
import type {
  OpinetAroundStationsResult,
  OpinetAveragePrice,
  OpinetAveragePricesResult,
  OpinetFuelCode,
  OpinetLowestStationsResult,
  OpinetSort,
  OpinetStationDetail,
  OpinetStationDetailResult,
  OpinetStationSummary,
} from './types.js';
import { resolveOpinetLocation } from './location.js';

const OPINET_API_BASE_URL = 'https://www.opinet.co.kr/api';
const OPINET_SOURCE = '한국석유공사 오피넷';
const DEFAULT_TIMEOUT_MS = 10000;

const FUEL_CODES = new Set(['B027', 'D047', 'B034', 'C004', 'K015']);

const BRAND_NAMES: Record<string, string> = {
  SKE: 'SK에너지',
  GSC: 'GS칼텍스',
  HDO: '현대오일뱅크',
  SOL: 'S-OIL',
  RTE: '자영알뜰',
  RTX: '고속도로알뜰',
  NHO: '농협알뜰',
  ETC: '자가상표',
  E1G: 'E1',
  SKG: 'SK가스',
};

interface OpinetClientOptions {
  region?: string;
  localStations?: import('./types.js').OpinetLocalStations;
  localAverage?: import('./types.js').OpinetLocalAverage;
  apiKey?: string;
  googleMapsApiKey?: string;
  kakaoRestApiKey?: string;
  naverClientId?: string;
  naverClientSecret?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface OpinetEnvelope {
  RESULT?: {
    OIL?: unknown;
  };
  OIL?: unknown;
}

function getProcessEnvValue(name: string): string | undefined {
  /* c8 ignore next -- Worker 런타임은 bindings로 키를 주입합니다. */
  return typeof process !== 'undefined' ? process.env[name] : undefined;
}

function requireApiKey(apiKey: string | undefined, local = false): string {
  const resolved = apiKey?.trim() || getProcessEnvValue('OPINET_API_KEY')?.trim();
  if (!resolved) {
    const hint = local ? ' 시도 한 곳의 공시는 CLI --region 서울 또는 MCP region=서울로 키 없이 조회할 수 있습니다. 주변 검색에는 좌표를 사용하세요.' : '';
    throw new Error('OPINET_API_KEY 환경 변수가 필요합니다. daiso setup opinet으로 설정하세요.' + hint);
  }
  return resolved;
}

export function normalizeFuelCode(
  value: string | undefined,
  fallback: OpinetFuelCode = 'B027',
): OpinetFuelCode {
  const normalized = (value || fallback).trim().toUpperCase();
  if (!FUEL_CODES.has(normalized)) {
    throw new Error('fuelCode는 B027, D047, B034, C004, K015 중 하나여야 합니다.');
  }
  return normalized as OpinetFuelCode;
}

export function normalizeOpinetSort(value: string | undefined): OpinetSort {
  return value === 'distance' || value === '2' ? 'distance' : 'price';
}

function toOpinetSortCode(sort: OpinetSort): '1' | '2' {
  return sort === 'distance' ? '2' : '1';
}

function toNumber(value: unknown): number | null {
  // 공백이나 배열, 불리언을 0원 또는 거리 0m로 변환하지 않습니다.
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value.trim())))
    return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function toStringValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function toBooleanYn(value: unknown): boolean | undefined {
  const normalized = toStringValue(value).toUpperCase();
  if (normalized === 'Y') {
    return true;
  }
  if (normalized === 'N') {
    return false;
  }
  return undefined;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.map(asRecord);
  }
  if (value && typeof value === 'object') {
    return [asRecord(value)];
  }
  return [];
}

function unwrapOil(payload: OpinetEnvelope): Record<string, unknown>[] {
  return asArray(payload.RESULT?.OIL ?? payload.OIL);
}

async function fetchOpinetJson(
  path: string,
  params: Record<string, string>,
  options: OpinetClientOptions,
) {
  const url = new URL(`${OPINET_API_BASE_URL}/${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  url.searchParams.set('out', 'json');
  const apiKey = requireApiKey(options.apiKey, !!options.localStations);
  url.searchParams.set('certkey', apiKey);

  const parsed = await fetchProviderJson<OpinetEnvelope>('오피넷', url, {
    fetchImpl: options.fetchImpl,
    timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  });
  const oil = parsed?.RESULT?.OIL ?? parsed?.OIL;
  if (!parsed || oil === undefined || oil === null || typeof oil !== 'object')
    throw new Error('오피넷 API 응답이 올바르지 않습니다.');

  return parsed;
}

function normalizeStationSummary(row: Record<string, unknown>): OpinetStationSummary {
  const brandCode = toStringValue(row.POLL_DIV_CD || row.POLL_DIV_CO);
  return {
    stationId: toStringValue(row.UNI_ID),
    brandCode,
    brandName: BRAND_NAMES[brandCode] || brandCode,
    name: toStringValue(row.OS_NM),
    price: toNumber(row.PRICE),
    distanceMeters: toNumber(row.DISTANCE),
    address: toStringValue(row.VAN_ADR) || undefined,
    roadAddress: toStringValue(row.NEW_ADR) || undefined,
    katecX: toNumber(row.GIS_X_COOR),
    katecY: toNumber(row.GIS_Y_COOR),
    raw: row,
  };
}

function normalizeAveragePrice(row: Record<string, unknown>): OpinetAveragePrice {
  return {
    tradeDate: toStringValue(row.TRADE_DT),
    productCode: toStringValue(row.PRODCD),
    productName: toStringValue(row.PRODNM),
    price: toNumber(row.PRICE),
    diff: toStringValue(row.DIFF),
    raw: row,
  };
}

function normalizeStationDetail(row: Record<string, unknown>): OpinetStationDetail {
  const summary = normalizeStationSummary(row);
  const prices = asArray(row.OIL_PRICE).map((priceRow) => ({
    productCode: toStringValue(priceRow.PRODCD),
    price: toNumber(priceRow.PRICE),
    tradeDate: toStringValue(priceRow.TRADE_DT),
    tradeTime: toStringValue(priceRow.TRADE_TM),
    raw: priceRow,
  }));

  return {
    ...summary,
    phone: toStringValue(row.TEL) || undefined,
    areaCode: toStringValue(row.SIGUNCD) || undefined,
    lpgType: toStringValue(row.LPG_YN) || undefined,
    hasMaintenance: toBooleanYn(row.MAINT_YN),
    hasCarWash: toBooleanYn(row.CAR_WASH_YN),
    hasConvenienceStore: toBooleanYn(row.CVS_YN),
    isKpetroCertified: toBooleanYn(row.KPETRO_YN),
    prices,
  };
}

export async function fetchOpinetAveragePrices(
  options: OpinetClientOptions = {},
): Promise<OpinetAveragePricesResult> {
  // 인증 요청 실패나 한도 응답은 웹 자료로 덮어쓰지 않습니다.
  if (options.localAverage && !options.apiKey && !getProcessEnvValue('OPINET_API_KEY')) {
    return options.localAverage(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  }
  const payload = await fetchOpinetJson('avgAllPrice.do', {}, options);
  const prices = unwrapOil(payload).map(normalizeAveragePrice);
  return {
    provider: 'opinet',
    source: OPINET_SOURCE,
    fetchedAt: new Date().toISOString(),
    count: prices.length,
    prices,
  };
}

export async function fetchOpinetLowestStations(
  params: {
    fuelCode?: string;
    areaCode?: string;
    count?: number;
  },
  options: OpinetClientOptions = {},
): Promise<OpinetLowestStationsResult> {
  const fuelCode = normalizeFuelCode(params.fuelCode);
  const count = Math.min(Math.max(Math.trunc(params.count ?? 10), 1), 20);
  if (options.localStations && options.region !== undefined) {
    if (params.areaCode) throw new Error('region과 areaCode를 함께 사용할 수 없습니다.');
    return options.localStations.lowest(options.region, fuelCode, count, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  }
  const apiParams: Record<string, string> = {
    prodcd: fuelCode,
    cnt: String(count),
  };
  const areaCode = params.areaCode?.trim();
  if (areaCode) {
    apiParams.area = areaCode;
  }

  const payload = await fetchOpinetJson('lowTop10.do', apiParams, options);
  const stations = unwrapOil(payload).map(normalizeStationSummary);
  return {
    provider: 'opinet',
    source: OPINET_SOURCE,
    fetchedAt: new Date().toISOString(),
    fuelCode,
    areaCode: areaCode || null,
    count: stations.length,
    stations,
  };
}

export async function fetchOpinetStationsAround(
  params: {
    x?: number;
    y?: number;
    latitude?: number;
    longitude?: number;
    location?: string;
    radiusMeters?: number;
    fuelCode?: string;
    sort?: string;
  },
  options: OpinetClientOptions = {},
): Promise<OpinetAroundStationsResult> {
  const radiusMeters = Math.min(Math.max(Math.trunc(params.radiusMeters ?? 3000), 100), 5000);
  const sort = normalizeOpinetSort(params.sort);
  if (options.localStations && options.region !== undefined) {
    // 위치명과 정밀 좌표를 보내지 않고 지정된 시도 공시에서 거리를 계산합니다.
    if (params.location?.trim()) throw new Error('지역별 공시에서는 위치명 대신 좌표를 입력하세요.');
    const code = normalizeFuelCode(params.fuelCode);
    const location = await resolveOpinetLocation(params);
    return options.localStations.around(
      options.region, code, location, radiusMeters, sort, options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );
  }
  // 조회할 수 없는 요청의 위치명을 카카오나 네이버에 먼저 보내지 않습니다.
  const apiKey = requireApiKey(options.apiKey, !!options.localStations);
  const fuelCode = normalizeFuelCode(params.fuelCode);
  const resolvedLocation = await resolveOpinetLocation(params, {
    kakaoRestApiKey: options.kakaoRestApiKey,
    naverClientId: options.naverClientId,
    naverClientSecret: options.naverClientSecret,
    timeoutMs: options.timeoutMs,
    fetchImpl: options.fetchImpl,
  });
  const payload = await fetchOpinetJson(
    'aroundAll.do',
    {
      x: String(resolvedLocation.katec.x),
      y: String(resolvedLocation.katec.y),
      radius: String(radiusMeters),
      prodcd: fuelCode,
      sort: toOpinetSortCode(sort),
    },
    { ...options, apiKey },
  );
  const stations = unwrapOil(payload).map(normalizeStationSummary);
  return {
    provider: 'opinet',
    source: OPINET_SOURCE,
    fetchedAt: new Date().toISOString(),
    fuelCode,
    radiusMeters,
    sort,
    katec: resolvedLocation.katec,
    location: {
      latitude: resolvedLocation.latitude,
      longitude: resolvedLocation.longitude,
      location: resolvedLocation.location,
      formattedAddress: resolvedLocation.formattedAddress,
      geocodeUsed: resolvedLocation.geocodeUsed,
      inputType: resolvedLocation.inputType,
    },
    count: stations.length,
    stations,
  };
}

export async function fetchOpinetStationDetail(
  stationId: string,
  options: OpinetClientOptions = {},
): Promise<OpinetStationDetailResult> {
  const id = stationId.trim();
  if (!id) {
    throw new Error('주유소 ID를 입력해주세요.');
  }

  if (options.localStations && options.region !== undefined) {
    return options.localStations.detail(options.region, id, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  }
  const payload = await fetchOpinetJson('detailById.do', { id }, options);
  const rows = unwrapOil(payload);
  const matches = rows.filter((row) => toStringValue(row.UNI_ID) === id);
  // 요청과 다른 주유소의 가격이나 여러 행 중 임의의 가격을 보여 주지 않습니다.
  if (rows.length && matches.length !== 1)
    throw new Error('오피넷 응답에서 요청한 주유소 ID를 하나로 확인할 수 없습니다.');
  const station = matches.length ? normalizeStationDetail(matches[0]) : null;
  return {
    provider: 'opinet',
    source: OPINET_SOURCE,
    fetchedAt: new Date().toISOString(),
    station,
  };
}
