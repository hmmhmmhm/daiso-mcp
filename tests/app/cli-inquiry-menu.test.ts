/** 문의용 검색은 재고나 전화 요청을 실행하지 않고 언제든 메뉴로 돌아옵니다. */
import { expect, it, vi } from 'vitest';
import { runInteractiveCli } from '../../src/cliInteractive.js';

const response = {
  success: true,
  data: {
    mode: 'inventory_inquiry', partial: true, stockChecked: false,
    products: [{ id: '42', name: '라떼', price: 2000 }],
    stores: [{ storeName: '가상점', address: '서울', phone: null }],
    notice: '재고 미확인. 상품과 지점은 별도 검색 결과입니다.',
  },
};

async function open(steps: string[], reply = () => Response.json(response)) {
  const input = ['6', ...steps, '0'];
  const requests: URL[] = [];
  const lines: string[] = [];
  const errors: string[] = [];
  const status = await runInteractiveCli({
    writeOut: (line) => lines.push(line),
    writeErr: (line) => errors.push(line),
    createPrompt: () => ({
      ask: async () => {
        if (!input.length) throw new Error('예상하지 않은 추가 입력');
        return input.shift()!;
      },
      close: () => {},
    }),
    fetchImpl: async (url) => {
      requests.push(new URL(String(url)));
      return reply();
    },
  });
  expect(status).toBe(0);
  expect(input).toEqual([]);
  expect(lines.filter((line) => line === '[서비스 선택]')).toHaveLength(2);
  return { out: lines.join('\n'), err: errors.join(' '), requests };
}

it.each([
  [['1', '음료'], 'cu'],
  [['cu', '6'], 'cu'],
  [['2'], 'gs25'],
  [['이마트24'], 'emart24'],
  [['4'], 'seveneleven'],
  [['5'], 'oliveyoung'],
] as const)('서비스 선택 %s의 요청은 문의용 인수만 전송한다', async (answers, service) => {
  const { out, err, requests } = await open([...answers, '커피', '강남역']);
  expect(requests).toHaveLength(1);
  const url = requests[0];
  expect(url.origin).toBe('https://daiso.local.invalid');
  expect(url.pathname).toBe('/api/' + service + '/inventory');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    inquiry: 'true', keyword: '커피', storeKeyword: '강남역',
    ...(service === 'cu' ? { category: '음료' } : {}),
  });
  expect(err).toBe('');
  expect(out).toContain('재고 미확인');
  expect(out).toContain('라떼');
  expect(out).toContain('가상점');
  expect(out).not.toContain('수량 0');
  if (service === 'oliveyoung') expect(out).toContain('Safari');
});

it.each([
  { steps: ['0'] }, { steps: ['잘못된 선택', ''] }, { steps: ['1', '0'] },
  { steps: ['1', '음료', ''] }, { steps: ['2', '커피', '0'] },
])('입력 중 취소하면 외부 요청 없이 돌아온다 $steps', async ({ steps }) => {
  const result = await open(steps);
  expect(result.requests).toEqual([]);
  expect(result.err).toBe('');
});

it('오류를 안내한 뒤 재고 API 재시도 없이 메뉴로 돌아온다', async () => {
  const r = await open(['GS25', '과자', '강남'], () =>
    Response.json({ success: false, error: { message: '매장 목록 미제공' } }, { status: 502 }));
  expect(r.requests).toHaveLength(1);
  expect(r.err).toContain('매장 목록 미제공');
});

it('오류 객체가 아닌 거절 사유는 숨기고 중복 조회 없이 처음 화면으로 돌아온다', async () => {
  const failure = vi.fn().mockRejectedValue('private-upstream-data');
  const result = await open(['GS25', '커피', '강남'], failure);
  expect(result.requests).toHaveLength(1);
  expect(result.err).toBe('상품과 지점을 찾지 못했습니다.');
  expect(result.err + result.out).not.toContain('private-upstream-data');
});

it('문의용 응답이 아니면 재고처럼 표시하지 않는다', async () => {
  const r = await open(['3', '과자', '강남'], () => Response.json({ success: true, data: { quantity: 1 } }));
  expect(r.err).toContain('확인할 수 없습니다');
  expect(r.out).not.toContain('수량 1');
});
