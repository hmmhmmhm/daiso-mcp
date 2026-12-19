import type { ConvenienceTransportOptions } from '../../../utils/convenienceTransport.js';
/**
 * CU 주변 매장 탐색 도구
 */

import * as z from 'zod';
import type { McpToolResponse, ToolRegistration } from '../../../core/types.js';
import { lookupCuStores } from '../storeLookup.js';

interface FindNearbyStoresArgs extends ConvenienceTransportOptions {
  latitude?: number;
  longitude?: number;
  keyword?: string;
  limit?: number;
  timeoutMs?: number;
  zyteApiKey?: string;
}

async function findNearbyStores(args: FindNearbyStoresArgs): Promise<McpToolResponse> {
  const result = await lookupCuStores(args, {
    ...args,
    timeout: args.timeoutMs ?? 15000,
    apiKey: args.zyteApiKey,
  });
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
}

export function createFindNearbyStoresTool(
  zyteApiKey?: string,
  transport: ConvenienceTransportOptions = {},
): ToolRegistration {
  return {
    name: 'cu_find_nearby_stores',
    metadata: {
      title: 'CU 주변 매장 탐색',
      description:
        '매장명으로 검색하거나 국내 위도와 경도를 함께 입력하세요. 둘 다 생략하면 서울 기본 위치를 사용합니다.',
      inputSchema: {
        latitude: z.number().optional().describe('위도 (없으면 키워드 기반 검색)'),
        longitude: z.number().optional().describe('경도 (없으면 키워드 기반 검색)'),
        keyword: z.string().optional().describe('매장 검색 키워드 (예: 강남, 명동, 안산)'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .default(20)
          .describe('반환할 최대 매장 수 (기본값: 20)'),
        timeoutMs: z
          .number()
          .optional()
          .default(15000)
          .describe('요청 제한 시간(ms, 기본값: 15000)'),
      },
    },
    handler: ((args: FindNearbyStoresArgs) =>
      findNearbyStores({ ...args, ...transport, zyteApiKey: zyteApiKey ?? args.zyteApiKey })) as (
      args: unknown,
    ) => Promise<McpToolResponse>,
  };
}
