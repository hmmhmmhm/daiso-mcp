/** Safari의 올리브영 공개 쇼핑 화면에서 검색 결과의 표시값만 수집합니다. */
import { setTimeout as delay } from 'node:timers/promises';
import * as z from 'zod';
import type { SafariWindow } from './safariWindow.js';
import { remaining } from './oliveyoungPage.js';

const invalid = '올리브영 공식 화면에서 검색 결과를 확인하지 못했습니다.';
const title = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[^\p{Cc}\p{Cf}<>]+$/u);
const products = z.object({
  total: z.int().nonnegative(),
  rows: z
    .array(z.object({ code: z.string().regex(/^A\d{12}$/), text: z.string().max(1500) }))
    .max(100),
});
const branches = z
  .array(
    z.object({
      text: z.string().max(1200),
      code: z.string().regex(/^(?:[A-Z][A-Z0-9]{3})?$/),
      enabled: z.boolean(),
    }),
  )
  .max(200);

const check = String.raw`
  if (document.readyState !== 'complete') return 'waiting';
  const text = document.body?.innerText || '';
  if (/access denied|접근.{0,5}(차단|제한)|잠시만 기다려|just a moment|verify you are|보안 문자|자동입력|captcha|사용자 확인|잠시 후 다시 시도/i.test(document.title + ' ' + text.slice(0, 640))) return 'blocked';
  const visible = n => n.offsetWidth > 0 && n.offsetHeight > 0;
`;

const cards = String.raw`(() => {
  ${check}
  const count = text.match(/총\s*([\d,]+)\s*개/);
  const results = [...document.querySelectorAll('[data-goods-no]')]
    .filter(n => visible(n) && !n.closest('[class*="swiper"],[data-moloco]') &&
      n.closest('[class*="product-container_list-prd"]'));
  if (!text.includes('검색 결과') || !count || !results.length) return 'waiting';
  const rows = results.slice(0, 100).map(n => ({code:n.getAttribute('data-goods-no'),text:n.querySelector('a')?.innerText}));
  return JSON.stringify({total:Number(count[1].replace(/,/g,'')),rows});
})()`;

// 지점 선택이나 주문은 하지 않고 공식 매장명 검색창과 검색 버튼만 사용합니다.
function search(keyword: string) {
  return `(() => {
    ${check}
    const field = [...document.querySelectorAll('input[type=text]')].find(n => visible(n) && n.placeholder === '매장, 지역 이름 검색');
    const submit = document.querySelector('button[class*="search-input-box_btn-search"]');
    if (!text.includes('픽업매장 찾기') || !field || !submit || !visible(submit)) return 'waiting';
    if (field.value) return 'invalid';
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,${JSON.stringify(keyword)});
    field.dispatchEvent(new Event('input',{bubbles:true}));
    if (submit.disabled || field.value !== ${JSON.stringify(keyword)}) return 'invalid';
    submit.click();
    return 'sent';
  })()`;
}

function storeRows(keyword: string) {
  return `(() => {
    ${check}
    const field = [...document.querySelectorAll('input[type=text]')].find(n => visible(n) && n.placeholder === '매장, 지역 이름 검색');
    if (field?.value !== ${JSON.stringify(keyword)}) return 'invalid';
    const stores = [...document.querySelectorAll('[class*="StoreCard_store-card"]')].filter(visible);
    if (!text.includes('매장 목록') || !stores.length) return 'waiting';
    return JSON.stringify(stores.slice(0, 200).map(n => {
      const input = n.querySelector('input[type=radio]');
      const code = input?.value || '';
      return {text:n.innerText,code:/^[A-Z][A-Z0-9]{3}$/.test(code) ? code : '',enabled:!!input && !input.disabled};
    }));
  })()`;
}

async function waitFor(page: SafariWindow, source: string, deadline: number, signal: AbortSignal) {
  for (;;) {
    const value = await page.evaluate(source, remaining(deadline, signal));
    const left = remaining(deadline, signal);
    if (value === 'blocked')
      throw new Error(
        '올리브영이 접근을 제한했거나 사용자 확인을 요청했습니다. 조회를 중단했습니다.',
      );
    if (value === 'invalid') throw new Error(invalid);
    if (value !== 'waiting') return value;
    await delay(Math.min(300, left));
  }
}

