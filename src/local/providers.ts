/** 로컬 CLI와 stdio MCP가 함께 사용하는 선택적 인증 설정입니다. */
import { dirname, join } from 'node:path';
import { fileSettingsSupported, readPrivateText, writePrivateText } from './privateFile.js';
import { askSetting } from './secretPrompt.js';
import { loadZyteKey, zyteKeyPath } from './zyteKey.js';
import { validLocalGs25ApiKey } from './gs25AccessToken.js';

const fields = {
  kakao: ['KAKAO_REST_API_KEY'],
  naver: ['NAVER_CLIENT_ID', 'NAVER_CLIENT_SECRET'],
  opinet: ['OPINET_API_KEY'],
  gs25: ['GS25_LOCAL_SESSION_FILE'],
};
type Provider = keyof typeof fields;
const providers = Object.keys(fields) as Provider[];
const fileFor = (name: Provider) => join(dirname(zyteKeyPath()), name + '.json');

const stateNames = {
  environment: '환경변수',
  file: '비공개 파일',
  missing: '미설정',
  invalid_environment: '환경변수 확인 필요',
  incomplete: '환경변수 불완전',
  invalid_file: '파일 확인 필요',
  conflict: '환경변수 충돌. 세션 파일 또는 토큰과 기기 ID 중 하나만 지정하세요.',
};
type State = keyof typeof stateNames;

function configured(name: Provider): State | undefined {
  if (name === 'gs25') {
    const {
      GS25_LOCAL_SESSION_FILE: file,
      GS25_LOCAL_ACCESS_TOKEN: token,
      GS25_LOCAL_DEVICE_ID: device,
    } = process.env;
    if (file !== undefined && (token !== undefined || device !== undefined)) return 'conflict';
    if (file !== undefined) return valid(name, file) ? 'environment' : 'invalid_environment';
    if (token !== undefined || device !== undefined)
      return token && device ? 'environment' : 'incomplete';
    if (process.env.GS25_API_KEY)
      return validLocalGs25ApiKey(process.env.GS25_API_KEY) ? 'environment' : 'invalid_environment';
    return;
  }
  const keys = fields[name];
  if (!keys.some((key) => process.env[key])) return;
  if (!keys.every((key) => process.env[key])) return 'incomplete';
  return keys.every((key) => valid(name, process.env[key])) ? 'environment' : 'invalid_environment';
}

function valid(name: Provider, value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 1024 &&
    !/\p{Cc}/u.test(value) &&
    (name === 'gs25' ? value.startsWith('/') : !/\s/.test(value))
  );
}

function read(name: Provider): string[] | undefined {
  const text = readPrivateText(fileFor(name), 8192);
  if (text === undefined) return;
  const values: unknown = JSON.parse(text);
  if (
    !Array.isArray(values) ||
    values.length !== fields[name].length ||
    !values.every((v) => valid(name, v))
  )
    throw Error();
  return values;
}

function zyteStatus(): State {
  try {
    const source = process.env.ZYTE_API_KEY ? 'environment' : 'file';
    return loadZyteKey() ? source : 'missing';
  } catch {
    return process.env.ZYTE_API_KEY ? 'invalid_environment' : 'invalid_file';
  }
}

/** 서로 다른 출처의 인증 쌍은 섞지 않습니다. 상태만 조회할 때는 환경을 바꾸지 않습니다. */
function inspectProvider(name: Provider, target?: NodeJS.ProcessEnv): State {
  const state = configured(name);
  if (state) return state;
  try {
    const values = read(name);
    if (!values) return 'missing';
    if (target)
      fields[name].forEach((key, i) => {
        target[key] = values[i];
      });
    return 'file';
  } catch {
    return 'invalid_file';
  }
}

export function loadProviders(status = false, target = process.env): void {
  for (const name of providers) {
    const state = inspectProvider(name, status ? undefined : target);
    if (status) console.log(`${name}: ${stateNames[state]} (daiso setup ${name})`);
  }
}

function showSetupStatus(asJson: boolean): void {
  const state = zyteStatus();
  if (asJson) {
    const entries = providers.map((name) => [name, inspectProvider(name)]);
    console.log(
      JSON.stringify({
        mode: 'local',
        upstreamChecked: false,
        providers: { zyte: state, ...Object.fromEntries(entries) },
      }),
    );
    return;
  }
  console.log('설정 여부만 확인합니다. 연결이나 만료 여부는 검사하지 않습니다.');
  const hint = state === 'invalid_environment' ? 'ZYTE_API_KEY' : 'daiso setup';
  console.log(`zyte: ${stateNames[state]} (${hint})`);
  loadProviders(true);
  console.log('서울시 음식점 인허가 검색은 daiso places 강남역 --category cafe --source seoul로 이용하세요.');
  console.log('시도별 공시 가격은 daiso opinet-lowest --region 서울로 확인하세요.');
  console.log('CU·세븐일레븐 매장 검색은 --source website로 공식 웹을 선택할 수 있습니다.');
  console.log('키 없이도 전국 평균 유가와 서울 일부 CGV 지점의 좌표 검색을 이용할 수 있습니다.');
  console.log('올리브영 조회 방식은 daiso setup oliveyoung으로 확인하세요.');
}

