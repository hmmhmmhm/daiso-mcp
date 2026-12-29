import { setupOliveyoungMode } from '../local/oliveyoungMode.js';
import { setupProvider } from '../local/providers.js';
import { askSetting } from '../local/secretPrompt.js';

const services = ['zyte', 'kakao', 'naver', 'opinet', 'gs25', 'oliveyoung'];

/** 설정 명령을 자유 검색어로 보내지 않습니다. */
export function settingsCommand(choice: number | string): string | undefined {
  if (choice === 5 || choice === '설정') return 'menu';
  if (typeof choice !== 'string') return;
  if (/^(?:status|설정 상태)$/i.test(choice)) return 'status';
  const match = /^(?:daiso\s+)?setup(?:\s+(.*))?$/i.exec(choice);
  if (!match) return;
  const value = match[1]?.trim().toLowerCase() || 'zyte';
  if (/^oliveyoung (safari|direct)$/.test(value)) return value;
  return services.includes(value) || value === 'status' ? value : 'invalid';
}

/** 일반 입력창을 닫은 후에만 호출합니다. 인증값은 숨김 입력창에서만 받습니다. */
export async function openSettings(command: string) {
  if (command === 'status') return setupProvider('status');
  if (command === 'menu') {
    await setupProvider('status');
    console.log(
      '1. Zyte 상품 검색   2. 카카오 위치   3. 네이버 장소   4. 오피넷 유가   5. GS25 세션   6. 올리브영 조회 방식',
    );
    const answer = await askSetting('설정할 번호 또는 이름을 입력하세요. Enter로 돌아갑니다. ');
    if (!answer || answer === '0') return 0;
    command = /^[1-6]$/.test(answer) ? services[Number(answer) - 1] : answer.toLowerCase();
    if (command === 'oliveyoung') {
      if (setupOliveyoungMode([]) !== 0) return 1;
      const mode = await askSetting(
        'safari 또는 direct를 입력하세요. Enter로 현재 설정을 유지합니다. ',
      );
      return mode ? setupOliveyoungMode([mode.toLowerCase()]) : 0;
    }
  }
  if (/^oliveyoung(?: (?:safari|direct))?$/.test(command)) {
    return setupOliveyoungMode(command.split(' ').slice(1));
  }
  if (command === 'zyte') return (await import('../local/setup.js')).runSetup();
  if (services.includes(command)) return setupProvider(command);
  console.error('설정할 서비스 이름만 입력하세요. 키는 표시되지 않는 입력창에서 받습니다.');
  return 1;
}
