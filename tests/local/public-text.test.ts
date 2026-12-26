import { expect, it, vi } from 'vitest';
import { publicText } from '../../src/local/publicText.js';

it('한글이 바이트 경계에서 나뉘어도 크기를 정확히 계산하고 스트림 잠금을 해제한다', async () => {
  const bytes = new TextEncoder().encode('한글');
  const response = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, 2));
        controller.enqueue(bytes.slice(2));
        controller.close();
      },
    }),
  );
  expect(await publicText(response, 6, '형식 오류')).toBe('한글');
  expect(response.body?.locked).toBe(false);
});

it.each([401, 403, 429, 500])('취소 실패 시에도 원래 거절 상태 %i만 알린다', async (status) => {
  const cancel = vi.fn().mockRejectedValue(new Error('private upstream error'));
  const response = new Response(new ReadableStream({ cancel }), { status });
  await expect(publicText(response, 10, '형식 오류')).rejects.toMatchObject({
    status,
    bodyText: '',
  });
  expect(cancel).toHaveBeenCalledOnce();
});

it.each([new Uint8Array([0xff]), new Uint8Array(11)])(
  '깨졌거나 큰 응답은 읽기를 중단하고 취소 오류를 숨긴다',
  async (bytes) => {
    const cancel = vi.fn().mockRejectedValue(new Error('private upstream error'));
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
        },
        cancel,
      }),
    );
    await expect(publicText(response, 10, '형식 오류')).rejects.toThrow(/^형식 오류$/);
    expect(cancel).toHaveBeenCalledOnce();
    expect(response.body?.locked).toBe(false);
  },
);

it('글자 중간에 잘린 응답의 일부를 반환하지 않는다', async () => {
  const response = new Response(new Uint8Array([0xed, 0x95]));
  await expect(publicText(response, 4, '형식 오류')).rejects.toThrow(/^형식 오류$/);
  expect(response.body?.locked).toBe(false);
});
