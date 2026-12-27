/** 공식 점포찾기에 키워드만 전달하고 거리와 반환 개수는 기기에서 적용합니다. */
import * as z from 'zod';
import type { ToolRegistration } from '../core/types.js';
import type { SevenElevenStoreDirectory } from '../services/seveneleven/types.js';
import { createSearchStoresTool } from '../services/seveneleven/tools/searchStores.js';
import { calculateDistanceM } from '../utils/distance.js';
import { validKoreanCoordinates } from '../utils/geocode.js';
import { localSevenDirectory } from './sevenStoreDirectory.js';
import { sevenZyteDirectory } from './sevenZyte.js';

const coordinate = z.union([
  z.number(),
  z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .transform(Number),
]);
const invalid =
  '세븐일레븐 공식 점포찾기는 website 또는 zyte를 선택하고 매장명·지역과 표시 개수(1~9999)를 확인하세요.';
const radiusM = 3000;
const input = z.object({
  source: z.enum(['website', 'zyte']),
  keyword: z.string().trim().min(1).max(100),
  limit: z.union([z.int().min(1).max(9999), z.string().regex(/^[1-9]\d{0,3}$/)]).optional(),
  latitude: coordinate.optional(),
  longitude: coordinate.optional(),
});

function choose(args: Record<string, unknown>): SevenElevenStoreDirectory | string | undefined {
  if (args.source === undefined && args.latitude === undefined && args.longitude === undefined)
    return;
  const parsed = input.safeParse(args);
  if (!parsed.success) return invalid;
  const { source, latitude, longitude } = parsed.data;
  const search = source === 'zyte' ? sevenZyteDirectory : localSevenDirectory(true);
  if (latitude === undefined && longitude === undefined) return search;
  if (
    latitude === undefined ||
    longitude === undefined ||
    !validKoreanCoordinates(latitude, longitude)
  )
    return '세븐일레븐 점포를 거리순으로 보려면 국내 위도와 경도를 함께 입력하세요.';
  return async (query, limit, timeout, direct) => {
    const result = await search(query, 9999, timeout, direct);
    const matches = result.stores
      .map((store) => ({
        ...store,
        distanceM: calculateDistanceM(latitude, longitude, store.latitude, store.longitude),
      }))
      .filter((store) => store.distanceM <= radiusM)
      .sort((a, b) => a.distanceM - b.distanceM);
    return {
      ...result,
      storeNotice: result.storeNotice + ' 검색 결과 중 직선거리 3km 이내만 표시합니다.',
      totalCount: matches.length,
      stores: matches.slice(0, limit),
    };
  };
}

export function selectSevenCli(params: URLSearchParams) {
  const values = Object.fromEntries(params);
  const duplicate = [['keyword'], ['limit'], ['lat', 'latitude'], ['lng', 'longitude']].some(
    (fields) => fields.flatMap((k) => params.getAll(k)).length > 1,
  );
  const selection = duplicate
    ? '매장 검색어와 표시 개수, 좌표는 한 번씩 입력하세요.'
    : choose({
        ...values,
        latitude: values.lat ?? values.latitude,
        longitude: values.lng ?? values.longitude,
      });
  if (typeof selection === 'string')
    return Response.json(
      { success: false, error: { code: 'INVALID_DIRECTORY', message: selection } },
      { status: 400 },
    );
  return selection;
}

export function withSevenStoreSearch(tool: ToolRegistration): ToolRegistration {
  return {
    ...tool,
    metadata: {
      ...tool.metadata,
      inputSchema: {
        ...tool.metadata.inputSchema,
        source: z
          .enum(['website', 'zyte'])
          .optional()
          .describe(
            '세븐일레븐 공식 점포찾기. website는 직접 조회하고 zyte는 매장 검색어를 Zyte에 전송하며 비용이 발생할 수 있습니다. 재고용 코드는 제공되지 않습니다.',
          ),
        latitude: z
          .number()
          .optional()
          .describe(
            '공식 점포찾기에서 3km 이내를 거리순으로 표시할 기준 위도. 경도와 함께 입력하세요.',
          ),
        longitude: z
          .number()
          .optional()
          .describe('위도와 함께 사용할 기준 경도. 좌표는 외부로 보내지 않습니다.'),
      },
    },
    handler: async (args) => {
      const directory = choose(args as Record<string, unknown>);
      if (typeof directory === 'string') throw new Error(directory);
      if (!directory) return tool.handler(args);
      return createSearchStoresTool(undefined, { localStoreDirectory: directory }).handler(args);
    },
  };
}
