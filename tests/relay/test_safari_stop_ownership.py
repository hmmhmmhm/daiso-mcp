"""가짜 창과 임시 파일로 stop 소유권 경계를 검증합니다."""
import contextlib
import hashlib
import importlib.util
import io
import json
import os
import signal
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[2] / 'scripts/relay/oliveyoung-safari.py'
spec = importlib.util.spec_from_file_location('relay_ownership', SOURCE)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class OwnershipTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(self.temp.name).resolve()
        self.registry = self.base / 'registry'
        self.registry.mkdir(mode=0o700)
        self.slots = self.registry / 'window-slots'
        self.slots.mkdir(mode=0o700)
        self.session = self.base / f'safari-session-{os.getpid()}.json'
        self.lock = self.session.with_name(self.session.name + '.lock')
        self.slot = self.slots / (hashlib.sha256(str(self.session).encode()).hexdigest() + '.json')
        self.global_lock = self.registry / 'global.lock'
        self.helper = SimpleNamespace(
            ensure_safari=lambda: '99', safari_pid=lambda: '99', LOCK=self.global_lock,
            OWNED_STOP_PROTOCOL=2,
            OPENING_CLEANUP_VERSION=2,
            apple=lambda script: '123' if 'get id of every window' in script else 'true|false|1',
            status=lambda _state: {'id': 123, 'minimized': True, 'visible': False, 'tabs': 1},
            uuid=SimpleNamespace(uuid4=lambda: SimpleNamespace(hex='fixture')),
        )
        self.calls = []
        self.previous = signal.getsignal(signal.SIGTERM)
        self.scenario = 'valid'
        self.helper.stop_bound = lambda session, _expected, _snapshot: self.operate(
            self.helper, session, 'stop', decode=False)
        self.helper.session_guard = lambda _session: contextlib.nullcontext()
        self.helper.unresolved_owned_slots = lambda _base: False
        self.helper.retired_window_snapshot = lambda *_args: ('fixture',)
        self.helper.confirm_retired_window = lambda *_args, **_kwargs: None
        self.helper.resume_retired_window = lambda *_args: None
        self.helper.main = lambda: None
        self.helper.js = lambda *_args: '{}'
        self.helper.opening_cleanup_script = lambda _nonce: ''
        self.helper.release = lambda *_args: None

    def tearDown(self):
        signal.signal(signal.SIGTERM, self.previous)
        self.temp.cleanup()

    def write_private(self, path, value):
        path.write_text(value)
        path.chmod(0o600)

    def test_closing_marker_alone_is_unresolved_evidence(self):
        marker = self.session.with_name(self.session.name + '.closing.json')
        self.write_private(marker, '{}')
        self.assertTrue(m.ownership.has_evidence(self.helper, self.session))
        self.assertTrue(marker.exists())

    def test_snapshot_refuses_unresolved_close_marker(self):
        marker = self.session.with_name(self.session.name + '.closing.json')
        self.write_private(marker, '{}')
        with self.assertRaisesRegex(RuntimeError, 'closing-evidence-remains'):
            m.ownership.snapshot(self.helper, self.session)
        self.assertTrue(marker.exists())

    def test_original_inode_remains_pinned_during_two_replacements(self):
        self.operate(self.helper, self.session, 'start', '--independent-window')
        before, descriptors = m.ownership.pin_ownership(self.helper, self.session)
        try:
            for _ in range(2):
                replacement = self.base / 'new-session'
                self.write_private(replacement, self.session.read_text())
                os.replace(replacement, self.session)
            self.assertNotEqual(m.ownership.snapshot(self.helper, self.session), before)
        finally:
            for fd in descriptors: os.close(fd)

    def test_replacement_during_initial_snapshot_is_rejected(self):
        self.operate(self.helper, self.session, 'start', '--independent-window')
        snapshot = m.ownership.snapshot
        def replace_then_snapshot(helper, session):
            for _ in range(2):
                replacement = self.base / 'new-session'
                self.write_private(replacement, self.session.read_text())
                os.replace(replacement, self.session)
            return snapshot(helper, session)
        with patch.object(m.ownership, 'snapshot', side_effect=replace_then_snapshot):
            with self.assertRaisesRegex(RuntimeError, 'ownership-evidence-changed'):
                m.ownership.pin_ownership(self.helper, self.session)

    def test_partial_pin_failure_closes_already_open_descriptors(self):
        self.operate(self.helper, self.session, 'start', '--independent-window')
        real_open = os.open
        opened = []
        def fail_slot(path, flags, *args, **kwargs):
            if path == m.ownership.slot_name(self.session):
                raise OSError('synthetic slot open failure')
            fd = real_open(path, flags, *args, **kwargs)
            opened.append(fd)
            return fd
        with patch.object(m.ownership.os, 'open', side_effect=fail_slot):
            with self.assertRaisesRegex(OSError, 'synthetic slot open failure'):
                m.ownership.pin_ownership(self.helper, self.session)
        self.assertEqual(len(opened), 3)
        for fd in opened:
            with self.assertRaises(OSError): os.fstat(fd)

    def test_request_failure_closes_pinned_descriptors(self):
        self.scenario = 'foreign-lock'
        actual = m.ownership.pin_ownership
        pinned = []
        def capture(*args):
            evidence, fds = actual(*args)
            pinned.extend(fds)
            return evidence, fds
        with patch.object(m.ownership, 'pin_ownership', side_effect=capture):
            code, _, _ = self.run_case()
        self.assertEqual(code, 1)
        self.assertEqual(len(pinned), 4)
        for fd in pinned:
            with self.assertRaises(OSError): os.fstat(fd)

    def operate(self, _helper, _session, command, *_args, decode=True):
        self.calls.append(command)
        if command == 'start':
            self.write_private(self.session, json.dumps({'safari_pid': '99', 'window_id': 123, 'lock_scope': 'window'}))
            self.write_private(self.lock, str(self.session))
            self.write_private(self.slot, json.dumps({'session': str(self.session)}))
            if self.scenario == 'partial-start':
                raise RuntimeError('private start error')
            return {'ok': True, 'window': {'id': 123},
                    'result': {'session': str(self.session), 'created': self.scenario != 'bad-ack'}}
        if command == 'stop':
            if self.scenario == 'bad-result':
                return json.dumps({'ok': True, 'closed_window_id': 999})
            if self.scenario == 'residual-evidence':
                return json.dumps({'ok': True, 'closed_window_id': 123})
            if self.scenario == 'window-still-present':
                return json.dumps({'ok': True, 'closed_window_id': 123})
            for path in (self.session, self.lock, self.slot):
                path.unlink()
            if self.scenario != 'destructive-helper-window-present':
                self.helper.apple = lambda _script: ''
            return json.dumps({'ok': True, 'closed_window_id': 123})
        if command == 'navigate' and self.scenario == 'navigation-rewrite':
            self.write_private(self.session, self.session.read_text())
        return {'ok': True}

    def evaluate(self, *_args):
        if self.scenario == 'foreign-lock':
            self.write_private(self.lock, str(self.base / 'foreign-session.json'))
        if self.scenario == 'missing-lock':
            self.lock.unlink(missing_ok=True)
        if self.scenario == 'missing-session':
            self.session.unlink(missing_ok=True)
        if self.scenario == 'dangling-session':
            self.session.unlink(missing_ok=True)
            self.session.symlink_to(self.base / 'nonexistent-session')
        if self.scenario == 'missing-slot':
            self.slot.unlink(missing_ok=True)
        if self.scenario == 'foreign-slot':
            self.write_private(self.slot, json.dumps({'session': str(self.base / 'foreign-session.json')}))
        if self.scenario == 'unsafe-lock-mode':
            self.lock.chmod(0o644)
        if self.scenario == 'replaced-lock':
            replacement = self.base / 'new-lock'
            self.write_private(replacement, str(self.session))
            os.replace(replacement, self.lock)
        if self.scenario == 'symlink-lock':
            self.lock.unlink(missing_ok=True)
            self.lock.symlink_to(self.base / 'foreign-session.json')
        if self.scenario == 'replaced-session':
            replacement = self.base / 'new-session'
            self.write_private(replacement, self.session.read_text())
            os.replace(replacement, self.session)
        if self.scenario == 'opening-remains':
            self.write_private(self.session.with_name(self.session.name + '.opening.json'), '{}')
        if self.scenario == 'changed-pid':
            self.helper.safari_pid = lambda: '100'
        if self.scenario == 'visible-window':
            self.helper.status = lambda _state: {'id': 123, 'minimized': False, 'visible': True, 'tabs': 1}
            self.helper.apple = lambda script: '123' if 'get id of every window' in script else 'false|true|1'
        if self.scenario == 'extra-tabs':
            self.helper.status = lambda _state: {'id': 123, 'minimized': True, 'visible': False, 'tabs': 2}
            self.helper.apple = lambda script: '123' if 'get id of every window' in script else 'true|false|2'
        if self.scenario == 'malformed-status':
            self.helper.apple = lambda script: '123' if 'get id of every window' in script else 'true|unknown|1'
        if self.scenario == 'invalid-inventory':
            self.helper.apple = lambda _script: 'invalid'
        if self.scenario == 'pid-changes-after-inventory':
            def inventory(_script):
                self.helper.safari_pid = lambda: '100'
                return '123'
            self.helper.apple = inventory
        if self.scenario == 'own-global-lock':
            self.write_private(self.global_lock, str(self.session))
        return {'done': True, 'value': {'status': 200}}

    def run_case(self):
        stdout, stderr = io.StringIO(), io.StringIO()
        loader = SimpleNamespace(exec_module=lambda _helper: None)
        payload = {'script': 'async () => ({})', 'args': {'path': '/oystore/api/stock/stock-stores'}}
        with patch.object(m.importlib.util, 'spec_from_file_location', return_value=SimpleNamespace(loader=loader)), \
             patch.object(m.importlib.util, 'module_from_spec', return_value=self.helper), \
             patch.object(m, 'retire_restarted_sessions') as retire, patch.object(m, 'operate', side_effect=self.operate), \
             patch.object(m, 'evaluate', side_effect=self.evaluate), patch.object(sys, 'argv', ['helper', str(self.base)]), \
             patch.object(sys, 'stdin', io.StringIO(json.dumps(payload))), contextlib.redirect_stdout(stdout), \
             contextlib.redirect_stderr(stderr):
            try:
                m.cli()
                code = 0
            except SystemExit as exc:
                code = exc.code
        self.retirement_calls = retire.call_count
        return code, stdout.getvalue(), stderr.getvalue()

    def test_foreign_lock_preserves_session_and_never_calls_stop(self):
        self.scenario = 'foreign-lock'
        code, _, _ = self.run_case()
        self.assertEqual(code, 1)
        self.assertNotIn('stop', self.calls)
        self.assertTrue(self.session.exists())
        self.assertEqual(self.lock.read_text(), str(self.base / 'foreign-session.json'))

    def test_navigation_can_rewrite_unchanged_owned_session(self):
        self.scenario = 'navigation-rewrite'
        code, _, _ = self.run_case()
        self.assertEqual(code, 0)
        self.assertIn('stop', self.calls)

    def test_missing_slot_preserves_session_and_never_calls_stop(self):
        self.scenario = 'missing-slot'
        code, _, _ = self.run_case()
        self.assertEqual(code, 1)
        self.assertNotIn('stop', self.calls)
        self.assertTrue(self.session.exists())

    def test_other_uncertain_ownership_never_calls_stop(self):
        cases = ('missing-lock', 'foreign-slot', 'unsafe-lock-mode', 'replaced-lock', 'symlink-lock',
                 'replaced-session', 'pid-changes-after-inventory',
                 'opening-remains', 'changed-pid', 'visible-window', 'extra-tabs',
                 'invalid-inventory', 'own-global-lock', 'malformed-status')
        for case in cases:
            with self.subTest(case=case):
                for path in (self.session, self.lock, self.slot, self.global_lock,
                             self.session.with_name(self.session.name + '.opening.json')):
                    path.unlink(missing_ok=True)
                self.calls.clear()
                self.helper.safari_pid = lambda: '99'
                self.helper.apple = lambda script: '123' if 'get id of every window' in script else 'true|false|1'
                self.helper.status = lambda _state: {'id': 123, 'minimized': True, 'visible': False, 'tabs': 1}
                self.scenario = case
                code, _, _ = self.run_case()
                self.assertEqual(code, 1)
                self.assertNotIn('stop', self.calls)
                self.assertTrue(self.session.exists())

    def test_session_lost_after_start_never_reports_success(self):
        for case in ('missing-session', 'dangling-session'):
            with self.subTest(case=case):
                for path in (self.session, self.lock, self.slot):
                    path.unlink(missing_ok=True)
                self.calls.clear()
                self.scenario = case
                code, stdout, _ = self.run_case()
                self.assertEqual(code, 1)
                self.assertEqual(stdout, '')
                self.assertNotIn('stop', self.calls)
                self.assertTrue(self.lock.exists())
                self.assertTrue(self.slot.exists())

    def test_open_window_after_reported_close_is_failure(self):
        self.scenario = 'window-still-present'
        code, stdout, _ = self.run_case()
        self.assertEqual(code, 1)
        self.assertEqual(stdout, '')
        self.assertTrue(self.session.exists(), 'unconfirmed cleanup must retain the session')
        self.assertTrue(self.lock.exists(), 'unconfirmed cleanup must retain the owned lock')
        self.assertTrue(self.slot.exists(), 'unconfirmed cleanup must retain the owned slot')

    def test_destructive_helper_cannot_be_reported_as_success(self):
        self.scenario = 'destructive-helper-window-present'
        code, stdout, _ = self.run_case()
        self.assertEqual(code, 1)
        self.assertEqual(stdout, '')
        self.assertFalse(self.session.exists())
        self.assertFalse(self.lock.exists())
        self.assertFalse(self.slot.exists())

    def test_complete_protocol_one_helper_is_rejected_before_any_safari_call(self):
        self.helper.OWNED_STOP_PROTOCOL = 1
        observed = []
        self.helper.ensure_safari = lambda: observed.append('Safari') or '99'
        self.helper.unresolved_owned_slots = lambda *_args: observed.append('slots') or False
        code, stdout, stderr = self.run_case()
        self.assertEqual(code, 1)
        self.assertEqual(stdout, '')
        self.assertIn('stage=preflight cleanup=not-attempted', stderr)
        self.assertEqual(self.calls, [])
        self.assertEqual(observed, [])
        self.assertEqual(self.retirement_calls, 0)
        for path in (self.session, self.lock, self.slot):
            self.assertFalse(path.exists())

    def test_pre_stop_absence_empty_and_ambiguous_status_preserve_owned_evidence(self):
        for inventory, status, error in (
            ('456', 'true|false|1', 'window-absent-before-stop'),
            ('123', 'false|false|0', 'window-state-unconfirmed'),
            ('123', 'window-absent', 'window-state-unconfirmed'),
        ):
            with self.subTest(inventory=inventory, status=status):
                self.operate(self.helper, self.session, 'start', '--independent-window')
                owned = m.ownership.snapshot(self.helper, self.session)
                before = {file: file.read_bytes() for file in (self.session, self.lock, self.slot)}
                self.helper.apple = lambda script: inventory if 'get id of every window' in script else status
                with self.assertRaisesRegex(RuntimeError, error):
                    m.ownership.verify_before_stop(self.helper, self.session, owned)
                self.assertEqual({file: file.read_bytes() for file in before}, before)
                self.assertNotIn('stop', self.calls)

    def test_wrapper_does_not_call_stop_for_absent_or_empty_window(self):
        for inventory, status in (('456', 'true|false|1'), ('123', 'false|false|0')):
            with self.subTest(inventory=inventory, status=status):
                before = {}
                def evaluate(*_args):
                    before.update({file: file.read_bytes() for file in (self.session, self.lock, self.slot)})
                    self.helper.apple = lambda script: inventory if 'get id of every window' in script else status
                    return {'done': True, 'value': {'status': 200}}
                with patch.object(self, 'evaluate', side_effect=evaluate):
                    code, stdout, stderr = self.run_case()
                self.assertEqual(code, 1)
                self.assertEqual(stdout, '')
                self.assertIn('stage=stop cleanup=failed', stderr)
                self.assertEqual(self.calls, ['start', 'navigate'])
                self.assertEqual(len(before), 3)
                self.assertEqual({file: file.read_bytes() for file in before}, before)
                for file in before:
                    file.unlink()
                self.calls.clear()

    def test_already_closed_reply_is_not_a_successful_close(self):
        self.operate(self.helper, self.session, 'start', '--independent-window')
        owned = m.ownership.snapshot(self.helper, self.session)
        for path in (self.session, self.lock, self.slot):
            path.unlink()
        self.helper.apple = lambda _script: '456'
        for result in (
            {'ok': True, 'already_closed_window_id': 123},
            {'ok': True, 'closed_window_id': 123, 'already_closed_window_id': 123},
        ):
            with self.subTest(result=result), self.assertRaisesRegex(RuntimeError, 'stop-result-unconfirmed'):
                m.ownership.confirm_stop(self.helper, self.session, owned, result)

    def test_old_helper_is_not_asked_to_stop_an_owned_window(self):
        del self.helper.OWNED_STOP_PROTOCOL
        code, stdout, _ = self.run_case()
        self.assertEqual(code, 1)
        self.assertEqual(stdout, '')
        self.assertNotIn('start', self.calls)
        self.assertNotIn('stop', self.calls)
        self.assertFalse(self.session.exists())
        self.assertFalse(self.lock.exists())
        self.assertFalse(self.slot.exists())

    def test_unknown_stop_protocol_does_not_open_a_window(self):
        for version in (None, True, 1, 3, '1', '2'):
            with self.subTest(version=version):
                self.helper.OWNED_STOP_PROTOCOL = version
                code, _, _ = self.run_case()
                self.assertEqual(code, 1)
                self.assertNotIn('start', self.calls)
                self.assertFalse(self.session.exists())

    def test_missing_bound_stop_is_rejected_before_window_creation(self):
        del self.helper.stop_bound
        code, _, _ = self.run_case()
        self.assertEqual(code, 1)
        self.assertNotIn('start', self.calls)
        self.assertFalse(self.session.exists())

    def test_partial_start_preserves_evidence_and_never_calls_stop(self):
        self.scenario = 'partial-start'
        code, _, _ = self.run_case()
        self.assertEqual(code, 1)
        self.assertNotIn('stop', self.calls)
        self.assertTrue(self.session.exists())

    def test_unconfirmed_start_ack_preserves_evidence(self):
        self.scenario = 'bad-ack'
        code, _, _ = self.run_case()
        self.assertEqual(code, 1)
        self.assertNotIn('stop', self.calls)
        self.assertTrue(self.session.exists())

    def test_wrong_stop_result_never_reports_success(self):
        self.scenario = 'bad-result'
        code, stdout, _ = self.run_case()
        self.assertEqual(code, 1)
        self.assertEqual(stdout, '')
        self.assertTrue(self.session.exists())

    def test_stop_result_with_remaining_evidence_never_reports_success(self):
        self.scenario = 'residual-evidence'
        code, stdout, _ = self.run_case()
        self.assertEqual(code, 1)
        self.assertEqual(stdout, '')
        self.assertTrue(self.session.exists())

    def test_valid_owned_session_and_foreign_global_lock(self):
        foreign = self.base / 'foreign-global-session.json'
        self.write_private(self.global_lock, str(foreign))
        code, stdout, _ = self.run_case()
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(stdout), {'status': 200})
        self.assertEqual(self.global_lock.read_text(), str(foreign))
        self.assertFalse(self.session.exists())


if __name__ == '__main__':
    unittest.main()
