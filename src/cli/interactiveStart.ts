/** 첫 화면의 도움말·종료와 일반 검색을 구분합니다. */
import { printCommandHelp } from '../cliHelp.js';
import type { InteractiveCliDeps, InteractivePrompt } from './interactiveTypes.js';

export function startAction(choice: string, deps: InteractiveCliDeps): 'exit' | 'menu' | 'search' {
  if (/^(?:q|quit|exit|종료|나가기)$/i.test(choice)) return 'exit';
  if (/^(?:daiso\s+)?(?:help|도움말|사용법|\?|--help|-h)$/i.test(choice)) {
    deps.writeOut('다이소 매장과 상품을 함께 찾으려면 수납박스 강남역처럼 입력하세요.');
    deps.writeOut('상품명만 입력하면 매장을 추가로 묻습니다. 5번은 인증 설정, 6번은 재고 문의용 검색입니다.');
    deps.writeOut('서비스별 안내는 help cu 또는 help 영화, 종료는 0을 입력하세요.');
    return 'menu';
  }
  const topic = /^(?:daiso\s+)?(?:help|도움말)\s+([가-힣a-zA-Z0-9-]{1,40})$/i.exec(choice);
  if (topic) {
    printCommandHelp(topic[1], deps.writeOut, deps.writeErr);
    return 'menu';
  }
  if (/^(?:[a-z][a-z0-9_]*_(?:KEY|SECRET|TOKEN|ID|FILE)\s*=|(?:bearer|basic)\s+)|^[A-Za-z0-9_-]{32,}$/i.test(choice)) {
    deps.writeErr('인증 정보는 5번 설정에서만 입력하세요. 검색 요청을 보내지 않았습니다.');
    return 'menu';
  }
  if (/^(?:(?:daiso|help|도움말)(?:\s|$)|-)/i.test(choice)) {
    deps.writeOut('CLI 명령은 터미널에서 실행하세요. 이 화면에서는 번호나 상품명과 매장명을 입력하세요.');
    return 'menu';
  }
  return 'search';
}

/** 한 단어를 상품명과 매장명으로 동시에 보내지 않습니다. */
export async function askMissingKeyword(value: string, prompt: InteractivePrompt) {
  const location = /(?:역|점)$/.test(value);
  const missing = location ? '찾을 상품명' : '매장명 또는 지역명';
  const answer = (await prompt.ask(`${missing} (Enter 또는 0으로 취소)  `)).trim();
  if (!answer || answer === '0') return;
  return location
    ? { productQuery: answer, storeKeyword: value }
    : { productQuery: value, storeKeyword: answer };
}
