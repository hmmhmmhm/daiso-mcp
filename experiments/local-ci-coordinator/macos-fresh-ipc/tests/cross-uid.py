import contextlib
import grp
import json
import os
from pathlib import Path
import plistlib
import pwd
import shutil
import socket
import stat
import subprocess
import sys
import time

RELAY, OWNER, GROUP = "candidate-relay", "candidate-owner", "candidate-ipc"
INSTALL = Path("/Library/Application Support/CandidateFreshIntake")
FRONT = INSTALL / "front"
HOME_ROOT = Path("/Users/candidate-owner")
BACK = HOME_ROOT / "Library/Application Support/CandidateFreshIntake/owner.sock"
SOCK = FRONT / "owner-bridge.sock"
BINARY = INSTALL / "bin/fresh-ipc"
REPLY = b'{"status":"reconciled"}'


def ds(*args):
    subprocess.run(("/usr/bin/dscl", ".", *args), check=True, stdout=subprocess.DEVNULL, timeout=10)


def chmod(*args):
    subprocess.run(("/bin/chmod", *map(str, args)), check=True, timeout=5)


def stop(process):
    if process.poll() is None:
        process.kill()
    process.wait(timeout=5)


def wait_socket(path, process, mode):
    end = time.monotonic() + 5
    while time.monotonic() < end:
        if process.poll() is not None:
            raise RuntimeError("fixture exited before socket readiness")
        if path.is_socket() and stat.S_IMODE(path.lstat().st_mode) == mode:
            return
        time.sleep(0.02)
    raise TimeoutError("socket readiness")


def read_frame(sock):
    data = bytearray()
    while True:
        part = sock.recv(4097 - len(data))
        if not part:
            return bytes(data)
        data.extend(part)
        if len(data) > 4096:
            raise RuntimeError("oversized frame")


def backend():
    with socket.socket(socket.AF_UNIX) as server:
        server.bind(str(BACK))
        BACK.chmod(0o600)
        server.listen()
        server.settimeout(12)
        conn, _ = server.accept()
        with conn:
            conn.settimeout(5)
            forwarded = read_frame(conn)
            conn.sendall(REPLY)
            conn.shutdown(socket.SHUT_WR)
        # Return the exact received bytes to the root test orchestrator.
        sys.stdout.buffer.write(forwarded)


def exchange(signer):
    # This parent and the production client both run as the relay UID.
    socket_path = "control.sock"
    with socket.socket(socket.AF_UNIX) as listener, socket.socket(socket.AF_UNIX) as relay:
        listener.bind(socket_path)
        listener.listen(1)
        relay.settimeout(6)
        relay.connect(socket_path)
        passed, _ = listener.accept()
        with passed:
            pid = os.fork()
            if pid == 0:
                try:
                    os.dup2(passed.fileno(), 3, inheritable=True)
                    os.closerange(4, 256)
                    os.execv(str(BINARY), [str(BINARY), "client"])
                finally:
                    os._exit(1)
        try:
            frame = subprocess.check_output([signer], timeout=3)
            relay.sendall(frame)
            relay.shutdown(socket.SHUT_WR)
            if read_frame(relay) != REPLY:
                raise RuntimeError("production client did not relay the result")
            _, status = os.waitpid(pid, 0)
            pid = None
            if status != 0:
                raise RuntimeError("production client failed")
            sys.stdout.buffer.write(frame)
        finally:
            if pid is not None:
                with contextlib.suppress(ProcessLookupError):
                    os.kill(pid, 9)
                os.waitpid(pid, 0)


def wrong_front_peer():
    # Owner shares the socket group, so the connection reaches getpeereid.
    with socket.socket(socket.AF_UNIX) as sock:
        sock.settimeout(2)
        sock.connect(str(SOCK))
        if sock.recv(1) != b"":
            raise RuntimeError("wrong frontend peer was admitted")


