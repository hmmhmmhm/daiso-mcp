/**
 * CLI 인터랙티브 모드
 *
 * 좌표 입력 없이 서비스/매장/상품을 순차 선택해 재고를 확인합니다.
 */

import { createInterface } from 'node:readline/promises';
import process from 'node:process';
import { safeMessage } from './cli/apiFailure.js';
import { askMissingKeyword, startAction } from './cli/interactiveStart.js';
import { settingsCommand, openSettings } from './cli/interactiveSettings.js';
import { pickFromList } from './cliPicker.js';
import { fetchEnvelope, fetchStoresWithKeywordFallback } from './cli/interactiveFetch.js';
import {
  askMenu,
  askNextAction,
  askNonEmpty,
  askYesNo,
  printStoreDetail,
} from './cli/interactivePrompt.js';
import type { InteractiveCliDeps, InteractivePrompt } from './cli/interactiveTypes.js';
import {
  parseLotteCinemaTheaters,
  printTheaterDetail,
  runCuItemSearch,
  runDaisoItemSearch,
  runLotteCinemaSearch,
  runOliveyoungItemSearch,
} from './cli/interactiveItemSearch.js';
import {
  buildDaisoStoreKeywordVariants,
  isRecord,
  parseDaisoProducts,
  parseStores,
  toText,
} from './utils/cliInteractiveHelpers.js';

export type { InteractiveCliDeps } from './cli/interactiveTypes.js';

interface DaisoFreeTextIntent {
  productQuery: string;
  storeKeyword: string;
}

function isLocationToken(token: string): boolean {
  return /(?:역|점|동|구|시|군|읍|면|로|길)$/.test(token);
}

export function inferDaisoFreeTextIntent(input: string): DaisoFreeTextIntent {
  const tokens = input.trim().split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) {
    const value = tokens[0] || input.trim();
    return { productQuery: value, storeKeyword: value };
  }

  // ‘문구’, ‘라면’보다 ‘강남역’, ‘역삼점’처럼 명확한 위치 표현을 먼저 고릅니다.
  const place = tokens.findIndex((token) => /(?:역|점)$/.test(token));
  const locationIndex = place >= 0 ? place : tokens.findIndex(isLocationToken);
  if (locationIndex >= 0) {
    const storeKeyword = tokens[locationIndex];
    const productQuery =
      tokens
        .filter((_, index) => index !== locationIndex)
        .join(' ')
        .trim() || input.trim();
    return { productQuery, storeKeyword };
  }

  const storeKeyword = tokens[tokens.length - 1];
  const productQuery = tokens.slice(0, -1).join(' ').trim() || input.trim();
  return { productQuery, storeKeyword };
}

async function askServiceChoice(
  prompt: InteractivePrompt,
  writeOut: (message: string) => void,
): Promise<number | string> {
  while (true) {
    const answer = await prompt.ask('서비스 번호를 선택하세요 (0: 종료): ');
    const picked = Number.parseInt(answer, 10);
    if (!Number.isNaN(picked) && String(picked) === answer.trim()) {
      if (picked >= 0 && picked <= 6) {
        return picked;
      }
      writeOut('번호로 입력하세요. 0부터 6 사이에서 선택할 수 있습니다.');
      continue;
    }

    if (answer.trim().length > 0 && !/^[+-]?\d+(?:\.\d+)?$/.test(answer.trim())) {
      return answer.trim();
    }

    writeOut('번호로 입력하세요. 0부터 6 사이에서 선택할 수 있습니다.');
  }
}

function createPrompt(): InteractivePrompt {
  const rl = createInterface({ input: process.stdin, output: process.stdout, historySize: 0 });

  return {
    ask: async (question: string) => {
      const answer = await rl.question(question);
      return answer.trim();
    },
    close: () => {
      rl.close();
    },
  };
}

/**
 * 테스트 전용 내부 헬퍼 노출
 */
export const cliInteractiveTestables = {
  isRecord,
  toText,
  buildDaisoStoreKeywordVariants,
  fetchEnvelope,
  fetchStoresWithKeywordFallback,
  parseStores,
  parseDaisoProducts,
  askMenu,
  askYesNo,
  askNonEmpty,
  askNextAction,
  printStoreDetail,
  inferDaisoFreeTextIntent,
  runDaisoItemSearch,
  runOliveyoungItemSearch,
  runCuItemSearch,
  runLotteCinemaSearch,
};

