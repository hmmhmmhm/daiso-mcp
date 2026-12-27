import { publicText } from '../utils/publicText.js';
/** 세븐일레븐 공식 점포찾기의 매장명 검색 전용입니다. 지도 순번은 점포 코드가 아닙니다. */
import { validKoreanCoordinates } from '../utils/geocode.js';
import { HttpError } from '../utils/http.js';
import type {
  SevenElevenStore,
  SevenElevenStoreDirectory,
  SevenElevenStoreSearchResult,
} from '../services/seveneleven/types.js';

export const sevenDirectoryUrl = 'https://www.7-eleven.co.kr/util/storeLayerPop.asp';
const invalid = '세븐일레븐 공식 점포찾기에서 매장 정보를 확인할 수 없습니다.';
export const maxDirectoryBytes = 4 * 1024 * 1024;

function decode(value: string) {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ')
    .trim();
}

// 점포찾기의 아이콘만 해석합니다. 예약과 당일픽업, 택배를 서로 다른 서비스로 표시합니다.
const services = new Map([
  ['24h', '24시간'],
  ['cafe', '세븐카페'],
  ['basket', '당일픽업'],
  ['smartpick', '스마트픽'],
  ['reserve', '사전예약'],
  ['parcel', '택배'],
  ['locker', '무인 락커'],
  ['cd', 'CD'],
  ['chicken', '치킨'],
  ['medical', '의약품'],
  ['bakery', '베이커리'],
  ['aed', '자동심장충격기'],
]);

function readServices(html: string) {
  const labels = new Set<string>();
  for (const image of html.matchAll(
    /<img\b[^>]*?\ssrc=["'](?:\/front\/img\/util\/new\/)?ico_(\w+)\.png["'][^>]*>/gi,
  )) {
    const label = services.get(image[1]);
    if (label) labels.add(label);
  }
  return [...labels];
}

function compact(value: string) {
  return value.replace(/\s+/g, '').toLowerCase();
}

export function parseSevenStoreDirectory(
  html: string,
  query: string,
  limit: number,
): SevenElevenStoreSearchResult {
  const input = html.match(/<input\b[^>]*\bid="storeText"[^>]*\bvalue="([^"]*)"/i)?.[1];
  const section = html.replace(/<!--[\s\S]*?-->/g, '').split('class="list_stroe type02"')[1];
  const list = section?.match(/<ul>([\s\S]*?)<\/ul>/i)?.[1];
  if (!input || compact(decode(input)) !== compact(query) || !list) throw new Error(invalid);

  if (
    /^\s*<li class="no_data">\s*<span>\s*검색 결과가 없습니다\.\s*<\/span>\s*<\/li>\s*$/.test(list)
  )
    return {
      query,
      totalCount: 0,
      stores: [],
      storeSource: 'official_website',
      storeNotice: '공식 점포찾기에서 일치하는 매장을 찾지 못했습니다.',
    };

  const stores: SevenElevenStore[] = [];
  const seen = new Set<string>();
  const rows = list.split(/<li\b[^>]*>/i).slice(1);
  if (!rows.length) throw new Error(invalid);
  for (const row of rows) {
    const coords = row.match(/markerClick\(\d+,\s*([\d.]+),\s*([\d.]+)\)/);
    const fields = [...row.matchAll(/<span>([\s\S]*?)<\/span>/gi)];
    if (!coords || fields.length < 2 || !row.includes('</li>')) throw new Error(invalid);
    const storeName = decode(fields[0][1]);
    const address = decode(fields[1][1]);
    const latitude = Number(coords[1]);
    const longitude = Number(coords[2]);
    if (!storeName || !address || !validKoreanCoordinates(latitude, longitude))
      throw new Error(invalid);
    if (![storeName, address].some((value) => compact(value).includes(compact(query)))) continue;

    const key = JSON.stringify([storeName, address]);
    if (seen.has(key)) continue;
    seen.add(key);
    const labels = readServices(fields[0][1]);
    stores.push({
      storeCode: '',
      storeName,
      address,
      latitude,
      longitude,
      pickupEnabled: labels.includes('당일픽업') ? true : null,
      services: labels,
      deliveryEnabled: null,
      closeYn: '',
    });
  }
  if (!stores.length) throw new Error(invalid);
  return {
    query,
    totalCount: stores.length,
    stores: stores.slice(0, limit),
    storeSource: 'official_website',
    storeNotice:
      '공식 점포찾기에는 재고용 점포 코드가 없습니다. 매장별 수량은 공식 앱에서 확인하세요.',
  };
}

const timedOut = '세븐일레븐 공식 점포찾기 응답 시간이 초과됐습니다. 잠시 후 다시 확인하세요.';

function requestDirectory(query: string, signal: AbortSignal) {
  const init = {
    method: 'POST',
    redirect: 'manual',
    credentials: 'omit',
    body: new URLSearchParams({ storeText: query, hiddentext: 'none' }),
    signal,
  } as const;
  return fetch(sevenDirectoryUrl, init);
}

/** 사용자가 웹을 선택한 경우에만 첫 응답 지연을 한 번 더 확인합니다. 본문과 재시도 모두 같은 기한을 지킵니다. */
async function openDirectory(
  query: string,
  deadline: AbortSignal,
  timeout: number,
  website: boolean,
) {
  if (!website || timeout < 10_000) return requestDirectory(query, deadline);
  const first = new AbortController();
  const delayed = new Error(timedOut);
  const timer = setTimeout(() => first.abort(delayed), Math.ceil(timeout / 2));
  try {
    return await requestDirectory(query, AbortSignal.any([first.signal, deadline]));
  } catch (error) {
    if (error !== delayed || deadline.aborted) throw error;
    return requestDirectory(query, deadline);
  } finally {
    clearTimeout(timer);
  }
}

async function readDirectory(query: string, limit: number, timeout: number, website: boolean) {
  if (!Number.isFinite(timeout) || timeout <= 0) throw new Error(timedOut);
  const deadline = AbortSignal.timeout(Math.ceil(timeout));
  try {
    const response = await openDirectory(query, deadline, timeout, website);
    const html = await publicText(response, maxDirectoryBytes, invalid);
    return parseSevenStoreDirectory(html, query, limit);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new Error(deadline.aborted ? timedOut : invalid);
  }
}

/** 앱의 검색 거부 후 같은 로컬 프로세스가 바로 다시 요청하지 않습니다. 한도/인증 오류는 그대로 알립니다. */
export function localSevenDirectory(useWebsite: boolean): SevenElevenStoreDirectory {
  let unavailableUntil = 0;
  return async (query, limit, timeout, direct) => {
    if (!query || query.length > 100) {
      if (useWebsite) throw new Error('공식 점포찾기는 매장명이나 지역을 1~100자로 입력하세요.');
      return direct();
    }
    const deadline = Date.now() + timeout;
    if (!useWebsite && Date.now() >= unavailableUntil) {
      try {
        return await direct();
      } catch (error) {
        if (!(error instanceof HttpError) || error.status !== 403) throw error;
        unavailableUntil = Date.now() + 5 * 60_000;
      }
    }
    return readDirectory(query, limit, deadline - Date.now(), useWebsite);
  };
}
