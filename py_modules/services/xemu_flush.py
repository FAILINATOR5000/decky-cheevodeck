import json
import os
import socket
import threading
import time

import decky

EVERY_SECONDS = 3
ANSWER_SECONDS = 10
ANSWER_MAX = 1 << 20
REFUSALS_MAX = 3
QUICK_SYNC_SECONDS = 0.1
SYNC_AGAIN_BELOW = 0.8
HOLD_UP_MAX_SECONDS = 0.5
DRIVE = "ide0-hd0"


def sync_image(image: str) -> bool:
    fd = os.open(image, os.O_RDONLY | os.O_CLOEXEC)
    try:
        before = float("inf")
        while True:
            began = time.monotonic()
            os.fsync(fd)
            took = time.monotonic() - began
            if took < QUICK_SYNC_SECONDS or took > before * SYNC_AGAIN_BELOW:
                return took < HOLD_UP_MAX_SECONDS
            before = took
    finally:
        os.close(fd)


class Monitor:
    def __init__(self, path):
        self._socket = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self._unread = b""
        try:
            self._socket.settimeout(ANSWER_SECONDS)
            self._socket.connect(str(path))
            if "QMP" not in self._line():
                raise OSError("not xemu's control socket")
            self._ask("qmp_capabilities")
        except BaseException:
            self._socket.close()
            raise

    def close(self) -> None:
        self._socket.close()

    def writes(self) -> int:
        for row in self._ask("query-blockstats"):
            if row.get("device") == DRIVE:
                return row["stats"]["wr_operations"]
        raise OSError("xemu names no drive")

    def flush(self) -> None:
        said = self._ask("human-monitor-command", {"command-line": f"qemu-io {DRIVE} flush"})
        if str(said).strip():
            raise OSError(str(said).strip()[:200])

    def _line(self) -> dict:
        while b"\n" not in self._unread:
            more = self._socket.recv(65536)
            if not more or len(self._unread) > ANSWER_MAX:
                raise ConnectionError("xemu closed the control socket")
            self._unread += more
        line, _end, self._unread = self._unread.partition(b"\n")
        said = json.loads(line)
        if not isinstance(said, dict):
            raise OSError("not xemu's control socket")
        return said

    def _ask(self, command: str, arguments=None):
        question = {"execute": command, "arguments": arguments or {}}
        self._socket.sendall(json.dumps(question).encode() + b"\n")
        while True:
            said = self._line()
            if "return" in said:
                return said["return"]
            if "error" in said:
                raise OSError(str(said["error"])[:200])


class Keeper:
    def __init__(self, *, path, image: str, stopping, ended):
        self.image = image
        self._path = path
        self._stopping = stopping
        self._ended = ended
        self._lock = threading.Lock()
        self._monitor = None
        self._flushed_at = None
        self._refusals = 0
        self._flushes = 0
        self._slowest = 0.0

    def start(self) -> None:
        threading.Thread(target=self._run, name="xemu-flush", daemon=True).start()

    def flush(self) -> bool:
        with self._lock:
            if self._monitor is None:
                return False
            try:
                return self._flush()
            except (OSError, ValueError, KeyError, TypeError) as e:
                self._lost(e)
                return False

    def _run(self) -> None:
        try:
            while self._path.parent.is_dir() and not self._stopping() and self._refusals < REFUSALS_MAX:
                self._look()
                time.sleep(EVERY_SECONDS)
        finally:
            with self._lock:
                self._drop()
            self._ended()
            decky.logger.info("xemu: put the saves on the disk %d times during the game, which held it up for %d ms "
                              "at most", self._flushes, self._slowest * 1000)

    def _look(self) -> None:
        with self._lock:
            try:
                if self._monitor is None:
                    if not self._path.exists():
                        return
                    self._monitor = Monitor(self._path)
                self._refusals = 0
                writes = self._monitor.writes()
                if writes != self._flushed_at and self._flush():
                    self._flushed_at = writes
            except ConnectionRefusedError:
                self._refusals += 1
            except (OSError, ValueError, KeyError, TypeError) as e:
                self._lost(e)

    def _flush(self) -> bool:
        if not sync_image(self.image):
            return False
        began = time.monotonic()
        self._monitor.flush()
        took = time.monotonic() - began
        self._flushes += 1
        self._slowest = max(self._slowest, took)
        return True

    def _lost(self, error) -> None:
        self._drop()
        if not isinstance(error, ConnectionError):
            decky.logger.warning("xemu: couldn't put the saves on the disk (%s)", type(error).__name__)

    def _drop(self) -> None:
        if self._monitor is not None:
            self._monitor.close()
            self._monitor = None
