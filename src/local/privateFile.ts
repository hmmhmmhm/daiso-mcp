/** 로컬 인증 파일은 본인이 소유한 작은 비공개 일반 파일만 사용합니다. */
import {
  constants,
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export function fileSettingsSupported() {
  return typeof process.getuid === 'function' && Boolean(constants.O_NOFOLLOW);
}

export function readPrivateText(file: string, limit: number): string | undefined {
  if (!fileSettingsSupported()) return;
  let fd: number | undefined;
  try {
    // FIFO를 열 때 상대편의 쓰기를 기다리면 명령 전체가 멈출 수 있습니다.
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const before = fstatSync(fd);
    if (
      !before.isFile() ||
      before.uid !== process.getuid!() ||
      before.mode & 0o077 ||
      before.size > limit
    )
      throw Error();
    const data = Buffer.alloc(limit + 1);
    const length = readSync(fd, data, 0, data.length, 0);
    const after = lstatSync(file);
    if (
      length !== before.size ||
      after.dev !== before.dev ||
      after.ino !== before.ino ||
      after.ctimeMs !== before.ctimeMs ||
      after.size !== before.size
    )
      throw Error();
    return data.toString('utf8', 0, length);
  } catch (error) {
    if (fd === undefined && (error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw new Error('본인 소유의 비공개 일반 파일인지 확인하세요.');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** 검증된 값만 같은 폴더의 새 비공개 파일에 기록한 후 원자적으로 교체합니다. */
export function writePrivateText(file: string, value: string) {
  const directory = dirname(file);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const info = lstatSync(directory);
  if (!info.isDirectory() || info.uid !== process.getuid!() || info.mode & 0o022)
    throw new Error('설정 폴더의 소유자와 쓰기 권한을 확인하세요.');

  const temporary = file + '.' + randomUUID() + '.tmp';
  const fd = openSync(
    temporary,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    try {
      writeFileSync(fd, value, 'utf8');
    } finally {
      closeSync(fd);
    }
    const current = lstatSync(file, { throwIfNoEntry: false });
    if (current && (!current.isFile() || current.uid !== process.getuid!()))
      throw new Error('본인 소유의 일반 파일만 교체할 수 있습니다.');
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}
