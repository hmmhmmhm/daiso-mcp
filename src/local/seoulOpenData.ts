/** 서울 열린데이터광장의 인허가 시트는 자료별로 필요한 열을 검증합니다. */
import proj4 from 'proj4';
import * as z from 'zod';
import { HttpError } from '../utils/http.js';
import { publicText } from '../utils/publicText.js';

export const site = 'https://data.seoul.go.kr';
const tm =
  '+proj=tmerc +lat_0=38 +lon_0=127.002890277778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +towgs84=-145.907,505.034,685.756,-1.162,2.347,1.592,6.342 +units=m +no_defs';

export const license = z.object({
  BPLCNM: z.string(),
  SITEWHLADDR: z.string(),
  RDNWHLADDR: z.string(),
  TRDSTATEGBN: z.string(),
  DTLSTATEGBN: z.string(),
  DCBYMD: z.string(),
  X: z.string(),
  Y: z.string(),
});
const empty = z.strictObject({ result: z.literal('ok'), list: z.tuple([]) });
const sheet = z.object({
  result: z.literal('ok'),
  page: z.object({
    pageNo: z.literal(1),
    totalCount: z.int().nonnegative(),
    listCount: z.int().nonnegative(),
  }),
  list: z.array(z.unknown()).max(1000),
});

// 시트의 따옴표 없는 필드명과 마지막 쉼표만 정규화합니다. 문자열은 해석하거나 실행하지 않습니다.
function parseSheet<T>(text: string, row: z.ZodType<T>, invalid: string) {
  const json = text.replace(
    /"(?:[^"\\]|\\.)*"|([,{]\s*)([A-Za-z_]\w*)\s*:|,(\s*\])/g,
    (value, prefix, key, end) => (key ? `${prefix}"${key}":` : end || value),
  );
  const data = JSON.parse(json);
  // 검색 결과가 없으면 페이지 자체가 생략됩니다. 1,000건을 넘기면 listCount가 전체 건수일 수 있습니다.
  if (empty.safeParse(data).success) return { list: [], partial: false };
  const { page, list } = sheet.parse(data);
  const capped = list.length === 1000 && page.listCount === page.totalCount;
  if (
    (!capped && list.length !== page.listCount) ||
    list.length > page.totalCount ||
    (!list.length && page.totalCount)
  )
    throw new Error(invalid);
  return { list: list.map((item) => row.parse(item)), partial: list.length < page.totalCount };
}

export function coords(x: string, y: string) {
  if ([x, y].every((n) => /^\d{6}(?:\.\d+)?$/.test(n))) {
    const [longitude, latitude] = proj4(tm, 'EPSG:4326', [Number(x), Number(y)]);
    if (latitude > 37.4 && latitude < 37.72 && longitude > 126.75 && longitude < 127.2)
      return { latitude: +latitude.toFixed(5), longitude: +longitude.toFixed(5) };
  }
  return { latitude: null, longitude: null };
}

export function clean(value: string) {
  if (value === 'null' || value.length > 250 || /[<>\p{Cc}\p{Cf}]/u.test(value)) return '';
  return value.replaceAll('&amp;', '&').trim();
}

export const normalized = (s: string) => s.replace(/\s/g, '').toUpperCase();

export async function readSheet<T>(
  id: string,
  field: string,
  term: string,
  signal: AbortSignal,
  row: z.ZodType<T>,
  invalid: string,
) {
  const endpoint = new URL('/dataList/dataView.do', site);
  endpoint.search = new URLSearchParams({
    onepagerow: '1000',
    srvType: 'S',
    infId: id,
    serviceKind: '0',
    pageNo: '1',
    ssUserId: 'SAMPLE_VIEW',
    filterCol: field,
    txtFilter: term,
  }).toString();
  try {
    const init = { credentials: 'omit', redirect: 'manual', signal } as const;
    const response = await fetch(endpoint, init);
    return parseSheet(await publicText(response, 3 * 1024 * 1024, invalid), row, invalid);
  } catch (error) {
    const status = error instanceof HttpError ? ` (HTTP ${error.status})` : '';
    throw new Error(invalid + status);
  }
}
