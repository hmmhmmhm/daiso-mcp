/** CU 공식 상품안내에서 지정한 분류의 첫 페이지만 읽습니다. gdIdx는 웹 상세 번호입니다. */
import {
  attribute,
  elements,
  type HtmlElement,
  isClosed,
  parsePublicHtml,
  visibleText,
} from '../utils/publicHtml.js';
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

function plainField(row: HtmlElement, tag: string) {
  const fields = elements(row, tag);
  const field = fields[0];
  if (
    fields.length !== 1 ||
    !isClosed(field) ||
    field.childNodes.length !== 1 ||
    !('value' in field.childNodes[0])
  )
    throw new Error(invalid);
  return field.childNodes[0].value.trim();
}

function readRow(row: HtmlElement) {
  const names = elements(row, 'div', 'name');
  const prices = elements(row, 'div', 'price');
  if (names.length !== 1 || prices.length !== 1) throw new Error(invalid);
  const id = /^view\(([1-9]\d{0,11})\);$/.exec(attribute(names[0], 'onclick'))?.[1];
  const name = plainField(names[0], 'p');
  const price = plainField(prices[0], 'strong');
  if (
    !id ||
    !name ||
    name.length > 180 ||
    price.length > 12 ||
    !/^(?:[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(price)
  )
    throw new Error(invalid);
  return { id, name, price: Number(price.replaceAll(',', '')) };
}

export function parseCuCatalog(html: string) {
  const page = parsePublicHtml(html);
  const wraps = elements(page, 'div', 'prodListWrap');
  if (
    wraps.length !== 1 ||
    !isClosed(wraps[0]) ||
    /access denied|captcha|접근이 제한|접근이 차단|보안 확인/i.test(visibleText(page))
  )
    throw new Error(invalid);

  const wrap = wraps[0];
  const rows = elements(wrap, 'li');
  const text = visibleText(wrap);
  const empty = '조회된 상품이 없습니다.';
  if (!rows.length && text === empty) return [];
  const lists = elements(wrap, 'ul');
  if (
    !rows.length ||
    text.includes(empty) ||
    lists.length !== 1 ||
    !isClosed(lists[0]) ||
    rows.some(
      (row) =>
        row.parentNode !== lists[0] || attribute(row, 'class') !== 'prod_list' || !isClosed(row),
    )
  )
    throw new Error(invalid);
  return rows.map(readRow);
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
