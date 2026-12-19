import { randomUUID } from 'node:crypto';
import { GS25_API } from '../services/gs25/api.js';
import { readLocalGs25Session } from './gs25SessionFile.js';
import { localGs25AccessTokenState } from './gs25AccessToken.js';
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

/** Read only explicit local settings. Never writes or refreshes a session. */
export function localGs25SessionFromEnvironment(environment = process.env): typeof fetch | undefined {
  const token = environment.GS25_LOCAL_ACCESS_TOKEN;
  const device = environment.GS25_LOCAL_DEVICE_ID;
  const file = environment.GS25_LOCAL_SESSION_FILE;
  if (file !== undefined) return async (input, init) => {
    if (token !== undefined || device !== undefined) throw new Error('로컬 GS25 세션 설정을 하나만 지정하세요.');
    const session = await readLocalGs25Session(file);
    return createLocalGs25SessionFetch(session.accessToken, session.deviceId)(input, init);
  };
  if (token === undefined && device === undefined) return undefined;
  return (input, init) => createLocalGs25SessionFetch(token ?? '', device ?? '')(input, init);
}
