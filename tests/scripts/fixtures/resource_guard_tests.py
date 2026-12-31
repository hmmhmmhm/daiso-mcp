"""자원 보호의 한도·잠금·소유 프로세스 종료 회귀."""
import ctypes
import errno
import importlib.util
from pathlib import Path
from contextlib import contextmanager, nullcontext
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[3]
SPEC = importlib.util.spec_from_file_location('resource_guard', ROOT / 'scripts/ops/resource-guard.py')
guard = importlib.util.module_from_spec(SPEC)


class GuardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        SPEC.loader.exec_module(guard)

    def setUp(self):
        silent = patch.object(guard, 'emit')
        silent.start()
        self.addCleanup(silent.stop)

    def test_start_and_runtime_thresholds(self):
        self.assertIsNone(guard.reason({'freePercent': 40, 'cpuPercent': 10, 'browsers': 1}, True))
        self.assertEqual(guard.reason({'freePercent': 19, 'cpuPercent': 10, 'browsers': 1}, True), 'memory')
        self.assertEqual(guard.reason({'freePercent': 11, 'cpuPercent': 10, 'browsers': 1}), 'memory')
        self.assertIsNone(guard.reason({'freePercent': 19, 'cpuPercent': 10, 'browsers': 1}))
        self.assertEqual(guard.reason({'freePercent': 40, 'cpuPercent': 91, 'browsers': 1}), 'cpu')
        self.assertEqual(guard.reason({'freePercent': 40, 'cpuPercent': 10, 'browsers': 3}), 'browsers')

    def test_chrome_helpers_do_not_count_as_browsers(self):
        rows = ' 10 1 50 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n 2 10 50 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper\n 3 1 0 /tmp/chrome-headless-shell\n 4 1 0 /tmp/Google Chrome for Testing\n 5 4 0 /tmp/chrome\n 6 5 0 /tmp/chrome\n'
        self.assertEqual(guard.parse_processes(rows, 4), (25, 3))

    def test_missing_or_malformed_measurement_fails_closed(self):
        with self.assertRaises(ValueError):
            guard.parse_processes('broken', 4)
        with self.assertRaises(ValueError):
            guard.parse_memory('not a measurement')
        self.assertEqual(guard.parse_memory('System-wide memory free percentage: 42%'), 42)

    def test_status_failure_reports_only_source_and_reason(self):
        with patch.object(sys, 'platform', 'darwin'), patch.object(
                subprocess, 'check_output', return_value='System-wide memory free percentage: 50%'), patch.object(
                guard, 'darwin_cpu_percent', side_effect=TimeoutError('private-data')):
            self.assertEqual(guard.main(['--status']), 75)
            guard.emit.assert_called_once_with(
                'observation-failed', phase='status', source='host_statistics', reason='timeout')

    def test_start_failure_does_not_spawn_child(self):
        with patch.object(guard, 'lease', return_value=nullcontext()), patch.object(
                sys, 'platform', 'darwin'), patch.object(
                subprocess, 'check_output', return_value='invalid'), patch.object(
                subprocess, 'Popen') as spawn:
            self.assertEqual(guard.main(['--', 'never-run']), 75)
            spawn.assert_not_called()
            guard.emit.assert_called_once_with(
                'observation-failed', phase='start', source='memory_pressure', reason='ValueError')

    def test_process_names_preserve_long_browser_names(self):
        names = [b'Google Chrome', b'Google Chrome Helper', b'Google Chrome for Testing',
                 b'Google Chrome Canary', b'chrome-headless-shell', b'chrome']
        def collect(pids, size):
            for i in range(len(names)):
                pids[i] = i + 1
            return len(names)
        def info(pid, flavor, arg, target, size):
            self.assertEqual(flavor, 13)
            self.assertEqual(size, 64)
            row = ctypes.cast(target, ctypes.POINTER(guard.ShortProcessInfo)).contents
            row.pid = pid
            row.parent = 1 if pid == 6 else 0
            row.name = names[pid - 1][:15]
            return size
        with patch.object(sys, 'platform', 'darwin'), patch.object(
                subprocess, 'check_output', return_value='System-wide memory free percentage: 35%'), patch.object(
                guard, 'darwin_cpu_percent', return_value=15), patch.object(ctypes, 'CDLL') as library:
            library.return_value.proc_listallpids.side_effect = collect
            library.return_value.proc_pidinfo.side_effect = info
            self.assertEqual(guard.snapshot(), {'freePercent': 35, 'cpuPercent': 15, 'browsers': 4})

    def test_macos_cleanup_ignores_only_zombies_in_the_owned_group(self):
        owned = Mock(pid=111)
        owned.poll.return_value = 0
        rows = [(112, 1, 111, 5, b'node'), (202, 1, 201, 2, b'other')]
        with patch.object(sys, 'platform', 'darwin'), patch.object(
                guard, 'darwin_processes', return_value=rows), patch.object(
                guard.os, 'killpg', side_effect=PermissionError) as send, patch.object(
                subprocess, 'check_output') as ps:
            guard.stop(owned)
            self.assertEqual([args.args[0] for args in send.call_args_list], [111, 111])
            rows.append((113, 111, 111, 2, b'node'))
            with self.assertRaises(PermissionError):
                guard.stop(owned)
            ps.assert_not_called()

    def test_process_group_observation_requires_complete_rows(self):
        with patch.object(sys, 'platform', 'linux'), patch.object(
                subprocess, 'check_output', side_effect=[
                    '10 Z+\n20 S+\n', '10 R\n', '', '10\n']):
            self.assertFalse(guard.group_has_live_members(10))
            self.assertTrue(guard.group_has_live_members(10))
            for _ in range(2):
                with self.assertRaises(ValueError):
                    guard.group_has_live_members(10)

    def test_partial_browser_readings_are_rejected(self):
        with patch.object(ctypes, 'CDLL') as library:
            lib = library.return_value
            for n in [0, 65536]:
                lib.proc_listallpids.return_value = n
                with self.assertRaises(ValueError):
                    guard.darwin_browser_count()
            lib.proc_listallpids.return_value = 1
            lib.proc_pidinfo.return_value = 0
            with self.assertRaises(ValueError):
                guard.darwin_browser_count()
            with patch.object(ctypes, 'get_errno', return_value=errno.ESRCH):
                with self.assertRaises(ValueError):
                    guard.darwin_browser_count()
            with patch.object(guard.time, 'monotonic', side_effect=[1, 5]):
                with self.assertRaises(TimeoutError):
                    guard.darwin_browser_count()

    def test_cpu_uses_one_interval_including_nice_time(self):
        # 1000개 틱 중 시스템 500개, 사용자 300개, 낮은 우선순위 30개, 유휴 170개
        before = (100000, 120000, 500000, 500)
        after = (100300, 120500, 500170, 530)
        with patch.object(guard.time, 'sleep') as pause, patch.object(
                guard, 'darwin_ticks', side_effect=[before, after]):
            self.assertEqual(guard.darwin_cpu_percent(), 83)
            pause.assert_called_once_with(1)

    def test_invalid_cpu_counters_or_late_sample_are_not_ready(self):
        before = (100, 100, 100, 100)
        for after in (before, (101, 99, 100, 120), (120, 110, 110)):
            with patch.object(guard.time, 'sleep'), patch.object(
                    guard, 'darwin_ticks', side_effect=[before, after]), self.assertRaises(ValueError):
                guard.darwin_cpu_percent()
        with patch.object(guard.time, 'monotonic', side_effect=[10, 13]), patch.object(
                guard.time, 'sleep'), patch.object(
                guard, 'darwin_ticks', return_value=before), self.assertRaises(TimeoutError):
            guard.darwin_cpu_percent()

    @unittest.skipUnless(sys.platform == 'darwin', 'macOS 시스템 관측')
    def test_macos_cpu_snapshot_is_a_complete_read(self):
        values = guard.darwin_ticks()
        self.assertEqual(len(values), 4)
        self.assertGreater(sum(values), 0)

    def test_linux_snapshot_still_measures_process_cpu_and_browser_parents(self):
        with patch.object(sys, 'platform', 'linux'), patch.object(
                Path, 'read_text', return_value='MemTotal: 200\nMemAvailable: 50'), patch.object(
                guard.os, 'cpu_count', return_value=2), patch.object(
                subprocess, 'check_output', return_value='1 0 70 chrome\n2 1 20 chrome'):
            self.assertEqual(guard.snapshot(), {'freePercent': 25, 'cpuPercent': 45, 'browsers': 1})

    def test_missing_or_impossible_linux_memory_never_counts_as_ready(self):
        with patch.object(sys, 'platform', 'linux'):
            for raw in ['MemTotal: 123', 'MemTotal: 0\nMemAvailable: 1',
                        'MemTotal: 500\nMemAvailable: 700']:
                with patch.object(Path, 'read_text', return_value=raw):
                    self.assertEqual(guard.main(['--status']), 75)

    def test_only_one_guard_can_hold_lock(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'lock'
            with guard.lease(path):
                child = subprocess.run([sys.executable, '-c',
                    "import runpy,sys; g=runpy.run_path(sys.argv[1]); c=g['lease'](sys.argv[2]); c.__enter__()",
                    str(ROOT / 'scripts/ops/resource-guard.py'), str(path)], capture_output=True)
                self.assertNotEqual(child.returncode, 0)
                self.assertIn(b'BlockingIOError', child.stderr)
            with guard.lease(path):
                pass

    def test_observation_failure_and_pressure_stop_owned_child(self):
        for snapshot in [lambda: (_ for _ in ()).throw(ValueError('probe failed')),
                         lambda: {'freePercent': 5, 'cpuPercent': 0, 'browsers': 0}]:
            child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'], start_new_session=True)
            self.assertEqual(guard.watch(child, snapshot, interval=0.01), 75)
            self.assertIsNotNone(child.poll())

    def test_success_keeps_exit_code(self):
        child = subprocess.Popen([sys.executable, '-c', 'raise SystemExit(7)'], start_new_session=True)
        self.assertEqual(guard.watch(child, lambda: {'freePercent': 50, 'cpuPercent': 0, 'browsers': 0}, interval=0.01), 7)

    def test_refusal_does_not_start_command(self):
        with patch.object(guard, 'snapshot', return_value={'freePercent': 5, 'cpuPercent': 0, 'browsers': 0}), \
                patch.object(guard, 'lease', return_value=nullcontext()), \
                patch.object(guard.subprocess, 'Popen') as spawn:
            self.assertEqual(guard.main(['--', 'never-run']), 75)
            spawn.assert_not_called()

    def test_wait_is_opt_in_and_revalidates_under_the_lock(self):
        ready = {'freePercent': 20, 'cpuPercent': 85, 'browsers': 2}
        busy = dict(ready, cpuPercent=86)
        with patch.dict(guard.os.environ, DAISO_RESOURCE_WAIT_SECONDS='90'), patch.object(
                guard, 'snapshot', side_effect=[busy, ready, ready]), patch.object(
                guard.time, 'sleep') as pause, patch.object(
                guard, 'lease', return_value=nullcontext()) as lease, patch.object(
                guard.subprocess, 'Popen') as spawn, patch.object(guard, 'watch', return_value=75):
            self.assertEqual(guard.main(['--', 'sample']), 75)
            lease.assert_called_once()
            pause.assert_called_once_with(2)
            spawn.assert_called_once()
            self.assertNotIn('DAISO_RESOURCE_WAIT_SECONDS', spawn.call_args.kwargs['env'])
        with patch.dict(guard.os.environ, DAISO_RESOURCE_WAIT_SECONDS='30'), patch.object(
                guard.time, 'monotonic', side_effect=[0, 1, 30]), patch.object(
                guard, 'snapshot', side_effect=[ready, busy]), patch.object(
                guard, 'lease', return_value=nullcontext()), patch.object(
                guard.subprocess, 'Popen') as spawn:
            self.assertEqual(guard.main(['--', 'never-run']), 75)
            spawn.assert_not_called()

    def test_pressure_under_lock_releases_lease_before_waiting(self):
        ready = {'freePercent': 20, 'cpuPercent': 85, 'browsers': 2}
        held = False

        @contextmanager
        def lease(_):
            nonlocal held
            held = True
            try:
                yield
            finally:
                held = False

        for busy in [dict(ready, cpuPercent=86), dict(ready, freePercent=19)]:
            with patch.dict(guard.os.environ, DAISO_RESOURCE_WAIT_SECONDS='30'), patch.object(
                    guard, 'snapshot', side_effect=[ready, busy, ready, ready]), patch.object(
                    guard.time, 'monotonic', side_effect=[0, 26, 28.5, 29, 29.5]), patch.object(
                    guard.time, 'sleep', side_effect=lambda _: self.assertFalse(held)) as pause, patch.object(
                    guard, 'lease', lease), patch.object(guard.subprocess, 'Popen') as spawn, patch.object(
                    guard, 'watch', return_value=75):
                self.assertEqual(guard.main(['--', 'sample']), 75)
                pause.assert_called_once_with(1.5)
                spawn.assert_called_once()
                self.assertFalse(held)

    def test_second_observation_does_not_extend_deadline_or_allow_extra_browsers(self):
        ready = {'freePercent': 20, 'cpuPercent': 85, 'browsers': 2}
        for value, now in [(dict(ready, browsers=3), 2), (ready, 30)]:
            with patch.dict(guard.os.environ, DAISO_RESOURCE_WAIT_SECONDS='30'), patch.object(
                    guard, 'snapshot', side_effect=[ready, value]), patch.object(
                    guard.time, 'monotonic', side_effect=[0, 1, now]), patch.object(
                    guard, 'lease', return_value=nullcontext()), patch.object(
                    guard.time, 'sleep') as pause, patch.object(guard.subprocess, 'Popen') as spawn:
                self.assertEqual(guard.main(['--', 'never-run']), 75)
                pause.assert_not_called()
                spawn.assert_not_called()

    def test_wait_deadline_browser_and_observation_failures_never_launch(self):
        busy = {'freePercent': 19, 'cpuPercent': 10, 'browsers': 1}
        for seconds, value, ticks in [('2', busy, [0, 2]), ('30', dict(busy, browsers=3), [0, 1]),
                                      ('-1', busy, []), ('bad', busy, [])]:
            with patch.dict(guard.os.environ, DAISO_RESOURCE_WAIT_SECONDS=seconds), patch.object(
                    guard.time, 'monotonic', side_effect=ticks), patch.object(
                    guard, 'snapshot', return_value=value), patch.object(
                    guard, 'lease') as lease, patch.object(guard.subprocess, 'Popen') as spawn:
                self.assertEqual(guard.main(['--', 'never-run']), 75)
                spawn.assert_not_called()
                lease.assert_not_called()
        with patch.dict(guard.os.environ, DAISO_RESOURCE_WAIT_SECONDS='30'), patch.object(
                guard, 'snapshot', side_effect=guard.ObservationFailure('libproc', TimeoutError())), patch.object(
                guard, 'lease') as lease:
            self.assertEqual(guard.main(['--', 'never-run']), 75)
            lease.assert_not_called()

    def test_browser_limit_and_sustained_cpu_stop_child(self):
        for value, expected in [({'freePercent': 50, 'cpuPercent': 0, 'browsers': 3}, 3),
                                ({'freePercent': 50, 'cpuPercent': 95, 'browsers': 0}, 15)]:
            child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'], start_new_session=True)
            calls = []
            def probe():
                calls.append(True)
                return value
            self.assertEqual(guard.watch(child, probe, interval=0.001), 75)
            self.assertEqual(len(calls), expected)

    def test_symlink_lock_is_refused(self):
        with tempfile.TemporaryDirectory() as d:
            target = Path(d) / 'target'
            target.write_text('preserve')
            link = Path(d) / 'link'
            link.symlink_to(target)
            with self.assertRaises(OSError):
                with guard.lease(link):
                    self.fail('symlink accepted')
            self.assertEqual(target.read_text(), 'preserve')

    def test_changing_memory_reason_does_not_reset_browser_streak(self):
        child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'], start_new_session=True)
        values = iter([{'freePercent': free, 'cpuPercent': 0, 'browsers': 3} for free in [11, 13, 11]])
        self.assertEqual(guard.watch(child, lambda: next(values), interval=0.001), 75)
        guard.emit.assert_any_call('stopped', reason='browsers', freePercent=11, cpuPercent=0, browsers=3)

    def test_interruption_reaps_child(self):
        child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'], start_new_session=True)
        with self.assertRaises(KeyboardInterrupt):
            guard.watch(child, lambda: (_ for _ in ()).throw(KeyboardInterrupt()), interval=0.001)
        self.assertIsNotNone(child.poll())

    def test_stop_waits_for_group_exit_without_resending_signals(self):
        owned = Mock(pid=111)
        owned.poll.return_value = 0
        with patch.object(guard.os, 'killpg') as send, patch.object(
                guard, 'group_has_live_members', side_effect=[True, False]) as live, patch.object(
                guard.time, 'sleep') as pause:
            guard.stop(owned)
            self.assertEqual([args.args for args in live.call_args_list], [(111,), (111,)])
            pause.assert_called_once_with(0.05)
            self.assertEqual(send.call_count, 2)

    def test_stop_fails_if_group_stays_alive(self):
        owned = Mock(pid=111)
        owned.poll.return_value = 0
        with patch.object(guard.os, 'killpg'), patch.object(
                guard, 'group_has_live_members', return_value=True), patch.object(
                guard.time, 'monotonic', side_effect=[1, 4]):
            with self.assertRaises(TimeoutError):
                guard.stop(owned)

    def test_normal_exit_reaps_remaining_owned_descendant(self):
        with tempfile.TemporaryDirectory() as d:
            pidfile = Path(d) / 'child.pid'
            script = "import subprocess,sys; p=subprocess.Popen([sys.executable,'-c','import time; time.sleep(30)']); open(sys.argv[1],'w').write(str(p.pid))"
            child = subprocess.Popen([sys.executable, '-c', script, str(pidfile)], start_new_session=True)
            self.assertEqual(guard.watch(child, lambda: {'freePercent': 50, 'cpuPercent': 0, 'browsers': 0}, interval=0.01), 0)
            pid = int(pidfile.read_text())
            if sys.platform == 'darwin':
                self.assertFalse(any(p == pid and state != 5
                                     for p, _, _, state, _ in guard.darwin_processes()))
            else:
                result = subprocess.run(['ps', '-p', str(pid), '-o', 'stat='], capture_output=True, text=True)
                self.assertTrue(result.returncode != 0 or result.stdout.strip().startswith('Z'))


if __name__ == '__main__':
    unittest.main()
