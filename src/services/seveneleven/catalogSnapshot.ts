/** 요청에서 뺀 섹션과 정상 빈 목록, 조회 실패를 구분합니다. */
import { z } from 'zod';
import { ServiceError } from '../../core/errors.js';
import { HttpError } from '../../utils/http.js';
import { hasConvenienceRelay } from '../../utils/convenienceTransport.js';
import { discardSevenElevenRead } from './readCache.js';
import { SEVENELEVEN_API } from './api.js';
import { requestSevenElevenJson, type SevenElevenRequestOptions } from './transport.js';
import type { CatalogSection, SevenElevenCatalogSnapshot } from './types.js';

type Selection = { includeIssues: boolean; includeExhibition: boolean };
type Options = SevenElevenRequestOptions & Partial<Selection>;
type Normalize = {
  products: (rows: unknown[]) => SevenElevenCatalogSnapshot['pages'];
  exhibitions: (rows: unknown[]) => SevenElevenCatalogSnapshot['exhibitions'];
};
const list = z.array(z.unknown());
const envelope = z.object({
  success: z.literal(true).optional(),
  code: z.number().int().min(200).max(299).optional(),
  data: z.union([
    list,
    z.object({ content: list }).transform((v) => v.content),
    z.object({ list }).transform((v) => v.list),
  ]),
});
const endpoints = {
  pages: SEVENELEVEN_API.PRODUCT_PAGES_PATH,
  issues: SEVENELEVEN_API.PRODUCT_ISSUES_PATH,
  exhibitions: SEVENELEVEN_API.EXHIBITION_MAIN_PATH,
};

function invalid() {
  return new ServiceError(
    'SEVENELEVEN_INVALID_RESPONSE',
    '세븐일레븐 카탈로그 형식을 확인할 수 없습니다.',
    502,
    false,
  );
}

function publicError(error: unknown) {
  if (error instanceof ServiceError) return error;
  if (error instanceof HttpError) {
    const status = error.status;
    if (status === 429)
      return new ServiceError(
        'SEVENELEVEN_RATE_LIMITED',
        '세븐일레븐 카탈로그 요청 한도에 도달했습니다.',
        429,
        true,
        status,
        error.quota,
      );
    if (status === 401 || status === 403)
      return new ServiceError(
        'SEVENELEVEN_CATALOG_DENIED',
        `세븐일레븐에서 카탈로그 요청을 거부했습니다 (HTTP ${status}). 공식 앱에서 확인하세요.`,
        502,
        false,
        status,
      );
    return new ServiceError(
      'SEVENELEVEN_CATALOG_FETCH_FAILED',
      `세븐일레븐 카탈로그 요청에 실패했습니다 (HTTP ${status}).`,
      502,
      status >= 500,
      status,
    );
  }
  return new ServiceError(
    'SEVENELEVEN_CATALOG_FETCH_FAILED',
    '세븐일레븐 카탈로그를 불러오지 못했습니다.',
    502,
    true,
  );
}

export async function collectSevenCatalog(options: Options, normalize: Normalize) {
  const sections: CatalogSection[] = ['pages'];
  if (options.includeIssues !== false) sections.push('issues');
  if (options.includeExhibition !== false) sections.push('exhibitions');
  const result: SevenElevenCatalogSnapshot = { pages: [], issues: [], exhibitions: [] };
  const outcomes = await Promise.allSettled(
    sections.map(async (section) => {
      const response = await requestSevenElevenJson(endpoints[section], 'GET', null, options);
      const parsed = envelope.safeParse(response);
      if (!parsed.success) throw invalid();
      const rows = parsed.data.data;
      if (section === 'exhibitions') result.exhibitions = normalize.exhibitions(rows);
      else result[section] = normalize.products(rows);
      if (result[section].length !== rows.length) throw invalid();
    }),
  );

  const failures: ServiceError[] = [];
  for (const [index, outcome] of outcomes.entries()) {
    if (outcome.status !== 'rejected') continue;
    const section = sections[index];
    const error = publicError(outcome.reason);
    if (
      error.code === 'SEVENELEVEN_INVALID_RESPONSE' &&
      !options.bypassCache &&
      !hasConvenienceRelay(options)
    ) {
      discardSevenElevenRead(endpoints[section], null, options.timeout ?? 15000);
    }
    failures.push(error);
    result[section] = [];
    result.errors ??= {};
    result.errors[section] = {
      code: error.code,
      message: error.message,
      upstreamStatus: error.upstreamStatus,
    };
  }
  // 인증과 한도 정보를 가진 중계 오류는 부분 성공으로 바꾸지 않습니다.
  if (failures.length && (hasConvenienceRelay(options) || failures.length === sections.length)) {
    throw (
      failures.find((error) => error.status === 429) ??
      failures.find((error) => !error.retryable) ??
      failures[0]
    );
  }
  return result;
}

/** CLI와 MCP는 실패한 목록의 건수를 null로 표시합니다. */
export function catalogResponse(
  snapshot: SevenElevenCatalogSnapshot,
  options: Selection & { limit: number },
) {
  function section(key: CatalogSection) {
    const error = snapshot.errors?.[key];
    if (error) return { available: false, totalCount: null, items: [], error };
    if (
      (key === 'issues' && !options.includeIssues) ||
      (key === 'exhibitions' && !options.includeExhibition)
    ) {
      return { requested: false, totalCount: 0, items: [] };
    }
    const values = snapshot[key];
    return { totalCount: values.length, items: values.slice(0, options.limit) };
  }
  return {
    options,
    ...(snapshot.errors && { partial: true }),
    pages: section('pages'),
    issues: section('issues'),
    exhibitions: section('exhibitions'),
  };
}
