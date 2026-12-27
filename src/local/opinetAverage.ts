/** 키가 없는 로컬 사용자를 위한 한국석유공사 전국 주유소 평균판매가격 표입니다. */
import type { OpinetAveragePricesResult } from '../services/opinet/types.js';
import { HttpError } from '../utils/http.js';
import { publicText } from '../utils/publicText.js';

const url = 'https://www.opinet.co.kr/user/dopttot/doptTotSelect.do';
const invalid = '오피넷에서 최근 전국 평균판매가격을 확인하지 못했습니다.';
const fuels = [
  ['B034', '고급휘발유'],
  ['B027', '보통휘발유'],
  ['D047', '자동차용경유'],
  ['C004', '실내등유'],
] as const;
const dayMs = 86_400_000;

function day(value: string) {
  const match = /^(\d{4})년(\d{1,2})월(\d{1,2})일$/.exec(value);
  if (!match) throw new Error(invalid);
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const key = date.toISOString().slice(0, 10).replaceAll('-', '');
  if (key !== match[1] + match[2].padStart(2, '0') + match[3].padStart(2, '0'))
    throw new Error(invalid);
  return { key, index: date.getTime() / dayMs };
}

function amount(value: string, diff = false) {
  if (!/^[+-]?(?:\d{1,5}|\d{1,2},\d{3})(?:\.\d{1,2})?$/.test(value)) throw new Error(invalid);
  const price = Number(value.replace(',', ''));
  if (!diff && price <= 0) throw new Error(invalid);
  return price;
}

/** 전일과 당일의 열 순서, 한국 날짜, 전일 대비 가격차까지 일치해야 반환합니다. */
export function parseOpinetAverage(html: string, now: Date): OpinetAveragePricesResult {
  const tables = html
    .split(/<table\b/i)
    .slice(1)
    .filter((part) => /<\/table>/i.test(part))
    .map((part) => part.split(/<\/table>/i)[0])
    .filter((table) => table.includes('id="numbox"'));
  if (tables.length !== 1 || !html.includes('평균판매가격')) throw new Error(invalid);
  const rows = Array.from(tables[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi), (row) =>
    Array.from(row[1].matchAll(/<t[hd]\b[^>]*>([^<]*)<\/t[hd]>/gi), (cell) =>
      cell[1].replace(/\s+/g, ''),
    ),
  );
  if (rows.length !== 4 || rows.some((row) => row.length !== fuels.length + 1))
    throw new Error(invalid);
  const [header, before, current, delta] = rows;
  if (header[0] !== '구분' || delta[0] !== '전일대비') throw new Error(invalid);
  const { key, index } = day(current[0]);
  const today = Math.floor((now.getTime() + 9 * 3600_000) / dayMs);
  if (index !== day(before[0]).index + 1 || index > today || index < today - 1)
    throw new Error(invalid);
  const prices = fuels.map(([productCode, productName], i) => {
    const col = i + 1;
    if (header[col] !== productName) throw new Error(invalid);
    const price = amount(current[col]);
    const diff = delta[col];
    const discrepancy = price - amount(before[col]) - amount(diff, true);
    if (Math.abs(Math.round(100 * discrepancy)) > 1) throw new Error(invalid);
    return {
      tradeDate: key,
      productCode,
      productName,
      price,
      diff,
      raw: { date: current[0], name: header[col], price: current[col], diff },
    };
  });
  return {
    provider: 'opinet',
    source: '한국석유공사 오피넷',
    sourceType: 'official_website',
    sourceUrl: url,
    fetchedAt: now.toISOString(),
    count: prices.length,
    prices,
  };
}

export async function readOpinetAverage(timeout: number) {
  try {
    const init = {
      redirect: 'manual',
      credentials: 'omit',
      signal: AbortSignal.timeout(timeout),
    } as const;
    const response = await fetch(url, init);
    const html = await publicText(response, 512 * 1024, invalid);
    return parseOpinetAverage(html, new Date());
  } catch (error) {
    const status = error instanceof HttpError ? ` (HTTP ${error.status})` : '';
    throw new Error(
      invalid + status + ' 오피넷 공시를 확인하거나 daiso setup opinet으로 API 키를 설정하세요.',
    );
  }
}
