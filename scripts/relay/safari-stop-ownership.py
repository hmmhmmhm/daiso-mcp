"""Verify only this request's Safari ownership evidence without modifying it."""
import hashlib
import json
import os
import re
import stat
from pathlib import Path


def private_file(path, *, dir_fd=None):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dir_fd)
    try:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                or info.st_mode & 0o077 or not 0 < info.st_size <= 16384):
            raise RuntimeError('unsafe-ownership-evidence')
        raw = bytearray()
        while len(raw) <= 16384:
            chunk = os.read(fd, 16385 - len(raw))
            if not chunk:
                break
            raw.extend(chunk)
        after = os.fstat(fd)
        if (len(raw) != info.st_size or len(raw) > 16384
                or (info.st_dev, info.st_ino, info.st_size, info.st_mode, info.st_uid,
                    info.st_mtime_ns, info.st_ctime_ns) !=
                (after.st_dev, after.st_ino, after.st_size, after.st_mode, after.st_uid,
                 after.st_mtime_ns, after.st_ctime_ns)):
            raise RuntimeError('ownership-evidence-changed')
        return (info.st_dev, info.st_ino), bytes(raw)
    finally:
        os.close(fd)


def open_slot_directory(helper):
    folder = helper.LOCK.parent / 'window-slots'
    fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_NONBLOCK)
    info = os.fstat(fd)
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        os.close(fd)
        raise RuntimeError('unsafe-slot-directory')
    return fd, (info.st_dev, info.st_ino)


def slot_name(session):
    return hashlib.sha256(str(session).encode()).hexdigest() + '.json'


def has_evidence(helper, session):
    for path in (session, session.with_name(session.name + '.lock'),
                 session.with_name(session.name + '.opening.json'),
                 session.with_name(session.name + '.closing.json')):
        try:
            path.lstat()
            return True
        except FileNotFoundError:
            pass
    try:
        slot_fd, _ = open_slot_directory(helper)
    except FileNotFoundError:
        return False
    try:
        try:
            os.stat(slot_name(session), dir_fd=slot_fd, follow_symlinks=False)
            return True
        except FileNotFoundError:
            return False
    finally:
        os.close(slot_fd)


def check_global(helper, session):
    try:
        _, raw = private_file(helper.LOCK)
    except FileNotFoundError:
        return
    value = raw.decode('utf-8')
    if not value or not Path(value).is_absolute() or any(c in value for c in '\r\n\0'):
        raise RuntimeError('unsafe-global-lock')
    if Path(value).resolve() == session:
        raise RuntimeError('unexpected-own-global-lock')


def snapshot(helper, session):
    for suffix, error in (('.opening.json', 'opening-evidence-remains'),
                          ('.closing.json', 'closing-evidence-remains')):
        try:
            session.with_name(session.name + suffix).lstat()
        except FileNotFoundError:
            pass
        else:
            raise RuntimeError(error)
    session_identity, raw = private_file(session)
    state = json.loads(raw)
    if (not isinstance(state, dict) or state.get('lock_scope') != 'window'
            or not isinstance(state.get('safari_pid'), str)
            or not re.fullmatch(r'[1-9][0-9]*', state['safari_pid'])
            or type(state.get('window_id')) is not int or state['window_id'] <= 0):
        raise RuntimeError('invalid-session-evidence')
    if str(helper.safari_pid()) != state['safari_pid']:
        raise RuntimeError('safari-pid-changed')
    lock_identity, lock = private_file(session.with_name(session.name + '.lock'))
    if lock != str(session).encode():
        raise RuntimeError('window-lock-owner-mismatch')
    slot_fd, slot_dir_identity = open_slot_directory(helper)
    try:
        slot_identity, slot = private_file(slot_name(session), dir_fd=slot_fd)
    finally:
        os.close(slot_fd)
    slot_state = json.loads(slot)
    if not isinstance(slot_state, dict) or slot_state.get('session') != str(session):
        raise RuntimeError('slot-owner-mismatch')
    check_global(helper, session)
    return (session_identity, state['safari_pid'], state['window_id'], lock_identity,
            slot_dir_identity, slot_identity)


