/**
 * OpenAPI 컴포넌트 스키마 정의 (CU)
 */

export const OPENAPI_CU_COMPONENT_SCHEMAS = {
  CuStore: {
    type: 'object',
    description: 'CU 매장 정보. 확인할 수 없는 좌표와 서비스 제공 여부, 수량은 null입니다.',
    properties: {
      storeCode: { type: 'string', example: '28376' },
      storeName: { type: 'string', example: '중앙하이츠빌점' },
      phone: { type: 'string', example: '0315088023' },
      address: { type: 'string', example: '경기도 안산시 단원구 안산천서로 23' },
      latitude: { type: ['number', 'null'], format: 'float', example: 37.318482 },
      longitude: { type: ['number', 'null'], format: 'float', example: 126.841838 },
      distanceM: { type: ['number', 'null'], example: 97 },
      stock: { type: ['integer', 'null'], example: 10 },
      deliveryYn: { type: ['boolean', 'null'], example: true },
      pickupYn: { type: ['boolean', 'null'], example: false },
      reserveYn: { type: ['boolean', 'null'], example: false },
    },
  },
  CuInventoryItem: {
    type: 'object',
    description: 'CU 재고 검색 상품. 확인할 수 없는 가격과 서비스 제공 여부는 null입니다.',
    properties: {
      itemCode: { type: 'string', example: '8801728108946' },
      itemName: { type: 'string', example: '바삭한 감자칩' },
      price: { type: ['integer', 'null'], minimum: 0, example: 1700 },
      pickupYn: { type: ['boolean', 'null'], example: true },
      deliveryYn: { type: ['boolean', 'null'], example: true },
      reserveYn: { type: ['boolean', 'null'], example: false },
    },
  },
  CuStoreSearchResponse: {
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      data: {
        type: 'object',
        properties: {
          location: {
            type: ['object', 'null'],
            properties: {
              latitude: { type: 'number', format: 'float' },
              longitude: { type: 'number', format: 'float' },
            },
          },
          keyword: { type: 'string' },
          storeSource: { type: 'string', example: 'official_website' },
          storeNotice: { type: 'string' },
          coordinateSource: { type: 'string', example: 'seoul_oa_16483' },
          coordinateDate: { type: 'string', format: 'date' },
          partial: { type: 'boolean' },
          locationSource: {
            type: 'string',
            enum: ['coordinates', 'store_keyword', 'default_seoul'],
          },
          count: { type: 'integer', minimum: 0 },
          stores: {
            type: 'array',
            items: { $ref: '#/components/schemas/CuStore' },
          },
        },
      },
      meta: {
        type: 'object',
        properties: {
          total: { type: 'integer' },
          pageSize: { type: 'integer' },
        },
      },
    },
  },
  CuInventoryResponse: {
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      data: {
        type: 'object',
        properties: {
          keyword: { type: 'string', example: '과자' },
          location: {
            type: ['object', 'null'],
            properties: {
              latitude: { type: 'number', format: 'float' },
              longitude: { type: 'number', format: 'float' },
            },
          },
          locationSource: {
            type: 'string',
            enum: ['coordinates', 'store_address', 'store_keyword', 'default_seoul', 'skipped', 'unavailable'],
          },
          nearbyStores: {
            type: 'object',
            properties: {
              totalCount: { type: 'integer' },
              available: { type: 'boolean' },
              unavailableReason: { type: ['string', 'null'] },
              stockItemCode: { type: ['string', 'null'] },
              stockItemName: { type: ['string', 'null'] },
              selectionReason: { type: ['string', 'null'] },
              summary: {
                type: 'object',
                properties: {
                  confirmedStoreCount: { type: 'integer' },
                  inStockCount: { type: 'integer' },
                  outOfStockCount: { type: 'integer' },
                  unknownStockCount: { type: 'integer' },
                },
              },
              stores: {
                type: 'array',
                items: { $ref: '#/components/schemas/CuStore' },
              },
            },
          },
          inventory: {
            type: 'object',
            properties: {
              totalCount: { type: 'integer' },
              available: { type: 'boolean' },
              unavailableReason: { type: ['string', 'null'] },
              spellModifyYn: { type: 'string', example: 'Y' },
              items: {
                type: 'array',
                items: { $ref: '#/components/schemas/CuInventoryItem' },
              },
            },
          },
        },
      },
      meta: {
        type: 'object',
        properties: {
          total: { type: 'integer' },
          page: { type: 'integer' },
          pageSize: { type: 'integer' },
        },
      },
    },
  },
} as const;
