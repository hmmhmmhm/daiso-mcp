/** 로컬에서 요청한 시도 한 곳의 공개 공시만 조회합니다. 키를 쓰는 API와 요청을 섞지 않습니다. */
import type {
  OpinetFuelCode,
  OpinetLocalStations,
  OpinetStationSummary,
} from '../services/opinet/types.js';
import { HttpError } from '../utils/http.js';
import {
  parseOpinetPage,
  pricePageError,
  publishedFuels,
  type PublishedStation,
} from './opinetPage.js';
import { publicText } from '../utils/publicText.js';

const url = 'https://www.opinet.co.kr/searRgSelect.do';
const regions = [
  ['서울', '서울특별시'],
  ['부산', '부산광역시'],
  ['대구', '대구광역시'],
  ['인천', '인천광역시'],
  ['전남광주', '전남광주통합특별시'],
  ['대전', '대전광역시'],
  ['울산', '울산광역시'],
  ['세종', '세종특별자치시'],
  ['경기', '경기도'],
  ['강원', '강원특별자치도'],
  ['충북', '충청북도'],
  ['충남', '충청남도'],
  ['전북', '전북특별자치도'],
  ['경북', '경상북도'],
  ['경남', '경상남도'],
  ['제주', '제주특별자치도'],
];

function selectRegion(input: string) {
  const selected = regions.find((names) => names.includes(input.trim()));
  if (!selected) {
    throw new Error(
      `오피넷 지역별 공시에서 사용할 시도를 선택하세요. ${regions.map(([name]) => name).join(', ')}`,
    );
  }
  return selected[1];
}

function form(region: string, lpg: boolean) {
  const body = new URLSearchParams({
    SIDO_NM: region,
    SIDO_NM0: region,
    SIGUNGU_NM: 'ALL',
    SIGUNGU_NM0: 'ALL',
    DONG_NM: '',
    SEARCH_MOD: 'addr',
    POLL_ALL: 'all',
    ...(lpg
      ? { BTN_DIV: 'lpg_btn', LPG_YN: 'Y', BTN_DIV_STR: 'P_START' }
      : {
          BTN_DIV: 'os_btn',
          NORM_YN: 'on',
          SELF_DIV_CD: 'on',
          KPETRO_YN: 'on',
          KPETRO_DP_YN: 'on',
        }),
  });
  const brands = lpg ? 'SKE GSC HDO SOL SKG E1G NHO ETC' : 'SKE GSC HDO SOL RTO RTX NHO ETC';
  for (const brand of brands.split(' ')) body.append('POLL_DIV_CD', brand);
  return body;
}

async function requestPage(region: string, lpg: boolean, signal: AbortSignal) {
  try {
    const init = {
      method: 'POST',
      body: form(region, lpg),
      credentials: 'omit',
      redirect: 'manual',
      signal,
    } as const;
    const response = await fetch(url, init);
    const html = await publicText(response, 24 * 1024 * 1024, pricePageError);
    return parseOpinetPage(html, region, lpg);
  } catch (error) {
    const detail = error instanceof HttpError ? ` (HTTP ${error.status})` : '';
    if (signal.aborted) throw new Error('오피넷 지역별 공시 조회 시간이 초과되었습니다.');
    throw new Error(
      pricePageError + detail + ' 오피넷에서 지역을 확인하거나 daiso setup opinet을 사용하세요.',
    );
  }
}

function info(region: string, fuelCode?: OpinetFuelCode) {
  const label = fuelCode ? ` ${publishedFuels[fuelCode]}` : '';
  return {
    provider: 'opinet',
    source: '한국석유공사 오피넷',
    sourceType: 'official_website',
    sourceUrl: url,
    region,
    fetchedAt: new Date().toISOString(),
    notice: `${region}${label} 공시 기준입니다. 인접 시도는 제외합니다. 가격별 마지막 보고 시각을 확인하세요.`,
  } as const;
}

interface PricedStation extends OpinetStationSummary {
  katecX: number;
  katecY: number;
  price: number;
}

function priced(rows: PublishedStation[], fuelCode: OpinetFuelCode) {
  const stations: PricedStation[] = [];
  for (const row of rows) {
    const price = row.prices.find((item) => item.productCode === fuelCode);
    if (!price) continue;
    const { stationId, brandCode, brandName, name, roadAddress, katecX, katecY } = row;
    stations.push({ stationId, brandCode, brandName, name, roadAddress, katecX, katecY, ...price });
  }
  return stations;
}

const byPrice = (a: PricedStation, b: PricedStation) => a.price - b.price;

export const localOpinetStations: OpinetLocalStations = {
  async lowest(input, fuelCode, count, timeout) {
    const region = selectRegion(input);
    const rows = await requestPage(region, fuelCode === 'K015', AbortSignal.timeout(timeout));
    const stations = priced(rows, fuelCode).sort(byPrice).slice(0, count);
    return {
      ...info(region, fuelCode),
      fuelCode,
      areaCode: null,
      count: stations.length,
      stations,
    };
  },

  async around(input, fuelCode, resolved, radiusMeters, sort, timeout) {
    const region = selectRegion(input);
    const { katec, ...location } = resolved;
    const rows = await requestPage(region, fuelCode === 'K015', AbortSignal.timeout(timeout));
    const stations = priced(rows, fuelCode).flatMap((row) => {
      const distance = Math.hypot(row.katecX - katec.x, row.katecY - katec.y);
      return distance <= radiusMeters ? [{ ...row, distanceMeters: Math.round(distance) }] : [];
    });
    stations.sort((a, b) => {
      const nearer = a.distanceMeters - b.distanceMeters;
      const cheaper = byPrice(a, b);
      return sort === 'distance' ? nearer || cheaper : cheaper || nearer;
    });
    return {
      ...info(region, fuelCode),
      fuelCode,
      radiusMeters,
      sort,
      katec,
      location,
      count: stations.length,
      stations,
    };
  },

  async detail(input, stationId, timeout) {
    const region = selectRegion(input);
    if (!/^[A-Z]\d{7}$/.test(stationId)) throw new Error('지역별 공시의 stationId를 확인하세요.');
    const signal = AbortSignal.timeout(timeout);
    // 주유소와 LPG 충전소는 별도의 공시입니다. 첫 공시가 실패하면 중단합니다.
    for (const lpg of [false, true]) {
      const rows = await requestPage(region, lpg, signal);
      const station = rows.find((row) => row.stationId === stationId);
      if (station) return { ...info(region), station };
    }
    return { ...info(region), station: null };
  },
};