def pin_ownership(helper, session):
    """Open the evidence first and keep its inodes allocated for this request."""
    descriptors = []
    try:
        for path in (session, session.with_name(session.name + '.lock')):
            fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            descriptors.append(fd)
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
                raise RuntimeError('ownership-evidence-changed')
        slot_fd, slot_dir_identity = open_slot_directory(helper)
        descriptors.append(slot_fd)
        fd = os.open(slot_name(session), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=slot_fd)
        descriptors.append(fd)
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise RuntimeError('ownership-evidence-changed')
        expected = snapshot(helper, session)
        identities = [(os.fstat(fd).st_dev, os.fstat(fd).st_ino) for fd in descriptors]
        if (identities != [expected[0], expected[3], expected[4], expected[5]]
                or slot_dir_identity != expected[4] or snapshot(helper, session) != expected):
            raise RuntimeError('ownership-evidence-changed')
        return expected, descriptors
    except BaseException:
        for fd in descriptors:
            os.close(fd)
        raise


def window_state(helper, window_id):
    raw = helper.apple(f'''tell application "Safari"
set w to window id {window_id}
return (miniaturized of w as text) & "|" & (visible of w as text) & "|" & (count of tabs of w as text)
end tell''').strip().split('|')
    if (len(raw) != 3 or raw[0] not in ('true', 'false')
            or raw[1] not in ('true', 'false') or not re.fullmatch(r'[0-9]+', raw[2])):
        raise RuntimeError('window-state-unconfirmed')
    return raw[0] == 'true', raw[1] == 'true', int(raw[2])


def verify_before_stop(helper, session, expected):
    if snapshot(helper, session) != expected:
        raise RuntimeError('ownership-evidence-changed')
    ids = helper.apple('tell application "Safari" to get id of every window').strip()
    if not re.fullmatch(r'(?:[0-9]+(?:, [0-9]+)*)?', ids):
        raise RuntimeError('window-inventory-unconfirmed')
    if str(helper.safari_pid()) != expected[1]:
        raise RuntimeError('safari-pid-changed')
    if expected[2] not in [int(value) for value in ids.split(', ') if value]:
        raise RuntimeError('window-absent-before-stop')
    minimized, visible, tabs = window_state(helper, expected[2])
    if visible:
        raise RuntimeError('window-visibility-unconfirmed')
    if not minimized or tabs != 1:
        raise RuntimeError('window-state-unconfirmed')
    if snapshot(helper, session) != expected:
        raise RuntimeError('ownership-evidence-changed')


def confirm_stop(helper, session, expected, result):
    if (not isinstance(result, dict) or result.get('ok') is not True
            or 'already_closed_window_id' in result):
        raise RuntimeError('stop-result-unconfirmed')
    keys = ('closed_window_id', 'retired_empty_window_id')
    selected = [key for key in keys if key in result]
    if (len(selected) != 1 or type(result[selected[0]]) is not int
            or result[selected[0]] != expected[2]):
        raise RuntimeError('stop-result-unconfirmed')
    if (selected[0] == 'retired_empty_window_id'
            and (type(result.get('remaining_work_pages')) is not int
                 or result['remaining_work_pages'] != 0)):
        raise RuntimeError('stop-result-unconfirmed')
    if str(helper.safari_pid()) != expected[1]:
        raise RuntimeError('safari-pid-changed')
    ids = helper.apple('tell application "Safari" to get id of every window').strip()
    if not re.fullmatch(r'(?:[0-9]+(?:, [0-9]+)*)?', ids):
        raise RuntimeError('window-inventory-unconfirmed')
    if str(helper.safari_pid()) != expected[1]:
        raise RuntimeError('safari-pid-changed')
    present = expected[2] in [int(value) for value in ids.split(', ') if value]
    if selected[0] != 'retired_empty_window_id' and present:
        raise RuntimeError('closed-window-still-present')
    if selected[0] == 'retired_empty_window_id' and present:
        _, visible, tabs = window_state(helper, expected[2])
        if str(helper.safari_pid()) != expected[1]:
            raise RuntimeError('safari-pid-changed')
        if visible or tabs != 0:
            raise RuntimeError('empty-window-unconfirmed')
    for path in (session, session.with_name(session.name + '.lock'),
                 session.with_name(session.name + '.opening.json'),
                 session.with_name(session.name + '.closing.json')):
        try:
            path.lstat()
        except FileNotFoundError:
            continue
        raise RuntimeError('stop-evidence-remains')
    slot_fd, slot_dir_identity = open_slot_directory(helper)
    try:
        if slot_dir_identity != expected[4]:
            raise RuntimeError('slot-directory-changed')
        try:
            os.stat(slot_name(session), dir_fd=slot_fd, follow_symlinks=False)
        except FileNotFoundError:
            pass
        else:
            raise RuntimeError('stop-evidence-remains')
    finally:
        os.close(slot_fd)
    check_global(helper, session)
