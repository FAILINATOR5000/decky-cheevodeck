"""Running a system binary from inside Decky's Python, without it exploding.

Always an argv list, never ``shell=True``, always a timeout, always keep
stderr. Nothing here may run on the asyncio loop; the caller hops to a thread
first.
"""

import os
import re
import selectors
import shutil
import signal
import subprocess
import time

import decky

from utils import child_owner


TIMEOUT_MARKER = "cheevodeck: timed out"
EXEC_MARKER = "cheevodeck: couldn't run the command"
CANCELLED_MARKER = "cheevodeck: cancelled"

CANCEL_POLL_SECONDS = 0.25


def system_env():
    """The environment a system binary needs, not the one this process inherited.

    Decky's Python is a PyInstaller bundle, and PyInstaller puts its own
    unpacked libraries on LD_LIBRARY_PATH so the frozen interpreter finds them.
    A child process inherits that, which means every system binary tries to
    load PyInstaller's bundled copies first, and they are older than what the
    system tools link against:

        systemd-escape: /tmp/_MEIhZfQs2/libcrypto.so.3: version
        `OPENSSL_3.4.0' not found (required by libsystemd-shared-257.7)

    PyInstaller stashes the real value in LD_LIBRARY_PATH_ORIG precisely so
    children can be handed it back. When there was no original the variable is
    dropped rather than emptied, since an empty LD_LIBRARY_PATH means "look in
    the current directory" to the loader.

    Nothing catches this off-device: the same code under system Python works
    fine, which is why it survives every test until it runs under Decky for
    real.
    """
    env = dict(os.environ)
    for key in ("LD_LIBRARY_PATH", "LD_PRELOAD"):
        original = env.pop(f"{key}_ORIG", None)
        if original:
            env[key] = original
        else:
            env.pop(key, None)
    return env


def run_command(argv, *, timeout, env=None, user=None, group=None, cancel=None, as_data_owner=False):
    """Run ``argv`` and return ``(returncode, stdout, stderr)``.

    ``env`` replaces the environment outright rather than adding to it. Left
        None it
    is ``system_env()``, which is what a plain system binary wants. Cheevo
        Check's
    flatpak call passes its own minimal dict instead, which keeps PyInstaller's
    LD_LIBRARY_PATH out by construction rather than by scrubbing.

    ``user`` and ``group`` drop the child to another account. The backend runs
        as
    root, and two things follow: root can't see a ``--user`` flatpak, and
        anything
    root writes into the user's config becomes root-owned and breaks the app
        that owns
    it. Running as ``deck`` fixes both at once.

    ``cancel`` is a ``threading.Event`` that kills the child when it is set.
        Left
    None, which is every caller but Cheevo Check's archive extraction, this
        runs
    exactly the code it always did. That matters: the SMB service's error
        taxonomy
    matches on the markers above, and none of it should have to care that a
        second
    caller wanted to interrupt things.
    """
    if as_data_owner:
        owner = child_owner()
        if owner is not None:
            user, group = owner
    extra_groups = [] if user is not None and os.geteuid() == 0 else None

    if cancel is not None:
        return _run_interruptible(
            argv,
            timeout=timeout,
            env=system_env() if env is None else env,
            user=user,
            group=group,
            extra_groups=extra_groups,
            cancel=cancel,
        )

    try:
        completed = subprocess.run(
            argv,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
            env=system_env() if env is None else env,
            user=user,
            group=group,
            extra_groups=extra_groups,
        )
    except subprocess.TimeoutExpired:
        return 124, "", f"{TIMEOUT_MARKER} after {timeout}s: {' '.join(argv)}"
    except OSError as exc:
        decky.logger.error("couldn't run %s (%s)", argv[0], exc)
        return 127, "", f"{EXEC_MARKER}: {exc}"
    return completed.returncode, completed.stdout or "", completed.stderr or ""


def _run_interruptible(argv, *, timeout, env, user, group, extra_groups, cancel):
    """run_command, but watching a cancel event while the child works.

    subprocess.run() blocks until the child exits and hands back no handle, so
    a cooperative cancel can't reach inside one. That is a problem when the
    child is 7z unpacking four gigabytes, because that is precisely when
    someone presses Stop. This polls instead.

    SIGKILL rather than a polite SIGTERM first: the only thing the child could
    tidy up is a half-written extraction, and the caller deletes that directory
    in a finally regardless. Asking nicely would just make stopping slower.
    """
    try:
        proc = subprocess.Popen(
            argv,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=env,
            user=user,
            group=group,
            extra_groups=extra_groups,
        )
    except OSError as exc:
        decky.logger.error("couldn't run %s (%s)", argv[0], exc)
        return 127, "", f"{EXEC_MARKER}: {exc}"

    deadline = time.monotonic() + timeout
    while True:
        try:
            out, err = proc.communicate(timeout=CANCEL_POLL_SECONDS)
        except subprocess.TimeoutExpired:
            if cancel.is_set():
                proc.kill()
                out, _ = proc.communicate()
                return 130, out or "", f"{CANCELLED_MARKER}: {' '.join(argv)}"
            if time.monotonic() >= deadline:
                proc.kill()
                out, _ = proc.communicate()
                return 124, out or "", f"{TIMEOUT_MARKER} after {timeout}s: {' '.join(argv)}"
            continue
        return proc.returncode, out or "", err or ""


