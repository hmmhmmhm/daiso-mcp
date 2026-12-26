import { HttpError } from '../utils/http.js';

/** 공개 웹 문서를 크기 한도 안에서 읽습니다. 잘못된 문자나 잘린 응답은 사용하지 않습니다. */
export async function publicText(response: Response, maxBytes: number, invalid: string) {
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => undefined);
    throw new HttpError(response.status, '', '');
  }
  if (!response.body) throw new Error(invalid);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const reader = response.body.getReader();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error(invalid);
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    // 응답과 취소 오류에 포함된 원본 정보는 외부로 전달하지 않습니다.
    await reader.cancel().catch(() => undefined);
    throw new Error(invalid);
  } finally {
    reader.releaseLock();
  }
}
