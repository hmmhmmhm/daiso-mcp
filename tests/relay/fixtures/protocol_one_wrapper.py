"""Frozen startup contract from the previous DAISO Safari wrapper.

The capability and opening-version checks below are copied verbatim from
oliveyoung-safari.py at cc612203b151a68c577ad5197b731dad3ef6b4f0.
The fixture takes a caller-provided module and continuation instead of loading
the installed helper or inspecting Safari. No repository history is needed
when running the test.
"""
from pathlib import Path


def start_check(helper, unresolved):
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
    return unresolved(helper)