function amount(text: string, label: string) {
  const m = text.match(new RegExp(label + '\\s*([1-9][0-9]{0,2}(?:,[0-9]{3})+|[1-9][0-9]*)\\s*원'));
  return m ? Number(m[1].replaceAll(',', '')) : null;
}

function parseCards(raw: string, size: number, includeSoldOut: boolean) {
  const result = products.parse(JSON.parse(raw));
  const seen = new Set<string>();
  const items = [];
  for (const { code, text } of result.rows) {
    if (seen.has(code) || (!includeSoldOut && /(?:^|\n)(?:일시\s*)?품절(?:$|\n)/.test(text)))
      continue;
    const price = amount(text, '현재 판매가');
    if (!price || !Number.isSafeInteger(price)) throw new Error(invalid);
    const original = amount(text, '기존 정가');
    if (original !== null && (original < price || !Number.isSafeInteger(original)))
      throw new Error(invalid);
    const name = title.parse(
      text
        .split(/기존 정가|할인율|현재 판매가/)[0]
        .trim()
        .replace(/\s+/g, ' '),
    );
    seen.add(code);
    items.push({
      goodsNumber: code,
      goodsName: name,
      priceToPay: price,
      originalPrice: original,
      discountRate: Number(text.match(/할인율\s*(\d{1,2})%/)?.[1]) || null,
      stockSource: 'online_listing',
      stockStatus: 'unknown',
      inStock: null,
      o2oStockFlag: null,
      o2oRemainQuantity: null,
      storeAvailabilityUrl: 'https://m.oliveyoung.co.kr/m/mtn/store/find-store?goodsNo=' + code,
    });
    if (items.length >= size) break;
  }
  if (!items.length || result.total < items.length) throw new Error(invalid);
  return {
    sourceType: 'oliveyoung_website',
    notice:
      '올리브영 온라인 쇼핑 검색의 첫 화면 판매가입니다. 매장 판매 여부와 수량은 미확인입니다.',
    totalCount: result.total,
    count: items.length,
    products: items,
    truncated: result.total > items.length,
  };
}

function parseBranches(raw: string, limit: number) {
  const stores = branches.parse(JSON.parse(raw)).map(({ text, code, enabled }) => {
    const lines = text
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const address = title.parse(
      lines.find((s) =>
        /^(?:서울|부산|대구|대전|인천|울산|광주|세종|전남|전라|전북|경기|경상|경남|경북|강원|제주|충청|충북|충남)\S*\s+.+\d/.test(
          s,
        ),
      ),
    );
    const storeName = title.parse(lines[0]);
    if (storeName === address || /^(?:영업|픽업|주차|오늘드림|[0-9]+(?:m|km)$)/.test(storeName))
      throw new Error(invalid);
    return {
      storeName,
      storeCode: code,
      address,
      latitude: null,
      longitude: null,
      o2oRemainQuantity: null,
      pickupYn: text.includes('픽업불가') ? false : enabled || null,
    };
  });
  if (!stores.length) throw new Error(invalid);
  return {
    storeSource: 'official_website',
    storeNotice:
      '올리브영 픽업매장 찾기에 표시된 결과입니다. 거리, 전체 매장 수와 재고는 미확인입니다.',
    location: null,
    totalCount: null,
    count: Math.min(stores.length, limit),
    stores: stores.slice(0, limit),
    displayedCount: stores.length,
  };
}

export interface ListingQuery {
  kind: 'products' | 'stores';
  keyword: string;
  limit: number;
  includeSoldOut: boolean;
}

export async function readListing(
  page: SafariWindow,
  query: ListingQuery,
  end: number,
  signal: AbortSignal,
) {
  const { kind, keyword, limit, includeSoldOut } = query;
  if (kind === 'stores' && (await waitFor(page, search(keyword), end, signal)) !== 'sent')
    throw new Error(invalid);
  const raw = await waitFor(page, kind === 'stores' ? storeRows(keyword) : cards, end, signal);
  try {
    const data =
      kind === 'products' ? parseCards(raw, limit, includeSoldOut) : parseBranches(raw, limit);
    return { ...data, keyword };
  } catch {
    throw new Error(invalid);
  }
}
