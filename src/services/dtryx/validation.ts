/** API와 MCP에서 공통으로 사용하는 디트릭스 입력 검증 */
import * as z from 'zod';

export const dtryxLimitSchema = z.number().int().min(1).max(200);
export const dtryxTimeoutSchema = z.number().int().min(1).max(60000);
export const dtryxDateSchema = z.string().refine((value) => {
  if (!/^(\d{8}|\d{4}-\d{2}-\d{2})$/.test(value)) return false;
  const compact = value.replace(/-/g, '');
  const dashed = `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
  const date = new Date(`${dashed}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === dashed;
});

const optionsSchema = z.object({
  limit: dtryxLimitSchema.optional(),
  timeoutMs: dtryxTimeoutSchema.optional(),
  playDate: dtryxDateSchema.optional(),
});
export const DTRYX_INVALID_INPUT =
  'limit은 1~200, timeoutMs는 1~60000 사이의 정수이며 playDate는 유효한 YYYYMMDD 또는 YYYY-MM-DD 날짜여야 합니다.';

export function hasInvalidDtryxOptions(options: unknown): boolean {
  return !optionsSchema.safeParse(options).success;
}

/**
 * 회차 조회 한 번에 원본으로 보낼 수 있는 최대 극장 수입니다.
 * 극장별 요청을 동시에 보내므로 중계 대기 상한(32)보다 작게, 지역별 최대 극장 수보다 크게 둡니다.
 */
export const DTRYX_MAX_SEAT_CINEMAS = 20;
export const DTRYX_FILTER_REQUIRED =
  '회차 조회에는 cinemaCode, keyword, region, brandCode 중 하나가 필요합니다. 극장 목록에서 지역이나 극장명을 확인해 지정해 주세요.';

/** 회차 조회 범위가 너무 넓으면 안내 문구를, 조회해도 되면 undefined 를 돌려줍니다. */
export function getDtryxSeatScopeError(
  filters: { cinemaCode?: string; keyword?: string; region?: string; brandCode?: string },
  cinemaCount: number,
): string | undefined {
  const { cinemaCode, keyword, region, brandCode } = filters;
  if (![cinemaCode, keyword, region, brandCode].some((value) => value?.trim())) {
    return DTRYX_FILTER_REQUIRED;
  }
  if (cinemaCount > DTRYX_MAX_SEAT_CINEMAS) {
    return `조건에 맞는 극장이 ${cinemaCount}곳입니다. 한 번에 ${DTRYX_MAX_SEAT_CINEMAS}곳까지 조회할 수 있으니 region 이나 keyword 로 범위를 좁혀 주세요.`;
  }
  return undefined;
}
