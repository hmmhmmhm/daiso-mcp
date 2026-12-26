import { afterEach, expect, it, vi } from 'vitest';
import { parseOpinetAverage, readOpinetAverage } from '../../src/local/opinetAverage.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { fetchOpinetAveragePrices } from '../../src/services/opinet/client.js';
import { createOpinetService } from '../../src/services/opinet/index.js';

const time = new Date('2026-02-28T15:01:00Z');
function table() {
  const tr = (cols: string[], tag = 'td') =>
    '<tr >' + cols.map((s) => `<${tag} class="t">${s}</${tag}>`).join('') + '</tr>';
  return (
    '<h2>평균판매가격</h2><table class="prices"><thead>' +
    tr(['구분', '고급휘발유', '보통휘발유', '자동차용경유', '실내등유'], 'th') +
    '</thead><tbody id="numbox">' +
    tr(['2026년2월27일', '2000.00', '1700.11', '1500.00', '1100.00']) +
    tr(['2026년02월28일', '2,002.23', '1699.99', '1500.00', '1097.00']) +
    tr(['전일대비', '+2.23', '-0.12', '0', '-3.00']) +
    '</tbody></table>'
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('발표일, 네 개의 유종과 가격 차이를 대조한다', () => {
  const result = parseOpinetAverage(table(), time);
  expect(result.count).toBe(4);
  expect(result.prices[0]).toMatchObject({ price: 2002.23, diff: '+2.23', productCode: 'B034' });
  expect(result.prices[1]).toMatchObject({
    tradeDate: '20260228',
    productCode: 'B027',
    price: 1699.99,
    diff: '-0.12',
  });
  expect(result.prices[2]).toMatchObject({ productCode: 'D047', price: 1500, diff: '0' });
  expect(result.prices[3]).toMatchObject({ productCode: 'C004', price: 1097, diff: '-3.00' });
});

it.each([
  ['평균판매가격', '평균공급가격'],
  ['보통휘발유', '기타'],
  ['구분', '항목'],
  ['전일대비', '전년대비'],
  ['2026년2월27일', '2월'],
  ['2026년02월28일', '2026년2월29일'],
  ['2026년2월27일', '2026년2월25일'],
  ['1699.99', '1699원'],
  ['1699.99', '0'],
  ['-3.00', '+3.00'],
  ['numbox', 'other'],
  ['</table>', ''],
  ['<td class="t">1700.11</td>', ''],
  ['<tr >', '<tr></tr><tr>'],
])('%s 변경과 표 잘림을 거부한다', (before, after) => {
  expect(() => parseOpinetAverage(table().replace(before, after), time)).toThrow('확인');
});

it('중복된 표와 현재보다 미래 또는 오래된 가격을 사용하지 않는다', () => {
  expect(() => parseOpinetAverage(table().repeat(2), time)).toThrow('확인');
  for (const day of ['2026-02-27', '2026-03-02'])
    expect(() => parseOpinetAverage(table(), new Date(day))).toThrow('확인');
});

it('키가 없을 때만 CLI와 MCP가 인증값 없이 같은 공식 공시를 읽는다', async () => {
  vi.stubEnv('OPINET_API_KEY', undefined);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(time);
  const fetch = vi.fn(async () => new Response(table()));
  vi.stubGlobal('fetch', fetch);
  const cli = createLocalCliFetch(() => ({}));
  const response = await cli(DEFAULT_BASE_URL + '/api/opinet/average?timeoutMs=8000');
  const tool = createOpinetService({ localAverage: readOpinetAverage }).getTools()[0];
  const result = await tool.handler({});
  const payload = ((await response.json()) as { data: unknown }).data;
  expect(payload).toMatchObject({ count: 4, sourceType: 'official_website' });
  expect(JSON.parse(result.content[0].text)).toEqual(payload);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledWith(
    'https://www.opinet.co.kr/user/dopttot/doptTotSelect.do',
    expect.objectContaining({ redirect: 'manual', credentials: 'omit' }),
  );
});

it('키가 지정되면 API 거절을 웹으로 대체하지 않는다', async () => {
  vi.stubEnv('OPINET_API_KEY', 'dummy');
  const localAverage = vi.fn();
  const fetchImpl = vi.fn(async () => new Response('private', { status: 403 }));
  await expect(fetchOpinetAveragePrices({ localAverage, fetchImpl })).rejects.toThrow('403');
  await expect(
    fetchOpinetAveragePrices({ apiKey: 'key', localAverage, fetchImpl }),
  ).rejects.toThrow('403');
  expect(localAverage).not.toHaveBeenCalled();
});

it('웹 거절과 형식 오류에서 원문을 숨긴다', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(new Response('private failure')),
  );
  await expect(readOpinetAverage(5000)).rejects.toThrow('HTTP 429');
  await expect(readOpinetAverage(5000)).rejects.toThrow('daiso setup opinet');
});
