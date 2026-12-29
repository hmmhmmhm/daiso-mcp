/** 첫 로컬 API 요청에서만 서비스 모듈을 불러오고 라우터는 명령 실행 단위로 공유합니다. */
import { inquiryResponse } from '../local/inquiryRoutes.js';
import { handleLocalDaisoInventoryByName } from './inventoryByName.js';
import { searchSeoulPlaces } from '../local/seoulPlaces.js';
import { localOpinetStations } from '../local/opinetRegion.js';
import { readOpinetAverage } from '../local/opinetAverage.js';
import { selectStoreDirectory } from '../local/storeSources.js';
import { localCuDirectory } from '../local/cuStoreDirectory.js';
import { localSevenDirectory } from '../local/sevenStoreDirectory.js';
import { listOliveyoungCli } from '../local/oliveyoungListings.js';
import { withOliveyoungWindow } from '../local/oliveyoungSafari.js';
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
import { localGs25SessionFromEnvironment, prepareLocalGs25Inventory } from '../local/gs25SessionFetch.js';

export function createLocalRouter(readSettings: () => NodeJS.ProcessEnv) {
  const cuAuto = localCuDirectory(false);
  const cuWebsite = localCuDirectory(true);
  const auto = localSevenDirectory(false);
  const website = localSevenDirectory(true);
  const app = new Hono<{ Bindings: AppBindings }>();
  registerDaisoRoutes(app);
  app.get('/api/daiso/inventory-by-name', handleLocalDaisoInventoryByName);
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
  return async (request: Request, url: URL) => {
    if (url.searchParams.has('inquiry') || (url.pathname.endsWith('/inventory') && url.searchParams.has('category')))
      return inquiryResponse(request, url, readSettings().DAISO_OLIVEYOUNG_SAFARI === '1');
    // raw GET에도 서비스별 출처 선택을 적용합니다. 잘못된 출처를 생략한 채 조회하지 않습니다.
    const sourcePaths = ['/api/places/search', '/api/cu/stores', '/api/seveneleven/stores',
      '/api/oliveyoung/products', '/api/oliveyoung/stores'];
    const selectedSource = url.searchParams.getAll('source');
    const selectedDirectory = url.searchParams.getAll('storeSource');
    if ((selectedSource.length && (!sourcePaths.includes(url.pathname) || selectedSource.length > 1)) ||
        (selectedDirectory.length && (url.pathname !== '/api/seveneleven/inventory' || selectedDirectory.length > 1)) ||
        (url.pathname === '/api/opinet/average' && url.searchParams.has('region'))) {
      return Response.json({ success: false, error: {
        code: 'INVALID_DATA_SOURCE', message: '이 서비스에서 지원하는 조회 출처를 한 번만 입력하세요.',
      } }, { status: 400 });
    }
    const directory = selectStoreDirectory(url);
    if (directory instanceof Response) return directory;
    const settings = readSettings();
    const bindings: AppBindings = {
      CU_LOCAL_DIRECTORY: directory === 'cu' || settings.DAISO_CU_STORE_SOURCE === 'website' ? cuWebsite : cuAuto,
      SEVEN_LOCAL_DIRECTORY: typeof directory === 'function' ? directory :
        directory === 'seveneleven' || settings.DAISO_SEVEN_STORE_SOURCE === 'website' ? website : auto,
      GS25_API_KEY: settings.GS25_API_KEY,
      GS25_LOCAL_STOCK_FETCH: localGs25SessionFromEnvironment(settings),
      GS25_PREPARE_INVENTORY: prepareLocalGs25Inventory(settings),
      LOCAL_PLACES: searchSeoulPlaces,
      NAVER_CLIENT_ID: settings.NAVER_CLIENT_ID,
      NAVER_CLIENT_SECRET: settings.NAVER_CLIENT_SECRET,
      KAKAO_REST_API_KEY: settings.KAKAO_REST_API_KEY,
      OPINET_API_KEY: settings.OPINET_API_KEY,
      OPINET_LOCAL_STATIONS: localOpinetStations,
      OPINET_LOCAL_AVERAGE: readOpinetAverage,
    };
    if (request.method === 'GET' && url.pathname.startsWith('/api/oliveyoung/') && url.searchParams.has('source'))
      return listOliveyoungCli(url, settings.DAISO_OLIVEYOUNG_SAFARI === '1', request.signal);
    if (url.pathname.startsWith('/api/oliveyoung/') && settings.DAISO_OLIVEYOUNG_SAFARI === '1')
      return withOliveyoungWindow((read) => app.fetch(request, { ...bindings, OY_LOCAL_READ: read }));
    return app.fetch(request, bindings);
  };
}
