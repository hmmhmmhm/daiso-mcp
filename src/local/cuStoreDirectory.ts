/** 포켓CU 연결 장애 시 서울시 공개 좌표로 찾은 후보를 CU 공식 매장 찾기에서 대조합니다. */
import { fetchCuStores } from '../services/cu/client.js';
import { CuConnectionError } from '../services/cu/upstreamError.js';
import type { CuLocalDirectory, CuStore, CuDirectoryResult } from '../services/cu/types.js';
import { calculateDistanceM } from '../utils/distance.js';

interface Candidate {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  distanceM: number;
}

const normalize = (value: string) => value.toUpperCase().replace(/\s+/g, '');
const unavailable =
  '서울시 자료와 CU 공식 웹에서 같은 매장을 확인하지 못했습니다. 매장명으로 검색하세요.';

/** 숫자 뒤의 건물번호, 부번과 도로명 차이를 무시하지 않습니다. */
function matches(store: CuStore, candidate: Pick<Candidate, 'name' | 'address'>) {
  const name = normalize(store.storeName).replace(/^CU|^씨유/, '');
  const address = store.address.match(
    /^서울(?:특별시|시)?\s+([가-힣]+구\s+\S+\s+\d+(?:-\d+)?)(?=[\s,(]|$)/,
  );
  return (
    !!store.storeCode &&
    name === candidate.name.replace(/^CU|^씨유/, '') &&
    !!address &&
    normalize(address[1]) === normalize(candidate.address)
  );
}

async function nearest(lat: number, lng: number, keyword: string) {
  const { default: source } = await import('./cu-seoul.json', { with: { type: 'json' } });
  const candidates: Candidate[] = [];
  const query = normalize(keyword);
  for (const [name, address, latitude, longitude] of source.stores as [
    string,
    string,
    number,
    number,
  ][]) {
    if (!name.includes(query) && !normalize('서울특별시 ' + address).includes(query)) continue;
    const distanceM = calculateDistanceM(lat, lng, latitude, longitude);
    if (distanceM <= 1500) candidates.push({ name, address, latitude, longitude, distanceM });
  }
  candidates.sort((a, b) => a.distanceM - b.distanceM);
  return { date: source.date, candidates: candidates.slice(0, 4) };
}

// 웹 목록 순서를 유지합니다. 행정동만 같거나 이름·주소가 같은 후보가 둘 이상이면 좌표를 보완하지 않습니다.
async function enrichKeyword(result: CuDirectoryResult): Promise<CuDirectoryResult> {
  const { default: source } = await import('./cu-seoul.json', { with: { type: 'json' } });
  const entries = source.stores as [string, string, number, number][];
  const stores = result.stores.map((store) => {
    const found = entries.filter(([name, address]) => matches(store, { name, address }));
    if (found.length !== 1) return store;
    const [, , latitude, longitude] = found[0];
    return { ...store, latitude, longitude };
  });
  if (!stores.some((store) => store.latitude !== null)) return result;
  return {
    ...result,
    stores,
    coordinateSource: 'seoul_oa_16483',
    coordinateDate: source.date,
    storeNotice: `CU 공식 웹 매장명 검색입니다. 서울시 자료(${source.date})와 이름·주소가 일치하는 매장만 좌표를 표시합니다. 재고와 픽업·배달·예약 여부는 미확인입니다.`,
  };
}

export function localCuDirectory(useWebsite: boolean): CuLocalDirectory {
  const lookup: CuLocalDirectory = async (
    { latitude = 37.5665, longitude = 126.978, keyword, limit, timeout },
    direct,
  ) => {
    const deadline = Date.now() + timeout;
    let cause: Error = new Error(unavailable);
    if (!useWebsite) {
      try {
        return await direct();
      } catch (error) {
        if (!(error instanceof CuConnectionError)) throw error;
        cause = error;
      }
    }
    const { date, candidates } = await nearest(latitude, longitude, keyword);
    const stores: CuStore[] = [];
    for (const candidate of candidates) {
      const remaining = deadline - Date.now();
      if (stores.length >= limit || remaining <= 0) break;
      const result = await fetchCuStores({ searchWord: candidate.name }, { timeout: remaining });
      const matchesHere = result.stores.filter((store) => matches(store, candidate));
      if (
        matchesHere.length !== 1 ||
        stores.some((store) => store.storeCode === matchesHere[0].storeCode)
      )
        continue;
      stores.push({
        ...matchesHere[0],
        latitude: candidate.latitude,
        longitude: candidate.longitude,
        distanceM: candidate.distanceM,
        stock: null,
        deliveryYn: null,
        pickupYn: null,
        reserveYn: null,
      });
    }
    if (!stores.length) throw cause;
    return {
      totalCount: stores.length,
      stores,
      partial: true,
      storeSource: 'official_website',
      coordinateSource: 'seoul_oa_16483',
      coordinateDate: date,
      storeNotice: `서울시 좌표(${date}) 기준 1.5km 이내 후보 중 CU 공식 웹에서 확인한 일부 매장입니다. 재고와 서비스 제공 여부는 미확인입니다.`,
    };
  };
  lookup.enrichKeyword = enrichKeyword;
  return lookup;
}
