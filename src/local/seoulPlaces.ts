/** 서울 열린데이터광장 일반·휴게음식점 인허가 시트의 공개 검색을 사용합니다. */
import proj4 from 'proj4';
import * as z from 'zod';
import type { LocalPlaces, NearbyPlace, PlaceCategory } from '../services/places/types.js';
import { HttpError } from '../utils/http.js';
import { publicText } from '../utils/publicText.js';

const site = 'https://data.seoul.go.kr';
const restaurant = 'OA-16094';
const cafe = 'OA-16095';
const invalid = '서울시 음식점 인허가 자료를 확인하지 못했습니다.';
const tm =
  '+proj=tmerc +lat_0=38 +lon_0=127.002890277778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +towgs84=-145.907,505.034,685.756,-1.162,2.347,1.592,6.342 +units=m +no_defs';

const row = z.object({
  BPLCNM: z.string(),
  SITEWHLADDR: z.string(),
  RDNWHLADDR: z.string(),
  TRDSTATEGBN: z.string(),
  DTLSTATEGBN: z.string(),
  DCBYMD: z.string(),
  UPTAENM: z.string(),
  X: z.string(),
  Y: z.string(),
});
type Row = z.infer<typeof row>;
const empty = z.strictObject({ result: z.literal('ok'), list: z.tuple([]) });
const sheet = z.object({
  result: z.literal('ok'),
  page: z.object({
    pageNo: z.literal(1),
    totalCount: z.int().nonnegative(),
    listCount: z.int().nonnegative(),
  }),
  list: z.array(row).max(1000),
});

// 시트의 따옴표 없는 필드명과 마지막 쉼표만 정규화합니다. 문자열은 해석하거나 실행하지 않습니다.
function parseSheet(text: string) {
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
  return { list, partial: list.length < page.totalCount };
}

function coords(x: string, y: string) {
  if ([x, y].every((n) => /^\d{6}(?:\.\d+)?$/.test(n))) {
    const [longitude, latitude] = proj4(tm, 'EPSG:4326', [Number(x), Number(y)]);
    if (latitude > 37.4 && latitude < 37.72 && longitude > 126.75 && longitude < 127.2)
      return { latitude: +latitude.toFixed(5), longitude: +longitude.toFixed(5) };
  }
  return { latitude: null, longitude: null };
}

function clean(value: string) {
  if (value === 'null' || value.length > 250 || /[<>\p{Cc}\p{Cf}]/u.test(value)) return '';
  return value.replaceAll('&amp;', '&').trim();
}

const normalized = (s: string) => s.replace(/\s/g, '').toUpperCase();

function place(info: Row, category: PlaceCategory, terms: string[]): NearbyPlace | undefined {
  if (info.TRDSTATEGBN !== '01' || info.DTLSTATEGBN !== '01' || info.DCBYMD) return;
  const name = clean(info.BPLCNM);
  const address = clean(info.SITEWHLADDR);
  const roadAddress = clean(info.RDNWHLADDR);
  const kind = clean(info.UPTAENM);
  if (!name || !kind || !/^서울특별시 /.test(roadAddress || address)) return;
  if (category === 'cafe' && !/커피숍|다방|카페/.test(kind)) return;
  if (category === 'dessert' && !/아이스크림|떡카페|과자|디저트|빙수|케이크/.test(kind + name))
    return;
  const fields = [name, address, roadAddress, kind].map(normalized);
  if (!terms.every((term) => fields.some((s) => s.includes(term)))) return;
  return {
    name,
    address,
    roadAddress,
    phone: '',
    category: kind,
    ...coords(info.X, info.Y),
    raw: {},
  };
}

async function readSheet(id: string, field: string, term: string, signal: AbortSignal) {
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
    return parseSheet(await publicText(response, 3 * 1024 * 1024, invalid));
  } catch (error) {
    const status = error instanceof HttpError ? ` (HTTP ${error.status})` : '';
    throw new Error(invalid + status);
  }
}

export const searchSeoulPlaces: LocalPlaces = async (args) => {
  if (args.sort === 'comment')
    throw new Error('서울시 인허가 자료는 리뷰 순으로 정렬할 수 없습니다.');
  const category = args.category ?? 'all';
  const location = args.location?.trim() ?? '';
  const keyword = args.keyword?.trim() ?? '';
  if (keyword.length > 40 || /[<>\p{Cc}\p{Cf}]/u.test(keyword))
    throw new Error('추가 검색어는 40자 이내로 입력하세요.');
  const query = [location, keyword].filter(Boolean).join(' ');
  const term = location || keyword;
  if (!/^[가-힣a-zA-Z0-9][가-힣a-zA-Z0-9 .()-]{1,39}$/.test(term) || normalized(term).length < 2)
    throw new Error('서울시 검색에는 상호, 동 이름이나 도로명 2~40자를 입력하세요.');
  const field = /[동구읍면리]$/.test(location)
    ? 'SITEWHLADDR'
    : /[로길]$/.test(location)
      ? 'RDNWHLADDR'
      : 'BPLCNM';
  const terms = [location, keyword].filter(Boolean).map(normalized);
  const ids =
    category === 'all'
      ? [cafe, restaurant]
      : [category === 'food' || category === 'restaurant' ? restaurant : cafe];
  const found = new Map<string, NearbyPlace>();
  const signal = AbortSignal.timeout(args.timeoutMs ?? 10000);
  let partial = false;
  for (const id of ids) {
    const result = await readSheet(id, field, term, signal);
    if (result.partial) partial = true;
    for (const item of result.list) {
      const p = place(item, category, terms);
      if (p) found.set(JSON.stringify([p.name, p.roadAddress || p.address]), p);
    }
  }
  const requested = args.limit ?? 5;
  const limit = Number.isFinite(requested) ? Math.min(5, Math.max(1, Math.trunc(requested))) : 5;
  const places = [...found.values()].slice(0, limit);
  const note =
    '서울시 일반·휴게음식점 인허가 자료에서 상호·주소를 검색했습니다. 영업 신고가 유지된 곳으로, 현재 영업 여부와 거리는 미확인입니다.';
  return {
    provider: 'seoulOpenData',
    sourceUrls: ids.map((id) => `${site}/dataList/${id}/S/1/datasetView.do`),
    fetchedAt: new Date().toISOString(),
    notice: partial ? note + ' 자료별 첫 1,000건만 확인했습니다. 검색어를 좁혀 보세요.' : note,
    partial,
    searchMode: 'keyword',
    location,
    query,
    category,
    totalCount: found.size,
    count: places.length,
    places,
  };
};
