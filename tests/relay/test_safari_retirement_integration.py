"""Opt-in wrapper/helper retirement tests using real temporary files, never Safari."""
import contextlib
import hashlib
import io
import importlib.util
import json
import os
from pathlib import Path
from types import SimpleNamespace
import signal
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


SOURCE = Path(__file__).resolve().parents[2] / 'scripts/relay/oliveyoung-safari.py'
CANDIDATE = os.environ.get('DAISO_SAFARI_HELPER_CANDIDATE')
SESSION_NAME = 'safari-session-2147483600.json'
NONCE = 'about:blank#safari-owned-' + 'a' * 32


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


wrapper = load('retirement_relay', SOURCE)


def private(path, data):
    path.write_text(data)
    path.chmod(0o600)


def prepare(root, kind):
    session = root / SESSION_NAME
    lock = session.with_name(session.name + '.lock')
    marker = session.with_name(session.name + '.retirement-confirmed.json')
    registry = root / 'registry'
    registry.mkdir(mode=0o700)
    slot_dir = registry / 'window-slots'
    slot_dir.mkdir(mode=0o700)
    slot = slot_dir / (hashlib.sha256(str(session).encode()).hexdigest() + '.json')
    foreign_global = registry / 'global.lock'
    private(foreign_global, str(root / 'foreign-session.json'))
    private(lock, str(session))
    private(slot, json.dumps({'session': str(session)}))
    if kind == 'opening':
        record = session.with_name(session.name + '.opening.json')
        private(record, json.dumps({'safari_pid': '99', 'nonce': NONCE}))
    else:
        record = session
        pid = '88' if kind == 'restart' else '99'
        private(record, json.dumps({'safari_pid': pid, 'window_id': 123, 'lock_scope': 'window'}))
    return record, lock, slot, marker, foreign_global


def candidate(root):
    helper = load('retirement_candidate', CANDIDATE)
    helper.LOCK = root / 'registry/global.lock'
    return helper


class RetirementIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not CANDIDATE:
            raise RuntimeError('DAISO_SAFARI_HELPER_CANDIDATE is required for connection regressions')

    def test_historical_protocol_one_wrapper_rejects_real_protocol_two_helper(self):
        legacy = load('historical_protocol_one_relay',
                      Path(__file__).with_name('fixtures') / 'protocol_one_wrapper.py')
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            helper = candidate(root)
            self.assertEqual(type(helper.OWNED_STOP_PROTOCOL), int)
            self.assertEqual(helper.OWNED_STOP_PROTOCOL, 2)

            def unresolved(loaded):
                loaded.ensure_safari()
                loaded.main()

            with patch.object(helper, 'ensure_safari', side_effect=AssertionError('must not prepare Safari')), \
                 patch.object(helper, 'main', side_effect=AssertionError('must not open a window')):
                with self.assertRaisesRegex(RuntimeError, 'unsupported-stop-protocol'):
                    legacy.start_check(helper, unresolved)
            self.assertEqual(list(root.iterdir()), [])

            # A fully capable protocol-one module reaches the continuation.
            # This proves that the frozen gate rejects v2 rather than every module.
            with patch.object(helper, 'OWNED_STOP_PROTOCOL', 1):
                self.assertIs(legacy.start_check(helper, lambda accepted: accepted), helper)

    def test_real_protocol_two_helper_preserves_window_evidence_when_it_disappears_after_precheck(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            helper = candidate(root)
            registry = helper.LOCK.parent
            registry.mkdir(mode=0o700)
            slots = registry / 'window-slots'
            slots.mkdir(mode=0o700)
            session = root / f'safari-session-{os.getpid()}.json'
            lock = session.with_name(session.name + '.lock')
            slot = slots / (hashlib.sha256(str(session).encode()).hexdigest() + '.json')
            received = []
            original = {}

            def operate(_helper, path, command, *_args):
                self.assertEqual(path, session)
                if command == 'start':
                    private(session, json.dumps({'window_id': 123, 'safari_pid': '99', 'lock_scope': 'window'}))
                    private(lock, str(session))
                    private(slot, json.dumps({'session': str(session)}))
                    original.update({file: file.read_bytes() for file in (session, lock, slot)})
                    return {'ok': True, 'result': {'session': str(session), 'created': True}, 'window': {'id': 123}}
                self.assertEqual(command, 'navigate')

            def apple(script):
                self.assertNotIn('close window id', script)
                if 'get id of every window' in script:
                    received.append('inventory')
                    return '123, 456' if received.count('inventory') == 1 else '456'
                self.assertIn('window id 123', script)
                received.append('status')
                return 'true|false|1'

            loader = SimpleNamespace(exec_module=lambda _module: None)
            spec = SimpleNamespace(loader=loader)
            payload = {'script': 'async () => ({})', 'args': {'path': '/oystore/api/stock/stock-stores'}}
            with patch.object(sys, 'argv', ['helper', str(root)]), \
                 patch.object(sys, 'stdin', io.StringIO(json.dumps(payload))), \
                 patch.object(wrapper.importlib.util, 'spec_from_file_location', return_value=spec), \
                 patch.object(wrapper.importlib.util, 'module_from_spec', return_value=helper), \
                 patch.object(wrapper, 'operate', side_effect=operate), \
                 patch.object(wrapper, 'evaluate', return_value={'done': True, 'value': {'status': 200}}), \
                 patch.object(helper, 'ensure_safari', return_value='99'), \
                 patch.object(helper, 'safari_pid', return_value='99'), \
                 patch.object(helper, 'apple', side_effect=apple):
                with self.assertRaisesRegex(RuntimeError, 'Window absent before close') as raised:
                    wrapper.main()
            self.assertEqual(raised.exception.safari_stage, 'stop')
            self.assertEqual(raised.exception.safari_cleanup, 'failed')
            self.assertEqual(received, ['inventory', 'status', 'inventory'])
            self.assertEqual({file: file.read_bytes() for file in original}, original)
            self.assertFalse(session.with_name(session.name + '.closing.json').exists())

    def test_real_protocol_two_confirms_absence_after_its_successful_close(self):
        self.exercise_successful_close_race(reappears=False)

    def test_real_protocol_two_preserves_evidence_when_window_id_reappears_after_close(self):
        self.exercise_successful_close_race(reappears=True)

    def exercise_successful_close_race(self, *, reappears):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            base = root / 'relay'
            foreign_base = root / 'foreign-owner'
            base.mkdir(mode=0o700)
            foreign_base.mkdir(mode=0o700)
            helper = candidate(root)
            self.assertEqual(helper.OWNED_STOP_PROTOCOL, 2)
            registry = helper.LOCK.parent
            registry.mkdir(mode=0o700)
            slots = registry / 'window-slots'
            slots.mkdir(mode=0o700)
            session = base / f'safari-session-{os.getpid()}.json'
            lock = session.with_name(session.name + '.lock')
            marker = session.with_name(session.name + '.closing.json')
            slot = slots / (hashlib.sha256(str(session).encode()).hexdigest() + '.json')
            foreign_session = foreign_base / 'session.json'
            foreign_slot = slots / (hashlib.sha256(str(foreign_session).encode()).hexdigest() + '.json')
            private(foreign_session, json.dumps({'window_id': 456, 'safari_pid': '99', 'lock_scope': 'window'}))
            private(helper.LOCK, str(foreign_session))
            private(foreign_slot, json.dumps({'session': str(foreign_session)}))

            def identity(path):
                info = path.stat()
                return info.st_dev, info.st_ino, info.st_mode, path.read_bytes()

            foreign = {file: identity(file) for file in (helper.LOCK, foreign_slot, foreign_session)}
            owned = {}
            windows = {123, 456}
            trace = []
            commands = []
            status_count = 0

            def operate(_helper, path, command, *_args):
                self.assertEqual(path, session)
                commands.append(command)
                if command == 'start':
                    private(session, json.dumps({'window_id': 123, 'safari_pid': '99', 'lock_scope': 'window'}))
                    private(lock, str(session))
                    private(slot, json.dumps({'session': str(session)}))
                    owned.update({file: identity(file) for file in (session, lock, slot)})
                    return {'ok': True, 'result': {'session': str(session), 'created': True}, 'window': {'id': 123}}
                self.assertEqual(command, 'navigate')

            def safari_pid():
                trace.append(('pid', '99'))
                return '99'

            def apple(script):
                nonlocal status_count
                self.assertNotIn('window id 456', script)
                if 'get id of every window' in script:
                    if reappears and status_count == 3:
                        windows.add(123)
                    result = ', '.join(str(window) for window in sorted(windows))
                    trace.append(('inventory', result))
                    return result
                if 'close window id' in script:
                    self.assertIn('close window id 123', script)
                    self.assertTrue(marker.is_file())
                    trace.append(('close', 123))
                    return ''
                self.assertIn('window id 123', script)
                self.assertIn('miniaturized of w as text', script)
                status_count += 1
                if status_count == 3:
                    self.assertIn(('close', 123), trace)
                    windows.remove(123)
                    trace.append(('status', 'window-absent'))
                    return 'window-absent'
                self.assertLess(status_count, 3)
                trace.append(('status', 'true|false|1'))
                return 'true|false|1'

            loader = SimpleNamespace(exec_module=lambda _module: None)
            spec = SimpleNamespace(loader=loader)
            payload = {'script': 'async () => ({})', 'args': {'path': '/oystore/api/stock/stock-stores'}}
            output = io.StringIO()
            with patch.object(sys, 'argv', ['helper', str(base)]), \
                 patch.object(sys, 'stdin', io.StringIO(json.dumps(payload))), \
                 patch.object(wrapper.importlib.util, 'spec_from_file_location', return_value=spec), \
                 patch.object(wrapper.importlib.util, 'module_from_spec', return_value=helper), \
                 patch.object(wrapper, 'operate', side_effect=operate), \
                 patch.object(wrapper, 'evaluate', return_value={'done': True, 'value': {'status': 200}}), \
                 patch.object(helper, 'ensure_safari', return_value='99'), \
                 patch.object(helper, 'safari_pid', side_effect=safari_pid), \
                 patch.object(helper, 'apple', side_effect=apple), contextlib.redirect_stdout(output):
                if reappears:
                    with self.assertRaisesRegex(RuntimeError, 'Window ID reappeared') as raised:
                        wrapper.main()
                    self.assertEqual(raised.exception.safari_stage, 'stop')
                    self.assertEqual(raised.exception.safari_cleanup, 'failed')
                else:
                    wrapper.main()

            self.assertEqual(commands, ['start', 'navigate'])
            self.assertEqual(len(owned), 3)
            self.assertEqual(trace.count(('close', 123)), 1)
            after_close = trace[trace.index(('close', 123)) + 1:]
            events = [event for event in after_close if event[0] != 'pid']
            self.assertEqual(events[:2], [('inventory', '123, 456'), ('status', 'window-absent')])
            for index, event in enumerate(after_close):
                if event[0] == 'inventory':
                    self.assertEqual(after_close[index - 1], ('pid', '99'))
                    self.assertEqual(after_close[index + 1], ('pid', '99'))
            self.assertEqual({file: identity(file) for file in foreign}, foreign)
            self.assertIn(456, windows)
            if reappears:
                self.assertEqual(events[2:], [('inventory', '123, 456')])
                self.assertEqual(output.getvalue(), '')
                self.assertEqual({file: identity(file) for file in owned}, owned)
                self.assertEqual(json.loads(marker.read_bytes()), {'version': 1, 'safari_pid': '99', 'window_id': 123})
            else:
                self.assertEqual(events[2:], [('inventory', '456')] * 3)
                self.assertEqual(json.loads(output.getvalue()), {'status': 200})
                self.assertEqual(windows, {456})
                self.assertFalse(any(file.exists() for file in (*owned, marker)))

    def test_real_helper_binds_all_three_retirement_proofs(self):
        for kind, proof in (
            ('same-pid', 'window-absent'),
            ('opening', 'opening-closed'),
            ('restart', 'safari-restarted'),
        ):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as temp:
                root = Path(temp).resolve()
                record, lock, slot, marker, foreign_global = prepare(root, kind)
                original = record.read_bytes()
                helper = candidate(root)
                scripts = []
                real_resume = helper.resume_retired_window
                evidence = []

                def apple(script):
                    scripts.append(script)
                    if kind == 'same-pid':
                        self.assertIn('get id of every window', script)
                        return '456'
                    self.assertEqual(kind, 'opening')
                    self.assertIn(NONCE, script)
                    self.assertIn('close w', script)
                    return 'closed'

                def resume(path, parent_fd):
                    evidence.append(json.loads(marker.read_text()))
                    return real_resume(path, parent_fd)

                with patch.object(wrapper.os, 'kill', side_effect=ProcessLookupError), \
                     patch.object(helper, 'safari_pid', return_value='99'), \
                     patch.object(helper, 'apple', side_effect=apple), \
                     patch.object(helper, 'resume_retired_window', side_effect=resume):
                    wrapper.retire_restarted_sessions(helper, root, '99')
                self.assertEqual(len(scripts), {'same-pid': 2, 'opening': 1, 'restart': 0}[kind])
                self.assertEqual(len(evidence), 1)
                journal = evidence[0]
                self.assertEqual(journal['proof'], proof)
                self.assertEqual(journal['record'], record.name)
                self.assertEqual(journal['archive']['hash'], hashlib.sha256(original).hexdigest())
                archive = root / 'retired-safari-sessions' / journal['archive']['name']
                self.assertEqual(archive.read_bytes(), original)
                self.assertFalse(any(path.exists() for path in (record, lock, slot, marker)))
                self.assertEqual(foreign_global.read_text(), str(root / 'foreign-session.json'))

    def test_real_helper_refuses_unverified_opening_slot_before_nonce(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            record, lock, slot, marker, _ = prepare(root, 'opening')
            private(slot, json.dumps({'session': str(root / 'foreign-session.json')}))
            before = {path: path.read_bytes() for path in (record, lock, slot)}
            helper = candidate(root)
            with patch.object(wrapper.os, 'kill', side_effect=ProcessLookupError), \
                 patch.object(helper, 'safari_pid', return_value='99'), \
                 patch.object(helper, 'apple', side_effect=AssertionError('must not send nonce')):
                with self.assertRaisesRegex(RuntimeError, 'Slot owner mismatch'):
                    wrapper.retire_restarted_sessions(helper, root, '99')
            self.assertEqual({path: path.read_bytes() for path in before}, before)
            self.assertFalse(marker.exists())
            self.assertFalse((root / 'retired-safari-sessions').exists())

    def test_actual_process_kill_resumes_without_replaying_nonce(self):
        script = (
            'import runpy, sys; '
            'ns = runpy.run_path(sys.argv[1]); '
            'ns["kill_mid_retirement"](sys.argv[2], sys.argv[3])'
        )
        for boundary in ('slot-returned', 'marker-only'):
            with self.subTest(boundary=boundary), tempfile.TemporaryDirectory() as temp:
                root = Path(temp).resolve()
                record, lock, slot, marker, _ = prepare(root, 'opening')
                original = record.read_bytes()
                child = subprocess.run(
                    [sys.executable, '-I', '-B', '-c', script, __file__, str(root), boundary],
                    capture_output=True, text=True, timeout=10,
                )
                self.assertEqual(child.returncode, -signal.SIGKILL, child.stderr)
                self.assertTrue(marker.exists())
                self.assertFalse(slot.exists())
                self.assertEqual(record.exists(), boundary == 'slot-returned')
                self.assertEqual(lock.exists(), boundary == 'slot-returned')
                helper = candidate(root)
                with patch.object(wrapper.os, 'kill', side_effect=ProcessLookupError), \
                     patch.object(helper, 'safari_pid', side_effect=AssertionError('must not query PID')), \
                     patch.object(helper, 'apple', side_effect=AssertionError('must not replay nonce')):
                    wrapper.retire_restarted_sessions(helper, root, '99')
                self.assertFalse(any(path.exists() for path in (record, lock, slot, marker)))
                archives = list((root / 'retired-safari-sessions').glob('*.json'))
                self.assertEqual(len(archives), 1)
                self.assertEqual(archives[0].read_bytes(), original)

    def test_kill_after_opening_close_before_confirmation_preserves_ambiguous_record(self):
        script = ('import runpy, sys; ns = runpy.run_path(sys.argv[1]); '
                  'ns["kill_mid_retirement"](sys.argv[2], "after-nonce-before-journal")')
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            record, lock, slot, marker, foreign_global = prepare(root, 'opening')
            before = {path: path.read_bytes() for path in (record, lock, slot, foreign_global)}
            child = subprocess.run([sys.executable, '-I', '-B', '-c', script, __file__, str(root)],
                                   capture_output=True, text=True, timeout=10)
            self.assertEqual(child.returncode, -signal.SIGKILL, child.stderr)
            self.assertFalse(marker.exists())
            self.assertEqual({path: path.read_bytes() for path in before}, before)
            helper = candidate(root)
            with patch.object(wrapper.os, 'kill', side_effect=ProcessLookupError), \
                 patch.object(helper, 'safari_pid', return_value='99'), \
                 patch.object(helper, 'apple', return_value='absent'):
                with self.assertRaisesRegex(RuntimeError, 'unresolved-opening-window'):
                    wrapper.retire_restarted_sessions(helper, root, '99')
            self.assertEqual({path: path.read_bytes() for path in before}, before)
            self.assertFalse(marker.exists())
            archives = list((root / 'retired-safari-sessions').glob('*.json'))
            self.assertEqual(len(archives), 1)
            self.assertEqual(archives[0].read_bytes(), before[record])


def kill_mid_retirement(location, boundary):
    root = Path(location)
    session = root / SESSION_NAME
    record = session.with_name(session.name + '.opening.json')
    marker = session.with_name(session.name + '.retirement-confirmed.json')
    slot_dir = root / 'registry/window-slots'
    slot_directory = slot_dir.stat()
    helper = candidate(root)
    helper.safari_pid = lambda: '99'
    helper.apple = lambda script: 'closed' if NONCE in script else ''
    real_kill = os.kill
    real_fsync = os.fsync
    if boundary == 'after-nonce-before-journal':
        helper.confirm_retired_window = lambda *_args, **_kwargs: real_kill(os.getpid(), signal.SIGKILL)

    def interrupt(fd):
        real_fsync(fd)
        info = os.fstat(fd)
        after_slot = (info.st_dev, info.st_ino) == (slot_directory.st_dev, slot_directory.st_ino)
        if ((boundary == 'slot-returned' and after_slot)
                or (boundary == 'marker-only' and marker.exists() and not record.exists())):
            real_kill(os.getpid(), signal.SIGKILL)

    with patch.object(wrapper.os, 'kill', side_effect=ProcessLookupError), \
         patch.object(os, 'fsync', side_effect=interrupt):
        wrapper.retire_restarted_sessions(helper, root, '99')


if __name__ == '__main__':
    unittest.main()
