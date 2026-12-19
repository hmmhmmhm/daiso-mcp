"""실제 Safari를 열지 않는 소유 창 회수 회귀입니다."""
import contextlib
import hashlib
import importlib.util
import io
import json
import os
import signal
import shutil
import sys
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[2] / 'scripts/relay/oliveyoung-safari.py'
spec = importlib.util.spec_from_file_location('relay_safari', SOURCE)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class RelayTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(self.temp.name).resolve()
        self.session = self.base / ('safari-session-' + str(os.getpid()) + '.json')
        self.lock = self.base / 'lock'
        self.calls = []
        self.helper = SimpleNamespace(ensure_safari=lambda: '99', safari_pid=lambda: '99', OWNED_STOP_PROTOCOL=2,
                                      apple=lambda script: '123' if 'get id of every window' in script else 'true|false|1',
                                      status=lambda _state: {'id': 123, 'minimized': True, 'visible': False, 'tabs': 1}, LOCK=self.lock,
                                      uuid=SimpleNamespace(uuid4=lambda: SimpleNamespace(hex='test')))
        self.payload = {'script': 'async () => ({})', 'args': {'path': '/oystore/api/stock/stock-stores'}}
        self.previous = signal.getsignal(signal.SIGTERM)
        self.helper.stop_bound = lambda session, _expected, _snapshot: m.operate(
            self.helper, session, 'stop', decode=False)
        self.helper.session_guard = lambda _session: contextlib.nullcontext()
        self.helper.confirm_retired_window = self.fake_confirm_retirement
        self.helper.resume_retired_window = self.fake_resume_retirement
        self.retirement_records = {}
        self.helper.retired_window_snapshot = lambda _session, _parent, _identity: ('fake-evidence',)
        self.helper.unresolved_owned_slots = lambda _base: False
        self.helper.OPENING_CLEANUP_VERSION = 2
        self.helper.main = lambda: None
        self.helper.js = lambda *_args: '{}'
        self.helper.opening_cleanup_script = lambda _nonce: ''
        self.helper.release = lambda *_args: None

    def fake_confirm_retirement(self, session, _parent, record, _expected, _evidence, _proof, *, archive_name):
        self.assertTrue((session.parent / 'retired-safari-sessions' / archive_name).exists())
        self.retirement_records[session] = session.parent / record

    def fake_resume_retirement(self, session, _parent):
        record = self.retirement_records[session]
        self.helper.release(session, True)
        lock = session.with_name(session.name + '.lock')
        if not lock.exists():
            _, slot = self.owned_paths()
            slot.unlink(missing_ok=True)
            record.unlink()

    def tearDown(self):
        signal.signal(signal.SIGTERM, self.previous)
        self.temp.cleanup()

    def write_global_lock(self, value):
        self.lock.write_text(value)
        self.lock.chmod(0o600)

    def owned_paths(self):
        own_lock = self.session.with_name(self.session.name + '.lock')
        slot_dir = self.lock.parent / 'window-slots'
        slot = slot_dir / (hashlib.sha256(str(self.session).encode()).hexdigest() + '.json')
        return own_lock, slot

    def create_owned(self):
        own_lock, slot = self.owned_paths()
        slot.parent.mkdir(mode=0o700, exist_ok=True)
        self.session.write_text(json.dumps({'safari_pid': '99', 'window_id': 123, 'lock_scope': 'window'}))
        own_lock.write_text(str(self.session))
        slot.write_text(json.dumps({'session': str(self.session)}))
        for path in (self.session, own_lock, slot):
            path.chmod(0o600)
        self.helper.apple = lambda script: '123' if 'get id of every window' in script else 'true|false|1'
        return {'ok': True, 'window': {'id': 123},
                'result': {'session': str(self.session), 'created': True}}

    def remove_owned(self):
        for path in (self.session, *self.owned_paths()):
            path.unlink(missing_ok=True)

    def operate(self, _helper, _session, command, *_args, decode=True):
        self.calls.append(command)
        if command == 'start':
            self.assertIn('--independent-window', _args)
            return self.create_owned()
        if command == 'stop':
            self.remove_owned()
            self.helper.apple = lambda _script: ''
        return {'ok': True} if decode else '{"ok":true,"closed_window_id":123}'

    def run_main(self, *flags, values=None):
        loader = SimpleNamespace(exec_module=lambda _h: None)
        stdout = io.StringIO()
        with patch.object(m.importlib.util, 'spec_from_file_location', return_value=SimpleNamespace(loader=loader)), \
             patch.object(m.importlib.util, 'module_from_spec', return_value=self.helper), \
             patch.object(m, 'operate', side_effect=self.operate), \
             patch.object(m, 'evaluate', side_effect=values or [{'started': True}, {'done': True, 'value': {'status': 200}}]), \
             patch.object(sys, 'argv', ['helper', str(self.base), *flags]), \
             patch.object(sys, 'stdin', io.StringIO(json.dumps(self.payload))), contextlib.redirect_stdout(stdout):
            m.main()
        return json.loads(stdout.getvalue())

    def run_cli_failure(
        self, fail_at, *, stop_fails=False, stop_error=None, stop_output='{"ok":true,"closed_window_id":123}',
        stop_parse_error=None,
        flags=(), preserve_session=False, interrupt_at=None,
    ):
        if not preserve_session:
            self.remove_owned()
        loader = SimpleNamespace(exec_module=lambda _h: None)
        stdout = io.StringIO()
        stderr = io.StringIO()
        calls = {'evaluate': 0}

        def operate(_helper, _session, command, *_args, decode=True):
            self.calls.append(command)
            if command == fail_at:
                raise RuntimeError('private URL cookie body detail')
            if command == 'start':
                return self.create_owned()
            if command == 'stop':
                if stop_error is not None:
                    raise stop_error
                if stop_fails:
                    raise RuntimeError('private stop detail')
                self.remove_owned()
                self.helper.apple = lambda _script: ''
                return {'ok': True} if decode else stop_output
            return {'ok': True}

        def evaluate(_helper, _state, _code):
            calls['evaluate'] += 1
            if interrupt_at == calls['evaluate']:
                m.interrupt(signal.SIGTERM, None)
            if fail_at == 'initial-evaluate' and calls['evaluate'] == 1:
                raise RuntimeError('private evaluate detail')
            if fail_at == 'result-poll' and calls['evaluate'] == 2:
                raise RuntimeError('private poll detail')
            return {'started': True} if calls['evaluate'] == 1 else {'done': True, 'value': {'status': 200}}

        with patch.object(m.importlib.util, 'spec_from_file_location', return_value=SimpleNamespace(loader=loader)), \
             patch.object(m.importlib.util, 'module_from_spec', return_value=self.helper), \
             patch.object(m, 'operate', side_effect=operate), \
             patch.object(m, 'decode_output', side_effect=stop_parse_error or m.decode_output), \
             patch.object(m, 'evaluate', side_effect=evaluate), \
             patch.object(m, 'retire_restarted_sessions', side_effect=RuntimeError('private preflight detail') if fail_at == 'preflight' else None), \
             patch.object(sys, 'argv', ['helper', str(self.base), *flags]), \
             patch.object(sys, 'stdin', io.StringIO(json.dumps(self.payload))), \
             contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            with self.assertRaises(SystemExit) as result:
                m.cli()
        self.assertEqual(result.exception.code, 1)
        return stdout.getvalue(), stderr.getvalue()

    def test_check_does_not_create_page(self):
        self.assertEqual(self.run_main('--check'), {'ready': True})
        self.assertEqual(self.calls, [])

    def old_session(self):
        self.session.write_text(json.dumps({'safari_pid': '88', 'window_id': 123, 'snapshot': None}))
        self.session.chmod(0o600)
        self.helper.ensure_safari = lambda: '99'
        def release(path):
            if self.lock.exists() and self.lock.read_text() == str(path):
                self.lock.unlink()
        self.helper.release = release
        return self.session.read_bytes()

    def test_restarted_safari_dead_owner_is_archived_without_targeting_a_window(self):
        original = self.old_session()
        self.write_global_lock(str(self.session.resolve()))
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            self.assertEqual(self.run_main('--check'), {'ready': True})
            self.assertEqual(self.run_main('--check'), {'ready': True})
        saved = list((self.base / 'retired-safari-sessions').glob('*.json'))
        self.assertEqual(len(saved), 1)
        self.assertEqual(saved[0].read_bytes(), original)
        self.assertEqual(saved[0].stat().st_mode & 0o777, 0o600)
        self.assertFalse(self.lock.exists())
        self.assertFalse(self.session.exists())
        self.assertEqual(self.calls, [])

    def test_check_rejects_unsupported_helper_before_any_safari_or_retirement(self):
        del self.helper.OWNED_STOP_PROTOCOL
        self.helper.ensure_safari = lambda: self.fail('must not start or inspect Safari')
        with patch.object(m, 'retire_restarted_sessions', side_effect=AssertionError('must not retire')):
            with self.assertRaisesRegex(RuntimeError, 'unsupported-stop-protocol'):
                self.run_main('--check')

    def test_check_rejects_incomplete_retirement_contract_before_safari(self):
        del self.helper.confirm_retired_window
        self.helper.ensure_safari = lambda: self.fail('must not prepare Safari')
        with patch.object(m, 'retire_restarted_sessions', side_effect=AssertionError('must not retire')):
            with self.assertRaisesRegex(RuntimeError, 'unsupported-stop-protocol'):
                self.run_main('--check')

    def test_check_rejects_missing_request_capability_before_safari(self):
        self.helper.uuid = None
        self.helper.ensure_safari = lambda: self.fail('must not prepare Safari')
        with self.assertRaisesRegex(RuntimeError, 'unsupported-stop-protocol'):
            self.run_main('--check')

    def test_check_rejects_each_missing_helper_method(self):
        methods = ('main', 'apple', 'js', 'safari_pid', 'ensure_safari',
                   'opening_cleanup_script', 'release', 'stop_bound', 'session_guard',
                   'unresolved_owned_slots', 'retired_window_snapshot',
                   'confirm_retired_window', 'resume_retired_window')
        for name in methods:
            with self.subTest(name=name):
                original = getattr(self.helper, name)
                setattr(self.helper, name, None)
                try:
                    with self.assertRaisesRegex(RuntimeError, 'unsupported-stop-protocol'):
                        self.run_main('--check')
                finally:
                    setattr(self.helper, name, original)

    def test_check_rejects_old_or_invalid_opening_cleanup_version(self):
        for version in (None, True, 1, '2'):
            with self.subTest(version=version):
                self.helper.OPENING_CLEANUP_VERSION = version
                with self.assertRaisesRegex(RuntimeError, 'opening-cleanup-helper-upgrade-required'):
                    self.run_main('--check')

    def test_retirement_preserves_session_with_unresolved_close_marker(self):
        original = self.old_session()
        self.write_global_lock(str(self.session))
        marker = self.session.with_name(self.session.name + '.closing.json')
        marker.write_text('{"version":1}'); marker.chmod(0o600)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'unresolved-close'):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), str(self.session))
        self.assertTrue(marker.exists())
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_retirement_rechecks_close_marker_after_acquiring_session_guard(self):
        original = self.old_session()
        self.write_global_lock(str(self.session))
        marker = self.session.with_name(self.session.name + '.closing.json')
        @contextlib.contextmanager
        def guard(path):
            self.assertEqual(path, self.session)
            marker.write_text('{}'); marker.chmod(0o600)
            yield
        self.helper.session_guard = guard
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'unresolved-close'):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), str(self.session))
        self.assertTrue(marker.exists())
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_live_owner_is_skipped_without_waiting_on_session_guard(self):
        original = self.old_session()
        self.helper.session_guard = lambda _path: self.fail('must not wait for a live owner')
        m.retire_restarted_sessions(self.helper, self.base, '99')
        self.assertEqual(self.session.read_bytes(), original)

    def test_session_removed_while_waiting_for_guard_is_skipped(self):
        self.old_session()
        @contextlib.contextmanager
        def guard(_path):
            self.session.unlink()
            yield
        self.helper.session_guard = guard
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            m.retire_restarted_sessions(self.helper, self.base, '99')
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_replaced_parent_after_scan_cannot_redirect_retirement(self):
        original = self.old_session()
        self.write_global_lock(str(self.session))
        detached = self.base.with_name(self.base.name + '-detached')
        @contextlib.contextmanager
        def guard(_path):
            self.base.rename(detached)
            self.base.mkdir(mode=0o700)
            os.link(detached / self.session.name, self.session)
            os.link(detached / self.lock.name, self.lock)
            yield
        self.helper.session_guard = guard
        try:
            with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
                with self.assertRaisesRegex(RuntimeError, 'retirement-parent-changed'):
                    m.retire_restarted_sessions(self.helper, self.base, '99')
            self.assertEqual(self.session.read_bytes(), original)
            self.assertEqual(self.lock.read_text(), str(self.session))
            self.assertFalse((self.base / 'retired-safari-sessions').exists())
        finally:
            if detached.exists():
                shutil.rmtree(self.base)
                detached.rename(self.base)

    def test_retirement_refuses_changed_safari_pid_before_archive(self):
        original = self.old_session()
        self.write_global_lock(str(self.session))
        self.helper.safari_pid = lambda: '88'
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'safari-changed-during-retirement'):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), str(self.session))
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_retirement_preserves_replaced_session_before_lock_release(self):
        original = self.old_session()
        self.write_global_lock(str(self.session))
        real_sync = m.sync_directory
        replaced = []
        def sync(path):
            real_sync(path)
            if path == self.base and not replaced:
                new = self.base / 'replacement.json'
                new.write_bytes(original); new.chmod(0o600)
                os.replace(new, self.session)
                replaced.append(True)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError), patch.object(m, 'sync_directory', side_effect=sync):
            with self.assertRaisesRegex(RuntimeError, 'retirement-session-changed'):
                self.run_main('--check')
        self.assertEqual(replaced, [True])
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), str(self.session))

    def test_replaced_equal_window_lock_is_not_released(self):
        self.create_owned()
        state = json.loads(self.session.read_text()); state['safari_pid'] = '88'
        self.session.write_text(json.dumps(state)); self.session.chmod(0o600)
        own_lock, slot = self.owned_paths()
        sync = m.sync_directory
        replaced = []
        def replace_lock(path):
            sync(path)
            if path == self.base / 'retired-safari-sessions' and not replaced:
                replacement = self.base / 'replacement-lock'
                replacement.write_text(str(self.session)); replacement.chmod(0o600)
                os.replace(replacement, own_lock)
                replaced.append(True)
        self.helper.release = lambda *_args: self.fail('must not release replacement lock')
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError), patch.object(m, 'sync_directory', side_effect=replace_lock):
            with self.assertRaisesRegex(RuntimeError, 'lock-changed'):
                self.run_main('--check')
        self.assertEqual(replaced, [True])
        self.assertTrue(self.session.exists()); self.assertTrue(own_lock.exists()); self.assertTrue(slot.exists())

    def test_independent_retirement_never_uses_unbound_release(self):
        self.create_owned()
        state = json.loads(self.session.read_text()); state['safari_pid'] = '88'
        self.session.write_text(json.dumps(state)); self.session.chmod(0o600)
        own_lock, slot = self.owned_paths()
        del self.helper.confirm_retired_window
        self.helper.release = lambda *_args: self.fail('unbound release is unsafe')
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'unsupported-stop-protocol'):
                self.run_main('--check')
        self.assertTrue(self.session.exists()); self.assertTrue(own_lock.exists()); self.assertTrue(slot.exists())

    def test_independent_retirement_confirms_archive_before_resuming(self):
        self.create_owned()
        original = self.session.read_bytes()
        self.helper.apple = lambda _script: '456'
        calls = []
        marker = self.session.with_name(self.session.name + '.retirement-confirmed.json')

        def confirm(path, parent_fd, name, expected_record, evidence, proof, *, archive_name):
            self.assertEqual(path, self.session)
            self.assertEqual(os.fstat(parent_fd).st_ino, self.base.stat().st_ino)
            self.assertEqual(name, path.name)
            self.assertEqual(expected_record[1], original)
            self.assertEqual((self.base / 'retired-safari-sessions' / archive_name).read_bytes(), original)
            self.assertEqual(evidence, ('fake-evidence',))
            self.assertEqual(proof, 'window-absent')
            self.assertTrue(self.session.exists())
            marker.touch()
            calls.append('confirmed')

        def resume(path, parent_fd):
            self.assertEqual(path, self.session)
            self.assertEqual(os.fstat(parent_fd).st_ino, self.base.stat().st_ino)
            self.assertTrue(marker.exists())
            calls.append('resumed')
            self.remove_owned()
            marker.unlink()

        self.helper.confirm_retired_window = confirm
        self.helper.resume_retired_window = resume
        self.helper.release = lambda *_args: self.fail('legacy release is not bound to the confirmation')
        self.helper.release_retired_window = self.helper.release
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            self.assertEqual(self.run_main('--check'), {'ready': True})
        self.assertEqual(calls, ['confirmed', 'resumed'])

    def test_independent_window_present_after_archive_is_not_confirmed(self):
        self.create_owned()
        before = {path: path.read_bytes() for path in (self.session, *self.owned_paths())}
        self.helper.apple = lambda _script: next(inventory)
        inventory = iter(('456', '123'))
        self.helper.confirm_retired_window = lambda *_args, **_kw: self.fail('must not confirm a live window')
        self.helper.resume_retired_window = lambda *_args: self.fail('must not return live evidence')
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'window-still-present'):
                self.run_main('--check')
        self.assertEqual({path: path.read_bytes() for path in before}, before)

    def test_independent_resume_leaving_slot_cannot_report_ready(self):
        self.create_owned()
        self.helper.apple = lambda _script: ''
        lock, slot = self.owned_paths()

        def incomplete_resume(_path, _parent_fd):
            lock.unlink()
            self.session.unlink()

        self.helper.resume_retired_window = incomplete_resume
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'retirement-resume-unconfirmed'):
                self.run_main('--check')
        self.assertEqual(slot.read_text(), json.dumps({'session': str(self.session)}))

    def test_contradictory_window_and_global_ownership_is_preserved(self):
        self.create_owned()
        state = json.loads(self.session.read_text()); state['safari_pid'] = '88'
        self.session.write_text(json.dumps(state)); self.session.chmod(0o600)
        own_lock, slot = self.owned_paths()
        self.write_global_lock(str(self.session))
        self.helper.resume_retired_window = lambda *_args: self.fail('must not release contradictory ownership')
        self.helper.release = lambda *_args: self.fail('must not release contradictory ownership')
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'contradictory-ownership'):
                self.run_main('--check')
        self.assertTrue(self.session.exists()); self.assertTrue(own_lock.exists()); self.assertTrue(slot.exists())
        self.assertEqual(self.lock.read_text(), str(self.session))

    def test_opening_without_bound_release_never_calls_nonce_or_archives(self):
        self.create_owned()
        self.session.unlink()
        opening = self.session.with_name(self.session.name + '.opening.json')
        opening.write_text(json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'a' * 32}))
        opening.chmod(0o600)
        own_lock, slot = self.owned_paths()
        before = {path: path.read_bytes() for path in (opening, own_lock, slot)}
        del self.helper.confirm_retired_window
        self.helper.apple = lambda _script: self.fail('must not call Safari')
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'unsupported-stop-protocol'):
                self.run_main('--check')
        for path, raw in before.items():
            self.assertEqual(path.read_bytes(), raw)
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_opening_with_unverified_slot_never_calls_nonce_or_archives(self):
        self.create_owned(); self.session.unlink()
        opening = self.session.with_name(self.session.name + '.opening.json')
        opening.write_text(json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'b' * 32})); opening.chmod(0o600)
        own_lock, slot = self.owned_paths()
        before = {path: path.read_bytes() for path in (opening, own_lock, slot)}
        self.helper.retired_window_snapshot = lambda *_args: (_ for _ in ()).throw(RuntimeError('slot-unconfirmed'))
        self.helper.apple = lambda _script: self.fail('must not call Safari')
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'slot-unconfirmed'):
                self.run_main('--check')
        for path, raw in before.items(): self.assertEqual(path.read_bytes(), raw)
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_opening_and_complete_session_coexistence_preserves_all_evidence(self):
        self.create_owned()
        opening = self.session.with_name(self.session.name + '.opening.json')
        opening.write_text(json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'c' * 32})); opening.chmod(0o600)
        own_lock, slot = self.owned_paths()
        before = {path: path.read_bytes() for path in (opening, self.session, own_lock, slot)}
        self.helper.apple = lambda _script: self.fail('must not call Safari')
        self.helper.resume_retired_window = lambda *_args: self.fail('must not release')
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'conflicting-session-records'):
                self.run_main('--check')
        for path, raw in before.items(): self.assertEqual(path.read_bytes(), raw)
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_confirmed_marker_only_resumes_under_guard_without_safari(self):
        marker = self.session.with_name(self.session.name + '.retirement-confirmed.json')
        marker.write_text('{}'); marker.chmod(0o600)
        guard_active = []
        @contextlib.contextmanager
        def guard(path):
            self.assertEqual(path, self.session); guard_active.append(True)
            try: yield
            finally: guard_active.pop()
        def resume(path, parent_fd):
            self.assertTrue(guard_active); self.assertEqual(path, self.session)
            self.assertEqual(os.fstat(parent_fd).st_ino, self.base.stat().st_ino)
            marker.unlink()
        self.helper.session_guard = guard
        self.helper.resume_retired_window = resume
        self.helper.apple = lambda _script: self.fail('must not call Safari')
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            m.retire_restarted_sessions(self.helper, self.base, '99')
        self.assertFalse(marker.exists())

    def test_invalid_confirmed_marker_is_preserved_without_safari(self):
        marker = self.session.with_name(self.session.name + '.retirement-confirmed.json')
        marker.write_text('invalid'); marker.chmod(0o600)
        self.helper.resume_retired_window = lambda *_args: (_ for _ in ()).throw(RuntimeError('invalid-confirmation'))
        self.helper.apple = lambda _script: self.fail('must not call Safari')
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'invalid-confirmation'):
                m.retire_restarted_sessions(self.helper, self.base, '99')
        self.assertEqual(marker.read_text(), 'invalid')

    def test_confirmed_marker_noop_resume_cannot_report_success(self):
        marker = self.session.with_name(self.session.name + '.retirement-confirmed.json')
        marker.write_text('{}'); marker.chmod(0o600)
        self.helper.resume_retired_window = lambda *_args: None
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'retirement-resume-unconfirmed'):
                m.retire_restarted_sessions(self.helper, self.base, '99')
        self.assertTrue(marker.exists())

    def test_confirmed_marker_owned_by_live_process_is_preserved(self):
        marker = self.session.with_name(self.session.name + '.retirement-confirmed.json')
        marker.write_text('{}'); marker.chmod(0o600)
        self.helper.resume_retired_window = lambda *_args: self.fail('must not resume live owner')
        m.retire_restarted_sessions(self.helper, self.base, '99')
        self.assertTrue(marker.exists())

    def test_retirement_session_reader_rejects_symlink(self):
        target = self.base / 'unowned.json'
        target.write_text('{}'); target.chmod(0o600)
        self.session.symlink_to(target)
        with self.assertRaises(OSError):
            m.read_retirement_file(self.session)
        self.assertEqual(target.read_text(), '{}')
        self.assertTrue(self.session.is_symlink())

    def test_retirement_session_reader_rejects_fifo_without_blocking(self):
        os.mkfifo(self.session, 0o600)
        with self.assertRaisesRegex(RuntimeError, 'unsafe-retirement-session'):
            m.read_retirement_file(self.session)
        self.assertTrue(self.session.exists())

    def test_existing_archive_verifier_rejects_fifo_without_blocking(self):
        archive = self.base / 'saved.json'
        os.mkfifo(archive, 0o600)
        with self.assertRaisesRegex(RuntimeError, 'retirement-copy-mismatch'):
            m.verify_existing_archive(archive, b'{}')
        self.assertTrue(archive.exists())

    def test_existing_archive_verifier_accepts_only_private_exact_bytes(self):
        archive = self.base / 'saved.json'
        archive.write_bytes(b'{}'); archive.chmod(0o600)
        m.verify_existing_archive(archive, b'{}')
        with self.assertRaisesRegex(RuntimeError, 'retirement-copy-mismatch'):
            m.verify_existing_archive(archive, b'{ }')
        archive.chmod(0o644)
        with self.assertRaisesRegex(RuntimeError, 'retirement-copy-mismatch'):
            m.verify_existing_archive(archive, b'{}')

    def test_retirement_existing_fifo_archive_preserves_session_and_lock(self):
        original = self.old_session()
        self.write_global_lock(str(self.session))
        archive = self.base / 'retired-safari-sessions'
        archive.mkdir(mode=0o700)
        saved = archive / (self.session.stem + '-' + hashlib.sha256(original).hexdigest() + '.json')
        os.mkfifo(saved, 0o600)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'retirement-copy-mismatch'):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), str(self.session))
        self.assertTrue(saved.exists())

    def test_existing_archive_fsync_failure_preserves_session_and_lock(self):
        original = self.old_session()
        self.write_global_lock(str(self.session))
        archive = self.base / 'retired-safari-sessions'
        archive.mkdir(mode=0o700)
        saved = archive / (self.session.stem + '-' + hashlib.sha256(original).hexdigest() + '.json')
        saved.write_bytes(original); saved.chmod(0o600)
        saved_inode = saved.stat().st_ino
        real_fsync = os.fsync
        def fail_saved(fd):
            if os.fstat(fd).st_ino == saved_inode:
                raise OSError('saved archive fsync failure')
            return real_fsync(fd)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError), patch.object(m.os, 'fsync', side_effect=fail_saved):
            with self.assertRaisesRegex(RuntimeError, 'retirement-copy-mismatch'):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), str(self.session))
        self.assertEqual(saved.read_bytes(), original)

    def test_replaced_archive_directory_preserves_session_and_lock(self):
        original = self.old_session()
        self.write_global_lock(str(self.session))
        archive = self.base / 'retired-safari-sessions'
        detached = self.base / 'detached-archive'
        link = os.link
        swaps = []
        def link_and_swap(*args, **kwargs):
            link(*args, **kwargs)
            archive.rename(detached)
            archive.mkdir(mode=0o700)
            swaps.append(True)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError), patch.object(m.os, 'link', side_effect=link_and_swap):
            with self.assertRaisesRegex(RuntimeError, 'retirement-directory-changed'):
                self.run_main('--check')
        self.assertEqual(swaps, [True])
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), str(self.session))
        self.assertEqual(list(archive.iterdir()), [])

    def test_archive_directory_swap_before_temp_creation_does_not_write_replacement(self):
        original = self.old_session()
        self.write_global_lock(str(self.session))
        archive = self.base / 'retired-safari-sessions'
        detached = self.base / 'detached-archive'
        real_open = os.open
        swaps = []
        def open_and_swap(name, flags, *args, **kwargs):
            if str(name).startswith('.retire-') and not swaps:
                archive.rename(detached)
                archive.mkdir(mode=0o700)
                swaps.append(True)
            return real_open(name, flags, *args, **kwargs)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError), patch.object(m.os, 'open', side_effect=open_and_swap):
            with self.assertRaisesRegex(RuntimeError, 'retirement-directory-changed'):
                self.run_main('--check')
        self.assertEqual(swaps, [True])
        self.assertEqual(list(archive.iterdir()), [])
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), str(self.session))

    def test_unsafe_archive_directory_permissions_are_preserved(self):
        self.old_session()
        archive = self.base / 'retired-safari-sessions'
        archive.mkdir(mode=0o700); archive.chmod(0o755)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'unsafe-retirement-directory'):
                self.run_main('--check')
        self.assertEqual(archive.stat().st_mode & 0o777, 0o755)
        self.assertTrue(self.session.exists())

    def test_removed_saved_archive_prevents_session_release(self):
        original = self.old_session()
        self.write_global_lock(str(self.session))
        archive = self.base / 'retired-safari-sessions'
        sync = m.sync_directory
        removed = []
        def remove_archive(path):
            sync(path)
            if path == archive and not removed:
                saved = archive / (self.session.stem + '-' + hashlib.sha256(original).hexdigest() + '.json')
                saved.unlink()
                removed.append(True)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError), patch.object(m, 'sync_directory', side_effect=remove_archive):
            with self.assertRaisesRegex(RuntimeError, 'retirement-copy-mismatch'):
                self.run_main('--check')
        self.assertEqual(removed, [True])
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), str(self.session))

    def test_replaced_equal_archive_prevents_session_release(self):
        original = self.old_session()
        self.write_global_lock(str(self.session))
        archive = self.base / 'retired-safari-sessions'
        sync = m.sync_directory
        replaced = []
        def replace_archive(path):
            sync(path)
            if path == archive and not replaced:
                saved = archive / (self.session.stem + '-' + hashlib.sha256(original).hexdigest() + '.json')
                replacement = archive / 'replacement'
                replacement.write_bytes(original); replacement.chmod(0o600)
                os.replace(replacement, saved)
                replaced.append(True)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError), patch.object(m, 'sync_directory', side_effect=replace_archive):
            with self.assertRaisesRegex(RuntimeError, 'retirement-copy-mismatch'):
                self.run_main('--check')
        self.assertEqual(replaced, [True])
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), str(self.session))

    def test_retirement_session_reader_rejects_same_size_mutation_during_read(self):
        self.session.write_text('123456'); self.session.chmod(0o600)
        original_read = os.read
        changed = []
        def read(fd, count):
            data = original_read(fd, count)
            if data and not changed:
                self.session.write_text('654321')
                changed.append(True)
            return data
        with patch.object(m.os, 'read', side_effect=read):
            with self.assertRaisesRegex(RuntimeError, 'retirement-session-changed'):
                m.read_retirement_file(self.session)
        self.assertEqual(changed, [True])

    def test_dead_owned_opening_is_reconciled_by_its_nonce(self):
        opening = self.session.with_name(self.session.name + '.opening.json')
        raw = json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'a' * 32})
        opening.write_text(raw); opening.chmod(0o600)
        own_lock = self.session.with_name(self.session.name + '.lock')
        own_lock.write_text(str(self.session.resolve())); own_lock.chmod(0o600)
        self.helper.ensure_safari = lambda: '99'
        self.helper.safari_pid = lambda: '99'
        self.helper.OPENING_CLEANUP_VERSION = 2
        scripts = []
        self.helper.opening_cleanup_script = lambda nonce: nonce
        self.helper.apple = lambda script: scripts.append(script) or 'closed'
        self.helper.release = lambda path, independent=False: own_lock.unlink()
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            self.assertEqual(self.run_main('--check'), {'ready': True})
        self.assertEqual(scripts, ['about:blank#safari-owned-' + 'a' * 32])
        self.assertFalse(opening.exists())
        self.assertFalse(own_lock.exists())
        self.assertEqual(next((self.base / 'retired-safari-sessions').glob('*.json')).read_text(), raw)

    def test_legacy_opening_requires_and_releases_exact_global_owner_lock(self):
        opening = self.session.with_name(self.session.name + '.opening.json')
        raw = json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'f' * 32})
        opening.write_text(raw); opening.chmod(0o600)
        self.write_global_lock(str(self.session.resolve()))
        self.helper.ensure_safari = self.helper.safari_pid = lambda: '99'
        self.helper.OPENING_CLEANUP_VERSION = 2
        self.helper.opening_cleanup_script = lambda nonce: nonce
        scripts = []
        self.helper.apple = lambda script: (
            '123, 456' if script.startswith('tell application "Safari" to get id of every window')
            else scripts.append(script) or 'closed'
        )
        self.helper.release = lambda path: self.lock.unlink()
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            self.assertEqual(self.run_main('--check'), {'ready': True})
        self.assertEqual(scripts, ['about:blank#safari-owned-' + 'f' * 32])
        self.assertFalse(opening.exists())
        self.assertFalse(self.lock.exists())

    def assert_legacy_opening_lock_loss_blocks_nonce(self, replacement):
        opening = self.session.with_name(self.session.name + '.opening.json')
        opening.write_text(json.dumps({
            'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'f' * 32,
        }))
        opening.chmod(0o600)
        self.write_global_lock(str(self.session.resolve()))
        self.helper.ensure_safari = self.helper.safari_pid = lambda: '99'
        self.helper.OPENING_CLEANUP_VERSION = 2
        nonce_calls = []
        self.helper.opening_cleanup_script = lambda nonce: nonce
        self.helper.apple = lambda script: nonce_calls.append(script) or 'closed'
        actual_sync = m.sync_directory
        def sync_and_replace(path):
            actual_sync(path)
            if path.resolve() == (self.base / 'retired-safari-sessions').resolve():
                if replacement is None:
                    self.lock.unlink()
                else:
                    self.write_global_lock(replacement)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError), \
             patch.object(m, 'sync_directory', side_effect=sync_and_replace):
            with self.assertRaisesRegex(RuntimeError, 'opening-global-owner-lost'):
                self.run_main('--check')
        self.assertEqual(nonce_calls, [])
        self.assertTrue(opening.exists())
        if replacement is not None:
            self.assertEqual(self.lock.read_text(), replacement)

    def test_legacy_opening_missing_global_owner_before_nonce_is_preserved(self):
        self.assert_legacy_opening_lock_loss_blocks_nonce(None)

    def test_legacy_opening_foreign_global_replacement_before_nonce_is_preserved(self):
        self.assert_legacy_opening_lock_loss_blocks_nonce(str(self.base / 'foreign.json'))

    def test_opening_without_own_or_global_lock_does_not_call_nonce(self):
        opening = self.session.with_name(self.session.name + '.opening.json')
        opening.write_text(json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'f' * 32}))
        opening.chmod(0o600)
        self.helper.ensure_safari = self.helper.safari_pid = lambda: '99'
        self.helper.OPENING_CLEANUP_VERSION = 2
        scripts = []
        self.helper.apple = lambda script: scripts.append(script) or 'closed'
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):
                self.run_main('--check')
        self.assertEqual(scripts, [])
        self.assertTrue(opening.exists())
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_live_or_ambiguous_opening_is_preserved(self):
        opening = self.session.with_name(self.session.name + '.opening.json')
        opening.write_text(json.dumps({'safari_pid': '99', 'nonce': 'invalid'})); opening.chmod(0o600)
        self.helper.ensure_safari = lambda: '99'
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):self.run_main('--check')
        self.assertTrue(opening.exists())

    def test_opening_cleanup_failure_keeps_retry_state(self):
        opening = self.session.with_name(self.session.name + '.opening.json')
        opening.write_text(json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'b' * 32})); opening.chmod(0o600)
        own_lock = self.session.with_name(self.session.name + '.lock')
        own_lock.write_text(str(self.session.resolve())); own_lock.chmod(0o600)
        self.helper.ensure_safari = self.helper.safari_pid = lambda: '99'
        self.helper.OPENING_CLEANUP_VERSION = 2
        self.helper.OPENING_CLEANUP_VERSION = 2
        self.helper.opening_cleanup_script = lambda nonce: nonce
        self.helper.apple = lambda script: (_ for _ in []).throw(RuntimeError('ambiguous'))
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):self.run_main('--check')
        self.assertTrue(opening.exists())
        self.assertEqual(len(list((self.base/'retired-safari-sessions').glob('*.json'))), 1)

    def test_live_valid_opening_is_not_touched(self):
        opening = self.session.with_name(self.session.name + '.opening.json')
        opening.write_text(json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'b' * 32})); opening.chmod(0o600)
        self.helper.ensure_safari = lambda: '99'
        with patch.object(m.os, 'kill', return_value=None):
            with self.assertRaises(RuntimeError):self.run_main('--check')
        self.assertTrue(opening.exists())
        self.assertFalse((self.base/'retired-safari-sessions').exists())

    def test_old_cleanup_helper_preserves_opening(self):
        opening = self.session.with_name(self.session.name + '.opening.json')
        opening.write_text(json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'c' * 32})); opening.chmod(0o600)
        own_lock = self.session.with_name(self.session.name + '.lock')
        own_lock.write_text(str(self.session.resolve())); own_lock.chmod(0o600)
        self.helper.ensure_safari = lambda: '99'
        self.helper.OPENING_CLEANUP_VERSION = 1
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'upgrade-required'):self.run_main('--check')
        self.assertTrue(opening.exists())

    def test_absent_nonce_is_uncertain_and_preserved(self):
        opening = self.session.with_name(self.session.name + '.opening.json')
        opening.write_text(json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'c' * 32})); opening.chmod(0o600)
        own_lock = self.session.with_name(self.session.name + '.lock')
        own_lock.write_text(str(self.session.resolve())); own_lock.chmod(0o600)
        self.helper.ensure_safari = self.helper.safari_pid = lambda: '99'
        self.helper.OPENING_CLEANUP_VERSION = 2
        self.helper.opening_cleanup_script = lambda nonce: nonce
        self.helper.apple = lambda script: 'absent'
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'unresolved-opening'):self.run_main('--check')
        self.assertTrue(opening.exists())

    def test_same_safari_missing_owned_window_is_retired_without_closing(self):
        original = self.old_session()
        self.helper.ensure_safari = self.helper.safari_pid = lambda: '88'
        scripts = []
        self.helper.apple = lambda script: scripts.append(script) or '456, 789'
        foreign = str(self.base / 'another-task.json')
        self.write_global_lock(foreign)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            self.assertEqual(self.run_main('--check'), {'ready': True})
        self.assertFalse(self.session.exists())
        self.assertEqual(self.lock.read_text(), foreign)
        self.assertEqual(len(scripts), 1)
        self.assertNotIn('close', scripts[0])
        self.assertEqual(next((self.base/'retired-safari-sessions').glob('*.json')).read_bytes(), original)

    def test_unreadable_window_inventory_preserves_same_pid_session(self):
        self.old_session()
        self.helper.ensure_safari = self.helper.safari_pid = lambda: '88'
        self.helper.apple = lambda script: 'unknown'
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):self.run_main('--check')
        self.assertTrue(self.session.exists())

    def test_same_safari_or_live_owner_is_not_retired(self):
        original = self.old_session()
        self.helper.safari_pid = lambda: '88'
        self.helper.apple = lambda script: '123'
        for current, effect in [('88', ProcessLookupError), ('99', None)]:
            self.helper.ensure_safari = lambda: current
            with patch.object(m.os, 'kill', side_effect=effect):
                with self.assertRaises(RuntimeError):
                    self.run_main('--check')
            self.assertEqual(self.session.read_bytes(), original)

    def test_retirement_does_not_release_foreign_lock(self):
        self.old_session()
        foreign = str(self.base / 'another-task.json')
        self.write_global_lock(foreign)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            self.assertEqual(self.run_main('--check'), {'ready': True})
        self.assertEqual(self.lock.read_text(), foreign)
        self.assertEqual(self.run_main(), {'status': 200})
        self.assertEqual(self.calls, ['start', 'navigate', 'stop'])

    def test_insecure_or_symlink_session_is_preserved(self):
        original = self.old_session()
        self.session.chmod(0o644)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        target = self.base / 'target.json'
        self.session.rename(target)
        target.chmod(0o600)
        self.session.symlink_to(target)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):
                self.run_main('--check')
        self.assertTrue(self.session.is_symlink())
        self.assertEqual(target.read_bytes(), original)

    def test_failed_lock_release_keeps_original_and_reuses_saved_copy(self):
        original = self.old_session()
        self.write_global_lock(str(self.session.resolve()))
        self.helper.release = lambda _path: (_ for _ in ()).throw(OSError('denied'))
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            for _ in range(2):
                with self.assertRaises(OSError):
                    self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(len(list((self.base / 'retired-safari-sessions').glob('*.json'))), 1)
        self.assertEqual(self.lock.read_text(), str(self.session.resolve()))

    def test_damaged_global_lock_fails_before_archiving_stale_session(self):
        original = self.old_session()
        self.lock.write_text('')
        self.lock.chmod(0o600)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_malformed_global_lock_fails_closed_before_archiving(self):
        original = self.old_session()
        for content in (b'relative/path', b'\xff', b'/' + b'a' * 4096):
            with self.subTest(content_length=len(content)):
                self.lock.write_bytes(content)
                self.lock.chmod(0o600)
                with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
                    with self.assertRaises(RuntimeError):
                        self.run_main('--check')
                self.assertEqual(self.session.read_bytes(), original)
                self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_symlink_global_lock_fails_before_archiving_stale_session(self):
        original = self.old_session()
        target = self.base / 'target-lock'
        target.write_text(str(self.session))
        target.chmod(0o600)
        self.lock.symlink_to(target)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertTrue(self.lock.is_symlink())
        self.assertEqual(target.read_text(), str(self.session))
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_fifo_global_lock_fails_without_blocking_or_archiving(self):
        original = self.old_session()
        os.mkfifo(self.lock, 0o600)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertTrue(self.lock.is_fifo())
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_stale_normal_with_fifo_own_lock_fails_before_archive(self):
        original = self.old_session()
        state = json.loads(original)
        state['lock_scope'] = 'window'
        self.session.write_text(json.dumps(state)); self.session.chmod(0o600)
        own_lock = self.session.with_name(self.session.name + '.lock')
        os.mkfifo(own_lock, 0o600)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):
                self.run_main('--check')
        self.assertTrue(self.session.exists())
        self.assertTrue(own_lock.is_fifo())
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_stale_window_session_without_own_lock_fails_before_archive(self):
        original = self.old_session()
        state = json.loads(original); state['lock_scope'] = 'window'
        self.session.write_text(json.dumps(state)); self.session.chmod(0o600)
        expected = self.session.read_bytes()
        released = []
        self.helper.release = lambda *args: released.append(args)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), expected)
        self.assertEqual(released, [])
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_alias_own_lock_fails_before_stale_normal_archive(self):
        original = self.old_session()
        state = json.loads(original); state['lock_scope'] = 'window'
        self.session.write_text(json.dumps(state)); self.session.chmod(0o600)
        own_lock = self.session.with_name(self.session.name + '.lock')
        own_lock.write_text(str(self.session.resolve().parent) + '/./' + self.session.name)
        own_lock.chmod(0o600)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):
                self.run_main('--check')
        self.assertTrue(self.session.exists())
        self.assertTrue(own_lock.exists())
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_newline_own_lock_fails_before_opening_nonce(self):
        opening = self.session.with_name(self.session.name + '.opening.json')
        raw = json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'e' * 32})
        opening.write_text(raw); opening.chmod(0o600)
        own_lock = self.session.with_name(self.session.name + '.lock')
        own_lock.write_text(str(self.session.resolve()) + '\n'); own_lock.chmod(0o600)
        self.helper.ensure_safari = self.helper.safari_pid = lambda: '99'
        self.helper.OPENING_CLEANUP_VERSION = 2
        scripts = []
        self.helper.opening_cleanup_script = lambda nonce: nonce
        self.helper.apple = lambda script: scripts.append(script) or 'closed'
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):
                self.run_main('--check')
        self.assertEqual(scripts, [])
        self.assertEqual(opening.read_text(), raw)
        self.assertTrue(own_lock.exists())
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_noop_own_lock_release_preserves_stale_session(self):
        original = self.old_session()
        state = json.loads(original); state['lock_scope'] = 'window'
        self.session.write_text(json.dumps(state)); self.session.chmod(0o600)
        own_lock = self.session.with_name(self.session.name + '.lock')
        own_lock.write_text(str(self.session.resolve())); own_lock.chmod(0o600)
        self.helper.release = lambda *_args: None
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'own-lock-release-unconfirmed'):
                self.run_main('--check')
        self.assertTrue(self.session.exists())
        self.assertTrue(own_lock.exists())

    def test_noop_global_lock_release_preserves_stale_session(self):
        original = self.old_session()
        self.write_global_lock(str(self.session.resolve()))
        self.helper.release = lambda *_args: None
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaisesRegex(RuntimeError, 'global-lock-release-unconfirmed'):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), str(self.session.resolve()))

    def test_foreign_global_turnover_during_archive_preserves_foreign_lock(self):
        original = self.old_session()
        foreign = str(self.base / 'foreign.json')
        self.write_global_lock(foreign)
        actual_sync = m.sync_directory
        changed = str(self.base / 'replacement.json')
        def sync_and_change(path):
            actual_sync(path)
            if path.resolve() == (self.base / 'retired-safari-sessions').resolve():
                self.write_global_lock(changed)
        released = []
        self.helper.release = lambda *args: released.append(args)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError), \
             patch.object(m, 'sync_directory', side_effect=sync_and_change):
            self.assertEqual(self.run_main('--check'), {'ready': True})
        self.assertFalse(self.session.exists())
        self.assertEqual(self.lock.read_text(), changed)
        self.assertEqual(released, [])
        saved = list((self.base / 'retired-safari-sessions').glob('*.json'))
        self.assertEqual(len(saved), 1)
        self.assertEqual(saved[0].read_bytes(), original)

    def test_foreign_global_turnover_after_own_release_is_preserved(self):
        original = self.old_session()
        state = json.loads(original); state['lock_scope'] = 'window'
        self.session.write_text(json.dumps(state)); self.session.chmod(0o600)
        own_lock = self.session.with_name(self.session.name + '.lock')
        own_lock.write_text(str(self.session.resolve())); own_lock.chmod(0o600)
        first = str(self.base / 'foreign-a.json')
        second = str(self.base / 'foreign-b.json')
        self.write_global_lock(first)
        def release(path, independent=False):
            self.assertTrue(independent)
            own_lock.unlink()
            self.write_global_lock(second)
        self.helper.release = release
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            self.assertEqual(self.run_main('--check'), {'ready': True})
        self.assertFalse(self.session.exists())
        self.assertFalse(own_lock.exists())
        self.assertEqual(self.lock.read_text(), second)

    def test_new_global_lock_for_session_is_not_mistaken_for_initial_owner(self):
        original = self.old_session()
        foreign = str(self.base / 'foreign.json')
        self.write_global_lock(foreign)
        own_value = str(self.session.resolve())
        def acquire_during_scan(_pid, _signal):
            self.write_global_lock(own_value)
            raise ProcessLookupError
        with patch.object(m.os, 'kill', side_effect=acquire_during_scan):
            with self.assertRaisesRegex(RuntimeError, 'lock-changed-before-archive'):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(self.lock.read_text(), own_value)
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_stale_opening_with_unsafe_own_lock_fails_before_nonce_or_archive(self):
        opening = self.session.with_name(self.session.name + '.opening.json')
        raw = json.dumps({'safari_pid': '99', 'nonce': 'about:blank#safari-owned-' + 'd' * 32})
        opening.write_text(raw); opening.chmod(0o600)
        own_lock = self.session.with_name(self.session.name + '.lock')
        target = self.base / 'other-lock'
        target.write_text(str(self.session)); target.chmod(0o600)
        own_lock.symlink_to(target)
        self.helper.ensure_safari = self.helper.safari_pid = lambda: '99'
        self.helper.OPENING_CLEANUP_VERSION = 2
        scripts = []
        self.helper.opening_cleanup_script = lambda nonce: nonce
        self.helper.apple = lambda script: scripts.append(script) or 'closed'
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            with self.assertRaises(RuntimeError):
                self.run_main('--check')
        self.assertEqual(scripts, [])
        self.assertEqual(opening.read_text(), raw)
        self.assertTrue(own_lock.is_symlink())
        self.assertFalse((self.base / 'retired-safari-sessions').exists())

    def test_failed_archive_write_removes_temporary_copy(self):
        original = self.old_session()
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError), \
             patch.object(m.os, 'fsync', side_effect=OSError('disk failure')):
            with self.assertRaises(OSError):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertEqual(list((self.base / 'retired-safari-sessions').iterdir()), [])

    def test_retirement_is_serial_and_safe_to_retry(self):
        self.old_session()
        fd = os.open(self.base / '.safari-retire.lock', os.O_RDWR | os.O_CREAT, 0o600)
        try:
            m.fcntl.flock(fd, m.fcntl.LOCK_EX | m.fcntl.LOCK_NB)
            with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
                with self.assertRaises(RuntimeError):
                    self.run_main('--check')
            self.assertTrue(self.session.exists())
        finally:
            os.close(fd)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            self.assertEqual(self.run_main('--check'), {'ready': True})

    def test_archive_directory_sync_failure_preserves_hot_state(self):
        original = self.old_session()
        self.write_global_lock(str(self.session.resolve()))
        actual = os.fsync
        def fail_directory(fd):
            if m.stat.S_ISDIR(os.fstat(fd).st_mode):
                raise OSError('directory commit failed')
            return actual(fd)
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError), \
             patch.object(m.os, 'fsync', side_effect=fail_directory):
            with self.assertRaises(OSError):
                self.run_main('--check')
        self.assertEqual(self.session.read_bytes(), original)
        self.assertTrue(self.lock.exists())

    def test_unresolved_session_is_preserved(self):
        self.session.write_text('{}')
        with self.assertRaises(RuntimeError):
            self.run_main('--check')
        with self.assertRaises(RuntimeError):
            self.run_main()
        self.assertEqual(self.calls, [])
        self.assertTrue(self.session.exists())

    def test_slot_only_partial_start_cannot_report_ready(self):
        self.helper.unresolved_owned_slots = lambda _base: True
        with self.assertRaisesRegex(RuntimeError, 'unresolved-session'):
            self.run_main('--check')

    def test_unsafe_slot_is_rejected_before_safari_or_retirement(self):
        self.helper.unresolved_owned_slots = lambda _base: (_ for _ in ()).throw(RuntimeError('unsafe-slot'))
        self.helper.ensure_safari = lambda: self.fail('must not prepare Safari')
        with patch.object(m, 'retire_restarted_sessions', side_effect=AssertionError('must not retire')):
            with self.assertRaisesRegex(RuntimeError, 'unsafe-slot'):
                self.run_main('--check')

    def test_lock_only_partial_start_cannot_report_ready(self):
        self.write_global_lock(str(self.session.resolve()))
        with self.assertRaises(RuntimeError):
            self.run_main('--check')
        self.assertEqual(self.calls, [])
        self.assertTrue(self.lock.exists())

    def test_foreign_lock_does_not_block_independent_window(self):
        foreign = str(self.base / 'another-task.json')
        self.write_global_lock(foreign)
        self.assertEqual(self.run_main(), {'status': 200})
        self.assertEqual(self.calls, ['start', 'navigate', 'stop'])
        self.assertEqual(self.lock.read_text(), foreign)

    def test_stage_diagnostics_are_fixed_and_do_not_expose_exception_data(self):
        expected = {
            'preflight': 'stage=preflight cleanup=not-attempted',
            'start': 'stage=start cleanup=not-attempted',
            'navigate': 'stage=navigate cleanup=failed detail=stop-helper-error',
            'initial-evaluate': 'stage=initial-evaluate cleanup=success',
            'result-poll': 'stage=result-poll cleanup=success',
        }
        for stage, diagnostic in expected.items():
            with self.subTest(stage=stage):
                stdout, stderr = self.run_cli_failure(stage, stop_fails=(stage == 'navigate'))
                self.assertEqual(stdout, '')
                self.assertEqual(stderr.strip(), 'Safari relay diagnostic ' + diagnostic)
                self.assertNotIn('private', stderr)
                self.assertNotIn('cookie', stderr)
                self.assertNotIn('https://', stderr)

    def test_stop_failure_does_not_replace_primary_stage_and_preserves_session(self):
        stdout, stderr = self.run_cli_failure('navigate', stop_error=TimeoutError('secret timeout'))
        self.assertEqual(stdout, '')
        self.assertEqual(
            stderr.strip(),
            'Safari relay diagnostic stage=navigate cleanup=failed detail=stop-timeout',
        )
        self.assertTrue(self.session.exists())

    def test_stop_only_failures_use_fixed_subtypes_without_exposing_details(self):
        cases = (
            (subprocess.TimeoutExpired('private command', 30), 'stop-timeout'),
            (TimeoutError('private timeout URL'), 'stop-timeout'),
            (OSError('private path cookie'), 'stop-os-error'),
            (RuntimeError('private unknown body'), 'stop-helper-error'),
        )
        for error, cleanup in cases:
            with self.subTest(cleanup=cleanup):
                stdout, stderr = self.run_cli_failure(None, stop_error=error)
                self.assertEqual(stdout, '')
                self.assertEqual(
                    stderr.strip(),
                    f'Safari relay diagnostic stage=stop cleanup=failed detail={cleanup}',
                )
                self.assertNotRegex(stderr, r'private|URL|cookie|body|path')

    def test_stop_output_decode_failure_is_separate_from_invocation_failure(self):
        stdout, stderr = self.run_cli_failure(None, stop_output='not-json secret URL')
        self.assertEqual(stdout, '')
        self.assertEqual(
            stderr.strip(),
            'Safari relay diagnostic stage=stop cleanup=failed detail=stop-output-decode-error',
        )
        self.assertNotRegex(stderr, r'secret|URL|not-json')

    def test_stop_ownership_confirmation_failure_has_fixed_diagnostic(self):
        with patch.object(m.ownership, 'confirm_stop', side_effect=RuntimeError('private ownership detail')):
            stdout, stderr = self.run_cli_failure(None)
        self.assertEqual(stdout, '')
        self.assertEqual(stderr.strip(),
                         'Safari relay diagnostic stage=stop cleanup=failed detail=stop-ownership-unconfirmed')
        self.assertNotIn('private', stderr)

    def test_stop_preflight_ownership_failure_never_calls_helper_stop(self):
        with patch.object(m.ownership, 'verify_before_stop', side_effect=RuntimeError('private evidence')):
            stdout, stderr = self.run_cli_failure(None)
        self.assertEqual(stdout, '')
        self.assertEqual(stderr.strip(),
                         'Safari relay diagnostic stage=stop cleanup=failed detail=stop-ownership-unconfirmed')
        self.assertNotIn('private', stderr)
        self.assertNotIn('stop', self.calls)
        self.assertTrue(self.session.exists())
        self.assertTrue(all(path.exists() for path in self.owned_paths()))

    def test_stop_ownership_failure_keeps_original_failure_stage(self):
        with patch.object(m.ownership, 'verify_before_stop', side_effect=RuntimeError('private evidence')):
            stdout, stderr = self.run_cli_failure('navigate')
        self.assertEqual(stdout, '')
        self.assertEqual(stderr.strip(),
                         'Safari relay diagnostic stage=navigate cleanup=failed detail=stop-ownership-unconfirmed')
        self.assertNotIn('private', stderr)
        self.assertNotIn('stop', self.calls)
        self.assertTrue(self.session.exists())
        self.assertTrue(all(path.exists() for path in self.owned_paths()))

    def test_stop_decode_exception_does_not_replace_primary_failure(self):
        stdout, stderr = self.run_cli_failure(
            'navigate', stop_parse_error=RecursionError('private recursive payload'),
        )
        self.assertEqual(stdout, '')
        self.assertEqual(
            stderr.strip(),
            'Safari relay diagnostic stage=navigate cleanup=failed detail=stop-output-decode-error',
        )
        self.assertNotRegex(stderr, r'private|recursive|payload')

    def test_check_failure_is_a_preflight_diagnostic_without_window_operations(self):
        stdout, stderr = self.run_cli_failure('preflight', flags=('--check',))
        self.assertEqual(stdout, '')
        self.assertEqual(stderr.strip(), 'Safari relay diagnostic stage=preflight cleanup=not-attempted')
        self.assertEqual(self.calls, [])

    def test_preflight_failure_preserves_an_existing_session_without_stopping_it(self):
        self.session.write_text('another-owner')
        stdout, stderr = self.run_cli_failure(
            'preflight', flags=('--check',), preserve_session=True,
        )
        self.assertEqual(stdout, '')
        self.assertEqual(stderr.strip(), 'Safari relay diagnostic stage=preflight cleanup=not-attempted')
        self.assertEqual(self.session.read_text(), 'another-owner')
        self.assertEqual(self.calls, [])

    def test_sigterm_interrupt_stops_only_the_owned_window_and_keeps_diagnostic_stage(self):
        stdout, stderr = self.run_cli_failure(None, interrupt_at=1)
        self.assertEqual(stdout, '')
        self.assertEqual(stderr.strip(), 'Safari relay diagnostic stage=initial-evaluate cleanup=success')
        self.assertEqual(self.calls, ['start', 'navigate', 'stop'])
        self.assertFalse(self.session.exists())

    def test_failed_acquisition_preserves_winners_session(self):
        foreign = self.base / 'safari-session.json'
        def lose_lock(_helper, _session, command, *_args):
            self.calls.append(command)
            if command == 'start':
                foreign.write_text('{}')
                raise RuntimeError('another task acquired lock')
            if command == 'stop':
                foreign.unlink()
        self.operate = lose_lock
        with self.assertRaises(RuntimeError):
            self.run_main()
        self.assertEqual(self.calls, ['start'])
        self.assertTrue(foreign.exists())

    def test_independent_partial_start_remains_unresolved(self):
        lock = self.session.with_name(self.session.name + '.lock')
        lock.write_text(str(self.session.resolve())); lock.chmod(0o600)
        with self.assertRaises(RuntimeError):
            self.run_main('--check')
        self.assertTrue(lock.exists())

    def test_restart_returns_only_its_independent_slot(self):
        self.old_session()
        state = json.loads(self.session.read_text())
        state['lock_scope'] = 'window'
        self.session.write_text(json.dumps(state))
        own_lock = self.session.with_name(self.session.name + '.lock')
        own_lock.write_text(str(self.session.resolve())); own_lock.chmod(0o600)
        foreign = str(self.base / 'another-task.json')
        self.write_global_lock(foreign)
        released = []
        def release(path, independent=False):
            released.append((path, independent))
            if independent:
                own_lock.unlink()
        self.helper.release = release
        with patch.object(m.os, 'kill', side_effect=ProcessLookupError):
            self.assertEqual(self.run_main('--check'), {'ready': True})
        self.assertEqual(released, [(self.session.resolve(), True)])
        self.assertEqual(self.lock.read_text(), foreign)

    def test_success_returns_window(self):
        signals = []
        with patch.object(m.signal, 'signal', side_effect=lambda *args: signals.append(args)):
            self.assertEqual(self.run_main(), {'status': 200})
        self.assertEqual(self.calls, ['start', 'navigate', 'stop'])
        self.assertEqual(signals, [(signal.SIGTERM, m.interrupt), (signal.SIGTERM, signal.SIG_IGN)])
        self.assertFalse(self.session.exists())

    def test_context_loss_returns_window(self):
        with self.assertRaisesRegex(RuntimeError, 'context-lost'):
            self.run_main(values=[{}, {'lost': True}])
        self.assertEqual(self.calls[-1], 'stop')

    def test_polling_waits_for_done(self):
        with patch.object(m.time, 'sleep'):
            self.assertEqual(self.run_main(values=[{}, {'done': False}, {'done': True, 'value': {}}]), {})

    def test_invalid_path_never_starts(self):
        self.payload['args']['path'] = 'https://attacker.invalid'
        with self.assertRaises(ValueError):
            self.run_main()
        self.assertEqual(self.calls, [])

    def test_timeout_closes_owned_window(self):
        with patch.object(m.time, 'monotonic', side_effect=[0, 20]):
            with self.assertRaises(TimeoutError):
                self.run_main()
        self.assertEqual(self.calls[-1], 'stop')

    def test_signal_interrupt_is_not_ignored_during_fetch(self):
        with self.assertRaises(TimeoutError):
            m.interrupt(None, None)

    def test_operate_restores_argv_on_failure(self):
        previous = sys.argv
        with self.assertRaises(ValueError):
            m.operate(SimpleNamespace(main=lambda: (_ for _ in []).throw(ValueError())), self.session, 'start')
        self.assertIs(sys.argv, previous)


if __name__ == '__main__':
    unittest.main()
