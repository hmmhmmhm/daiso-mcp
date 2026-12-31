import {
  attribute,
  elements,
  type HtmlElement,
  isClosed,
  parsePublicHtml,
  visibleText,
} from '../../utils/publicHtml.js';
import type { CuStore } from './types.js';

// 개별 이미지의 대체 텍스트는 모두 ‘24시간’일 수 있어, 매장 찾기 필터의 번호와 아이콘을 함께 대조합니다.
const icons = new Map([
  ['01_hour', '24시간'],
  ['02_delivery', '택배 서비스'],
  ['03_bakery', '베이커리 판매'],
  ['04_fried', '튀김 판매'],
  ['05_coffee', '에스프레소 커피 판매'],
  ['06_lotto', '로또 판매'],
  ['07_toto', '스포츠토토'],
  ['08_cash', '현금지급기'],
  ['09_mix', '무인복합기'],
  ['10_pos', 'POS현금인출'],
  ['11_battery', '공유보조 배터리'],
]);

function readServices(row: HtmlElement): string[] {
  const services = new Set<string>();
  for (const entry of elements(row, 'li')) {
    const number = /^sevice(\d\d) on$/.exec(attribute(entry, 'class'))?.[1];
    if (!number) continue;
    const image = attribute(elements(entry, 'img')[0], 'src');
    const icon = /^\/images\/store\/small_([a-z0-9_]+)\.png$/.exec(image)?.[1];
    if (!icon || !icon.startsWith(number + '_')) continue;
    const label = icons.get(icon);
    if (label) services.add(label);
  }
  return [...services];
}

const invalid = 'CU 공식 웹 매장명 검색 결과를 확인하지 못했습니다.';

function rowFields(row: HtmlElement, raw: string) {
  const location = row.sourceCodeLocation;
  if (!location?.startTag || !location.endTag) throw new Error(invalid);
  // 일부 조각에는 td가 없어 HTML 파서가 셀 내용을 tr 바깥으로 옮깁니다.
  if (row.childNodes.length) return row;
  return parsePublicHtml(raw.slice(location.startTag.endOffset, location.endTag.startOffset));
}

export function parseCuWebStores(raw: string): CuStore[] {
  const page = parsePublicHtml(raw);
  if (/access denied|captcha|접근.{0,5}(제한|차단)|잠시 후 다시 시도/i.test(visibleText(page)))
    throw new Error(invalid);
  const rows = elements(page, 'tr');
  if (
    rows.length === 1 &&
    isClosed(rows[0]) &&
    visibleText(rows[0]) === '등록된 게시물이 없습니다.'
  )
    return [];

  const stores: CuStore[] = [];
  for (const row of rows) {
    const fields = rowFields(row, raw);
    const name = elements(fields, 'span', 'name')[0];
    if (!name) continue;
    const storeName = visibleText(name);
    if (!storeName || !isClosed(name)) throw new Error(invalid);
    const address = elements(fields, 'address')[0];
    const link = address && elements(address, 'a')[0];
    const code = /searchLatLng\('[^']*',\s*'([^']+)'\)/.exec(attribute(link, 'onclick'));
    const services = readServices(row);
    stores.push({
      ...(services.length ? { services } : {}),
      storeCode: code?.[1] ?? '',
      storeName,
      phone: visibleText(elements(fields, 'span', 'tel')[0]),
      address: visibleText(link),
      latitude: null,
      longitude: null,
      distanceM: null,
      stock: null,
      deliveryYn: null,
      pickupYn: null,
      reserveYn: null,
    });
  }

  if (!stores.length) throw new Error(invalid);
  return stores;
}
