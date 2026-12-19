/** CU 재고 확인 도구 */
import * as z from 'zod';
import type { McpToolResponse, ToolRegistration } from '../../../core/types.js';
import type { ConvenienceTransportOptions } from '../../../utils/convenienceTransport.js';
import { lookupCuInventory, type CuInventoryArgs } from '../inventoryLookup.js';

interface CuInventoryToolOptions extends ConvenienceTransportOptions {
  zyteApiKey?: string;
  googleMapsApiKey?: string;
  kakaoRestApiKey?: string;
  naverClientId?: string;
  naverClientSecret?: string;
}

interface CheckInventoryArgs extends CuInventoryArgs, CuInventoryToolOptions {
  timeoutMs?: number;
}

async function checkInventory(args: CheckInventoryArgs): Promise<McpToolResponse> {
  const result = await lookupCuInventory(args, {
    ...args,
    timeout: args.timeoutMs ?? 15000,
    apiKey: args.zyteApiKey,
  });

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
}

export function createCheckInventoryTool(options: CuInventoryToolOptions = {}): ToolRegistration {
  return {
    name: 'cu_check_inventory',
    metadata: {
      title: 'CU 재고 확인',
      description: '상품 키워드로 CU 재고를 조회하고 주변 매장 정보를 함께 반환합니다.',
      inputSchema: {
        keyword: z.string().describe('재고를 확인할 상품 검색어 (예: 과자, 커피, 도시락)'),
        latitude: z
          .number()
          .optional()
          .describe('위도 (없으면 storeKeyword 기반으로 좌표 추정 시도)'),
        longitude: z
          .number()
          .optional()
          .describe('경도 (없으면 storeKeyword 기반으로 좌표 추정 시도)'),
        storeKeyword: z.string().optional().describe('주변 매장 필터 키워드 (예: 강남, 안산)'),
        size: z
          .number()
          .int()
          .positive()
          .optional()
          .default(20)
          .describe('재고 검색 결과 수 (기본값: 20)'),
        offset: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .default(0)
          .describe('재고 검색 시작 오프셋 (기본값: 0)'),
        searchSort: z
          .string()
          .optional()
          .default('recom')
          .describe('재고 정렬 방식 (기본값: recom)'),
        storeLimit: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .default(10)
          .describe('반환할 주변 매장 최대 수 (기본값 10, 0이면 매장 조회 생략)'),
        timeoutMs: z
          .number()
          .optional()
          .default(15000)
          .describe('요청 제한 시간(ms, 기본값: 15000)'),
      },
    },
    handler: ((args: CheckInventoryArgs) =>
      checkInventory({
        ...args,
        ...options,
        zyteApiKey: options.zyteApiKey ?? args.zyteApiKey,
        googleMapsApiKey: options.googleMapsApiKey ?? args.googleMapsApiKey,
      })) as (args: unknown) => Promise<McpToolResponse>,
  };
}
