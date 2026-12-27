/**
 * CLI 도움말 출력
 */
import {
  COMMAND_DETAIL,
  COMMAND_LIST,
  COMMAND_SUMMARY,
  type CommandName,
} from './cliHelpDefinitions.js';

export { COMMAND_LIST, type CommandName } from './cliHelpDefinitions.js';

export function printHelp(writeOut: (message: string) => void): void {
  writeOut('daiso CLI');
  writeOut('로컬 전환 시험: 원본 서비스 접근과 인증 설정에 따라 일부 조회는 실패할 수 있습니다.');
  writeOut('');
  writeOut('기본 실행:');
  writeOut('  daiso setup (선택 사항인 Zyte 설정과 연결 확인)');
  writeOut('  daiso setup status [--json] (원본을 조회하지 않고 인증 설정 확인)');
  writeOut('  daiso setup oliveyoung (올리브영 직접 조회 또는 macOS Safari 설정 안내)');
  writeOut('  daiso (인터랙티브 모드, 5번에서 설정 변경)');
  writeOut('  daiso --non-interactive (도움말 출력)');
  writeOut('');
  writeOut('추가 인증 없이 공식 자료를 조회하는 예시');
  writeOut('  daiso places 강남역 --category cafe --source seoul');
  writeOut('  daiso opinet-lowest --region 서울');
  writeOut('  daiso cu-stores 강남역 --source website');
  writeOut('  daiso seveneleven-stores 강남 --source website');
  writeOut('');
  writeOut('사용법:');
  writeOut('  daiso <command> [options]');
  writeOut('전역 옵션:');
  writeOut('  --non-interactive  인터랙티브 진입 비활성화');
  writeOut('');
  writeOut('명령어:');
  for (const command of COMMAND_LIST) {
    writeOut(`  ${command.padEnd(23, ' ')}${COMMAND_SUMMARY[command]}`);
  }
  writeOut('');
  writeOut('예시:');
  writeOut('  daiso url');
  writeOut('  daiso mcp --stdio');
  writeOut('  daiso health');
  writeOut('  daiso claude');
  writeOut('  daiso codex');
  writeOut('  daiso products 수납박스');
  writeOut('  daiso stores 강남역');
  writeOut('  daiso inventory 1034604 --keyword 강남역');
  writeOut('  daiso display-location 1034604 04515');
  writeOut('  daiso places 강남역 --category cafe --limit 5');
  writeOut('  daiso cu-inventory 과자 --storeKeyword 강남');
  writeOut('  daiso cu-inventory 커피 --inquiry --category 음료 --storeKeyword 강남 (수량 조회 없이 상품과 문의할 지점 검색)');
  writeOut('  daiso cgv-theaters 강남 --limit 5');
  writeOut('  daiso cgv-timetable --playDate 20260307 --theaterCode 0056');
  writeOut('  daiso lottecinema-theaters --keyword "안산 중앙역" --limit 5');
  writeOut('  daiso emart24-products 두바이 --pageSize 20');
  writeOut('  daiso gs25-products 오감자');
  writeOut('  daiso gs25-inventory 오감자 --storeKeyword 강남');
  writeOut('  daiso seveneleven-products 삼각김밥 --size 20');
  writeOut('  daiso seveneleven-stores 안산 중앙역 --limit 10');
  writeOut('  daiso seveneleven-inventory 핫식스 --storeKeyword "안산 중앙역"');
  writeOut('  daiso seveneleven-popwords --label home');
  writeOut('  daiso seveneleven-catalog --limit 10');
  writeOut('');
  writeOut('정보가 부족할 때:');
  writeOut('  제품명을 먼저 검색해 productId를 확인: daiso products 수납박스');
  writeOut('  상품명으로 재고 확인: daiso inventory --name 수납박스 --keyword 강남역');
  writeOut('  productId로 재고 확인: daiso inventory <productId> --keyword 강남역');
  writeOut('  매장을 먼저 검색해 storeName 또는 storeCode를 확인: daiso stores 강남역');
  writeOut('');
  writeOut('상세 도움말:');
  writeOut('  daiso help <command>');
}

export function printCommandHelp(
  command: string,
  writeOut: (message: string) => void,
  writeErr: (message: string) => void,
): number {
  if (!Object.hasOwn(COMMAND_DETAIL, command)) {
    writeErr(`도움말을 찾을 수 없는 명령어: ${command}`);
    writeErr(`사용 가능한 명령어: ${COMMAND_LIST.join(', ')}`);
    return 1;
  }

  const detail = COMMAND_DETAIL[command as CommandName];
  for (const line of detail) {
    writeOut(line);
  }
  if (/^(cu|gs25|emart24|seveneleven|oliveyoung)-inventory$/.test(command)) {
    const cu = command === 'cu-inventory';
    const olive = command === 'oliveyoung-inventory';
    writeOut('  --inquiry는 상품 최대 3개와 문의할 지점을 따로 검색합니다. 수량 조회와 전화 발신은 하지 않습니다.');
    writeOut('  --storeKeyword 필수. --storeLimit 1~5 (기본 2). 다른 재고 옵션과 함께 쓸 수 없습니다.');
    if (cu) writeOut('  --category 필수. 간편식사, 즉석조리, 과자류, 아이스크림, 식품, 음료, 생활용품 중 하나를 고르세요.');
    if (olive) writeOut('  daiso setup oliveyoung safari를 선택한 Mac에서 오특과 서울 지점 후보만 확인합니다.');
    writeOut(`  daiso ${command} ${olive ? '선크림' : '커피'} --inquiry${cu ? ' --category 음료' : ''} --storeKeyword 강남`);
  }

  return 0;
}
