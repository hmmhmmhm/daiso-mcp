import { fetchProducts } from '../services/daiso/tools/searchProducts.js';
import { ZyteFailure } from '../core/zyteFailure.js';
import { fileSettingsSupported, writePrivateText } from './privateFile.js';
import { askSetting } from './secretPrompt.js';
import { loadZyteKey, validZyteKey, zyteKeyPath } from './zyteKey.js';

function verificationHint(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('시간이 초과')) return '연결 시간이 초과됐습니다. 네트워크를 확인하세요.';
  if (error instanceof ZyteFailure) return error.recoveryHint;
  if (message.includes('Zyte 대상') || message.includes('다이소 원본'))
    return '다이소몰에서 상품 정보를 확인하지 못했습니다. 잠시 후 다시 시도하세요.';
  if (message.includes('HTTP 401'))
    return 'Zyte에서 키를 인증하지 못했습니다. 키를 다시 확인하세요.';
  if (message.includes('HTTP 429')) return 'Zyte 요청 한도를 확인한 뒤 다시 시도하세요.';
  return '키와 네트워크 연결을 확인한 뒤 다시 시도하세요.';
}

async function checkAndSave(key: string, save: boolean): Promise<number> {
  console.log('상품 검색으로 연결을 확인합니다.');
  let count: number;
  try {
    const result = await fetchProducts('수납박스', 1, 1, key);
    count = result.products.length;
  } catch (error) {
    console.error(`연결을 확인하지 못했습니다. ${verificationHint(error)} 기존 설정은 유지됩니다.`);
    return 1;
  }
  if (!count) {
    console.error('상품 응답이 비어 있어 연결을 확인하지 못했습니다. 기존 설정은 유지됩니다.');
    return 1;
  }
  if (save) {
    try {
      writePrivateText(zyteKeyPath(), key);
    } catch {
      console.error(
        '연결은 확인했지만 저장하지 못했습니다. ~/.config/daiso 폴더와 키 파일의 소유자와 권한을 확인하세요.',
      );
      return 1;
    }
    console.log(
      '연결을 확인하고 키를 비공개 파일에 저장했습니다. 다음 다이소 상품 검색부터 적용됩니다.',
    );
  } else {
    console.log(`연결 확인 완료. 상품 ${count}개를 확인했습니다.`);
  }
  console.log('daiso로 시작하거나 daiso codex로 MCP 연결 방법을 확인하세요.');
  return 0;
}

export async function runSetup(): Promise<number> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error(
      '설정은 대화형 터미널에서 daiso setup으로 실행해 주세요. 설정 상태는 daiso setup status로 확인하세요.',
    );
    return 1;
  }
  if (!fileSettingsSupported()) {
    console.error(
      '이 환경에서는 안전한 키 파일 저장을 지원하지 않습니다. ZYTE_API_KEY 환경 변수를 사용하세요.',
    );
    return 1;
  }
  console.log(
    'Zyte 키는 선택 사항입니다. 연결 확인을 위해 다이소 상품을 한 번 검색하며 비용이 발생할 수 있습니다.',
  );
  console.log(
    '저장한 키는 로컬 CLI와 MCP에서 함께 사용합니다. 설정 여부만 보려면 daiso setup status를 실행하세요.',
  );

  console.log(
    '세븐일레븐 점포찾기는 --source zyte를 선택할 때만 매장명이나 지역명을 Zyte에 보내며 비용이 발생할 수 있습니다.',
  );
  let current: string | undefined;
  let damaged = false;
  const fromEnv = Boolean(process.env.ZYTE_API_KEY);
  try {
    current = loadZyteKey();
  } catch {
    if (fromEnv) {
      console.error(
        'ZYTE_API_KEY 환경변수가 우선합니다. 환경변수를 수정하거나 해제하고 다시 실행하세요.',
      );
      return 1;
    }
    damaged = true;
    console.log(
      '키 파일을 읽을 수 없습니다. 새 키로 연결을 확인한 경우에만 기존 파일을 교체합니다.',
    );
  }

  try {
    if (current) {
      const action = await askSetting(
        fromEnv
          ? 'ZYTE_API_KEY 환경변수를 사용 중입니다. Enter로 연결 확인, n으로 취소하세요. '
          : 'Enter로 저장된 키 연결 확인, 2로 키 교체, n으로 취소하세요. ',
      );
      if (action === '' || action === '1') return checkAndSave(current, false);
      if (action.toLowerCase() === 'n') {
        console.log('취소했습니다. 기존 설정은 유지됩니다.');
        return 0;
      }
      if (fromEnv || action !== '2') {
        console.error(
          fromEnv
            ? '환경변수가 우선합니다. ZYTE_API_KEY를 해제한 뒤 파일에 설정하세요.'
            : '입력을 확인하세요. 저장된 키는 변경하지 않았습니다.',
        );
        return 1;
      }
    } else {
      const answer = (
        await askSetting(
          damaged ? '기존 키 파일을 교체할까요? (y/N) ' : 'Zyte 키를 설정할까요? (y/N) ',
        )
      ).toLowerCase();
      if (answer !== 'y' && answer !== 'yes') {
        if (damaged) {
          console.error(
            '파일을 변경하지 않았습니다. 권한과 형식을 확인하고 daiso setup을 다시 실행하세요.',
          );
          return 1;
        }
        console.log('직접 조회로 시작합니다. 나중에 daiso setup으로 설정할 수 있습니다.');
        return 0;
      }
    }

    const key = await askSetting('Zyte API 키 입력 (표시되지 않음, 빈 입력은 취소): ');
    if (!validZyteKey(key)) {
      console.error('저장하지 않았습니다. 공백 없이 Zyte API 키만 입력하세요.');
      return 1;
    }
    return checkAndSave(key, true);
  } catch {
    console.error('설정을 취소했습니다. 기존 설정은 유지됩니다.');
    return 1;
  }
}
