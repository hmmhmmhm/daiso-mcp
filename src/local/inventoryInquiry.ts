/** 수량 조회와 분리된 문의용 공개 검색입니다. 상품과 지점의 취급 관계를 추정하지 않습니다. */
import * as z from 'zod';
import { fetchCuStores } from '../services/cu/client.js';
import { fetchGs25SearchProducts, fetchGs25WebStores } from '../services/gs25/client.js';
import { fetchEmart24Stores, searchEmart24Products } from '../services/emart24/client.js';
import {
  fetchSevenElevenStoresByKeyword,
  searchSevenElevenProducts,
} from '../services/seveneleven/client.js';
import { HttpError } from '../utils/http.js';
import { cuCategories, searchCuCatalog } from './cuCatalog.js';
import { localSevenDirectory } from './sevenStoreDirectory.js';
import { searchOliveyoungDeals } from './oliveyoungDealSearch.js';
import { seoulOliveyoung, seoulStoreQuery } from './seoulOliveyoung.js';

const text = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[^\p{Cc}\p{Cf}\p{Cs}<>]+$/u);
const query = text.max(50);
export const cuCategory = z.enum(cuCategories);
const input = z.strictObject({
  service: z.enum(['cu', 'gs25', 'emart24', 'seveneleven', 'oliveyoung']),
  inquiry: z.literal(true),
  keyword: query,
  storeKeyword: query,
  storeLimit: z.number().int().min(1).max(5).default(2),
  category: cuCategory.optional(),
});
type Args = z.infer<typeof input>;
const options = { timeout: 15000 };
const product = z.object({
  id: z.string().regex(/^[\w.-]{1,64}$/),
  name: text,
  price: z
    .number()
    .nullable()
    .transform((value) =>
      value !== null && Number.isSafeInteger(value) && value > 0 ? value : null,
    ),
  priceFrom: z.boolean().optional(),
  storeAvailabilityUrl: z
    .string()
    .regex(/^https:\/\/m\.oliveyoung\.co\.kr\/m\/mtn\/store\/find-store\?goodsNo=[\w-]+$/)
    .optional(),
});
const branch = z.object({
  storeName: text,
  address: text,
  phone: z
    .string()
    .regex(/^(?:0(?:2|[3-6]\d|70|50\d)-?\d{3,4}-?\d{4}|1\d{3}-?\d{4})$/)
    .catch('')
    .transform((phone) => phone || null),
});

export class InquiryError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export const inquiryUsage =
  '문의용 조회는 상품명과 storeKeyword, 선택 사항인 storeLimit(1~5)만 사용합니다. CU는 상품 분류(category)도 필요합니다.';

async function catalog({ service, keyword, category }: Args, signal?: AbortSignal) {
  switch (service) {
    case 'cu':
      return {
        products: await searchCuCatalog(keyword, category!, signal),
        source: 'cu_catalog',
        notice: `CU 공식 상품안내의 ${category} 첫 페이지에서 검색했습니다. 번호는 웹 상품 상세 번호입니다. 포켓CU에서 재고를 확인하세요.`,
      };
    case 'emart24': {
      const { products } = await searchEmart24Products({ keyword, pageSize: 3 }, options);
      return {
        products: products.map((p) => ({ id: p.pluCd, name: p.goodsName, price: p.viewPrice })),
        source: 'emart24_products',
        notice: '이마트24 상품 검색 결과입니다. 방문 전 지점에 취급 여부와 수량을 문의하세요.',
      };
    }
    case 'gs25': {
      const products = await fetchGs25SearchProducts(keyword, options);
      return {
        products: products.map((p) => ({
          id: p.itemCode,
          name: p.itemName || p.shortItemName,
          price: null,
        })),
        source: 'gs25_products',
        notice: 'GS25 상품 검색 결과입니다. 우리동네GS에서 재고를 확인하세요.',
      };
    }
    case 'seveneleven': {
      const { products } = await searchSevenElevenProducts({ query: keyword, size: 3 }, options);
      return {
        products: products.map((p) => ({ id: p.itemCode, name: p.itemName, price: p.salePrice })),
        source: 'seveneleven_products',
        notice: '세븐일레븐 상품 검색 결과입니다. 세븐앱에서 재고를 확인하세요.',
      };
    }
    case 'oliveyoung': {
      const deals = await searchOliveyoungDeals(
        { kind: 'products', keyword, limit: 3, includeSoldOut: false },
        55000,
        signal,
      );
      return {
        products: deals.products.map((p) => ({
          id: p.goodsNumber,
          name: p.goodsName,
          price: p.priceToPay,
          priceFrom: p.priceFrom,
          storeAvailabilityUrl: p.storeAvailabilityUrl,
        })),
        source: deals.sourceType,
        notice: deals.notice + ' 상품별 링크에서 구매 가능 매장을 확인하세요.',
      };
    }
  }
}

