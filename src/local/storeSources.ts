/** 명시적으로 선택한 매장 목록은 앱으로 전환하지 않습니다. */
import * as z from 'zod';
import type { ServiceProvider } from '../core/interfaces.js';
import { createCuService } from '../services/cu/index.js';
import { createSevenElevenService } from '../services/seveneleven/index.js';
import { localCuDirectory } from './cuStoreDirectory.js';
import { selectSevenCli, withSevenStoreSearch } from './sevenStoreSearch.js';
import { localSevenDirectory } from './sevenStoreDirectory.js';

const invalidSource = '공식 매장 검색은 website로 선택하세요.';
const invalidStore = '세븐일레븐 공식 점포찾기에는 매장명이나 지역을 1~100자로 입력하세요.';

function validate(source: unknown, keyword: unknown, seven: boolean) {
  if (source !== 'website') return invalidSource;
  if (seven && (typeof keyword !== 'string' || !keyword.trim() || keyword.trim().length > 100))
    return invalidStore;
}

export function selectStoreDirectory(url: URL) {
  const inventory = url.pathname === '/api/seveneleven/inventory';
  const cu = url.pathname === '/api/cu/stores';
  if (url.pathname === '/api/seveneleven/stores') return selectSevenCli(url.searchParams);
  if (!inventory && !cu) return;
  const field = inventory ? 'storeSource' : 'source';
  if (!url.searchParams.has(field)) return;
  const error = validate(
    url.searchParams.get(field),
    url.searchParams.get(inventory ? 'storeKeyword' : 'keyword'),
    !cu,
  );
  if (error)
    return Response.json(
      { success: false, error: { code: 'INVALID_DIRECTORY', message: error } },
      { status: 400 },
    );
  return cu ? 'cu' : 'seveneleven';
}

function withWebsite(service: ServiceProvider, web: ServiceProvider): ServiceProvider {
  const website = web.getTools();
  return {
    metadata: service.metadata,
    getTools: () =>
      service.getTools().map((tool) => {
        const inventory = tool.name === 'seveneleven_check_inventory';
        const cu = tool.name === 'cu_find_nearby_stores';
        if (tool.name === 'seveneleven_search_stores') return withSevenStoreSearch(tool);
        if (!inventory && !cu) return tool;
        const selected = website.find((other) => other.name === tool.name)!;
        const field = inventory ? 'storeSource' : 'source';
        const description = cu
          ? 'CU 공식 웹 매장 검색. 좌표 검색은 서울 1.5km 이내 대조한 최대 4곳만 표시합니다.'
          : '세븐일레븐 공식 점포찾기. 매장명 또는 지역이 필요합니다. 재고용 점포 코드와 실시간 수량은 제공되지 않습니다.';
        return {
          ...tool,
          metadata: {
            ...tool.metadata,
            inputSchema: {
              ...tool.metadata.inputSchema,
              [field]: z.literal('website').optional().describe(description),
            },
          },
          handler: async (args: unknown) => {
            const input = args as Record<string, unknown>;
            if (input[field] === undefined) return tool.handler(args);
            const error = validate(
              input[field],
              input[inventory ? 'storeKeyword' : 'keyword'],
              !cu,
            );
            if (error) throw new Error(error);
            return selected.handler(args);
          },
        };
      }),
  };
}

export function createLocalCuService() {
  const service = (only: boolean) => createCuService({ localCuDirectory: localCuDirectory(only) });
  return withWebsite(service(process.env.DAISO_CU_STORE_SOURCE === 'website'), service(true));
}

export function createLocalSevenService() {
  const service = (only: boolean) =>
    createSevenElevenService({ localStoreDirectory: localSevenDirectory(only) });
  return withWebsite(service(process.env.DAISO_SEVEN_STORE_SOURCE === 'website'), service(true));
}
