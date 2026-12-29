/** 첫 화면에서 잘못된 검색과 다른 지점 수량 표시를 예방합니다. */
import { describe, expect, it, vi } from 'vitest';
import { inferDaisoFreeTextIntent, runInteractiveCli } from '../../src/cliInteractive.js';
import { daisoStoreStock } from '../../src/cli/interactiveStoreInventory.js';
import { askMenu, askYesNo } from '../../src/cli/interactivePrompt.js';

function prompt(answers: string[]) {
  return {
    ask: async () => {
      if (!answers.length) throw new Error('예상하지 않은 추가 질문');
      return answers.shift()!;
    },
    close: vi.fn(),
  };
}

async function menu(answers: string[], data: unknown[] = []) {
  const requests: URL[] = [];
  const lines: string[] = [];
  const errors: string[] = [];
  const openSettings = vi.fn(async () => 0);
  const exit = await runInteractiveCli({
    createPrompt: () => prompt(answers),
    openSettings,
    writeOut: (line) => lines.push(line),
    writeErr: (line) => errors.push(line),
    fetchImpl: async (input) => {
      requests.push(new URL(String(input)));
      return Response.json({ success: true, data: data.shift() });
    },
  });
  expect(exit, errors.join('\n')).toBe(0);
  expect(answers).toEqual([]);
  return { requests, out: lines.join('\n'), err: errors.join('\n'), openSettings };
}

const located = { stores: [{ name: '다이소 강남점', address: '서울 강남구' }] };
const product = { products: [{ id: 'P1', name: '수납박스', price: 2000 }] };
const inventory = (quantity: unknown) => ({
  storeInventory: { stores: [{ storeName: '신강남점', quantity: 5 }, { storeName: '강남점', quantity }] },
});

describe('첫 화면', () => {
  it('행정 구역처럼 끝나는 상품명보다 역·지점명을 먼저 위치로 고른다', () => {
    expect(inferDaisoFreeTextIntent('라면 강남역')).toEqual({ productQuery: '라면', storeKeyword: '강남역' });
    expect(inferDaisoFreeTextIntent('문구 역삼점')).toEqual({ productQuery: '문구', storeKeyword: '역삼점' });
    expect(inferDaisoFreeTextIntent('종로구 필통')).toEqual({ productQuery: '필통', storeKeyword: '종로구' });
  });

  it('도움말, 상태와 종료는 검색어로 전송하지 않는다', async () => {
    const r = await menu(['?', 'help 영화', 'daiso help cu', 'status', 'daiso stores 강남', '01', 'q']);
    expect(r.requests).toEqual([]);
    expect(r.openSettings).toHaveBeenCalledWith('status');
    expect(r.out).toContain('dtryx-seats');
    expect(r.out).toContain('cu-stores');
    expect(r.out).toContain('0부터 6');
  });

  it('인증 형식의 입력은 표시하거나 전송하지 않는다', async () => {
    const r = await menu(['ZYTE_API_KEY=fixture-hidden', 'X'.repeat(36), '종료']);
    expect(r.requests).toEqual([]);
    expect(r.out + r.err).not.toMatch(/fixture-hidden|X{36}/);
    expect(r.err).toContain('5번');
  });

  it.each([['수납박스', '강남역'], ['강남역', '수납박스']])('단일 입력 %s에 빠진 값을 묻고 같은 지점에서 다시 찾는다', async (a, b) => {
    const r = await menu([a, b, '1', '1', '마스크', '1', '3'], [
      located, product, inventory(0), product, inventory(null),
    ]);
    expect(r.requests.map((x) => x.pathname.split('/').pop())).toEqual([
      'stores', 'products', 'inventory', 'products', 'inventory',
    ]);
    expect(r.requests[0].searchParams.get('keyword')).toBe('강남역');
    expect(r.requests[1].searchParams.get('q')).toBe('수납박스');
    expect(r.requests[3].searchParams.get('q')).toBe('마스크');
    expect(r.out).toContain('재고 수량: 0');
    expect(r.out).toContain('재고 수량: 확인 불가');
    expect(r.out).not.toContain('재고 수량: 5');
  });

  it('입력 보충을 취소하고 소수 수량도 미확인으로 표시한다', async () => {
    const r = await menu(['상품', '', '강남역', '0', '수납박스 강남역', '1', '3'], [located, product, inventory(0.2)]);
    expect(r.requests).toHaveLength(3);
    expect(r.out).toContain('재고 수량: 확인 불가');
  });

  it('한국어 예·아니요와 정확한 번호를 받는다', async () => {
    expect(await askYesNo(prompt(['네']), '?')).toBe(true);
    expect(await askYesNo(prompt(['아니요']), '?')).toBe(false);
    expect(await askMenu(prompt(['1x', '2']), '?', ['a', 'b'])).toBe(2);
  });
});

describe('다이소 선택 지점 대조', () => {
  const branch = { name: '다이소 강남점', address: '서울 강남구', phone: '' };
  const a = { storeName: '강남점', address: '서울강남구', quantity: 0, storeCode: '001' };
  const b = { storeName: '강남점', address: '다른 주소', quantity: 9, storeCode: '002' };
  it('부분 일치를 거절하고, 같은 이름은 주소로 확인한다', () => {
    expect(daisoStoreStock([{ ...a, storeName: '다이소 강남점별관' }], branch)).toBeUndefined();
    expect(daisoStoreStock([b, a], branch)).toBe(a);
    expect(daisoStoreStock([a, b], { ...branch, address: '' })).toBeUndefined();
    expect(daisoStoreStock([a, a], branch)).toBeUndefined();
  });
  it('매장 코드가 다르거나 중복되면 임의로 결정하지 않는다', () => {
    const coded = { ...branch, storeCode: '002' };
    expect(daisoStoreStock([a], coded)).toBeUndefined();
    expect(daisoStoreStock([a, b], coded)).toBe(b);
    expect(daisoStoreStock([b, b], coded)).toBeUndefined();
    expect(daisoStoreStock([a], { ...branch, name: '다이소' })).toBeUndefined();
  });
});