export async function runInteractiveCli(deps: InteractiveCliDeps): Promise<number> {
  const startPrompt = deps.createPrompt ?? createPrompt;
  let prompt = startPrompt();

  try {
    deps.writeOut('daiso 인터랙티브 모드');

    let keepRunning = true;
    while (keepRunning) {
      deps.writeOut('');
      deps.writeOut('[서비스 선택]');
      deps.writeOut('1. 다이소');
      deps.writeOut('2. 올리브영');
      deps.writeOut('3. CU');
      deps.writeOut('4. 롯데시네마');
      deps.writeOut('5. 설정과 연결 확인 (Zyte 및 서비스별 인증)');
      deps.writeOut('6. 재고 문의용 상품과 지점 찾기 (수량 미확인)');
      deps.writeOut('다이소 검색 예시  수납박스 강남역    도움말  ?    종료  0');
      deps.writeOut('키는 5번에서만 입력하세요. Zyte를 설정했다면 다이소 상품 조회에 비용이 들 수 있습니다.');

      const serviceChoice = await askServiceChoice(prompt, deps.writeOut);

      const setting = settingsCommand(serviceChoice);
      if (setting) {
        // 키 입력을 일반 프롬프트가 에코하거나 입력 기록으로 남기지 않도록 먼저 닫습니다.
        prompt.close();
        try {
          await (deps.openSettings ?? openSettings)(setting);
        } finally {
          prompt = startPrompt();
        }
        continue;
      }
      if (serviceChoice === 6) {
        const { runInquiryMenu } = await import('./cli/interactiveInquiry.js');
        await runInquiryMenu(deps, prompt);
        continue;
      }
      if (typeof serviceChoice === 'string') {
        const action = startAction(serviceChoice, deps);
        if (action === 'exit') break;
        if (action === 'menu') continue;
        const intent = /\s/.test(serviceChoice)
          ? inferDaisoFreeTextIntent(serviceChoice)
          : await askMissingKeyword(serviceChoice, prompt);
        if (!intent) continue;
        deps.writeOut('자유 입력을 다이소 조회로 처리합니다.');
        deps.writeOut(`- 상품 키워드: ${intent.productQuery}`);
        deps.writeOut(`- 위치 키워드: ${intent.storeKeyword}`);

        const storeResult = await fetchStoresWithKeywordFallback(
          deps.fetchImpl,
          'daiso',
          intent.storeKeyword,
        );
        const stores = storeResult.stores;
        if (stores.length === 0) {
          deps.writeOut('검색된 매장이 없습니다.');
          deps.writeOut('힌트: "안산 중앙역" 대신 "안산중앙" 또는 "고잔"으로 검색해보세요.');
          keepRunning = await askYesNo(prompt, '다시 시도할까요? (y/n): ');
          continue;
        }

        const selectedStore =
          stores.length === 1
            ? stores[0]
            : await pickFromList({
                prompt,
                writeOut: deps.writeOut,
                title: '[매장 선택]',
                emptyText: '검색된 매장이 없습니다.',
                cancelText: '매장 검색으로 돌아갑니다.',
                items: stores,
                renderItem: (store, index) =>
                  `${index + 1}. ${store.name} | ${store.address || '주소 정보 없음'}`,
                filterText: (store) => `${store.name} ${store.address} ${store.phone}`,
                indexText: '입력: 번호 선택 | /키워드 필터 | all 전체보기 | 0 다시 검색',
              });
        if (!selectedStore) {
          continue;
        }

        printStoreDetail(deps.writeOut, selectedStore);
        await runDaisoItemSearch(deps, prompt, selectedStore, intent.productQuery);

        let nextAction = await askNextAction(prompt, deps.writeOut);
        while (nextAction === 'same-store') {
          await runDaisoItemSearch(deps, prompt, selectedStore);
          nextAction = await askNextAction(prompt, deps.writeOut);
        }
        keepRunning = nextAction !== 'exit';
        continue;
      }

      if (serviceChoice === 0) {
        break;
      }

      if (serviceChoice === 4) {
        const theaterKeyword = await askNonEmpty(prompt, '극장 검색 키워드를 입력하세요: ');
        const payload = await fetchEnvelope(deps.fetchImpl, '/api/lottecinema/theaters', {
          keyword: theaterKeyword,
          limit: '10',
        });
        const theaters = parseLotteCinemaTheaters(payload).filter((entry) =>
          `${entry.name} ${entry.address}`.includes(theaterKeyword),
        );

        if (theaters.length === 0) {
          deps.writeOut('검색된 극장이 없습니다.');
          keepRunning = await askYesNo(prompt, '다시 시도할까요? (y/n): ');
          continue;
        }

        const selectedTheater = await pickFromList({
          prompt,
          writeOut: deps.writeOut,
          title: '[극장 선택]',
          emptyText: '검색된 극장이 없습니다.',
          cancelText: '극장 검색으로 돌아갑니다.',
          items: theaters,
          renderItem: (theater, index) =>
            `${index + 1}. ${theater.name} | ${theater.address || '주소 정보 없음'} | ${theater.distanceKm}km`,
          filterText: (theater) => `${theater.name} ${theater.address} ${theater.theaterId}`,
          indexText: '입력: 번호 선택 | /키워드 필터 | all 전체보기 | 0 다시 검색',
        });
        if (!selectedTheater) {
          continue;
        }

        printTheaterDetail(deps.writeOut, selectedTheater);

        let keepTheaterSearch = true;
        while (keepTheaterSearch) {
          await runLotteCinemaSearch(deps, prompt, selectedTheater);

          const nextAction = await askNextAction(prompt, deps.writeOut);
          if (nextAction === 'same-store') {
            continue;
          }

          if (nextAction === 'change-store') {
            keepTheaterSearch = false;
            continue;
          }

          keepRunning = false;
          keepTheaterSearch = false;
        }
        continue;
      }

      const service = serviceChoice === 1 ? 'daiso' : serviceChoice === 2 ? 'oliveyoung' : 'cu';
      const storeKeyword = await askNonEmpty(prompt, '매장 검색 키워드를 입력하세요: ');
      const storeResult = await fetchStoresWithKeywordFallback(
        deps.fetchImpl,
        service,
        storeKeyword,
      );
      const stores = storeResult.stores;

      if (service === 'daiso' && stores.length > 0 && storeResult.matchedKeyword !== storeKeyword) {
        deps.writeOut(
          `입력 키워드 "${storeKeyword}" 대신 "${storeResult.matchedKeyword}"로 매장을 찾았습니다.`,
        );
      }
      if (stores.length === 0) {
        deps.writeOut('검색된 매장이 없습니다.');
        if (service === 'daiso') {
          deps.writeOut('힌트: "안산 중앙역" 대신 "안산중앙" 또는 "고잔"으로 검색해보세요.');
        }
        keepRunning = await askYesNo(prompt, '다시 시도할까요? (y/n): ');
        continue;
      }

      const selectedStore = await pickFromList({
        prompt,
        writeOut: deps.writeOut,
        title: '[매장 선택]',
        emptyText: '검색된 매장이 없습니다.',
        cancelText: '매장 검색으로 돌아갑니다.',
        items: stores,
        renderItem: (store, index) =>
          `${index + 1}. ${store.name} | ${store.address || '주소 정보 없음'}`,
        filterText: (store) => `${store.name} ${store.address} ${store.phone}`,
        indexText: '입력: 번호 선택 | /키워드 필터 | all 전체보기 | 0 다시 검색',
      });
      if (!selectedStore) {
        continue;
      }
      printStoreDetail(deps.writeOut, selectedStore);

      let keepItemSearch = true;
      while (keepItemSearch) {
        if (service === 'daiso') {
          await runDaisoItemSearch(deps, prompt, selectedStore);
        } else if (service === 'oliveyoung') {
          await runOliveyoungItemSearch(deps, prompt, selectedStore);
        } else {
          await runCuItemSearch(deps, prompt, selectedStore);
        }

        const nextAction = await askNextAction(prompt, deps.writeOut);
        if (nextAction === 'same-store') {
          continue;
        }

        if (nextAction === 'change-store') {
          keepItemSearch = false;
          continue;
        }

        keepRunning = false;
        keepItemSearch = false;
      }
    }

    deps.writeOut('인터랙티브 모드를 종료합니다.');
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    deps.writeErr(`인터랙티브 실행 중 오류 발생: ${safeMessage(message)}`);
    return 1;
  } finally {
    prompt.close();
  }
}
