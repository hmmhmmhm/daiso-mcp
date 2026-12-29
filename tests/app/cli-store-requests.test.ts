/** 실제 로컬 라우터에서 매장 검색어를 이중으로 보정하지 않는지 확인합니다. */
import { afterEach, expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli.js';
import { fetchStoresWithKeywordFallback } from '../../src/cli/interactiveFetch.js';
import { createInteractiveCliFetch, createLocalCliFetch } from '../../src/cli/localFetch.js';

const sheet = '<div class="bx-store" data-start="0900" data-end="2200" data-lat="37.5" data-lng="127.0" data-info=\'{}\'><h4 class="place">안산중앙점</h4></div>';
const variants = ['다이소 안산 중앙역', '다이소안산중앙역', '안산중앙역', '안산중앙'];

afterEach(() => {
  vi.restoreAllMocks();
});

function record(found?: string) {
  const queries: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const keyword = new URL(String(input)).searchParams.get('name_address')!;
    queries.push(keyword);
    return new Response(keyword === found ? sheet : '<div></div>');
  });
  return queries;
}

it('빈 결과는 각 후보를 한 번씩만 조회하고 다음 명령에는 새로 요청한다', async () => {
  const queries = record();
  const fetchImpl = createLocalCliFetch();
  const writeOut = vi.fn();
  for (let i = 0; i < 2; i++) {
    expect(await runCli(['stores', variants[0], '--json'], { fetchImpl, writeOut })).toBe(0);
    expect(JSON.parse(writeOut.mock.calls[i][0]).data.stores).toEqual([]);
  }
  expect(queries).toEqual([...variants, ...variants]);
});

it('대화형도 빈 후보를 반복하지 않고 일치하는 매장을 찾으면 중단한다', async () => {
  const queries = record(variants[2]);
  const fetchImpl = createInteractiveCliFetch();
  const found = await fetchStoresWithKeywordFallback(fetchImpl, 'daiso', variants[0]);
  expect(found.stores[0].name).toBe('안산중앙점');
  expect(queries).toEqual(variants.slice(0, 3));
  await fetchStoresWithKeywordFallback(fetchImpl, 'daiso', '구로 역');
  expect(queries.slice(3)).toEqual(['구로 역', '구로역', '구로']);
});

it('지역 필터가 있으면 서비스가 생략하는 보정을 CLI가 수행한다', async () => {
  const queries = record(variants[3]);
  const writeOut = vi.fn();
  expect(await runCli(['stores', variants[0], '--sido', '경기'], { writeOut })).toBe(0);
  expect(queries).toEqual(variants);
  expect(writeOut.mock.calls.flat().join('\n')).toContain('안산중앙점');
});
