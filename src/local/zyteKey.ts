import { homedir } from 'node:os';
import { join } from 'node:path';
import { ZyteFailure } from '../core/zyteFailure.js';
import { readPrivateText } from './privateFile.js';

export function zyteKeyPath(): string {
  return join(homedir(), '.config', 'daiso', 'zyte-api-key');
}

export function validZyteKey(key: string): boolean {
  return key.length > 0 && Buffer.byteLength(key) <= 1024 && !/[\s:\p{Cc}]/u.test(key);
}

/** 환경변수가 있으면 파일과 섞지 않습니다. 키나 경로는 오류에 포함하지 않습니다. */
export function loadZyteKey(): string | undefined {
  const fromEnv = process.env.ZYTE_API_KEY;
  let key: string | undefined;
  try {
    key = fromEnv || readPrivateText(zyteKeyPath(), 1024)?.trim();
  } catch {
    throw new ZyteFailure(
      'ZYTE_KEY_INVALID',
      'Zyte 키 파일은 본인 소유의 비공개 일반 파일이어야 합니다. daiso setup status로 확인하세요.',
    );
  }
  if (key === undefined) return;
  if (!validZyteKey(key))
    throw new ZyteFailure(
      'ZYTE_KEY_INVALID',
      fromEnv
        ? 'ZYTE_API_KEY 환경변수의 형식을 확인하세요.'
        : 'Zyte 키 파일의 형식이 올바르지 않습니다. daiso setup으로 다시 설정하세요.',
    );
  return key;
}
