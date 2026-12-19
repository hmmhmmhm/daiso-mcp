/** 로컬 CLI와 stdio MCP가 함께 사용하는 선택적 인증 설정입니다. */
import {
  constants,
  closeSync,
  fstatSync,
  openSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { loadZyteKey, zyteKeyPath } from './zyteKey.js';
import { readLocalGs25Session } from './gs25SessionFile.js';
import { searchKakaoPlaces } from '../utils/geocode.js';
import { searchNaverLocalPlaces } from '../services/places/client.js';
import { fetchOpinetAveragePrices } from '../services/opinet/client.js';

const fields = {
  kakao: ['KAKAO_REST_API_KEY'],
  naver: ['NAVER_CLIENT_ID', 'NAVER_CLIENT_SECRET'],
  opinet: ['OPINET_API_KEY'],
  gs25: ['GS25_LOCAL_SESSION_FILE'],
};
type Provider = keyof typeof fields;
const providers = Object.keys(fields) as Provider[];
const fileFor = (name: Provider) => join(dirname(zyteKeyPath()), name + '.json');

function configured(name: Provider): string {
  if (name === 'gs25') {
    if (process.env.GS25_API_KEY || process.env.GS25_LOCAL_SESSION_FILE) return '환경변수';
    if (process.env.GS25_LOCAL_ACCESS_TOKEN || process.env.GS25_LOCAL_DEVICE_ID)
      return process.env.GS25_LOCAL_ACCESS_TOKEN && process.env.GS25_LOCAL_DEVICE_ID
        ? '환경변수'
        : '환경변수 불완전';
  }
  const keys = fields[name];
  if (keys.some((key) => process.env[key]))
    return keys.every((key) => process.env[key]) ? '환경변수' : '환경변수 불완전';
  return '';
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
  if (typeof process.getuid !== 'function' || !constants.O_NOFOLLOW) return;
  let fd: number | undefined;
  try {
    fd = openSync(fileFor(name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.mode & 0o077 || stat.size > 8192)
      throw Error();
    const values: unknown = JSON.parse(readFileSync(fd, 'utf8'));
    if (
      !Array.isArray(values) ||
      values.length !== fields[name].length ||
      !values.every((v) => valid(name, v))
    )
      throw Error();
    return values;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw new Error('설정 파일 확인 필요');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** 서로 다른 출처의 인증 쌍을 섞지 않고, 다른 서비스의 오류로 실행을 막지 않습니다. */
export function loadProviders(status = false): void {
  for (const name of providers) {
    let state = configured(name);
    if (!state) {
      try {
        const values = read(name);
        if (values) {
          state = '비공개 파일';
          if (!status)
            fields[name].forEach((key, i) => {
              process.env[key] = values[i];
            });
        } else state = '미설정';
      } catch {
        state = '파일 확인 필요';
      }
    }
    if (status) console.log(`${name}: ${state} (daiso setup ${name})`);
  }
}

async function verify(name: Provider, [first, second]: string[]) {
  if (name === 'gs25') {
    const session = await readLocalGs25Session(first);
    return /^[\w-]{1,100}$/.test(session.deviceId);
  }
  if (name === 'kakao')
    return (await searchKakaoPlaces('강남역', { kakaoRestApiKey: first })).length > 0;
  if (name === 'naver')
    return (
      (
        await searchNaverLocalPlaces({
          location: '강남역',
          keyword: '카페',
          limit: 1,
          naverClientId: first,
          naverClientSecret: second,
        })
      ).count > 0
    );
  return (await fetchOpinetAveragePrices({ apiKey: first })).count > 0;
}

function save(name: Provider, values: string[]) {
  const file = fileFor(name);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + '.' + randomUUID();
  const fd = openSync(
    temp,
    constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    try {
      writeFileSync(fd, JSON.stringify(values));
    } finally {
      closeSync(fd);
    }
    renameSync(temp, file);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

export async function setupProvider(arg: string): Promise<number> {
  if (arg === 'status') {
    console.log('설정 여부만 확인합니다. 연결이나 만료 여부는 검사하지 않습니다.');
    try {
      console.log('zyte: ' + (loadZyteKey() ? '설정됨' : '미설정') + ' (daiso setup)');
    } catch {
      console.log('zyte: 파일 확인 필요');
    }
    loadProviders(true);
    return 0;
  }
  if (!Object.hasOwn(fields, arg)) {
    console.error('사용법: daiso setup [status|kakao|naver|opinet|gs25]');
    return 1;
  }
  const name = arg as Provider;
  if (
    !process.stdin.isTTY ||
    !process.stdout.isTTY ||
    typeof process.getuid !== 'function' ||
    !constants.O_NOFOLLOW
  ) {
    console.error('macOS 또는 Linux의 대화형 터미널에서 실행하세요.');
    return 1;
  }
  if (configured(name)) {
    console.error('환경변수가 우선합니다. 기존 설정을 해제한 뒤 다시 실행하세요.');
    return 1;
  }
  console.log(
    name === 'gs25'
      ? 'GS25 로그인 세션 JSON의 절대 경로를 입력하세요. 파일 형식과 만료를 확인하고 경로만 저장합니다.'
      : '해당 서비스에 확인 요청을 한 번 보냅니다. 성공하면 기존 설정을 비공개 파일로 교체합니다.',
  );
  const muted = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output: muted, terminal: true });
  try {
    const values: string[] = [];
    for (const key of fields[name]) {
      process.stdout.write(key + ' (표시되지 않음, 빈 입력은 취소): ');
      const value = (await rl.question('')).trim();
      console.log();
      if (!valid(name, value)) throw Error();
      values.push(value);
    }
    if (!(await verify(name, values))) throw Error();
    save(name, values);
    console.log('저장했습니다. 실행 중인 MCP는 다시 시작하세요.');
    return 0;
  } catch {
    console.error('저장하지 않았습니다. 입력값과 접근 권한을 확인하세요. 기존 설정은 유지됩니다.');
    return 1;
  } finally {
    rl.close();
  }
}
