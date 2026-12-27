/** 서울시 인허가 자료에서 상호를 대조합니다. 좌표와 검색어는 기기 안에서만 사용합니다. */
import * as z from 'zod';
import { calculateDistanceM } from '../utils/distance.js';
import { clean, coords, license, normalized, readSheet, site } from './seoulOpenData.js';

const id = 'OA-16070';
const radius = 3000;
const invalid = '서울시 건강기능식품 일반판매업 인허가 자료를 확인하지 못했습니다.';
const row = license.extend({
  UPDATEDT: z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
});
const coordinate = z.union([
  z.number(),
  z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .transform(Number),
]);

export const seoulStoreQuery = z
  .object({
    keyword: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[^\p{Cc}\p{Cf}\p{Cs}]+$/u)
      .optional(),
    latitude: coordinate.pipe(z.number().min(37.4).max(37.72)).optional(),
    longitude: coordinate.pipe(z.number().min(126.75).max(127.2)).optional(),
    pageIdx: z.coerce.number().int().min(1).max(1).default(1),
    limit: z.coerce.number().int().min(1).max(20).default(20),
    timeoutMs: z.coerce.number().int().min(1).max(120000).default(15000),
  })
  .refine(({ keyword, latitude, longitude }) =>
    latitude === undefined ? longitude === undefined && !!keyword : longitude !== undefined,
  );

type Query = z.infer<typeof seoulStoreQuery>;
type License = z.infer<typeof row>;

function branchName(value: string) {
  const name = clean(value);
  const match = /^(?:(?:씨제이|CJ)\s*)?올리브영\s*(?:\(주\)\s*)?(?:올리브영\s*)?(.+)$/iu.exec(name);
  if (!match || !/(?:점|타운|스퀘어|성수)$/.test(name) || /올리브\s*베러/.test(name)) return;
  return match[1].trim();
}

function branch(info: License, query: Query, terms: string[]) {
  if (info.TRDSTATEGBN !== '01' || info.DTLSTATEGBN !== '01' || info.DCBYMD) return;
  const storeName = branchName(info.BPLCNM);
  const address = clean(info.RDNWHLADDR) || clean(info.SITEWHLADDR);
  if (!storeName || !address.startsWith('서울특별시 ')) return;
  const fields = [normalized('올리브영' + storeName), normalized(address)];
  if (!terms.every((term) => fields.some((field) => field.includes(term)))) return;
  const { latitude, longitude } = coords(info.X, info.Y);
  let distanceM: number | null = null;
  if (query.latitude !== undefined && query.longitude !== undefined) {
    if (latitude === null || longitude === null) return;
    distanceM = calculateDistanceM(query.latitude, query.longitude, latitude, longitude);
    if (distanceM > radius) return;
  }
  return {
    storeName,
    address,
    storeCode: null,
    latitude,
    longitude,
    distanceM,
    pickupYn: null,
    o2oRemainQuantity: null,
    licenseUpdatedAt: info.UPDATEDT,
  };
}

export async function seoulOliveyoung(query: Query, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(query.timeoutMs);
  const result = await readSheet(
    id,
    'BPLCNM',
    '올리브영',
    signal ? AbortSignal.any([signal, deadline]) : deadline,
    row,
    invalid,
  );
  const terms = query.keyword ? query.keyword.split(/\s+/).map(normalized) : [];
  const found = new Map<string, NonNullable<ReturnType<typeof branch>>>();
  for (const item of result.list) {
    const store = branch(item, query, terms);
    if (!store) continue;
    const key = normalized(store.storeName + '|' + store.address);
    const previous = found.get(key);
    if (!previous || previous.licenseUpdatedAt < store.licenseUpdatedAt) found.set(key, store);
  }
  const nearby = query.latitude !== undefined;
  const stores = [...found.values()]
    .sort(
      (a, b) =>
        (a.distanceM ?? 0) - (b.distanceM ?? 0) || a.storeName.localeCompare(b.storeName, 'ko'),
    )
    .slice(0, query.limit);
  const storeNotice = [
    '서울시 건강기능식품 일반판매업 인허가 자료에서 찾은 올리브영 매장 후보입니다.',
    nearby ? '좌표가 있는 곳만 직선거리 3km 이내로 표시합니다.' : '',
    result.partial ? '자료의 첫 1,000건만 확인했습니다.' : '',
    '일부 매장이 빠지거나 이전했을 수 있습니다. 현재 영업 여부와 픽업, 재고는 미확인입니다.',
  ]
    .filter(Boolean)
    .join(' ');
  return {
    storeSource: 'seoul_oa_16070',
    storeNotice,
    sourceUrl: `${site}/dataList/${id}/S/1/datasetView.do`,
    fetchedAt: new Date().toISOString(),
    partial: true,
    radiusM: nearby ? radius : null,
    totalCount: found.size,
    count: stores.length,
    stores,
  };
}
