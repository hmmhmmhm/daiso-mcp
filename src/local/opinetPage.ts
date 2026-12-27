/** 오피넷의 공개 지역별 지도에 표시된 값만 읽습니다. 원문 스크립트를 실행하지 않습니다. */
import type { OpinetFuelCode, OpinetStationDetail } from '../services/opinet/types.js';

export const pricePageError = '오피넷 지역별 공시에서 주유소 정보를 확인하지 못했습니다.';
export const publishedFuels: Record<OpinetFuelCode, string> = {
  B027: '보통휘발유',
  D047: '자동차용경유',
  B034: '고급휘발유',
  C004: '실내등유',
  K015: '자동차용 LPG',
};
const fuels = Object.keys(publishedFuels) as OpinetFuelCode[];

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error(pricePageError);
}

function text(value: string) {
  check(value && value.length <= 240 && !/[<>\p{Cc}]/u.test(value));
  return value.replaceAll('&#39;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');
}

function coordinate(value: string) {
  check(/^\d{4,6}(?:\.\d{1,8})?$/.test(value));
  return Number(value);
}

function flag(value: string) {
  if (value === 'Y') return true;
  if (value === 'N') return false;
  return undefined;
}

function readPrices(fields: Record<string, string>) {
  return fuels.flatMap((productCode) => {
    const amount = fields[`${productCode}_P`];
    const date = fields[`${productCode}_DT`];
    if (amount === '99999' || amount === '') return [];
    check(/^[1-9]\d{1,3}$/.test(amount));
    check(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(date));
    const iso = date.replace(' ', 'T') + '.000Z';
    const parsed = Date.parse(iso);
    check(Number.isFinite(parsed) && new Date(parsed).toISOString() === iso);
    const tradeDate = date.slice(0, 10).replaceAll('-', '');
    const tradeTime = date.slice(11).replaceAll(':', '');
    return [
      {
        productCode,
        productName: publishedFuels[productCode],
        price: Number(amount),
        tradeDate,
        tradeTime,
        raw: {},
      },
    ];
  });
}

/** 사업자번호나 행사 문구 등 조회에 쓰지 않는 필드는 반환하지 않습니다. */
function readStation(fields: Record<string, string>) {
  return {
    stationId: fields.UNI_ID,
    name: text(fields.OS_NM),
    brandCode: text(fields.POLL_DIV_CD),
    brandName: text(fields.POLL_DIV_NM),
    roadAddress: text(fields.RD_ADDR),
    phone: fields.PHN_NO ? text(fields.PHN_NO) : undefined,
    katecX: coordinate(fields.GIS_X_COOR),
    katecY: coordinate(fields.GIS_Y_COOR),
    hasMaintenance: flag(fields.MAINT_YN),
    hasCarWash: flag(fields.CWSH_YN),
    hasConvenienceStore: flag(fields.CVS_YN),
    isKpetroCertified: flag(fields.KPETRO_YN),
    lpgType: fields.LPG_YN || 'N',
    price: null,
    prices: readPrices(fields),
    raw: {},
  } satisfies OpinetStationDetail;
}

export type PublishedStation = ReturnType<typeof readStation>;

export function parseOpinetPage(html: string, region: string, lpg: boolean): PublishedStation[] {
  const area = html.match(/name="SIDO_NM"\s+value="([^"]+)"/);
  const type = html.match(/name="BTN_DIV"\s+type="hidden"\s+value="([^"]+)"/);
  check(area?.[1] === region && type?.[1] === (lpg ? 'lpg_btn' : 'os_btn'));
  check(/name="SIGUNGU_NM"\s+value="ALL"/.test(html) && html.includes('</html>'));
  const ids = new Set<string>();
  const stations: PublishedStation[] = [];
  const entries = html.split(/^\s*var B027_P\s*=/m);
  // 지도 행이 잘리거나 누락되면 일부 가격을 최저가로 오인하지 않도록 중단합니다.
  check(entries.length > 1 && entries.length === html.split('listi+=1;').length);
  for (const entry of entries.slice(1)) {
    const end = entry.indexOf('listi+=1;');
    check(end > 0 && end < 16384);
    const block = 'var B027_P =' + entry.slice(0, end);
    const fields: Record<string, string> = Object.create(null);
    for (const [, key, value] of block.matchAll(/^\s*var (\w+)\s*=\s*"([^"\r\n]*)";/gm)) {
      check(!Object.hasOwn(fields, key));
      fields[key] = value.trim();
    }
    const position = block.match(/\bvar inx\s*=\s*'(\d+)';/);
    check(position?.[1] === String(ids.size) && fields.LPG_YN === (lpg ? 'Y' : ''));
    check(/^[A-Z]\d{7}$/.test(fields.UNI_ID) && !ids.has(fields.UNI_ID));
    ids.add(fields.UNI_ID);
    if (fields.VLT_YN === 'Y') continue;
    check(fields.VLT_YN === 'N' || fields.VLT_YN === '');
    stations.push(readStation(fields));
  }
  return stations;
}
