import { afterEach, expect, it, vi } from 'vitest';
import { parseCuCatalog, searchCuCatalog } from '../../src/local/cuCatalog.js';

const row =
  '<li class="prod_list"><div class="name" onclick="view(123);"><p> A&amp;B 커피 </p></div>' +
  '<div class="price"><strong>2,500</strong><span class="won">원</span></div></li>';
const wrap = '<div class="prodListWrap">';
const list = wrap + '<ul>' + row + '</ul></div>';
const empty = wrap + '<div>조회된 상품이 없습니다.</div></div>';

afterEach(() => vi.unstubAllGlobals());

it('CU 상품안내의 분류와 상품명만 전송하며 상세 번호와 판매가를 읽는다', async () => {
  const post = vi.fn(async (_url: string, _init: RequestInit) => new Response(list));
  vi.stubGlobal('fetch', post);
  expect(await searchCuCatalog('A&B', '음료')).toEqual([
    { name: 'A&B 커피', id: '123', price: 2500 },
  ]);
  expect(post).toHaveBeenCalledTimes(1);
  const [url, init] = post.mock.calls[0];
  expect(url).toBe('https://cu.bgfretail.com/product/productAjax.do');
  expect(init).toMatchObject({ credentials: 'omit', method: 'POST', redirect: 'manual' });
  expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({
    pageIndex: '1',
    searchMainCategory: '60',
    searchSubCategory: '',
    listType: '',
    searchCondition: '',
    searchUseYn: 'Y',
    gdIdx: '0',
    search1: '',
    search2: '',
    searchKeyword: 'A&B',
  });
  expect(parseCuCatalog('<!--' + row + '--><script>' + row + '</script>' + empty)).toEqual([]);
  expect(parseCuCatalog(list.replace('2,500', '2500'))[0].price).toBe(2500);
});

it('빈 결과와 깨진 목록, 접근 거부, 모호한 상품 행을 구별한다', () => {
  for (const bad of [
    '차단',
    list.slice(0, -6),
    'captcha' + list,
    empty.replace('없습니다', '확인 중입니다'),
    empty.replace('조회된', '<li>조회된'),
    list.replace('</ul>', ''),
    list.replace('</li>', ''),
    list.replace('2,500', '2,50'),
    list.replace('2,500', '0'),
    list.replace('price', 'hidden'),
    list.replace('view(123)', 'view(abc)'),
    list.replace('A&amp;B', '<img>'),
    list.replace(row, row + '<li>잘못된 상품</li>'),
    list + empty,
  ])
    expect(() => parseCuCatalog(bad)).toThrow('상품 목록');
});

it('상태 오류와 본문을 외부에 전달하지 않고 추가 요청을 멈춘다', async () => {
  const get = vi.fn(async () => new Response('private', { status: 403 }));
  vi.stubGlobal('fetch', get);
  await expect(searchCuCatalog('커피', '음료', new AbortController().signal)).rejects.toMatchObject(
    { status: 403 },
  );
  expect(get).toHaveBeenCalledTimes(1);
});
