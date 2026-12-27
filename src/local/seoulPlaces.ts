/** 서울 열린데이터광장 일반·휴게음식점 인허가 시트의 공개 검색을 사용합니다. */
import * as z from 'zod';
import type { LocalPlaces, NearbyPlace, PlaceCategory } from '../services/places/types.js';
import { clean, coords, license, normalized, readSheet, site } from './seoulOpenData.js';

const restaurant = 'OA-16094';
const cafe = 'OA-16095';
const invalid = '서울시 음식점 인허가 자료를 확인하지 못했습니다.';
const row = license.extend({ UPTAENM: z.string() });
type Row = z.infer<typeof row>;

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
    const result = await readSheet(id, field, term, signal, row, invalid);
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
