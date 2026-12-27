import type { OpinetLocalStations } from './types.js';
import type { GeocodeOptions } from '../../utils/geocode.js';
import * as z from 'zod';
import type { McpToolResponse, ToolRegistration } from '../../core/types.js';
import {
  fetchOpinetAveragePrices,
  fetchOpinetLowestStations,
  fetchOpinetStationDetail,
  fetchOpinetStationsAround,
} from './client.js';

function buildTextResponse(payload: object): McpToolResponse {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload as Record<string, unknown>,
  };
}

export function createOpinetAveragePricesTool(
  apiKey?: string,
  localAverage?: import('./types.js').OpinetLocalAverage,
): ToolRegistration {
  return {
    name: 'opinet_get_average_prices',
    metadata: {
      title: '오피넷 전국 평균 유가',
      description: '한국석유공사 오피넷의 전국 평균 유가를 조회합니다.',
      inputSchema: {
        timeoutMs: z.number().optional().default(10000).describe('요청 제한 시간(ms)'),
      },
    },
    handler: (async (args: { timeoutMs?: number }) =>
      buildTextResponse(await fetchOpinetAveragePrices({ apiKey, localAverage, timeoutMs: args.timeoutMs }))) as (
      args: unknown,
    ) => Promise<McpToolResponse>,
  };
}

function regionField(local?: OpinetLocalStations): Record<string, z.ZodType> {
  return local
    ? { region: z.string().optional().describe('시도 이름(예: 서울). API 키 없이 해당 시도 공시만 조회합니다. 주변 검색에는 좌표를 입력하세요.') }
    : {};
}

export function createOpinetLowestStationsTool(apiKey?: string, localStations?: OpinetLocalStations): ToolRegistration {
  return {
    name: 'opinet_get_lowest_price_stations',
    metadata: {
      title: '오피넷 최저가 주유소',
      description: '전국 또는 지역별 최저가 주유소를 유종별로 조회합니다.',
      inputSchema: {
        fuelCode: z
          .enum(['B027', 'D047', 'B034', 'C004', 'K015'])
          .optional()
          .default('B027')
          .describe('유종 코드: B027 휘발유, D047 경유, B034 고급휘발유, C004 실내등유, K015 자동차부탄'),
        ...regionField(localStations),
        areaCode: z.string().optional().describe('오피넷 지역 코드. 미입력 시 전국 기준'),
        count: z.number().optional().default(10).describe('최저가 결과 수(1~20)'),
        timeoutMs: z.number().optional().default(10000).describe('요청 제한 시간(ms)'),
      },
    },
    handler: (async (args: { region?: string; fuelCode?: string; areaCode?: string; count?: number; timeoutMs?: number }) =>
      buildTextResponse(
        await fetchOpinetLowestStations(args, { apiKey, localStations, region: args.region, timeoutMs: args.timeoutMs }),
      )) as (args: unknown) => Promise<McpToolResponse>,
  };
}

export function createOpinetStationsAroundTool(apiKey?: string, googleMapsApiKey?: string, geocodeOptions: GeocodeOptions & { localStations?: OpinetLocalStations } = {}): ToolRegistration {
  return {
    name: 'opinet_search_stations_around',
    metadata: {
      title: '오피넷 반경 내 주유소',
      description:
        'KATEC x/y, 위도/경도, 또는 장소 키워드 기준 반경 내 주유소를 가격순 또는 거리순으로 조회합니다.',
      inputSchema: {
        ...regionField(geocodeOptions.localStations),
        x: z.number().optional().describe('기준 위치 X좌표(KATEC)'),
        y: z.number().optional().describe('기준 위치 Y좌표(KATEC)'),
        latitude: z.number().optional().describe('위도(WGS84)'),
        longitude: z.number().optional().describe('경도(WGS84)'),
        location: z.string().optional().describe('장소/주소 키워드. 예: 강남역, 서울역'),
        radiusMeters: z.number().optional().default(3000).describe('검색 반경 m(100~5000)'),
        fuelCode: z
          .enum(['B027', 'D047', 'B034', 'C004', 'K015'])
          .optional()
          .default('B027')
          .describe('유종 코드'),
        sort: z.enum(['price', 'distance']).optional().default('price').describe('정렬 기준'),
        timeoutMs: z.number().optional().default(10000).describe('요청 제한 시간(ms)'),
      },
    },
    handler: (async (args: {
      region?: string;
      x?: number;
      y?: number;
      latitude?: number;
      longitude?: number;
      location?: string;
      radiusMeters?: number;
      fuelCode?: string;
      sort?: string;
      timeoutMs?: number;
    }) =>
      buildTextResponse(
        await fetchOpinetStationsAround(args, { ...geocodeOptions, apiKey, googleMapsApiKey, region: args.region, timeoutMs: args.timeoutMs }),
      )) as (args: unknown) => Promise<McpToolResponse>,
  };
}

export function createOpinetStationDetailTool(apiKey?: string, localStations?: OpinetLocalStations): ToolRegistration {
  return {
    name: 'opinet_get_station_detail',
    metadata: {
      title: '오피넷 주유소 상세정보',
      description: '오피넷 주유소 ID로 상세 정보, 부가시설, 유종별 가격을 조회합니다.',
      inputSchema: {
        ...regionField(localStations),
        stationId: z.string().describe('오피넷 주유소 ID'),
        timeoutMs: z.number().optional().default(10000).describe('요청 제한 시간(ms)'),
      },
    },
    handler: (async (args: { region?: string; stationId: string; timeoutMs?: number }) =>
      buildTextResponse(
        await fetchOpinetStationDetail(args.stationId, { apiKey, localStations, region: args.region, timeoutMs: args.timeoutMs }),
      )) as (args: unknown) => Promise<McpToolResponse>,
  };
}
