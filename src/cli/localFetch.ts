/** 로컬 상태 확인과 미지원 경로에는 서비스 초기화가 필요하지 않습니다. */
import { loadOliveyoungMode } from '../local/oliveyoungMode.js';
import { loadProviders } from '../local/providers.js';
import { buildDaisoStoreKeywordVariants } from '../utils/daisoKeyword.js';
import { DEFAULT_BASE_URL } from './constants.js';
import type { createLocalRouter } from './localRouter.js';

const LOCAL_API_PREFIXES = [
  '/api/daiso/', '/api/daiso-jp/', '/api/megabox/', '/api/lottecinema/',
  '/api/emart24/', '/api/cu/', '/api/seveneleven/', '/api/oliveyoung/',
  '/api/gs25/', '/api/cgv/', '/api/dtryx/', '/api/places/', '/api/opinet/',
  '/api/compare/', '/api/lottemart/',
];

// 로컬 fetchStores가 지역 필터 없는 검색어를 이미 보정합니다. 조회 결과는 저장하지 않습니다.
const localClients = new WeakSet<typeof fetch>();

export function cliStoreKeywords(
  fetchImpl: typeof fetch,
  keyword: string,
  region?: Record<string, string>,
): string[] {
  if (localClients.has(fetchImpl) && !region?.sido && !region?.gugun && !region?.dong) {
    return [keyword];
  }
  const variants = buildDaisoStoreKeywordVariants(keyword);
  return variants.length ? variants : [keyword];
}

/** 같은 실행에서 첫 요청이 겹쳐도 라우터 하나만 만듭니다. */
export function createLocalCliFetch(readSettings = () => process.env): typeof fetch {
  let router: ReturnType<typeof createLocalRouter> | undefined;
  const localFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin === DEFAULT_BASE_URL && url.pathname === '/health') {
      return Response.json({ status: 'ready', mode: 'local', upstreamChecked: false });
    }
    if (url.origin !== DEFAULT_BASE_URL || !LOCAL_API_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
      return Response.json(
        { success: false, error: { code: 'LOCAL_SERVICE_UNAVAILABLE', message: '이 명령은 아직 로컬에서 지원하지 않습니다.' } },
        { status: 501 },
      );
    }
    if (!router) {
      const { createLocalRouter } = await import('./localRouter.js');
      router ??= createLocalRouter(readSettings);
    }
    return router(request, url);
  };
  localClients.add(localFetch);
  return localFetch;
}

/** 메뉴에서 변경한 인증 설정은 다음 조회부터 사용하며 파일 값을 환경변수로 고정하지 않습니다. */
export function createInteractiveCliFetch() {
  return createLocalCliFetch(() => {
    const settings = { ...process.env };
    loadProviders(false, settings);
    loadOliveyoungMode(settings);
    return settings;
  });
}