SETPRIV = "/usr/bin/setpriv"
STALL_SECONDS = 300
_KEEP_STDOUT = 1 << 20
_KEEP_STDERR = 8192
_LINE_BREAKS = re.compile(rb"[\r\n\x08]+")
_KEEP_PENDING = 4096


def run_streamed(argv, *, cancel, on_line=None, watch=None, stall_seconds=STALL_SECONDS,
                 timeout=None, env=None, user=None, group=None, as_data_owner=False,
                 die_with_parent=True):
    if as_data_owner:
        owner = child_owner()
        if owner is not None:
            user, group = owner
    extra_groups = [] if user is not None and os.geteuid() == 0 else None
    if die_with_parent and os.path.exists(SETPRIV):
        search = (system_env() if env is None else env).get("PATH", os.defpath)
        if shutil.which(argv[0], path=search) is None:
            decky.logger.error("couldn't run %s (not found)", argv[0])
            return 127, "", f"{EXEC_MARKER}: {argv[0]} not found"
        argv = [SETPRIV, "--pdeathsig", "KILL", "--", *argv]
    try:
        proc = subprocess.Popen(
            argv,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=system_env() if env is None else env,
            user=user,
            group=group,
            extra_groups=extra_groups,
            start_new_session=True,
            close_fds=True,
        )
    except OSError as exc:
        decky.logger.error("couldn't run %s (%s)", argv[0], exc)
        return 127, "", f"{EXEC_MARKER}: {exc}"

    out = bytearray()
    err = bytearray()
    pending = {"out": b"", "err": b""}
    started = last_change = last_watch = time.monotonic()
    seen = None
    stopped = None
    selector = selectors.DefaultSelector()
    try:
        selector.register(proc.stdout, selectors.EVENT_READ, "out")
        selector.register(proc.stderr, selectors.EVENT_READ, "err")
        while True:
            if cancel is not None and cancel.is_set():
                stopped = (130, CANCELLED_MARKER)
                break
            now = time.monotonic()
            if timeout is not None and now - started > timeout:
                stopped = (124, f"{TIMEOUT_MARKER} after {timeout}s")
                break
            if now - last_change > stall_seconds:
                stopped = (124, f"{TIMEOUT_MARKER}: no progress for {stall_seconds}s")
                break
            if not selector.get_map():
                if _exited(proc):
                    break
                time.sleep(CANCEL_POLL_SECONDS)
                continue
            for key, _ in selector.select(CANCEL_POLL_SECONDS):
                chunk = os.read(key.fileobj.fileno(), 65536)
                if not chunk:
                    selector.unregister(key.fileobj)
                    continue
                last_change = time.monotonic()
                if key.data == "out":
                    out += chunk[:max(0, _KEEP_STDOUT - len(out))]
                else:
                    err = (err + chunk)[-_KEEP_STDERR:]
                if on_line is not None:
                    *pieces, rest = _LINE_BREAKS.split(pending[key.data] + chunk)
                    pending[key.data] = rest[-_KEEP_PENDING:]
                    for piece in pieces:
                        if piece:
                            on_line(piece.decode("utf-8", "replace"))
            if watch is not None and time.monotonic() - last_watch >= CANCEL_POLL_SECONDS:
                last_watch = time.monotonic()
                value = watch(proc.pid)
                if value != seen:
                    seen = value
                    last_change = last_watch
            if _exited(proc) and not selector.select(0):
                break
    finally:
        selector.close()
        _kill_group(proc)
        proc.stdout.close()
        proc.stderr.close()
    if on_line is not None:
        for rest in pending.values():
            if rest:
                on_line(rest.decode("utf-8", "replace"))
    text_out = out.decode("utf-8", "replace")
    if stopped is not None:
        return stopped[0], text_out, f"{stopped[1]}: {' '.join(argv)}"
    return proc.returncode, text_out, err.decode("utf-8", "replace")


def _exited(proc) -> bool:
    try:
        return os.waitid(os.P_PID, proc.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT) is not None
    except ChildProcessError:
        return True


def _kill_group(proc) -> None:
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    except PermissionError:
        proc.kill()
    proc.wait()