/** 설정 상태 확인에는 연결 검사용 클라이언트를 불러오지 않습니다. */
async function verify(name: Provider, [first, second]: string[]) {
  if (name === 'gs25') {
    const { readLocalGs25Session } = await import('./gs25SessionFile.js');
    const session = await readLocalGs25Session(first);
    return /^[\w-]{1,100}$/.test(session.deviceId);
  }
  // HTTP 성공이나 빈 항목만으로는 기존 설정을 덮어쓰지 않습니다.
  if (name === 'kakao') {
    const { searchKakaoPlaces, validKoreanCoordinates } = await import('../utils/geocode.js');
    const places = await searchKakaoPlaces('강남역', { kakaoRestApiKey: first });
    return places.some(
      (place) => place.place_name?.trim() && validKoreanCoordinates(Number(place.y), Number(place.x)),
    );
  }
  if (name === 'naver') {
    const { searchNaverLocalPlaces } = await import('../services/places/client.js');
    const result = await searchNaverLocalPlaces({
      location: '강남역',
      keyword: '카페',
      limit: 1,
      naverClientId: first,
      naverClientSecret: second,
    });
    return result.places.some((place) => place.name.trim().length > 0);
  }
  const { fetchOpinetAveragePrices } = await import('../services/opinet/client.js');
  const result = await fetchOpinetAveragePrices({ apiKey: first });
  return result.prices.some(
    (fuel) => fuel.productCode.trim() && fuel.price !== null && fuel.price > 0,
  );
}

export async function setupProvider(arg: string, asJson = false): Promise<number> {
  if (arg === 'status') {
    showSetupStatus(asJson);
    return 0;
  }
  if (!Object.hasOwn(fields, arg)) {
    console.error('사용법: daiso setup [status|zyte|kakao|naver|opinet|gs25|oliveyoung]');
    return 1;
  }
  const name = arg as Provider;
  if (!process.stdin.isTTY || !process.stdout.isTTY || !fileSettingsSupported()) {
    console.error('macOS 또는 Linux의 대화형 터미널에서 실행하세요.');
    return 1;
  }
  if (configured(name)) {
    console.error('환경변수가 우선합니다. 기존 설정을 해제한 뒤 다시 실행하세요.');
    return 1;
  }
  const guide = {
    kakao: '카카오 로컬 API의 앱 REST API 키를 준비하세요. https://developers.kakao.com/docs/ko/local/dev-guide',
    naver: '검색 API 권한이 있는 앱의 Client ID와 Secret을 준비하세요. https://developers.naver.com/docs/serviceapi/search/local/local.md',
    opinet: '오피넷에서 일반 API 키를 신청하세요. https://www.opinet.co.kr/user/custapi/custApiInfo.do',
    gs25: '우리동네GS 본인 로그인으로 발급받은 세션이 필요합니다. 세션은 자동으로 갱신되지 않습니다.',
  };
  console.log(guide[name]);
  console.log(
    name === 'gs25'
      ? 'GS25 로그인 세션 JSON의 절대 경로를 입력하세요. 파일 형식과 만료를 확인하고 경로만 저장합니다.'
      : '해당 서비스에 확인 요청을 한 번 보냅니다. 성공하면 기존 설정을 비공개 파일로 교체합니다.',
  );
  try {
    const values: string[] = [];
    for (const key of fields[name]) {
      const value = await askSetting(key + ' (표시되지 않음, 빈 입력은 취소): ');
      if (!value) {
        console.error('설정을 취소했습니다. 기존 설정은 유지됩니다.');
        return 1;
      }
      if (!valid(name, value)) throw Error();
      values.push(value);
    }
    if (!(await verify(name, values))) throw Error();
    writePrivateText(fileFor(name), JSON.stringify(values));
    console.log('저장했습니다. 실행 중인 MCP는 다시 시작하세요.');
    return 0;
  } catch {
    console.error('저장하지 않았습니다. 입력값과 접근 권한을 확인하세요. 기존 설정은 유지됩니다.');
    return 1;
  }
}
