import json
import os
import select
import signal
import subprocess
from pathlib import Path

import decky
import subprocess_util
from utils import child_owner

SCRIPT = Path(__file__).resolve().parent.parent / "xemu_link.py"
START_SECONDS = 5
STOP_SECONDS = 2


def start(ask: dict) -> int:
    end_all()
    owner = child_owner()
    try:
        proc = subprocess.Popen(
            ["/usr/bin/python3", "-I", str(SCRIPT)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, env=subprocess_util.system_env(), cwd="/",
            user=owner[0] if owner else None, group=owner[1] if owner else None, extra_groups=[] if owner else None,
            start_new_session=True,
        )
    except OSError as e:
        decky.logger.warning("xemu: the link didn't start (%s)", type(e).__name__)
        return 0
    said = b""
    try:
        with proc.stdin, proc.stdout:
            proc.stdin.write(json.dumps(ask).encode("utf-8") + b"\n")
            proc.stdin.flush()
            if select.select([proc.stdout], [], [], START_SECONDS)[0]:
                said = proc.stdout.readline().strip()
    except OSError:
        pass
    if said.isdigit():
        return int(said)
    proc.kill()
    decky.logger.warning("xemu: the link didn't start (exit code %s)", proc.wait())
    return 0


def end_all() -> None:
    wanted = os.fsencode(SCRIPT)
    for name in os.listdir("/proc"):
        if not name.isdigit():
            continue
        try:
            fd = os.pidfd_open(int(name))
        except OSError:
            continue
        try:
            with open(f"/proc/{name}/cmdline", "rb") as handle:
                found = wanted in handle.read().split(b"\0")
            if found:
                signal.pidfd_send_signal(fd, signal.SIGTERM)
                if not select.select([fd], [], [], STOP_SECONDS)[0]:
                    signal.pidfd_send_signal(fd, signal.SIGKILL)
        except OSError:
            pass
        finally:
            os.close(fd)
