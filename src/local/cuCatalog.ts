/** CU 공식 상품안내에서 지정한 분류의 첫 페이지만 읽습니다. gdIdx는 웹 상세 번호입니다. */
import { publicText } from '../utils/publicText.js';

const categories = {
  간편식사: '10',
  즉석조리: '20',
  과자류: '30',
  아이스크림: '40',
  식품: '50',
  음료: '60',
  생활용품: '70',
} as const;
export const cuCategories = Object.keys(categories) as (keyof typeof categories)[];
const invalid = 'CU 공개 상품 목록을 확인하지 못했습니다.';

function readRow(row: string) {
  const name =
    /<div\s+class="name"\s+onclick="view\(([1-9]\d{0,11})\);">\s*<p>([^<]{1,180})<\/p>\s*<\/div>/i.exec(
      row,
    );
  const value = /<div\s+class="price">\s*<strong>([\d,]{1,12})<\/strong>/i.exec(row);
  if (!name || !value || !/^(?:[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(value[1]))
    throw new Error(invalid);
  return {
    id: name[1],
    name: name[2]
      .replaceAll('&nbsp;', ' ')
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'")
      .replaceAll('&amp;', '&')
      .trim(),
    price: Number(value[1].replaceAll(',', '')),
  };
}

export function parseCuCatalog(html: string) {
  const page = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gi, '').trim();
  if (
    !page.includes('<div class="prodListWrap">') ||
    !page.endsWith('</div>') ||
    /access denied|captcha|접근이 제한|접근이 차단|보안 확인/i.test(page)
  )
    throw new Error(invalid);
  const rows = page.split(/<li\s+class="prod_list">/i).slice(1);
  const empty = page.includes('조회된 상품이 없습니다.');
  if (!rows.length && empty && !page.includes('<li')) return [];
  if (
    !rows.length ||
    empty ||
    !page.includes('</ul>') ||
    rows.length !== page.split(/<li\b/i).length - 1
  )
    throw new Error(invalid);
  return rows.map((row) => {
    const end = row.indexOf('</li>');
    if (end < 0) throw new Error(invalid);
    return readRow(row.slice(0, end));
  });
}

export async function searchCuCatalog(
  keyword: string,
  category: keyof typeof categories,
  signal?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(12000);
  const init = {
    method: 'POST',
    credentials: 'omit',
    redirect: 'manual',
    body: new URLSearchParams({
      pageIndex: '1',
      searchMainCategory: categories[category],
      searchSubCategory: '',
      listType: '',
      searchCondition: '',
      searchUseYn: 'Y',
      gdIdx: '0',
      search1: '',
      search2: '',
      searchKeyword: keyword,
    }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  } as const;
  const response = await fetch('https://cu.bgfretail.com/product/productAjax.do', init);
  return parseCuCatalog(await publicText(response, 512 * 1024, invalid));
}
