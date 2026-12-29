/** 재고 요청과 분리된 문의용 조회입니다. 원본 조회는 모든 선택을 마친 뒤에만 합니다. */
import { renderApiEnvelope } from '../cliRenderer.js';
import { cuCategories } from '../local/cuCatalog.js';
import { isRecord } from '../utils/cliInteractiveHelpers.js';
import { safeMessage } from './apiFailure.js';
import { DEFAULT_BASE_URL } from './constants.js';
import { fetchEnvelope } from './interactiveFetch.js';
import type { InteractiveCliDeps, InteractivePrompt } from './interactiveTypes.js';

const retailers = [
  ['CU', 'cu'],
  ['GS25', 'gs25'],
  ['이마트24', 'emart24'],
  ['세븐일레븐', 'seveneleven'],
  ['올리브영', 'oliveyoung'],
] as const;

async function choose(
  label: string,
  options: readonly string[],
  prompt: InteractivePrompt,
  deps: InteractiveCliDeps,
) {
  deps.writeOut(options.map((v, i) => `${i + 1}. ${v}`).join('   '));
  while (true) {
    const value = (await prompt.ask(`${label} 번호 또는 이름 (Enter 또는 0으로 취소)  `)).trim();
    if (!value || value === '0') return;
    const index = options.findIndex((item, i) =>
      value === String(i + 1) || value.toLowerCase() === item.toLowerCase());
    if (index >= 0) return index;
    deps.writeOut(`1부터 ${options.length} 사이의 번호 또는 목록에 있는 이름을 입력하세요.`);
  }
}

export async function runInquiryMenu(deps: InteractiveCliDeps, prompt: InteractivePrompt) {
  deps.writeOut('[매장 문의 준비]');
  deps.writeOut('상품과 매장을 따로 찾습니다. 지점별 취급 여부와 수량은 확인하지 않으며 전화를 걸지 않습니다.');
  const selected = await choose('서비스', retailers.map(([title]) => title), prompt, deps);
  if (selected === undefined) return;
  const [title, service] = retailers[selected];
  const args: Record<string, string> = { inquiry: 'true' };
  if (service === 'cu') {
    deps.writeOut('CU 상품안내의 선택한 분류에서 첫 페이지를 검색합니다.');
    const index = await choose('상품 분류', cuCategories, prompt, deps);
    if (index === undefined) return;
    args.category = cuCategories[index];
  }
  if (service === 'oliveyoung') {
    deps.writeOut('Mac에서 설정한 Safari로 오늘의 특가를 읽고 서울시 자료에서 매장 후보를 찾습니다.');
  }
  args.keyword = (await prompt.ask('상품명 (Enter 또는 0으로 취소)  ')).trim();
  if (!args.keyword || args.keyword === '0') return;
  args.storeKeyword = (await prompt.ask('매장명 또는 지역명 (Enter 또는 0으로 취소)  ')).trim();
  if (!args.storeKeyword || args.storeKeyword === '0') return;
  const path = `/api/${service}/inventory`;
  deps.writeOut(`${title} 상품과 문의할 지점을 찾고 있어요.`);
  try {
    const payload = await fetchEnvelope(deps.fetchImpl, path, args);
    if (!isRecord(payload) || payload.success !== true || !isRecord(payload.data)
      || payload.data.mode !== 'inventory_inquiry' || payload.data.stockChecked !== false) {
      deps.writeErr('문의용 결과를 확인할 수 없습니다. 재고 수량은 미확인입니다.');
      return;
    }
    deps.writeOut(renderApiEnvelope(service + '-inventory', new URL(path, DEFAULT_BASE_URL), payload));
  } catch (error) {
    deps.writeErr(error instanceof Error ? safeMessage(error.message) : '상품과 지점을 찾지 못했습니다.');
  }
}
