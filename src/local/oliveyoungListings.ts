/** 로컬에서 Safari 사용을 허용한 뒤 명시적으로 선택하는 공개 상품·매장 검색입니다. */
import * as z from 'zod';
import type { ToolRegistration } from '../core/types.js';
import { runInSafari } from './oliveyoungSession.js';
import { readListing, type ListingQuery } from './oliveyoungListingPage.js';

type Kind = ListingQuery['kind'];
const usage = '상품·매장 검색의 공개 화면은 source=website로 선택합니다.';
const permission =
  '공식 화면을 읽으려면 이 Mac에서 daiso setup oliveyoung safari를 실행하고 로컬 MCP를 다시 시작하세요.';
class ListingInputError extends Error {}

const input = z.object({
  keyword: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[^\p{Cc}\p{Cf}\p{Cs}]+$/u),
  size: z.coerce.number().int().min(1).max(20).optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
  page: z.coerce.number().int().optional(),
  pageIdx: z.coerce.number().int().optional(),
  sort: z.string().optional(),
  includeSoldOut: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((value) => value === 'true')])
    .optional(),
  timeoutMs: z.coerce.number().int().positive().default(60000),
});

async function lookup(
  kind: Kind,
  args: Record<string, unknown>,
  enabled: boolean,
  signal?: AbortSignal,
) {
  if (args.source !== 'website') throw new ListingInputError(usage);
  if (!enabled) throw new ListingInputError(permission);
  if (['lat', 'lng', 'latitude', 'longitude'].some((key) => args[key] !== undefined))
    throw new ListingInputError('공식 픽업매장 찾기에서는 좌표 대신 매장명이나 지역을 입력하세요.');
  const parsed = input.safeParse(args);
  if (!parsed.success) throw new ListingInputError('검색어 1~80자와 조회 개수 1~20을 확인하세요.');
  const { keyword, size, limit, page, pageIdx, sort, timeoutMs, includeSoldOut } = parsed.data;
  if ((page ?? 1) !== 1 || (pageIdx ?? 1) !== 1 || (sort ?? '01') !== '01')
    throw new ListingInputError('공식 화면은 기본 정렬의 첫 페이지에서만 검색할 수 있습니다.');
  const query = {
    kind,
    keyword,
    limit: size ?? limit ?? 20,
    includeSoldOut: includeSoldOut ?? false,
  };
  return runInSafari((read) =>
    read(
      kind === 'stores' ? { pickup: true } : { search: keyword },
      timeoutMs,
      signal,
      (window, deadline, abort) => readListing(window, query, deadline, abort),
    ),
  );
}

export async function listOliveyoungCli(url: URL, enabled: boolean, signal: AbortSignal) {
  try {
    const kind = url.pathname === '/api/oliveyoung/products' ? 'products' : 'stores';
    if (url.pathname !== '/api/oliveyoung/' + kind) throw new ListingInputError(usage);
    const data = await lookup(kind, Object.fromEntries(url.searchParams), enabled, signal);
    return Response.json({ success: true, data });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : '올리브영 공식 화면을 확인하지 못했습니다.';
    const status =
      error instanceof ListingInputError
        ? message === permission
          ? 503
          : 400
        : signal.aborted
          ? 408
          : message.includes('시간이 초과')
            ? 504
            : 502;
    return Response.json(
      { success: false, error: { code: 'OLIVEYOUNG_WEBSITE_FAILED', message } },
      { status },
    );
  }
}

export function withOliveyoungListings(tool: ToolRegistration, enabled: boolean): ToolRegistration {
  const products = tool.name === 'oliveyoung_search_products';
  if (!products && tool.name !== 'oliveyoung_find_nearby_stores') return tool;
  const schema = {
    ...tool.metadata.inputSchema,
    source: z
      .literal('website')
      .optional()
      .describe(
        'Safari 사용 설정 후 선택 가능. 온라인 상품이나 픽업 매장을 키워드로 검색하며 브라우저 방문 기록에 남을 수 있습니다.',
      ),
    // 좌표를 생략하면 기존 도구의 처리기에서 서울 기본 위치를 적용합니다.
    ...(!products ? { latitude: z.number().optional(), longitude: z.number().optional() } : {}),
  };
  return {
    ...tool,
    metadata: { ...tool.metadata, inputSchema: schema },
    handler: async (args) => {
      const options = args as Record<string, unknown>;
      if (options.source === undefined) return tool.handler(args);
      const result = await lookup(products ? 'products' : 'stores', options, enabled);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    },
  };
}
