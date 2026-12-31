import {
  attribute,
  elements,
  type HtmlElement,
  isClosed,
  parsePublicHtml,
  visibleText,
} from '../utils/publicHtml.js';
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

function readServices(field: HtmlElement) {
  const labels = new Set<string>();
  for (const image of elements(field, 'img')) {
    const icon = /^(?:\/front\/img\/util\/new\/)?ico_(\w+)\.png$/i.exec(attribute(image, 'src'));
    if (!icon) continue;
    const label = services.get(icon[1]);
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
  const page = parsePublicHtml(html);
  const inputs = elements(page, 'input').filter((node) => attribute(node, 'id') === 'storeText');
  const input = attribute(inputs[0], 'value');
  const sections = elements(page, 'div', 'list_stroe type02');
  if (
    inputs.length !== 1 ||
    !input ||
    compact(input) !== compact(query) ||
    sections.length !== 1 ||
    !isClosed(sections[0])
  )
    throw new Error(invalid);
  const lists = elements(sections[0], 'ul');
  if (lists.length !== 1 || !isClosed(lists[0])) throw new Error(invalid);
  const list = lists[0];
  const rows = elements(list, 'li');
  if (!rows.length || rows.some((row) => !isClosed(row) || row.parentNode !== list))
    throw new Error(invalid);
  if (
    rows.length === 1 &&
    attribute(rows[0], 'class') === 'no_data' &&
    visibleText(list) === '검색 결과가 없습니다.' &&
    isClosed(elements(rows[0], 'span')[0])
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
  for (const row of rows) {
    const links = elements(row, 'a');
    const coords =
      /^javascript:\s*(?:document\.mapifrmAction\.)?markerClick\(\d+,\s*([\d.]+),\s*([\d.]+)\);?\s*$/.exec(
        attribute(links[0], 'href'),
      );
    if (links.length !== 1 || !coords || !isClosed(links[0])) throw new Error(invalid);
    const fields = elements(links[0], 'span');
    if (!isClosed(fields[0]) || !isClosed(fields[1])) throw new Error(invalid);
    const storeName = visibleText(fields[0]);
    const address = visibleText(fields[1]);
    const latitude = Number(coords[1]);
    const longitude = Number(coords[2]);
    if (!storeName || !address || !validKoreanCoordinates(latitude, longitude))
      throw new Error(invalid);
    if (![storeName, address].some((value) => compact(value).includes(compact(query)))) continue;

    const key = JSON.stringify([storeName, address]);
    if (seen.has(key)) continue;
    seen.add(key);
    const labels = readServices(fields[0]);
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
