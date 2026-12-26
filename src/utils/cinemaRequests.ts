/** 영화관 지점과 회차를 조회할 때 원본별 요청 폭주를 방지합니다. */
import { ServiceError } from '../core/errors.js';

export const CINEMA_CONCURRENCY = 6;
const CINEMAS = { MEGABOX: '메가박스', LOTTECINEMA: '롯데시네마' };

/** 접근 거절, 호출 한도 초과, 게이트웨이 장애는 다른 지점으로 이어서 요청하지 않습니다. */
export function checkCinemaAccess(service: keyof typeof CINEMAS, status?: number): void {
  const name = CINEMAS[service];
  if (status === 401 || status === 403) {
    throw new ServiceError(
      `${service}_ACCESS_DENIED`,
      `${name}에서 조회를 거절했습니다.`,
      502,
      false,
      status,
    );
  }
  if (status === 429) {
    throw new ServiceError(
      `${service}_RATE_LIMITED`,
      `${name} 요청 한도를 초과했습니다.`,
      429,
      true,
      status,
    );
  }
  if (status === undefined || [502, 503, 504].includes(status)) {
    throw new ServiceError(
      `${service}_UNAVAILABLE`,
      `${name}에 일시적으로 연결할 수 없습니다.`,
      503,
      true,
      status,
    );
  }
}

/** HTML 오류 페이지와 잘못된 JSON에 포함된 원본 내용을 사용자에게 노출하지 않습니다. */
export async function readCinemaJson<T>(
  service: keyof typeof CINEMAS,
  response: Response,
): Promise<T> {
  try {
    const body: unknown = await response.json();
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      throw new SyntaxError();
    }
    return body as T;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new ServiceError(
      `${service}_INVALID_RESPONSE`,
      `${CINEMAS[service]} 원본 응답을 읽을 수 없습니다. 잠시 후 다시 조회해주세요.`,
      502,
      true,
      response.status,
    );
  }
}

/** 한 번의 조회에서 전체 상세 요청에 같은 마감 시간을 적용하고 입력 순서를 유지합니다. */
export async function mapCinemaRequests<T, R>(
  items: readonly T[],
  timeout: number,
  timeoutError: ServiceError,
  request: (item: T, remainingMs: number) => Promise<R>,
): Promise<R[]> {
  const deadline = Date.now() + timeout;
  const results: R[] = new Array(items.length);
  let next = 0;
  let stopped = false;

  async function run(): Promise<void> {
    try {
      while (!stopped && next < items.length) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw timeoutError;
        const index = next++;
        results[index] = await request(items[index], remaining);
      }
    } catch (error) {
      stopped = true;
      throw error;
    }
  }

  // 다른 조회와 공유 중인 지점 요청을 기다리더라도 이 조회의 마감 시간은 지킵니다.
  let timer: ReturnType<typeof setTimeout>;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timeoutError), timeout);
  });
  try {
    const workers = Array.from({ length: Math.min(CINEMA_CONCURRENCY, items.length) }, run);
    await Promise.race([Promise.all(workers), expired]);
    if (Date.now() >= deadline) throw timeoutError;
    return results;
  } finally {
    stopped = true;
    clearTimeout(timer!);
  }
}
