import { expect, it } from 'vitest';
import { parseCuCatalog } from '../../src/local/cuCatalog.js';
import { parseSevenStoreDirectory } from '../../src/local/sevenStoreDirectory.js';
import { parseCuWebStores } from '../../src/services/cu/website.js';

const product =
  '<li class="prod_list"><div onclick="view(987);" class="name"><p>빵&amp;우유</p></div>' +
  '<div class="price"><strong>1,200</strong></div></li>';
const catalog = (content: string) => `<div class="prodListWrap"><ul>${content}</ul></div>`;
const store = '<tr><td><span class="name">정문&#32;점</span></td></tr>';
const card =
  '<li><a href="javascript:markerClick(1,37.5,127)">' +
  '<span>정문점<img src="ico_cd.png"><img src="other.png"></span><span>서울</span></a></li>';
const directory = (content: string) =>
  `<input value="정문" id="storeText"><div class="list_stroe type02"><ul>${content}</ul></div>`;
function inactive(html: string) {
  return (
    `<!--${html}--><script>${html}</script><style>${html}</style><template>${html}</template>` +
    `<noscript>${html}</noscript><div hidden>${html}</div>`
  );
}

it('주석, 스크립트, 스타일, 대체 콘텐츠, 숨긴 목록은 결과에 포함하지 않는다', () => {
  const goods = catalog(product);
  expect(parseCuCatalog(inactive(goods) + goods)).toEqual([
    { id: '987', name: '빵&우유', price: 1200 },
  ]);
  const table = `<table>${store}</table>`;
  expect(parseCuWebStores(inactive(table) + table).map((s) => s.storeName)).toEqual(['정문 점']);
  const seven = directory(card);
  expect(parseSevenStoreDirectory(inactive(seven) + seven, '정문', 1).stores[0]).toMatchObject({
    storeName: '정문점',
    services: ['CD'],
  });
});

it('CU 상품 행의 번호, 이름, 가격과 목록 경계가 모호하면 결과를 돌려주지 않는다', () => {
  const valid = catalog(product);
  for (const body of [
    valid.replace('class="name"', 'class="product"'),
    valid.replace('</p>', '</p><p>중복</p>'),
    valid.replace('</p>', ''),
    valid.replace('빵&amp;우유', '<em>빵</em>'),
    valid.replace('빵&amp;우유', ' '),
    valid.replace('빵&amp;우유', '빵'.repeat(181)),
    valid.replace('1,200', '1'.repeat(13)),
    valid.replace('</ul>', '</ul><ul></ul>'),
    valid.replace('<li', '<div><li').replace('</li>', '</li></div>'),
    valid.replace('</ul>', '</ul>조회된 상품이 없습니다.'),
  ])
    expect(() => parseCuCatalog(body)).toThrow('상품 목록');
});

it('CU 매장에서 잘린 행은 거부하며 서비스 이름을 이미지의 설명으로 추측하지 않는다', () => {
  expect(() => parseCuWebStores(store.replace('</tr>', ''))).toThrow('CU 공식 웹');
  expect(() => parseCuWebStores(store.replace('</span>', ''))).toThrow('CU 공식 웹');
  const withService = store.replace(
    '</td>',
    '<ul><li class="sevice01 on"><img alt="24시간"></li></ul></td>',
  );
  expect(parseCuWebStores(withService)[0]).not.toHaveProperty('services');
});

it('세븐일레븐의 검색어, 목록, 좌표와 표시 정보는 하나의 닫힌 결과에서 확인한다', () => {
  const valid = directory(card);
  for (const body of [
    valid.replace('value="정문"', 'value=""'),
    valid.replace('</div>', ''),
    valid.replace('</ul>', ''),
    valid.replace('type02', 'type01'),
    directory(`<div>${card}</div>`),
    directory('<li class="no_data"><span>확인 중</span></li>'),
    directory('<li class="no_data">검색 결과가 없습니다.</li>'),
    valid.replace('markerClick', 'unused'),
    valid.replace('</a>', ''),
    valid.replace('<span>서울</span>', ''),
    valid.replace('<span>정문점', '<div>정문점').replace('</span><span>서울</span>', '</div>'),
    valid + valid,
  ])
    expect(() => parseSevenStoreDirectory(body, '정문', 1)).toThrow('점포찾기');
});
