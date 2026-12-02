#!/usr/bin/env python3
"""로컬 스킬의 고정 창과 개별 창 잠금으로 올리브영 조회를 실행합니다."""
import contextlib
import fcntl
import hashlib
import importlib.util
import io
import json
import os
import re
import signal
import stat
import subprocess
import sys
import time
import uuid
from pathlib import Path

_ownership_spec = importlib.util.spec_from_file_location(
    'safari_stop_ownership', Path(__file__).with_name('safari-stop-ownership.py'))
ownership = importlib.util.module_from_spec(_ownership_spec)
_ownership_spec.loader.exec_module(ownership)


def decode_output(output):
    return json.loads(output)


def operate(helper, session, *args, decode=True):
    old = sys.argv
    output = io.StringIO()
    try:
        sys.argv = ['safari.py', '--session', str(session), *args]
        with contextlib.redirect_stdout(output):
            helper.main()
        captured = output.getvalue()
        return decode_output(captured) if decode else captured
    finally:
        sys.argv = old


def evaluate(helper, state, code):
    return json.loads(helper.js(state, code))


def interrupt(_signal, _frame):
    raise TimeoutError('interrupted')


def sync_directory(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def read_lock_target(path, *, dir_fd=None):
    """잠금 대상 경로를 비차단·nofollow로 읽고 안전하지 않으면 실패합니다."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dir_fd)
    except FileNotFoundError:
        return None
    except OSError:
        raise RuntimeError('unsafe-lock') from None
    try:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                or info.st_mode & 0o077 or not 0 < info.st_size <= 4096):
            raise RuntimeError('unsafe-lock')
        content = bytearray()
        while len(content) <= 4096:
            chunk = os.read(fd, 4097 - len(content))
            if not chunk:
                break
            content.extend(chunk)
        if len(content) > 4096:
            raise RuntimeError('unsafe-lock')
        try:
            value = bytes(content).decode('utf-8')
        except UnicodeError:
            raise RuntimeError('unsafe-lock') from None
        if not value or '\n' in value or '\r' in value or '\0' in value:
            raise RuntimeError('unsafe-lock')
        target = Path(value)
        if not target.is_absolute():
            raise RuntimeError('unsafe-lock')
        try:
            return value, target, target.resolve(), (info.st_dev, info.st_ino)
        except (OSError, RuntimeError):
            raise RuntimeError('unsafe-lock') from None
    finally:
        os.close(fd)


def lock_points_to_session(lock_target, session_path):
    if lock_target is None or lock_target[2] != session_path.resolve():
        return False
    if lock_target[0] != str(session_path):
        raise RuntimeError('unsafe-lock')
    return True


def read_retirement_file(path, *, dir_fd=None, sync=False):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dir_fd)
    try:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                or info.st_mode & 0o077 or not 0 < info.st_size <= 65536):
            raise RuntimeError('unsafe-retirement-session')
        data = bytearray()
        while len(data) <= 65536:
            chunk = os.read(fd, 65537 - len(data))
            if not chunk:
                break
            data.extend(chunk)
        if sync:
            os.fsync(fd)
        after = os.fstat(fd)
        if (len(data) != info.st_size or
                (info.st_dev, info.st_ino, info.st_size, info.st_uid, info.st_mode, info.st_mtime_ns, info.st_ctime_ns) !=
                (after.st_dev, after.st_ino, after.st_size, after.st_uid, after.st_mode, after.st_mtime_ns, after.st_ctime_ns)):
            raise RuntimeError('retirement-session-changed')
        return (info.st_dev, info.st_ino), bytes(data)
    finally:
        os.close(fd)


def verify_existing_archive(path, expected, *, dir_fd=None, sync=False):
    try:
        identity, raw = read_retirement_file(path, dir_fd=dir_fd, sync=sync)
    except (OSError, RuntimeError):
        raise RuntimeError('retirement-copy-mismatch') from None
    if raw != expected:
        raise RuntimeError('retirement-copy-mismatch')
    return identity


@contextlib.contextmanager
def retirement_directory(base, parent_fd):
    parent = os.dup(parent_fd)
    try:
        try:
            os.mkdir('retired-safari-sessions', 0o700, dir_fd=parent)
        except FileExistsError:
            pass
        directory = os.open('retired-safari-sessions', os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
        try:
            info = os.fstat(directory)
            if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
                raise RuntimeError('unsafe-retirement-directory')
            def unchanged():
                try:
                    current = os.stat('retired-safari-sessions', dir_fd=parent, follow_symlinks=False)
                    parent_now = os.stat(base, follow_symlinks=False)
                    parent_open = os.fstat(parent)
                except OSError:
                    return False
                return (stat.S_ISDIR(current.st_mode) and
                        (current.st_dev, current.st_ino) == (info.st_dev, info.st_ino) and
                        (parent_now.st_dev, parent_now.st_ino) == (parent_open.st_dev, parent_open.st_ino))
            yield parent, directory, unchanged
        finally:
            os.close(directory)
    finally:
        os.close(parent)


def retire_restarted_sessions(helper, base, current_pid):
    if not str(current_pid).isdigit() or int(current_pid) <= 0:
        return
    parent_fd = os.open(base, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        return _retire_restarted_sessions(helper, base, current_pid, parent_fd)
    finally:
        os.close(parent_fd)


def _retire_restarted_sessions(helper, base, current_pid, parent_fd):
    def parent_unchanged():
        try:
            current = os.stat(base, follow_symlinks=False)
            opened = os.fstat(parent_fd)
        except OSError:
            return False
        return stat.S_ISDIR(current.st_mode) and (current.st_dev, current.st_ino) == (opened.st_dev, opened.st_ino)
    # 확인할 수 없는 잠금은 archive, nonce 정리, 소유권 반환보다 먼저 거절합니다.
    initial_global_lock = read_lock_target(helper.LOCK)
    fd = os.open('.safari-retire.lock', os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600, dir_fd=parent_fd)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise RuntimeError('unsafe-retirement-lock')
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        for marker in os.listdir(parent_fd):
            pending = re.fullmatch(r'(safari-session-([0-9]+)\.json)\.retirement-confirmed\.json', marker)
            if not pending:
                continue
            owner = int(pending[2])
            if not 0 < owner < 2 ** 31:
                continue
            try:
                os.kill(owner, 0)
            except ProcessLookupError:
                pass
            except PermissionError:
                continue
            else:
                continue
            if not callable(getattr(helper, 'resume_retired_window', None)):
                raise RuntimeError('unsupported-retirement-resume')
            session_path = base / pending[1]
            with helper.session_guard(session_path):
                if not parent_unchanged():
                    raise RuntimeError('retirement-parent-changed')
                try:
                    os.kill(owner, 0)
                except ProcessLookupError:
                    pass
                except PermissionError:
                    continue
                else:
                    continue
                helper.resume_retired_window(session_path, parent_fd)
                try:
                    os.stat(marker, dir_fd=parent_fd, follow_symlinks=False)
                except FileNotFoundError:
                    pass
                else:
                    raise RuntimeError('retirement-resume-unconfirmed')
        for name in os.listdir(parent_fd):
            path = base / name
            match = re.fullmatch(r'safari-session-([0-9]+)\.json(\.opening\.json)?', path.name)
            if not match:
                continue
            owner = int(match[1])
            if not 0 < owner < 2 ** 31:
                continue
            try:
                os.kill(owner, 0)
            except ProcessLookupError:
                pass
            except PermissionError:
                continue
            else:
                continue
            session_path = path.with_name(path.name.removesuffix('.opening.json')) if match[2] else path
            with helper.session_guard(session_path):
                if not parent_unchanged():
                    raise RuntimeError('retirement-parent-changed')
                match = re.fullmatch(r'safari-session-([0-9]+)\.json(\.opening\.json)?', path.name)
                counterpart = session_path.name if match[2] else session_path.name + '.opening.json'
                try:
                    os.stat(counterpart, dir_fd=parent_fd, follow_symlinks=False)
                except FileNotFoundError:
                    pass
                else:
                    raise RuntimeError('conflicting-session-records')
                try:
                    identity, raw = read_retirement_file(path.name, dir_fd=parent_fd)
                except FileNotFoundError:
                    continue
                except (OSError, RuntimeError):
                    continue
                def unchanged():
                    try:
                        return parent_unchanged() and read_retirement_file(path.name, dir_fd=parent_fd) == (identity, raw)
                    except (OSError, RuntimeError):
                        return False
                try:
                    state = json.loads(raw)
                except (ValueError, UnicodeError):
                    continue
                if not isinstance(state, dict):
                    continue
                old_pid = str(state.get('safari_pid', ''))
                opening = bool(match[2])
                session_path = path.with_name(path.name.removesuffix('.opening.json')) if opening else path
                try:
                    os.stat(session_path.name + '.closing.json', dir_fd=parent_fd, follow_symlinks=False)
                except FileNotFoundError:
                    pass
                else:
                    raise RuntimeError('unresolved-close')
                if not old_pid.isdigit() or int(old_pid) <= 0:
                    continue
                if opening:
                    if not isinstance(state.get('nonce'), str) or not re.fullmatch(
                            r'about:blank#safari-owned-[0-9a-f]{32}', state['nonce']):
                        continue
                elif (type(state.get('window_id')) is not int
                        or state['window_id'] <= 0):
                    continue
                owner = int(match[1])
                if not 0 < owner < 2 ** 31:
                    continue
                try:
                    os.kill(owner, 0)
                except ProcessLookupError:
                    pass
                except PermissionError:
                    continue
                else:
                    continue
                if str(helper.safari_pid()) != str(current_pid):
                    raise RuntimeError('safari-changed-during-retirement')
                own_lock = session_path.with_name(session_path.name + '.lock')
                own_lock_target = read_lock_target(own_lock.name, dir_fd=parent_fd)
                release_own = state.get('lock_scope') == 'window' or (
                    opening and own_lock_target is not None)
                if release_own and not all(callable(getattr(helper, method, None)) for method in (
                    'retired_window_snapshot', 'confirm_retired_window', 'resume_retired_window',
                )):
                    raise RuntimeError('unsupported-retirement-release')
                if state.get('lock_scope') == 'window' and own_lock_target is None:
                    raise RuntimeError('unsafe-lock')
                if own_lock_target is not None and own_lock_target[0] != str(session_path):
                    raise RuntimeError('unsafe-lock')
                if own_lock_target is not None and not release_own:
                    raise RuntimeError('unsafe-lock')
                global_owned_initial = lock_points_to_session(
                    initial_global_lock, session_path)
                if release_own and global_owned_initial:
                    raise RuntimeError('contradictory-ownership')
                evidence = helper.retired_window_snapshot(session_path, parent_fd, own_lock_target[3]) if release_own else None
                def verify_window_evidence():
                    if release_own and helper.retired_window_snapshot(session_path, parent_fd, own_lock_target[3]) != evidence:
                        raise RuntimeError('retirement-window-ownership-changed')
                if opening and own_lock_target is None and not global_owned_initial:
                    raise RuntimeError('unsafe-lock')
                global_only_opening = opening and own_lock_target is None
                def window_present():
                    ids = helper.apple('tell application "Safari" to get id of every window').strip()
                    if (not re.fullmatch(r'(?:[0-9]+(?:,\s*[0-9]+)*)?', ids)
                            or str(helper.safari_pid()) != str(current_pid)):
                        raise RuntimeError('window-inventory-unconfirmed')
                    return state['window_id'] in [int(value) for value in ids.split(',') if value.strip()]
                same_safari = int(old_pid) == int(current_pid)
                if not opening and same_safari and window_present():
                    continue
                if (lock_points_to_session(read_lock_target(helper.LOCK), session_path)
                        and not global_owned_initial) or read_lock_target(own_lock.name, dir_fd=parent_fd) != own_lock_target:
                    raise RuntimeError('lock-changed-before-archive')
                if not unchanged():
                    raise RuntimeError('retirement-session-changed')
                archive = base / 'retired-safari-sessions'
                saved = path.stem + '-' + hashlib.sha256(raw).hexdigest() + '.json'
                with retirement_directory(base, parent_fd) as (archive_parent_fd, archive_fd, archive_unchanged):
                    temporary = '.retire-' + uuid.uuid4().hex
                    created = False
                    try:
                        out_fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=archive_fd)
                        created = True
                        with os.fdopen(out_fd, 'wb') as out:
                            out.write(raw)
                            out.flush()
                            os.fsync(out.fileno())
                        try:
                            os.link(temporary, saved, src_dir_fd=archive_fd, dst_dir_fd=archive_fd, follow_symlinks=False)
                        except FileExistsError:
                            pass
                        saved_identity = verify_existing_archive(saved, raw, dir_fd=archive_fd, sync=True)
                        def archive_verified():
                            if not archive_unchanged():
                                raise RuntimeError('retirement-directory-changed')
                            if verify_existing_archive(saved, raw, dir_fd=archive_fd) != saved_identity:
                                raise RuntimeError('retirement-copy-mismatch')
                        os.fsync(archive_fd)
                        os.fsync(archive_parent_fd)
                        archive_verified()
                        sync_directory(archive)
                        sync_directory(base)
                        archive_verified()
                        if not unchanged():
                            raise RuntimeError('retirement-session-changed')
                        if (lock_points_to_session(read_lock_target(helper.LOCK), session_path)
                                and not global_owned_initial) or read_lock_target(own_lock.name, dir_fd=parent_fd) != own_lock_target:
                            raise RuntimeError('lock-changed-before-opening-cleanup')
                        if global_only_opening and not lock_points_to_session(
                                read_lock_target(helper.LOCK), session_path):
                            raise RuntimeError('opening-global-owner-lost')
                        verify_window_evidence()
                        if opening and same_safari:
                            if getattr(helper, 'OPENING_CLEANUP_VERSION', 0) < 2:
                                raise RuntimeError('opening-cleanup-helper-upgrade-required')
                            if str(helper.safari_pid()) != str(current_pid):
                                raise RuntimeError('safari-changed-during-opening-cleanup')
                            result = helper.apple(helper.opening_cleanup_script(state['nonce']))
                            if result != 'closed':
                                raise RuntimeError('unresolved-opening-window')
                        if (lock_points_to_session(read_lock_target(helper.LOCK), session_path)
                                and not global_owned_initial) or read_lock_target(own_lock.name, dir_fd=parent_fd) != own_lock_target:
                            raise RuntimeError('lock-changed-during-retirement')
                        if str(helper.safari_pid()) != str(current_pid):
                            raise RuntimeError('safari-changed-during-retirement')
                        if not unchanged():
                            raise RuntimeError('retirement-session-changed')
                        archive_verified()
                        verify_window_evidence()
                        if release_own:
                            proof = 'safari-restarted'
                            if same_safari:
                                if opening:
                                    proof = 'opening-closed'
                                else:
                                    if window_present():
                                        raise RuntimeError('window-still-present')
                                    proof = 'window-absent'
                            if str(helper.safari_pid()) != str(current_pid):
                                raise RuntimeError('safari-changed-during-retirement')
                            helper.confirm_retired_window(
                                session_path, parent_fd, path.name, (identity, raw), evidence,
                                proof, archive_name=saved,
                            )
                            helper.resume_retired_window(session_path, parent_fd)
                            if read_lock_target(own_lock.name, dir_fd=parent_fd) is not None:
                                raise RuntimeError('own-lock-release-unconfirmed')
                            confirmation = session_path.name + '.retirement-confirmed.json'
                            try:
                                os.stat(confirmation, dir_fd=parent_fd, follow_symlinks=False)
                            except FileNotFoundError:
                                pass
                            else:
                                raise RuntimeError('retirement-resume-unconfirmed')
                            if not parent_unchanged() or ownership.has_evidence(helper, session_path):
                                raise RuntimeError('retirement-resume-unconfirmed')
                            continue
                        current_global = read_lock_target(helper.LOCK)
                        owns_global_now = lock_points_to_session(current_global, session_path)
                        if owns_global_now and not global_owned_initial:
                            raise RuntimeError('global-lock-changed-during-retirement')
                        if owns_global_now:
                            helper.release(Path(current_global[0]))
                            current_global = read_lock_target(helper.LOCK)
                            if lock_points_to_session(current_global, session_path):
                                raise RuntimeError('global-lock-release-unconfirmed')
                        sync_directory(helper.LOCK.parent)
                        current_global = read_lock_target(helper.LOCK)
                        if (lock_points_to_session(current_global, session_path)
                                or read_lock_target(own_lock.name, dir_fd=parent_fd) != own_lock_target):
                            raise RuntimeError('lock-changed-before-retirement')
                        if str(helper.safari_pid()) != str(current_pid):
                            raise RuntimeError('safari-changed-during-retirement')
                        if not unchanged():
                            raise RuntimeError('retirement-session-changed')
                        archive_verified()
                        os.unlink(path.name, dir_fd=parent_fd)
                        os.fsync(parent_fd)
                    finally:
                        if created:
                            try:
                                os.unlink(temporary, dir_fd=archive_fd)
                            except FileNotFoundError:
                                pass
    finally:
        os.close(fd)


def main():
    base = Path(sys.argv[1]).resolve()
    helper_path = Path.home() / '.codex/skills/safari-minimized/scripts/safari.py'
    spec = importlib.util.spec_from_file_location('safari_owned', helper_path)
    helper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(helper)
    required = ('stop_bound', 'session_guard', 'unresolved_owned_slots',
                'retired_window_snapshot', 'confirm_retired_window', 'resume_retired_window',
                'main', 'apple', 'js', 'safari_pid', 'ensure_safari',
                'opening_cleanup_script', 'release')
    if (type(getattr(helper, 'OWNED_STOP_PROTOCOL', None)) is not int
            or helper.OWNED_STOP_PROTOCOL != 1
            or not isinstance(getattr(helper, 'LOCK', None), Path) or not helper.LOCK.is_absolute()
            or not callable(getattr(getattr(helper, 'uuid', None), 'uuid4', None))
            or not all(callable(getattr(helper, name, None)) for name in required)):
        raise RuntimeError('unsupported-stop-protocol')
    opening_version = getattr(helper, 'OPENING_CLEANUP_VERSION', None)
    if type(opening_version) is not int or opening_version < 2:
        raise RuntimeError('opening-cleanup-helper-upgrade-required')
    session = base / ('safari-session-' + str(os.getpid()) + '.json')
    def unresolved():
        # 확인할 수 없는 global lock에서 ensure_safari나 retirement가 먼저 실행되지 않게 합니다.
        read_lock_target(helper.LOCK)
        helper.unresolved_owned_slots(base)
        retire_restarted_sessions(helper, base, helper.ensure_safari())
        held_lock = read_lock_target(helper.LOCK)
        held = held_lock[2] if held_lock is not None else None
        return any(base.glob('safari-session*.json')) or any(base.glob('safari-session*.json.lock')) or helper.unresolved_owned_slots(base) or (
            held is not None and held.parent == base and held.name.startswith('safari-session')
            and held.suffix == '.json')
    if '--check' in sys.argv:
        # 준비 시 권한만 확인하고 다른 작업창을 취득하지 않습니다.
        if unresolved():
            raise RuntimeError('unresolved-session')
        print(json.dumps({'ready': True}))
        return
    payload = json.loads(sys.stdin.read(65537))
    if not isinstance(payload.get('script'), str) or not isinstance(payload.get('args'), dict):
        raise ValueError('invalid-input')
    origin = payload['args'].get('origin', 'https://www.oliveyoung.co.kr')
    path = payload['args'].get('path', '').split('?')[0]
    allowed = {
        'https://www.oliveyoung.co.kr': [
            '/oystore/api/storeFinder/find-store', '/oystore/api/stock/product-search-v3',
            '/oystore/api/stock/stock-goods-info-v3', '/oystore/api/stock/stock-stores',
            '/store/main/getHotdealList.do', '/store/main/getHotdealPagingListAjax.do',
        ],
        'https://new.7-elevenapp.co.kr': [
            '/api/v1/open/search/goods', '/api/v1/open/search/store', '/api/v1/open/search/popword',
            '/api/v1/open/product/search/stock', '/api/v1/open/stock/search/stores',
            '/api/v1/open/real-stock/multi', '/api/v1/open/real-stock/multi/01/stocks',
            '/api/v1/product/pages', '/api/v1/product/issues', '/api/v1/exhibition/main/list',
        ],
    }
    if origin not in allowed or path not in allowed[origin]:
        raise ValueError('invalid-path')
    if unresolved():
        raise RuntimeError('unresolved-session')
    signal.signal(signal.SIGTERM, interrupt)
    stage = 'start'
    cleanup = 'not-attempted'
    cleanup_detail = None
    failed = False
    primary_error = None
    result = None
    owned = None
    pin_stack = contextlib.ExitStack()
    try:
        started = operate(helper, session, 'start', '--independent-window')
        candidate, pinned = ownership.pin_ownership(helper, session)
        for pinned_fd in pinned:
            pin_stack.callback(os.close, pinned_fd)
        if (not isinstance(started, dict) or started.get('ok') is not True
                or not isinstance(started.get('result'), dict)
                or started['result'].get('session') != str(session)
                or started['result'].get('created') is not True
                or not isinstance(started.get('window'), dict)
                or type(started['window'].get('id')) is not int
                or started['window'].get('id') != candidate[2]):
            raise RuntimeError('start-result-unconfirmed')
        owned = candidate
        stage = 'navigate'
        if ownership.snapshot(helper, session) != owned:
            raise RuntimeError('ownership-evidence-changed')
        operate(helper, session, 'navigate', origin + '/robots.txt')
        if ownership.snapshot(helper, session) != owned:
            raise RuntimeError('ownership-evidence-changed')
        state = {'safari_pid': owned[1], 'window_id': owned[2]}
        key = '__daisoRelay_' + helper.uuid.uuid4().hex
        code = ('const __name=(fn)=>fn;const key=' + json.dumps(key) + ';'
                'if(location.origin!==' + json.dumps(origin) + ')throw new Error("origin");'
                'window[key]={done:false};Promise.resolve((' + payload['script'] + ')('
                + json.dumps(payload['args']) + ')).then(value=>window[key]={done:true,value},'
                '()=>window[key]={done:true,value:{reason:"network",body:null}});return {started:true};')
        stage = 'initial-evaluate'
        evaluate(helper, state, code)
        deadline = time.monotonic() + 16
        stage = 'result-poll'
        while time.monotonic() < deadline:
            observed = evaluate(helper, state, 'return window[' + json.dumps(key) + ']||{lost:true};')
            if observed.get('lost'):
                raise RuntimeError('context-lost')
            if observed.get('done'):
                result = observed['value']
                break
            time.sleep(.15)
        if result is None:
            raise TimeoutError('fetch-timeout')
    except Exception as error:
        failed = True
        primary_error = error
    finally:
        try:
            # 중단 시에도 소유 창만 회수하고 불명확한 소유권은 덮어쓰지 않습니다.
            signal.signal(signal.SIGTERM, signal.SIG_IGN)
            try:
                has_session = owned is not None or ownership.has_evidence(helper, session)
            except Exception as error:
                cleanup = 'failed'
                if not failed:
                    stage = 'stop'
                    failed = True
                    primary_error = error
            else:
                if has_session:
                    # Separate helper invocation from its stdout parsing so a failed
                    # stop can be classified without exposing its output or exception.
                    stop_invoked = False
                    try:
                        if owned is None:
                            raise RuntimeError('start-ownership-unconfirmed')
                        ownership.verify_before_stop(helper, session, owned)
                        stop_invoked = True
                        output = helper.stop_bound(
                            session, owned, lambda path: ownership.snapshot(helper, path))
                    except subprocess.TimeoutExpired as error:
                        cleanup = 'failed'
                        cleanup_detail = 'stop-timeout' if stop_invoked else 'stop-ownership-unconfirmed'
                        if not failed:
                            stage = 'stop'
                            failed = True
                            primary_error = error
                    except TimeoutError as error:
                        cleanup = 'failed'
                        cleanup_detail = 'stop-timeout' if stop_invoked else 'stop-ownership-unconfirmed'
                        if not failed:
                            stage = 'stop'
                            failed = True
                            primary_error = error
                    except OSError as error:
                        cleanup = 'failed'
                        cleanup_detail = 'stop-os-error' if stop_invoked else 'stop-ownership-unconfirmed'
                        if not failed:
                            stage = 'stop'
                            failed = True
                            primary_error = error
                    except Exception as error:
                        cleanup = 'failed'
                        cleanup_detail = 'stop-helper-error' if stop_invoked else 'stop-ownership-unconfirmed'
                        if not failed:
                            stage = 'stop'
                            failed = True
                            primary_error = error
                    else:
                        try:
                            stop_result = decode_output(output)
                        except Exception as error:
                            cleanup = 'failed'
                            cleanup_detail = 'stop-output-decode-error'
                            if not failed:
                                stage = 'stop'
                                failed = True
                                primary_error = error
                        else:
                            try:
                                ownership.confirm_stop(helper, session, owned, stop_result)
                            except Exception as error:
                                cleanup = 'failed'
                                cleanup_detail = 'stop-ownership-unconfirmed'
                                if not failed:
                                    stage = 'stop'
                                    failed = True
                                    primary_error = error
                            else:
                                cleanup = 'success'
        finally:
            pin_stack.close()
    if failed:
        primary_error.safari_stage = stage
        primary_error.safari_cleanup = cleanup
        primary_error.safari_cleanup_detail = cleanup_detail
        raise primary_error from None
    print(json.dumps(result, ensure_ascii=False))


def cli():
    try:
        main()
    except Exception as error:
        # 진단은 고정 단계/정리 enum만 기록하며 원문은 출력하지 않습니다.
        stage = getattr(error, 'safari_stage', 'preflight')
        cleanup = getattr(error, 'safari_cleanup', 'not-attempted')
        cleanup_detail = getattr(error, 'safari_cleanup_detail', None)
        if stage not in ('preflight', 'start', 'navigate', 'initial-evaluate', 'result-poll', 'stop'):
            stage = 'preflight'
        if cleanup not in ('success', 'failed', 'not-attempted'):
            cleanup = 'not-attempted'
        if cleanup_detail not in (
            'stop-timeout', 'stop-os-error', 'stop-output-decode-error', 'stop-unknown',
            'stop-helper-error', 'stop-ownership-unconfirmed',
        ) or cleanup != 'failed':
            cleanup_detail = None
        detail = f' detail={cleanup_detail}' if cleanup_detail else ''
        print(
            f'Safari relay diagnostic stage={stage} cleanup={cleanup}{detail}',
            file=sys.stderr,
        )
        sys.exit(1)


if __name__ == '__main__':
    cli()
