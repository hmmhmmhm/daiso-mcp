/**
 * OpenAPI 컴포넌트 스키마 정의 (다이소/올리브영)
 */

export const OPENAPI_DAISO_OLIVEYOUNG_COMPONENT_SCHEMAS = {
        Product: {
          type: 'object',
          description: '제품 정보',
          properties: {
            id: { type: 'string', description: '제품 ID', example: '1234567890' },
            name: { type: 'string', description: '제품명', example: 'PP 수납박스 대형' },
            price: { type: 'integer', description: '가격 (원)', example: 5000 },
            imageUrl: {
              type: 'string',
              description: '제품 이미지 URL',
              example: 'https://cdn.daisomall.co.kr/...',
            },
            soldOut: { type: 'boolean', description: '품절 여부', example: false },
            isNew: { type: 'boolean', description: '신상품 여부', example: false },
            pickupAvailable: { type: 'boolean', description: '매장 픽업 가능 여부', example: true },
          },
        },
        ProductDetail: {
          type: 'object',
          description: '제품 상세 정보',
          properties: {
            id: { type: 'string', description: '제품 ID' },
            name: { type: 'string', description: '제품명' },
            price: { type: 'integer', description: '가격 (원)' },
            currency: { type: 'string', description: '통화', example: 'KRW' },
            imageUrl: { type: 'string', description: '제품 이미지 URL' },
            brand: { type: 'string', description: '브랜드명' },
            soldOut: { type: 'boolean', description: '품절 여부' },
            isNew: { type: 'boolean', description: '신상품 여부' },
          },
        },
        InventoryProduct: {
          type: 'object',
          description: '재고 응답에 포함되는 상품 요약 정보',
          properties: {
            id: { type: 'string', description: '제품 ID' },
            name: { type: 'string', description: '제품명' },
            imageUrl: { type: 'string', description: '제품 이미지 URL' },
            brand: { type: 'string', description: '브랜드명' },
            soldOut: { type: 'boolean', description: '품절 여부' },
            isNew: { type: 'boolean', description: '신상품 여부' },
          },
        },
        Store: {
          type: 'object',
          description: '매장 정보',
          properties: {
            name: { type: 'string', description: '매장명', example: '다이소 강남역점' },
            phone: { type: 'string', description: '전화번호', example: '02-1234-5678' },
            address: {
              type: 'string',
              description: '주소',
              example: '서울특별시 강남구 강남대로 123',
            },
            lat: { type: 'number', format: 'float', description: '위도', example: 37.4979 },
            lng: { type: 'number', format: 'float', description: '경도', example: 127.0276 },
            openTime: { type: 'string', description: '영업 시작 시간', example: '10:00' },
            closeTime: { type: 'string', description: '영업 종료 시간', example: '22:00' },
            options: {
              type: 'object',
              description: '매장 옵션',
              properties: {
                parking: { type: 'boolean', description: '주차 가능 여부' },
                pickup: { type: 'boolean', description: '픽업 가능 여부' },
                taxFree: { type: 'boolean', description: '면세 가능 여부' },
              },
            },
          },
        },
        StoreInventory: {
          type: 'object',
          description: '매장 재고 정보',
          properties: {
            storeCode: { type: 'string', description: '매장 코드', example: 'ST001' },
            storeName: { type: 'string', description: '매장명', example: '다이소 강남역점' },
            address: { type: 'string', description: '주소' },
            distance: { type: 'string', description: '거리', example: '0.5km' },
            quantity: { type: 'integer', nullable: true, description: '재고 수량', example: 12 },
            options: {
              type: 'object',
              properties: {
                parking: { type: 'boolean' },
                pickup: { type: 'boolean' },
              },
            },
          },
        },
        ProductSearchResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: {
              type: 'object',
              properties: {
                products: { type: 'array', items: { $ref: '#/components/schemas/Product' } },
              },
            },
            meta: {
              type: 'object',
              properties: {
                total: { type: 'integer', description: '전체 결과 수' },
                page: { type: 'integer', description: '현재 페이지' },
                pageSize: { type: 'integer', description: '페이지당 결과 수' },
              },
            },
          },
        },
        ProductDetailResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: { $ref: '#/components/schemas/ProductDetail' },
          },
        },
        StoreSearchResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: {
              type: 'object',
              properties: {
                stores: { type: 'array', items: { $ref: '#/components/schemas/Store' } },
              },
            },
            meta: {
              type: 'object',
              properties: { total: { type: 'integer', description: '전체 결과 수' } },
            },
          },
        },
        InventoryResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: {
              type: 'object',
              properties: {
                productId: { type: 'string', description: '제품 ID' },
                product: { $ref: '#/components/schemas/InventoryProduct' },
                location: {
                  type: 'object',
                  properties: {
                    latitude: { type: 'number', format: 'float' },
                    longitude: { type: 'number', format: 'float' },
                  },
                },
                onlineStock: { type: 'integer', nullable: true, description: '온라인 재고 수량', example: 150 },
                storeInventory: {
                  type: 'object',
                  properties: {
                    totalStores: { type: 'integer', description: '전체 매장 수' },
                    inStockCount: { type: 'integer', description: '재고 있는 매장 수' },
                    unknownStockCount: { type: 'integer', description: '수량을 확인하지 못한 매장 수' },
                    stores: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/StoreInventory' },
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
        OliveyoungStore: {
          type: 'object',
          description: '올리브영 매장 정보',
          properties: {
            storeCode: { type: 'string', example: 'D176' },
            storeName: { type: 'string', example: '올리브영 명동 타운' },
            address: { type: 'string', example: '서울특별시 중구 명동길 53' },
            latitude: { type: 'number', format: 'float', example: 37.56409158 },
            longitude: { type: 'number', format: 'float', example: 126.9851771 },
            pickupYn: { type: 'boolean', example: false },
            o2oRemainQuantity: { type: 'integer', nullable: true, example: 0 },
          },
        },
        OliveyoungProduct: {
          type: 'object',
          description: '올리브영 상품 재고 정보',
          properties: {
            goodsNumber: { type: 'string', example: 'A000000200614' },
            goodsName: { type: 'string', example: '달바 퍼플 톤업 선크림 듀오 기획' },
            imageUrl: {
              type: 'string',
              example: 'https://image.oliveyoung.co.kr/uploads/images/goods/10/0000/0020/A00000020061401ko.jpg',
            },
            priceToPay: { type: 'integer', example: 32130 },
            originalPrice: { type: 'integer', example: 51000 },
            discountRate: { type: 'integer', example: 37 },
            o2oStockFlag: { type: 'boolean', nullable: true, description: '올리브영 원본 재고 가능 플래그', example: true },
            o2oRemainQuantity: { type: 'integer', nullable: true, description: '올리브영 원본 잔여 수량 필드. 0이어도 재고가 있을 수 있음', example: 0 },
            inStock: { type: 'boolean', description: '재고가 확인된 경우에만 true. 미확인, 품절, 미판매는 stockStatus로 구분', example: true },
            stockStatus: { type: 'string', enum: ['in_stock', 'out_of_stock', 'not_sold', 'unknown'], example: 'in_stock' },
            stockSource: { type: 'string', enum: ['global_search', 'nearby_store'], example: 'nearby_store' },
            storeInventory: { $ref: '#/components/schemas/OliveyoungProductStoreInventory' },
          },
        },
        OliveyoungStockStore: {
          type: 'object',
          description: '올리브영 상품별 매장 재고 상태',
          properties: {
            storeCode: { type: 'string', example: 'B040' },
            storeName: { type: 'string', example: '안산중앙역점' },
            address: { type: 'string', example: '경기도 안산시 단원구 고잔2길 65 1층' },
            latitude: { type: 'number', format: 'float', example: 37.3177184 },
            longitude: { type: 'number', format: 'float', example: 126.8385857 },
            distance: { type: 'number', format: 'float', example: 0.07 },
            pickupYn: { type: 'boolean', example: true },
            salesStoreYn: { type: 'boolean', example: true },
            remainQuantity: { type: 'integer', nullable: true, example: 3 },
            o2oRemainQuantity: { type: 'integer', nullable: true, example: 2 },
            stockStatus: { type: 'string', enum: ['in_stock', 'out_of_stock', 'not_sold', 'unknown'], example: 'in_stock' },
            stockLabel: { type: 'string', example: '재고 3개' },
            openYn: { type: 'boolean', example: true },
          },
        },
        OliveyoungProductStoreInventory: {
          type: 'object',
          properties: {
            totalCount: { type: 'integer', example: 1 },
            inStockCount: { type: 'integer', example: 1 },
            outOfStockCount: { type: 'integer', example: 0 },
            notSoldCount: { type: 'integer', example: 0 },
            stores: {
              type: 'array',
              items: { $ref: '#/components/schemas/OliveyoungStockStore' },
            },
          },
        },
        OliveyoungStoreSearchResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: {
              type: 'object',
              properties: {
                stores: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/OliveyoungStore' },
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
        OliveyoungProductSearchResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: {
              type: 'object',
              properties: {
                keyword: { type: 'string', example: '마스크팩' },
                count: { type: 'integer', example: 2 },
                products: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/OliveyoungProduct' },
                },
              },
            },
            meta: {
              type: 'object',
              properties: {
                total: { type: 'integer' },
                page: { type: 'integer' },
                pageSize: { type: 'integer' },
                nextPage: { type: 'boolean' },
              },
            },
          },
        },
        OliveyoungInventoryResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: {
              type: 'object',
              properties: {
                keyword: { type: 'string', example: '선크림' },
                location: {
                  type: 'object',
                  properties: {
                    latitude: { type: 'number', format: 'float' },
                    longitude: { type: 'number', format: 'float' },
                  },
                },
                nearbyStores: {
                  type: 'object',
                  properties: {
                    totalCount: { type: 'integer' },
                    stores: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/OliveyoungStore' },
                    },
                  },
                },
                inventory: {
                  type: 'object',
                  properties: {
                    totalCount: { type: 'integer' },
                    nextPage: { type: 'boolean' },
                    stockCheckedCount: { type: 'integer' },
                    stockUncheckedCount: { type: 'integer' },
                    unknownStockCount: { type: 'integer', description: '매장 재고를 조회했지만 판단할 수 없는 상품 수' },
                    inStockCount: { type: 'integer' },
                    outOfStockCount: { type: 'integer' },
                    notSoldCount: { type: 'integer' },
                    products: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/OliveyoungProduct' },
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
        OliveyoungTodayDealsResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: {
              type: 'object',
              properties: {
                date: { type: 'string', example: '2026-11-02', description: '한국 날짜' },
                brandDealCount: { type: 'integer' },
                todayDealCount: { type: 'integer' },
                upcomingDealCount: { type: 'integer', nullable: true },
                truncated: { type: 'boolean' },
                brandDeals: { type: 'array', items: { type: 'object' }, description: '오늘의 브랜드 특가' },
                todayDeals: { type: 'array', items: { type: 'object' }, description: '오늘의 특가 전체 (인기순)' },
                upcomingDeals: {
                  type: 'array',
                  nullable: true,
                  items: { type: 'object' },
                  description: '다음 오특 예고 (가격 없음). null은 미확인, 빈 목록은 예고 없음',
                },
                note: { type: 'string' },
              },
            },
          },
        },
};
