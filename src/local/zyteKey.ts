import { constants, closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function zyteKeyPath(): string {
  return join(homedir(), '.config', 'daiso', 'zyte-api-key');
}

/** 비공개 파일을 읽으며 키나 파일 내용을 출력하지 않습니다. */
export function loadZyteKey(): string | undefined {
  if (process.env.ZYTE_API_KEY) return process.env.ZYTE_API_KEY;
  let fd: number | undefined;
  try {
    if (typeof process.getuid !== 'function' || !constants.O_NOFOLLOW) return undefined;
    fd = openSync(zyteKeyPath(), constants.O_RDONLY | constants.O_NOFOLLOW);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0 || stat.size > 1024) {
      throw new Error('Zyte 키 파일은 본인 소유의 비공개 일반 파일이어야 합니다.');
    }
    const key = readFileSync(fd, 'utf8').trim();
    if (!key || /\s/.test(key)) throw new Error('Zyte 키 파일의 형식이 올바르지 않습니다.');
    return key;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
