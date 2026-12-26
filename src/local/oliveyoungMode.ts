/** 브라우저 사용은 로컬 사용자가 직접 선택합니다. 조회 인수나 MCP 요청으로 브라우저를 켤 수 없습니다. */
import { dirname, join } from 'node:path';
import { readPrivateText, writePrivateText } from './privateFile.js';
import { zyteKeyPath } from './zyteKey.js';

const variable = 'DAISO_OLIVEYOUNG_SAFARI';
const file = () => join(dirname(zyteKeyPath()), 'oliveyoung-mode');
const usage = '사용법  daiso setup oliveyoung [safari|direct]';

function current(env: NodeJS.ProcessEnv) {
  if (env[variable] !== undefined) return env[variable] === '1' ? 'safari' : 'direct';
  const value = readPrivateText(file(), 32)?.trim();
  if (value === undefined || value === 'direct') return 'direct';
  if (value === 'safari') return value;
  throw new Error('올리브영 설정 파일을 확인하세요.');
}

/** 저장된 설정이 손상되면 Safari를 열지 않고 다른 서비스의 시작을 막지 않습니다. */
export function loadOliveyoungMode(env: NodeJS.ProcessEnv = process.env) {
  try {
    if (current(env) === 'safari') env[variable] = '1';
  } catch {
    // JSON 출력을 깨지 않습니다. 잘못된 설정은 setup oliveyoung에서 확인합니다.
    return;
  }
}

export function setupOliveyoungMode(args: string[]): number {
  const [mode] = args;
  if (args.length && (args.length !== 1 || !['safari', 'direct'].includes(mode))) {
    console.error(usage);
    return 1;
  }
  try {
    if (args.length) {
      if (process.env[variable] !== undefined) {
        console.error(`${variable} 환경변수를 해제한 뒤 설정하세요.`);
        return 1;
      }
      if (process.platform !== 'darwin') {
        console.error('Safari 설정은 macOS에서만 지원합니다.');
        return 1;
      }
      writePrivateText(file(), mode);
      console.log('저장했습니다. 실행 중인 로컬 MCP는 다시 시작하세요.');
    }
    const safari = current(process.env) === 'safari';
    console.log(
      safari
        ? '올리브영은 Safari를 사용합니다. 조회할 때 전용 창을 열어 공개 페이지를 읽고 닫습니다.'
        : '올리브영은 직접 조회합니다. Safari가 열리지 않습니다.',
    );
    console.log('macOS 선택 사항  daiso setup oliveyoung safari');
    console.log('직접 조회로 복원  daiso setup oliveyoung direct');
    console.log(
      'Safari를 사용하려면 Safari 실행, macOS 자동화 권한, Apple 이벤트의 JavaScript 실행 허용이 필요합니다.',
    );
    return 0;
  } catch {
    console.error('올리브영 설정 파일의 소유자와 접근 권한을 확인하세요.');
    return 1;
  }
}
