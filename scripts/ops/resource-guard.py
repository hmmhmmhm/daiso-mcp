#!/usr/bin/env python3
"""검사 중복과 자원 고갈을 막고 자신이 시작한 프로세스 그룹만 회수합니다."""
from contextlib import contextmanager
import ctypes
import errno
import fcntl
import json
import math
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import time


def parse_memory(text):
    match = re.search(r'System-wide memory free percentage:\s*(\d+)%', text)
    if not match or not 0 <= int(match[1]) <= 100:
        raise ValueError('Memory observation unavailable')
    return int(match[1])


def darwin_ticks():
    """macOS SDK mach/host_info.h의 HOST_CPU_LOAD_INFO를 사용합니다."""
    lib = ctypes.CDLL('/usr/lib/libSystem.B.dylib')
    word = ctypes.c_uint32
    task = word.in_dll(lib, 'mach_task_self_').value
    lib.mach_host_self.argtypes = []
    lib.mach_host_self.restype = word
    lib.host_statistics.argtypes = [word, ctypes.c_int, ctypes.POINTER(word), ctypes.POINTER(word)]
    lib.mach_port_deallocate.argtypes = [word, word]
    host = lib.mach_host_self()
    if not host:
        raise ValueError('Host port unavailable')
    try:
        # CPU_STATE_USER, CPU_STATE_SYSTEM, CPU_STATE_IDLE, CPU_STATE_NICE
        ticks = (word * 4)()
        size = word(len(ticks))
        if lib.host_statistics(host, 3, ticks, ctypes.byref(size)) != 0 or size.value != len(ticks):
            raise ValueError('CPU observation unavailable')
        return tuple(ticks)
    finally:
        if lib.mach_port_deallocate(task, host) != 0:
            raise ValueError('Host port release failed')


def darwin_cpu_percent():
    start = time.monotonic()
    before = darwin_ticks()
    time.sleep(1)
    after = darwin_ticks()
    if time.monotonic() - start >= 3:
        raise TimeoutError()
    # 표본 두 개가 모두 유효한 경우에만 직전 구간을 계산합니다.
    delta = [right - left for left, right in zip(before, after)]
    if len(delta) != 4 or min(delta) < 0 or sum(delta) == 0:
        raise ValueError('Invalid CPU counters')
    return round(100 * (sum(delta) - delta[2]) / sum(delta), 1)


BROWSER_NAMES = {'Google Chrome', 'Google Chrome for Testing', 'Google Chrome Canary',
                 'Chromium', 'chrome', 'headless_shell', 'chrome-headless-shell'}


def parse_processes(text, cores):
    cpu, browsers, count = 0.0, {}, 0
    for line in text.splitlines():
        row = line.strip().split(None, 3)
        if len(row) != 4:
            raise ValueError('Process observation unavailable')
        pid, parent = int(row[0]), int(row[1])
        value = float(row[2])
        if not math.isfinite(value) or value < 0:
            raise ValueError('CPU observation unavailable')
        cpu += value
        if row[3].rsplit('/', 1)[-1] in BROWSER_NAMES:
            browsers[pid] = parent
        count += 1
    if not count:
        raise ValueError('Process observation unavailable')
    # Linux 자식 렌더러도 같은 실행파일 이름을 쓰므로 브라우저 부모가 있는 자식은 제외합니다.
    return round(cpu / max(1, cores), 1), sum(parent not in browsers for parent in browsers.values())


class ShortProcessInfo(ctypes.Structure):
    """macOS SDK sys/proc_info.h의 proc_bsdshortinfo. 인자나 환경변수를 읽지 않습니다."""
    _fields_ = [('pid', ctypes.c_uint32), ('parent', ctypes.c_uint32),
                ('group', ctypes.c_uint32), ('status', ctypes.c_uint32),
                ('name', ctypes.c_char * 16), ('unused', ctypes.c_uint32 * 8)]


