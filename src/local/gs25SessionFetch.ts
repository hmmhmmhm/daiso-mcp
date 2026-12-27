import { ServiceError } from '../core/errors.js';
import { randomUUID } from 'node:crypto';
import { GS25_API } from '../services/gs25/api.js';
import { readLocalGs25Session } from './gs25SessionFile.js';
import { localGs25AccessTokenState, validLocalGs25ApiKey } from './gs25AccessToken.js';
import { Gs25LocalSessionExpiredError } from '../services/gs25/errors.js';

/** A caller-supplied short-lived session; it never reads or refreshes a session file. */
export function createLocalGs25SessionFetch(
  accessToken: string,
  deviceId: string,
  upstream: typeof fetch = fetch,
): typeof fetch {
  const tokenState = localGs25AccessTokenState(accessToken);
  if (tokenState === 'expiring') throw new Gs25LocalSessionExpiredError();
  if (tokenState !== 'usable' || !/^[\w-]{1,100}$/.test(deviceId)) {
    throw new Error('로컬 GS25 세션 설정이 올바르지 않습니다.');
  }
  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== GS25_API.BFF_BASE_URL || url.pathname !== GS25_API.STORE_STOCK_PATH || url.username || url.password || request.method !== 'GET') {
      throw new Error('로컬 GS25 세션은 지정된 재고 조회에만 사용할 수 있습니다.');
    }
    const headers = new Headers(request.headers);
    headers.delete('Api-Key');
    headers.set('Authorization', `Bearer ${accessToken}`);
    headers.set('Accept', 'application/json');
    headers.set('Content-Type', 'application/json');
    headers.set('User-Agent', 'woodongs-app/5.3.61 (Android; 14; sdk_gphone64_arm64)');
    headers.set('request_id', randomUUID());
    headers.set('appinfo_device_id', deviceId);
    headers.set('appinfo_model_name', 'sdk_gphone64_arm64');
    headers.set('appinfo_os_version', '14');
    headers.set('appinfo_app_version', '5.3.61');
    headers.set('appinfo_app_build_number', '2132');
    headers.set('appinfo_os_type', 'android');
    return upstream(request.url, { method: 'GET', headers, redirect: 'manual', signal: request.signal });
  };
}

// 매장 조회는 요청 직전까지 인증 파일을 읽지 않고, 재고 조회는 상품명이나 좌표를 보내기 전에 확인합니다.
function localSessionLoader(environment: NodeJS.ProcessEnv) {
  const token = environment.GS25_LOCAL_ACCESS_TOKEN;
  const device = environment.GS25_LOCAL_DEVICE_ID;
  const file = environment.GS25_LOCAL_SESSION_FILE;
  if (file !== undefined) return async () => {
    if (token !== undefined || device !== undefined) throw new Error('로컬 GS25 세션 설정을 하나만 지정하세요.');
    const session = await readLocalGs25Session(file);
    return createLocalGs25SessionFetch(session.accessToken, session.deviceId);
  };
  if (token === undefined && device === undefined) return undefined;
  return async () => createLocalGs25SessionFetch(token ?? '', device ?? '');
}

export function localGs25SessionFromEnvironment(environment = process.env): typeof fetch | undefined {
  const load = localSessionLoader(environment);
  return load && (async (input, init) => (await load())(input, init));
}

/** 한 번의 재고 조회에서만 사용하며 다음 호출에는 만료·파일 교체 여부를 다시 확인합니다. */
export function prepareLocalGs25Inventory(environment = process.env) {
  const load = localSessionLoader(environment);
  const key = environment.GS25_API_KEY;
  return async () => {
    if (load) {
      try {
        return await load();
      } catch (error) {
        if (error instanceof Gs25LocalSessionExpiredError) throw error;
        throw new ServiceError(
          'GS25_LOCAL_AUTH_INVALID',
          '로컬 GS25 세션을 사용할 수 없습니다. 파일과 환경 변수 중 한 방식만 사용하고 daiso setup gs25로 본인 세션을 확인하세요.',
          503,
          false,
        );
      }
    }
    if (key) {
      if (validLocalGs25ApiKey(key)) return undefined;
      throw new ServiceError(
        'GS25_LOCAL_AUTH_INVALID',
        'GS25_API_KEY의 인증 형식이 올바르지 않습니다. 공백이나 제어 문자를 제거하거나 daiso setup gs25로 본인 세션을 지정하세요.',
        503,
        false,
      );
    }
    throw new ServiceError(
      'GS25_LOCAL_AUTH_REQUIRED',
      'GS25 재고 인증이 필요합니다. daiso setup gs25로 본인 세션을 지정하거나 GS25_API_KEY를 설정하세요. 로컬 CLI/MCP는 운영 중계의 GS25_AUTH_SESSION_FILE을 자동으로 사용하지 않습니다. 인증이 없으면 우리동네GS 앱의 재고찾기를 이용하세요.',
      503,
      false,
    );
  };
}