async function directory(
  { service, storeKeyword: keyword, storeLimit: limit }: Args,
  signal?: AbortSignal,
) {
  switch (service) {
    case 'cu':
      return fetchCuStores({ searchWord: keyword }, options);
    case 'emart24':
      return fetchEmart24Stores({ keyword }, options);
    case 'gs25':
      return fetchGs25WebStores(keyword, options);
    case 'seveneleven':
      return fetchSevenElevenStoresByKeyword(
        { keyword, limit },
        { ...options, localStoreDirectory: localSevenDirectory(true) },
      );
    case 'oliveyoung':
      return seoulOliveyoung(seoulStoreQuery.parse({ keyword, limit }), signal);
  }
}

/** 상품이 없을 때나 응답이 잘못됐을 때는 지점 검색어를 전송하지 않습니다. */
export async function inventoryInquiry(raw: unknown, safari: boolean, signal?: AbortSignal) {
  const parsed = input.safeParse(raw);
  if (!parsed.success || (parsed.data.service === 'cu') !== (parsed.data.category !== undefined))
    throw new InquiryError(inquiryUsage);
  const args = parsed.data;
  if (args.service === 'oliveyoung' && !safari)
    throw new InquiryError(
      '올리브영 문의용 조회는 Mac의 Safari에서 오특 상품과 서울 매장 후보를 검색합니다. daiso setup oliveyoung safari로 먼저 선택하세요.',
    );
  let stage = '상품';
  try {
    signal?.throwIfAborted();
    const found = await catalog(args, signal);
    const products = product.array().parse(found.products.slice(0, 3));
    const result = {
      service: args.service,
      mode: 'inventory_inquiry',
      partial: true,
      stockChecked: false,
      productSource: found.source,
      products,
    };
    const notice = '재고 미확인. 상품과 지점은 별도 검색 결과입니다. ' + found.notice;
    if (!products.length)
      return {
        ...result,
        storeSource: null,
        stores: [],
        notice: notice + ' 일치하는 상품이 없어 매장은 검색하지 않았습니다.',
      };
    stage = '매장';
    signal?.throwIfAborted();
    const listed = await directory(args, signal);
    const stores = branch.array().parse(listed.stores.slice(0, args.storeLimit));
    const source =
      'storeSource' in listed && listed.storeSource ? listed.storeSource : 'official_website';
    const storeNotice =
      'storeNotice' in listed && listed.storeNotice ? ' ' + listed.storeNotice : '';
    return {
      ...result,
      storeSource: source,
      stores,
      notice: notice + storeNotice + (stores.length ? '' : ' 일치하는 지점이 없습니다.'),
    };
  } catch (error) {
    const detail = error instanceof HttpError ? ' (HTTP ' + error.status + ')' : '';
    throw new InquiryError(
      `문의용 ${stage} 목록을 확인하지 못했습니다${detail}. 재고는 조회하지 않았습니다.`,
      502,
    );
  }
}
