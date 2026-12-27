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

function readServices(row: string): string[] {
  const services = new Set<string>();
  for (const entry of row.matchAll(
    /<li class="sevice(\d\d) on">\s*<img src="\/images\/store\/small_([a-z0-9_]+)\.png"/g,
  )) {
    const label = icons.get(entry[2]);
    if (label && entry[2].startsWith(entry[1] + '_')) services.add(label);
  }
  return [...services];
}

const invalid = 'CU 공식 웹 매장명 검색 결과를 확인하지 못했습니다.';

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function sanitizeHtmlText(value: string): string {
  const stripped = value.replace(/<[^>]*>/g, ' ');
  return decodeHtmlEntities(stripped).replace(/\s+/g, ' ').trim();
}

export function parseCuWebStores(raw: string): CuStore[] {
  const html = raw.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  if (/access denied|captcha|접근.{0,5}(제한|차단)|잠시 후 다시 시도/i.test(html))
    throw new Error(invalid);
  const rows = html.match(/<tr>[\s\S]*?<\/tr>/g) || [];
  const stores: CuStore[] = [];
  if (rows.length === 1 && sanitizeHtmlText(rows[0]) === '등록된 게시물이 없습니다.') return [];

  for (const row of rows) {
    const nameMatch = row.match(/<span class="name">([\s\S]*?)<\/span>/);
    if (!nameMatch) {
      continue;
    }

    const phoneMatch = row.match(/<span class="tel">([\s\S]*?)<\/span>/);
    const addressMatch = row.match(/<address>[\s\S]*?<a [^>]*>([\s\S]*?)<\/a>/);
    const codeMatch = row.match(/searchLatLng\('[^']*',\s*'([^']+)'\)/);

    const storeName = sanitizeHtmlText(nameMatch[1]);
    if (!storeName) throw new Error(invalid);
    const services = readServices(row);
    stores.push({
      ...(services.length ? { services } : {}),
      storeCode: codeMatch?.[1] || '',
      storeName,
      phone: sanitizeHtmlText(phoneMatch?.[1] || ''),
      address: sanitizeHtmlText(addressMatch?.[1] || ''),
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
