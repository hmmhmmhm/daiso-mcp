import { Hono } from 'hono';
import { registerDaisoRoutes } from '../api/routes/daisoRoutes.js';
import { registerDaisoJpRoutes } from '../api/routes/daisoJpRoutes.js';
import { registerMegaboxRoutes } from '../api/routes/megaboxRoutes.js';
import { registerLotteCinemaRoutes } from '../api/routes/lottecinemaRoutes.js';
import { registerEmart24Routes } from '../api/routes/emart24Routes.js';
import { registerCuRoutes } from '../api/routes/cuRoutes.js';
import { registerSevenElevenRoutes } from '../api/routes/sevenelevenRoutes.js';
import { registerOliveyoungRoutes } from '../api/routes/oliveyoungRoutes.js';
import { registerGs25Routes } from '../api/routes/gs25Routes.js';
import { registerCgvRoutes } from '../api/routes/cgvRoutes.js';
import { registerDtryxRoutes } from '../api/routes/dtryxRoutes.js';
import { registerPlacesRoutes } from '../api/routes/placesRoutes.js';
import { registerOpinetRoutes } from '../api/routes/opinetRoutes.js';
import { registerCompareRoutes } from '../api/routes/compareRoutes.js';
import { registerLotteMartRoutes } from '../api/routes/lottemartRoutes.js';
import type { AppBindings } from '../api/response.js';
import { DEFAULT_BASE_URL } from './constants.js';
import { localGs25SessionFromEnvironment } from '../local/gs25SessionFetch.js';

const LOCAL_API_PREFIXES = [
  '/api/daiso/', '/api/daiso-jp/', '/api/megabox/', '/api/lottecinema/',
  '/api/emart24/', '/api/cu/', '/api/seveneleven/', '/api/oliveyoung/',
  '/api/gs25/', '/api/cgv/', '/api/dtryx/', '/api/places/', '/api/opinet/',
  '/api/compare/', '/api/lottemart/',
];

/** Run supported CLI API routes in process; never fall back to the hosted API. */
export function createLocalCliFetch(): typeof fetch {
  const app = new Hono<{ Bindings: AppBindings }>();
  registerDaisoRoutes(app);
  registerDaisoJpRoutes(app);
  registerMegaboxRoutes(app);
  registerLotteCinemaRoutes(app);
  registerEmart24Routes(app);
  registerCuRoutes(app);
  registerSevenElevenRoutes(app);
  registerOliveyoungRoutes(app);
  registerGs25Routes(app);
  registerCgvRoutes(app);
  registerDtryxRoutes(app);
  registerPlacesRoutes(app);
  registerOpinetRoutes(app);
  registerCompareRoutes(app);
  registerLotteMartRoutes(app);
  return async (input, init) => {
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
    return app.fetch(request, {
      GS25_API_KEY: process.env.GS25_API_KEY,
      GS25_LOCAL_STOCK_FETCH: localGs25SessionFromEnvironment(),
      NAVER_CLIENT_ID: process.env.NAVER_CLIENT_ID,
      NAVER_CLIENT_SECRET: process.env.NAVER_CLIENT_SECRET,
      KAKAO_REST_API_KEY: process.env.KAKAO_REST_API_KEY,
      OPINET_API_KEY: process.env.OPINET_API_KEY,
    });
  };
}