def darwin_processes():
    lib = ctypes.CDLL('/usr/lib/libproc.dylib', use_errno=True)
    lib.proc_pidinfo.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_uint64,
                                  ctypes.c_void_p, ctypes.c_int]
    lib.proc_listallpids.argtypes = [ctypes.c_void_p, ctypes.c_int]
    deadline = time.monotonic() + 3
    pids = (ctypes.c_int * 65536)()
    count = lib.proc_listallpids(pids, ctypes.sizeof(pids))
    if not 0 < count < len(pids):
        raise ValueError('Process list missing or truncated')

    observed = []
    info = ShortProcessInfo()
    for pid in pids[:count]:
        ctypes.set_errno(0)
        # PROC_PIDT_SHORTBSDINFO = 13
        size = lib.proc_pidinfo(pid, 13, 0, ctypes.byref(info), ctypes.sizeof(info))
        if time.monotonic() >= deadline:
            raise TimeoutError()
        if size <= 0 and ctypes.get_errno() == errno.ESRCH:
            continue  # 목록을 얻은 뒤 종료한 프로세스
        if size != ctypes.sizeof(info) or info.pid != pid:
            raise ValueError('Process observation unavailable')
        observed.append((pid, info.parent, info.group, info.status, info.name))
    if not observed:
        raise ValueError('Process observation unavailable')
    return observed


def darwin_browser_count():
    # pbsi_comm은 끝의 NUL을 빼면 15바이트입니다. 긴 실행 파일 이름도 보수적으로 셉니다.
    names = {name.encode('ascii')[:15] for name in BROWSER_NAMES}
    browsers = {pid: parent for pid, parent, _, _, name in darwin_processes()
                if name[:15] in names}
    return sum(parent not in browsers for parent in browsers.values())


def group_has_live_members(group):
    if sys.platform == 'darwin':
        # sys/proc.h의 SZOMB(5)만 제외합니다. 종료 중에도 느린 전체 ps 조회를 피합니다.
        return any(pgid == group and status != 5
                   for _, _, pgid, status, _ in darwin_processes())
    rows = subprocess.check_output(['ps', '-axo', 'pgid=,stat='], text=True, timeout=3)
    if not rows.strip():
        raise ValueError('Process group observation unavailable')
    for row in rows.splitlines():
        pgid, status = row.split()
        if int(pgid) == group and not status.startswith('Z'):
            return True
    return False


class ObservationFailure(Exception):
    """명령 인자나 원본 출력을 노출하지 않고 관측 실패 지점만 남깁니다."""
    def __init__(self, source, cause):
        super().__init__(source)
        self.source = source
        self.reason = 'timeout' if isinstance(cause, (subprocess.TimeoutExpired, TimeoutError)) else type(cause).__name__


def snapshot():
    source = 'memory_pressure' if sys.platform == 'darwin' else 'meminfo'
    try:
        if sys.platform == 'darwin':
            free = parse_memory(subprocess.check_output(
                ['memory_pressure', '-Q'], text=True, timeout=3))
            source = 'host_statistics'
            cpu = darwin_cpu_percent()
            source = 'libproc'
            browsers = darwin_browser_count()
        else:
            values = dict(re.findall(r'^(MemTotal|MemAvailable):\s+(\d+)',
                                     Path('/proc/meminfo').read_text(), re.M))
            free = round(int(values['MemAvailable']) / int(values['MemTotal']) * 100, 1)
            if not 0 <= free <= 100:
                raise ValueError('Memory observation unavailable')
            source = 'ps'
            cpu, browsers = parse_processes(subprocess.check_output(
                ['ps', '-axo', 'pid=,ppid=,%cpu=,comm='], text=True, timeout=3), os.cpu_count() or 1)
    except (ValueError, OSError, subprocess.SubprocessError, KeyError, ArithmeticError, AttributeError, ctypes.ArgumentError) as exc:
        raise ObservationFailure(source, exc) from exc
    return {'freePercent': free, 'cpuPercent': cpu, 'browsers': browsers}


def report_failure(phase, exc):
    if isinstance(exc, ObservationFailure):
        emit('observation-failed', phase=phase, source=exc.source, reason=exc.reason)
    else:
        emit('observation-failed', phase=phase, reason=type(exc).__name__)


def conditions(value, starting=False):
    return {'memory': value['freePercent'] < (20 if starting else 12),
            'browsers': value['browsers'] > 2,
            'cpu': value['cpuPercent'] > (85 if starting else 90)}


def reason(value, starting=False):
    return next((key for key, failed in conditions(value, starting).items() if failed), None)


def emit(event, **fields):
    print(json.dumps({'resourceGuard': event, **fields}), file=sys.stderr, flush=True)


