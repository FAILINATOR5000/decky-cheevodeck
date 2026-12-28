import os
import re
import select
import signal
import subprocess
import threading
import time
from pathlib import Path

import decky
import multiplayer_protocol as proto
import subprocess_util
from services.azahar_home import _read_owned
from utils import child_owner, chown_to_data_owner, ensure_dir, exclusive_file

ROOM_NAME = "CheevoDeck"
ROOM_SEATS = 10
FOLDER = "azahar-room"
OUTPUT_NAME = "room.out"
START_SECONDS = 3.0
STOP_SECONDS = 3.0
LOOK_SECONDS = 5
QUIET_SECONDS = 60
_STATUS = re.compile(rb"(?:\x1b\[[\d;]*m)*\[ *[\d.]+\] Network <Info> [\w/.]+:SendStatusMessage:\d+: "
                     rb"\[[^\]]*\] (.+) has (joined|left|been kicked|been banned)\.")


class AzaharRoom:

    def __init__(self, *, user_home, session_dir, room_open, stopping):
        self._user_home = Path(user_home)
        self._session_dir = Path(session_dir)
        self._folder = self._session_dir / FOLDER
        self._output = self._folder / OUTPUT_NAME
        self._room_open = room_open
        self._stopping = stopping
        self._lock = threading.Lock()
        self._server = None

    def start(self, image: str, room_id: str) -> bool:
        with self._lock:
            current = self._server
            if current is not None and current["room"] == room_id and _running(current["fd"]):
                os.utime(self._output, follow_symlinks=False)
                return True
            self._end()
            try:
                proc = self._run(image)
            except OSError as e:
                decky.logger.warning("azahar: couldn't start the room server (%s)", type(e).__name__)
                return False
            if not self._opened(proc) or not self._take(room_id, proc):
                decky.logger.warning("azahar: the room server didn't open its room (exit code %s)", proc.poll())
                self._end()
                _reap(proc)
                return False
            decky.logger.info("azahar: the room server is up, pid %s", self._server["pid"])
            return True

    def end(self) -> None:
        with self._lock:
            self._end()

    def adopt(self) -> None:
        with self._lock:
            if self._server is None and self._take("", None):
                decky.logger.info("azahar: a room server is still up, pid %s", self._server["pid"])

    def _run(self, image: str):
        for path in (self._session_dir, self._folder):
            ensure_dir(path)
            chown_to_data_owner(path)
        owner = child_owner()
        env = subprocess_util.system_env()
        for name in ("DISPLAY", "WAYLAND_DISPLAY"):
            env.pop(name, None)
        env["HOME"] = str(self._user_home)
        for name in ("DATA", "CONFIG", "CACHE"):
            env[f"XDG_{name}_HOME"] = str(self._folder)
        argv = [image, "--", "--room", "--room-name", ROOM_NAME, "--preferred-app", ROOM_NAME,
                "--port", str(proto.AZAHAR_ROOM_PORT), "--max_members", str(ROOM_SEATS), "--log-file", "room.log"]
        with exclusive_file(self._output, replace=True) as out:
            return subprocess.Popen(
                argv, stdin=subprocess.DEVNULL, stdout=out, stderr=out, env=env, cwd=self._folder,
                user=owner[0] if owner else None, group=owner[1] if owner else None,
                extra_groups=[] if owner else None, start_new_session=True,
            )

    def _opened(self, proc) -> bool:
        deadline = time.monotonic() + START_SECONDS
        while time.monotonic() < deadline and proc.poll() is None:
            if b"Room is open." in _read_owned(self._output):
                return True
            time.sleep(0.1)
        return False

    def _take(self, room_id: str, proc) -> bool:
        pid = self._find()
        if not pid:
            return False
        try:
            fd = os.pidfd_open(pid)
        except OSError:
            return False
        if self._find() != pid:
            os.close(fd)
            return False
        self._server = {"room": room_id, "pid": pid, "fd": fd, "proc": proc, "read": 0, "rest": b"", "players": set(),
                        "unread": False}
        threading.Thread(target=self._watch, args=(self._server,), name="azahar-room", daemon=True).start()
        return True

    def _find(self) -> int:
        wanted = f"XDG_DATA_HOME={self._folder}".encode()
        for name in os.listdir("/proc"):
            if not name.isdigit():
                continue
            try:
                if os.path.basename(os.readlink(f"/proc/{name}/exe")) != "azahar":
                    continue
                with open(f"/proc/{name}/environ", "rb") as handle:
                    if wanted in handle.read().split(b"\0"):
                        return int(name)
            except OSError:
                continue
        return 0

    def _watch(self, server: dict) -> None:
        while not self._stopping():
            time.sleep(LOOK_SECONDS)
            with self._lock:
                if self._server is not server:
                    return
                try:
                    done = not _running(server["fd"]) or self._empty(server)
                except OSError as e:
                    if not server["unread"]:
                        decky.logger.warning("azahar: couldn't read who is in the room (%s)", type(e).__name__)
                    server["unread"] = True
                    done = False
                if done:
                    self._end()
                    return

    def _empty(self, server: dict) -> bool:
        data = _read_owned(self._output, server["read"])
        server["read"] += len(data)
        *lines, server["rest"] = (server["rest"] + data).split(b"\n")
        for line in lines:
            found = _STATUS.fullmatch(line)
            if found is None:
                continue
            name, what = found.groups()
            if what == b"joined":
                server["players"].add(name)
            else:
                server["players"].discard(name)
        if server["players"] or self._room_open(server["room"]):
            return False
        return time.time() - os.lstat(self._output).st_mtime >= QUIET_SECONDS

    def _end(self) -> None:
        if self._server is None and not self._take("", None):
            return
        server, self._server = self._server, None
        try:
            if _running(server["fd"]):
                signal.pidfd_send_signal(server["fd"], signal.SIGTERM)
                if not select.select([server["fd"]], [], [], STOP_SECONDS)[0]:
                    signal.pidfd_send_signal(server["fd"], signal.SIGKILL)
                decky.logger.info("azahar: the room server has ended")
        except ProcessLookupError:
            pass
        finally:
            os.close(server["fd"])
        if server["proc"] is not None:
            _reap(server["proc"])


def _running(fd: int) -> bool:
    return not select.select([fd], [], [], 0)[0]


def _reap(proc) -> None:
    try:
        proc.wait(timeout=STOP_SECONDS)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()
