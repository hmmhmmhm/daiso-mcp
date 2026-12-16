import { constants, closeSync, mkdirSync, openSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fetchProducts } from '../services/daiso/tools/searchProducts.js';
import { loadZyteKey, zyteKeyPath } from './zyteKey.js';

export async function runSetup(): Promise<number> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error('설정은 대화형 터미널에서 daiso setup으로 실행해 주세요.');
    return 1;
  }
  if (typeof process.getuid !== 'function' || !constants.O_NOFOLLOW) {
    console.error('이 환경에서는 안전한 키 파일 저장을 지원하지 않습니다. ZYTE_API_KEY 환경 변수를 사용하세요.');
    return 1;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log('Zyte는 선택 사항이며 다이소 상품 검색에 사용됩니다. 조회에 비용이 발생할 수 있습니다.');
    const current = loadZyteKey();
    let configure = !current;
    if (current) {
      const answer = await rl.question('저장된 키를 확인하려면 Enter, 다른 키로 바꾸려면 2를 입력하세요: ');
      configure = answer.trim() === '2';
    }
    if (configure) {
      if (!current && (await rl.question('Zyte 키를 설정할까요? (y/N): ')).trim().toLowerCase() !== 'y') {
        console.log('직접 조회로 시작합니다. 나중에 daiso setup으로 설정할 수 있습니다.');
        return 0;
      }
      rl.close();
      const muted = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
      const secretPrompt = createInterface({ input: process.stdin, output: muted, terminal: true });
      process.stdout.write('Zyte API 키 입력 (표시되지 않음): ');
      let key: string;
      try { key = (await secretPrompt.question('')).trim(); }
      finally { secretPrompt.close(); process.stdout.write('\n'); }
      if (!key || /\s/.test(key)) throw new Error('키가 비었거나 공백이 포함되어 있습니다.');
      process.env.ZYTE_API_KEY = key;
      console.log('상품 검색으로 연결을 확인합니다.');
      const result = await fetchProducts('수납박스', 1, 1);
      const file = zyteKeyPath();
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const temporary = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
      const fd = openSync(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
      try {
        try { writeFileSync(fd, key, 'utf8'); } finally { closeSync(fd); }
        renameSync(temporary, file);
      } catch (error) {
        unlinkSync(temporary);
        throw error;
      }
      console.log(`연결 확인 완료. 상품 ${result.products.length}개를 확인하고 키를 비공개 파일에 저장했습니다.`);
    } else {
      process.env.ZYTE_API_KEY = current;
      console.log('설정된 Zyte 키를 사용합니다.');
      console.log('상품 검색으로 연결을 확인합니다.');
      const result = await fetchProducts('수납박스', 1, 1);
      console.log(`연결 확인 완료. 상품 ${result.products.length}개를 확인했습니다.`);
    }
    console.log('시작: daiso  |  Codex 연결: daiso codex  |  도움말: daiso --help');
    return 0;
  } catch (error) {
    console.error(`설정 또는 연결 확인 실패: ${error instanceof Error ? error.message : '알 수 없는 오류'}`);
    return 1;
  } finally { rl.close(); }
}