def run(work, script):
    assert sys.platform == "darwin" and os.getuid() == 0 and os.environ.get("GITHUB_ACTIONS") == "true"
    assert os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
    assert os.environ.get("RUNNER_ARCH") == "ARM64"
    relay_dir = HOME_ROOT.parent / "candidate-fresh-launcher"
    assert not any(os.path.lexists(path) for path in (INSTALL, FRONT, HOME_ROOT, relay_dir))
    # Read the old mapping's final shared ancestor for diagnosis only.
    old_runtime = Path("/private/var/run")
    try:
        before = old_runtime.lstat()
        canonical = old_runtime.resolve(strict=True)
        if canonical == old_runtime and stat.S_ISDIR(before.st_mode):
            after = old_runtime.lstat()
            if (before.st_dev, before.st_ino, before.st_mode) == (after.st_dev, after.st_ino, after.st_mode):
                print(f"old-runtime-ancestor-writable={bool(after.st_mode & 0o022)}", flush=True)
    except (OSError, RuntimeError):
        pass  # The diagnostic does not gate the new fixture paths.
    for prefix in (INSTALL.parent, HOME_ROOT.parent):
        for directory in (*prefix.parents, prefix):
            info = directory.lstat()
            if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
                raise RuntimeError("fixture root ancestry is not root-owned and non-writable")
    users = pwd.getpwall()
    groups = grp.getgrall()
    assert not {RELAY, OWNER} & {user.pw_name for user in users}
    assert GROUP not in {group.gr_name for group in groups}
    reserved = {user.pw_uid for user in users} | {group.gr_gid for group in groups}
    relay, owner, group = [n for n in range(470, 500) if n not in reserved][:3]

    with contextlib.ExitStack() as cleanup:
        ds("-create", f"/Groups/{GROUP}")
        cleanup.callback(ds, "-delete", f"/Groups/{GROUP}")
        ds("-create", f"/Groups/{GROUP}", "PrimaryGroupID", str(group))
        for account, uid in ((RELAY, relay), (OWNER, owner)):
            record = f"/Users/{account}"
            ds("-create", record)
            cleanup.callback(ds, "-delete", record)
            ds("-create", record, "UniqueID", str(uid))
            ds("-create", record, "PrimaryGroupID", str(group))
            ds("-create", record, "UserShell", "/usr/bin/false")
            ds("-create", record, "NFSHomeDirectory", str(HOME_ROOT) if uid == owner else "/var/empty")
        for path in (INSTALL, FRONT, HOME_ROOT):
            path.mkdir(mode=0o700)
            cleanup.callback(shutil.rmtree, path)
            chmod("-N", path)
        INSTALL.chmod(0o755)
        (INSTALL / "bin").mkdir(mode=0o755)
        shutil.copyfile(work / "fresh-ipc", BINARY)
        BINARY.chmod(0o755)
        os.chown(FRONT, owner, group)
        FRONT.chmod(0o710)
        BACK.parent.mkdir(parents=True, mode=0o700)
        for directory in (HOME_ROOT, HOME_ROOT / "Library", BACK.parent.parent, BACK.parent):
            os.chown(directory, owner, group)
            directory.chmod(0o700)
        signer = INSTALL / "bin/recovery-packet"
        shutil.copyfile(work / signer.name, signer)
        signer.chmod(0o755)
        peer_probe = INSTALL / "bin/transport-test"
        shutil.copyfile(work / peer_probe.name, peer_probe)
        peer_probe.chmod(0o755)
        fixture = INSTALL / "fixture.py"
        shutil.copyfile(script, fixture)
        fixture.chmod(0o644)
        config = INSTALL / "ipc-policy.json"
        config.write_text(json.dumps(dict(relayUid=relay, ownerUid=owner, groupGid=group, front=str(SOCK), backend=str(BACK))))
        keys = INSTALL / "owner-policy.json"
        keys.write_bytes(subprocess.check_output([str(signer), "keys"], timeout=3))
        config.chmod(0o644)
        keys.chmod(0o644)
        # Place the relay control socket in a directory that relay owns.
        relay_dir.mkdir(mode=0o700)
        cleanup.callback(shutil.rmtree, relay_dir)
        os.chown(relay_dir, relay, group)

        def launch(uid, *argv, **kwargs):
            return subprocess.Popen(argv, user=uid, group=group, extra_groups=[], **kwargs)

        def role(uid, mode, *args, **kwargs):
            return launch(uid, sys.executable, "-I", str(fixture), mode, *args, **kwargs)

        def refused(expected_stage):
            with launch(owner, str(BINARY), "serve", stderr=subprocess.PIPE) as process:
                try:
                    _, errors = process.communicate(timeout=3)
                finally:
                    stop(process)
                lines = errors.splitlines()
                if len(lines) != 2 or not lines[0].startswith(f"ipc-stage={expected_stage} ".encode("ascii")):
                    # Report only the broker's expected static diagnostic form.
                    if lines and lines[0].startswith(b"ipc-stage="):
                        print(lines[0].decode("ascii"), file=sys.stderr)
                    raise RuntimeError("broker rejection did not reach the expected stage")
                assert process.returncode == 1 and lines[1] == b"Fresh IPC unavailable" and not SOCK.exists()

        owner_fixture = role(owner, "backend", stdout=subprocess.PIPE)
        cleanup.callback(stop, owner_fixture)
        wait_socket(BACK, owner_fixture, 0o600)
        chmod("+a", f"user:{RELAY} allow read", config)
        refused("policy")
        chmod("-N", config)
        config.rename(config.with_suffix(".original"))
        config.symlink_to(config.with_suffix(".original"))
        refused("policy")
        config.unlink()
        config.with_suffix(".original").rename(config)
        # The endpoint remains the same valid 0600 socket. Only a fixture-owned
        # directory in its ancestry changes, and the normal checks must fail.
        writable_ancestor = HOME_ROOT / "Library"
        socket_identity = BACK.lstat()
        writable_ancestor.chmod(0o720)
        try:
            refused("backendIdentity")
            observed = BACK.lstat()
            assert (observed.st_dev, observed.st_ino, observed.st_mode) == (
                socket_identity.st_dev, socket_identity.st_ino, socket_identity.st_mode
            )
        finally:
            writable_ancestor.chmod(0o700)
        front_before_bind = FRONT.lstat()
        broker = launch(owner, str(BINARY), "serve")
        cleanup.callback(stop, broker)
        wait_socket(SOCK, broker, 0o660)
        front_after_bind = FRONT.lstat()
        assert (front_before_bind.st_dev, front_before_bind.st_ino, front_before_bind.st_mode) == (
            front_after_bind.st_dev, front_after_bind.st_ino, front_after_bind.st_mode
        )
        print(f"front-entry-count-changed={front_before_bind.st_nlink != front_after_bind.st_nlink}", flush=True)
        wrong_peer = role(owner, "wrong")
        cleanup.callback(stop, wrong_peer)
        assert wrong_peer.wait(timeout=3) == 0
        request = role(relay, "exchange", str(signer), stdout=subprocess.PIPE, cwd=relay_dir)
        cleanup.callback(stop, request)
        original, _ = request.communicate(timeout=10)
        forwarded, _ = owner_fixture.communicate(timeout=5)
        assert request.returncode == owner_fixture.returncode == 0 and original and original == forwarded
        wrong_server = launch(relay, str(peer_probe), "reject-other-uid")
        cleanup.callback(stop, wrong_server)
        assert wrong_server.wait(timeout=4) == 0
        print("cross-UID recovery frame, wrong peers, policy ACL grant, symlink and writable ancestor checked")


if __name__ == "__main__":
    if sys.argv[1] == "backend":
        backend()
    elif sys.argv[1] == "wrong":
        wrong_front_peer()
    elif sys.argv[1] == "exchange":
        exchange(sys.argv[2])
    elif sys.argv[1] == "provision":
        run(Path(sys.argv[2]), Path(__file__))
    else:
        raise SystemExit(2)