@contextmanager
def lease(path):
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        info = os.fstat(fd)
        if info.st_uid != os.getuid() or not stat.S_ISREG(info.st_mode) or info.st_mode & 0o077:
            raise ValueError('Unsafe lock file')
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def stop(child):
    # start_new_session으로 생성한 그룹만 대상으로 하며 공용 브라우저는 건드리지 않습니다.
    if child.poll() is None:
        try:
            if os.getpgid(child.pid) != child.pid:
                raise ValueError('Owned process group mismatch')
        except ProcessLookupError:
            pass
    def send(sig):
        try:
            os.killpg(child.pid, sig)
        except ProcessLookupError:
            pass
        except PermissionError:
            # macOS는 좀비만 남은 그룹에도 EPERM을 반환할 수 있습니다.
            if group_has_live_members(child.pid):
                raise
    send(signal.SIGTERM)
    try:
        child.wait(timeout=5)
    except subprocess.TimeoutExpired:
        pass
    send(signal.SIGKILL)
    child.wait(timeout=3)
    # wait는 직계 자식만 기다립니다. 그룹의 나머지 프로세스도 잠금 해제 전에 확인합니다.
    deadline = time.monotonic() + 3
    while group_has_live_members(child.pid):
        if time.monotonic() >= deadline:
            raise TimeoutError('Owned process group still running')
        time.sleep(0.05)


def watch(child, probe=snapshot, interval=2):
    streaks, ticks = {'memory': 0, 'browsers': 0, 'cpu': 0}, 0
    try:
        while child.poll() is None:
            started = time.monotonic()
            try:
                value = probe()
            except Exception as exc:
                report_failure('runtime', exc)
                return 75
            for key, failed in conditions(value).items():
                streaks[key] = streaks[key] + 1 if failed else 0
            failure = next((key for key, streak in streaks.items()
                            if streak >= (15 if key == 'cpu' else 3)), None)
            if ticks % 15 == 0:
                emit('sample', **value)
            if failure:
                emit('stopped', reason=failure, **value)
                return 75
            ticks += 1
            time.sleep(max(0, interval - (time.monotonic() - started)))
        return child.returncode if child.returncode >= 0 else 128 - child.returncode
    finally:
        stop(child)


def start_child(command, value):
    # 환경 지정으로 병렬 수가 상한을 넘지 않도록 제한합니다.
    env = os.environ.copy()
    env.pop('DAISO_RESOURCE_WAIT_SECONDS', None)
    cap = 1 if sys.platform == 'darwin' else 2
    requested = int(env.get('VITEST_MAX_WORKERS', cap))
    env['VITEST_MAX_WORKERS'] = str(max(1, min(requested, cap)))
    emit('started', workers=int(env['VITEST_MAX_WORKERS']), **value)
    child = subprocess.Popen(command, env=env, start_new_session=True)
    return watch(child)


def run_when_ready(command, lock, seconds):
    # 잠금 전후에 같은 기한과 기준을 씁니다. 대기 중에는 잠금을 잡지 않습니다.
    deadline = time.monotonic() + seconds if seconds else None
    announce = 0
    while True:
        ready = True
        if deadline is not None:
            value = snapshot()
            failure = reason(value, True)
            now = time.monotonic()
            ready = not failure and now < deadline
        if ready:
            with lease(lock):
                value = snapshot()
                failure = reason(value, True)
                now = time.monotonic()
                if not failure and (deadline is None or now < deadline):
                    return start_child(command, value)

        # 실행 직전 CPU나 메모리 부하가 다시 높아지면 남은 시간 안에서만 기다립니다.
        if value['browsers'] > 2:
            emit('refused', reason='browsers', **value)
            return 75
        if deadline is None or now >= deadline:
            emit('refused', reason=failure if deadline is None else 'wait-timeout', **value)
            return 75
        if now >= announce:
            emit('waiting', reason=failure, **value)
            announce = now + 60
        time.sleep(min(2, deadline - now))


def main(args):
    if args == ['--status']:
        try:
            print(json.dumps(snapshot()))
            return 0
        except ObservationFailure as exc:
            report_failure('status', exc)
            return 75
    if not args or args[0] != '--' or len(args) < 2:
        emit('usage', usage='resource-guard.py --status | -- command [args]')
        return 64
    # Actions와 GUI 셸의 TMPDIR이 달라도 같은 사용자 잠금을 공유합니다.
    lock = Path('/tmp') / ('daiso-resource-guard-%s.lock' % os.getuid())
    try:
        seconds = int(os.environ.get('DAISO_RESOURCE_WAIT_SECONDS', '0'))
        if seconds < 0:
            raise ValueError('Invalid wait interval')
        return run_when_ready(args[1:], lock, seconds)
    except ObservationFailure as exc:
        report_failure('start', exc)
        return 75
    except BlockingIOError:
        emit('refused', reason='another-check-running')
        return 75
    except (ValueError, OSError, subprocess.SubprocessError, KeyError):
        emit('observation-or-launch-failed')
        return 75


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    try:
        sys.exit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        sys.exit(130)
