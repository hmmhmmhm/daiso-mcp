/**
 * OpenAPI 컴포넌트 스키마 정의 (세븐일레븐)
 */

const sourceProperties = {
  storeSource: { type: 'string', enum: ['official_website'] },
  storeNotice: { type: 'string', description: '공식 점포찾기에서 확인 가능한 정보와 제한' },
} as const;
const storeProperties = {
  storeCode: { type: 'string', description: '웹 점포찾기에는 앱용 코드가 없어 빈 문자열입니다.' },
  storeName: { type: 'string', example: '안산중앙일번가점' },
  address: { type: 'string', example: '경기 안산시 단원구 중앙대로 907 2동 2121호' },
  latitude: { type: 'number', format: 'float', example: 37.317371500357 },
  longitude: { type: 'number', format: 'float', example: 126.837004318586 },
} as const;
const product = { $ref: '#/components/schemas/SevenElevenProduct' } as const;
const catalogProducts = {
  type: 'object',
  properties: {
    totalCount: { type: 'integer' },
    items: { type: 'array', items: product },
  },
} as const;
function result<T extends Record<string, unknown>>(properties: T) {
  return {
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      data: { type: 'object', properties },
    },
  } as const;
}

export const OPENAPI_SEVENELEVEN_COMPONENT_SCHEMAS = {
  SevenElevenProductSearchResponse: result({
    query: { type: 'string' },
    count: { type: 'integer' },
    totalCount: { type: 'integer' },
    collectionIds: { type: 'array', items: { type: 'string' } },
    products: { type: 'array', items: product },
  }),
  SevenElevenStoreSearchResponse: result({
    keyword: { type: 'string' },
    count: { type: 'integer' },
    totalCount: { type: 'integer' },
    ...sourceProperties,
    stores: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ...storeProperties,
          pickupEnabled: { type: 'boolean' },
          deliveryEnabled: { type: 'boolean', nullable: true },
          closeYn: { type: 'string' },
        },
      },
    },
  }),
  SevenElevenPopwordsResponse: result({
    label: { type: 'string' },
    count: { type: 'integer' },
    available: { type: 'boolean' },
    keywords: { type: 'array', items: { type: 'string' } },
    reason: { type: 'string', enum: ['upstream_empty'] },
    note: { type: 'string' },
  }),
  SevenElevenCatalogResponse: result({
    options: {
      type: 'object',
      properties: {
        includeIssues: { type: 'boolean' },
        includeExhibition: { type: 'boolean' },
        limit: { type: 'integer' },
      },
    },
    pages: catalogProducts,
    issues: catalogProducts,
    exhibitions: {
      type: 'object',
      properties: {
        totalCount: { type: 'integer' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              exhibitionIdx: { type: 'integer' },
              exhibitionName: { type: 'string' },
              startDate: { type: 'string' },
              endDate: { type: 'string' },
              productCount: { type: 'integer' },
            },
          },
        },
      },
    },
  }),
  SevenElevenProduct: {
    type: 'object',
    properties: {
      productNo: { type: 'string' },
      itemCode: { type: 'string', example: '8801056252243' },
      itemName: { type: 'string', example: '칠성)핫식스더킹퍼플500ml' },
      salePrice: { type: 'integer', nullable: true, example: 3000 },
      imageUrl: { type: 'string', nullable: true, example: '' },
    },
  },
  SevenElevenStockError: {
    type: 'object',
    nullable: true,
    properties: {
      cause: { type: 'string', example: 'api' },
      httpStatus: { type: 'integer', nullable: true, example: 400 },
      code: { type: 'integer', nullable: true, example: 501 },
      message: { type: 'string', example: 'RSA 복호화 실패' },
      raw: { type: 'string', nullable: true },
    },
  },
  SevenElevenStoreInventory: {
    type: 'object',
    properties: {
      ...storeProperties,
      stockQuantity: {
        type: 'integer',
        minimum: -1,
        description: '-1은 수량 미확인, 0은 품절입니다.',
        example: 14,
      },
      isSoldOut: { type: 'boolean', example: false },
      distanceM: { type: 'integer', nullable: true, example: 100 },
    },
  },
  SevenElevenInventoryResponse: {
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      data: {
        type: 'object',
        properties: {
          keyword: { type: 'string', example: '핫식스' },
          storeKeyword: { type: 'string', example: '안산 중앙역' },
          product: {
            anyOf: [{ $ref: '#/components/schemas/SevenElevenProduct' }, { type: 'null' }],
          },
          ...sourceProperties,
          stockAvailable: { type: 'boolean', example: true },
          stockError: { $ref: '#/components/schemas/SevenElevenStockError' },
          note: {
            type: 'string',
            example: '실시간 재고 데이터가 포함되어 있습니다.',
          },
          inventory: {
            type: 'object',
            properties: {
              totalStoreCount: { type: 'integer', example: 4 },
              inStockStoreCount: { type: 'integer', example: 3 },
              count: { type: 'integer', example: 4 },
              stores: {
                type: 'array',
                items: { $ref: '#/components/schemas/SevenElevenStoreInventory' },
              },
            },
          },
        },
      },
      meta: {
        type: 'object',
        properties: {
          total: { type: 'integer', example: 4 },
          pageSize: { type: 'integer', example: 10 },
        },
      },
    },
  },
} as const;
