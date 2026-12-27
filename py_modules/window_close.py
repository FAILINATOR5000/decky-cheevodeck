import os
import socket
import struct
import sys
import time

MAP_STATE_VIEWABLE = 2
CLIENT_MESSAGE = 33
KEY_PRESS = 2
KEY_RELEASE = 3
TAB = 23
RETURN = 36
DIALOG_SECONDS = 1
QUESTION_SECONDS = 6


class Display:
    def __init__(self, name: str):
        number = name.rpartition(":")[2].split(".")[0]
        self._sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self._sock.settimeout(3)
        self._sock.connect(f"/tmp/.X11-unix/X{int(number)}")
        self._sock.sendall(struct.pack("<BxHHHHxx", ord("l"), 11, 0, 0, 0))
        head = self._read(8)
        setup = self._read(struct.unpack_from("<H", head, 6)[0] * 4)
        if head[0] != 1:
            raise ConnectionError("the display refused the connection")
        vendor_length = struct.unpack_from("<H", setup, 16)[0]
        formats = setup[21]
        self.root = struct.unpack_from("<I", setup, 32 + vendor_length + -vendor_length % 4 + formats * 8)[0]
        self._atoms = {}
        self._sent = 0

    def _read(self, size: int) -> bytes:
        data = b""
        while len(data) < size:
            part = self._sock.recv(size - len(data))
            if not part:
                raise ConnectionError("the display closed the connection")
            data += part
        return data

    def _ask(self, request: bytes):
        self._request(request)
        while True:
            head = self._read(32)
            rest = self._read(struct.unpack_from("<I", head, 4)[0] * 4) if head[0] == 1 else b""
            if head[0] in (0, 1) and struct.unpack_from("<H", head, 2)[0] == self._sent:
                return head + rest if head[0] == 1 else None

    def _request(self, request: bytes) -> None:
        self._sent = (self._sent + 1) & 0xFFFF
        self._sock.sendall(request)

    def atom(self, name: str) -> int:
        if name not in self._atoms:
            text = name.encode("ascii")
            padded = text + b"\0" * (-len(text) % 4)
            reply = self._ask(struct.pack("<BxHHxx", 16, 2 + len(padded) // 4, len(text)) + padded)
            self._atoms[name] = struct.unpack_from("<I", reply, 8)[0]
        return self._atoms[name]

    def numbers(self, window: int, name: str) -> list:
        reply = self._ask(struct.pack("<BBHIIIII", 20, 0, 6, window, self.atom(name), 0, 0, 64))
        if reply is None or reply[1] != 32:
            return []
        count = struct.unpack_from("<I", reply, 16)[0]
        return list(struct.unpack_from(f"<{count}I", reply, 32))

    def _shown(self, window: int) -> bool:
        reply = self._ask(struct.pack("<BxHI", 3, 2, window))
        return reply is not None and reply[26] == MAP_STATE_VIEWABLE

    def windows_of(self, pid: int) -> list:
        reply = self._ask(struct.pack("<BxHI", 15, 2, self.root))
        count = struct.unpack_from("<H", reply, 16)[0]
        return [window for window in struct.unpack_from(f"<{count}I", reply, 32)
                if self.numbers(window, "_NET_WM_PID") == [pid] and self._shown(window)
                and self.atom("WM_DELETE_WINDOW") in self.numbers(window, "WM_PROTOCOLS")]

    def _send(self, window: int, mask: int, event: bytes) -> None:
        self._request(struct.pack("<BBHII", 25, 0, 11, window, mask) + event)
        self._ask(struct.pack("<BxH", 43, 1))

    def close(self, window: int) -> None:
        self._send(window, 0, struct.pack("<BBHII5I", CLIENT_MESSAGE, 32, 0, window, self.atom("WM_PROTOCOLS"),
                                          self.atom("WM_DELETE_WINDOW"), 0, 0, 0, 0))

    def press(self, window: int, key: int) -> None:
        for kind, mask in ((KEY_PRESS, 1), (KEY_RELEASE, 2)):
            self._send(window, mask, struct.pack("<BBHIIIIhhhhHBx", kind, key, 0, 0, self.root, window, 0,
                                                 0, 0, 0, 0, 0, 1))
            time.sleep(0.05)


def _wait(done, seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while not done():
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.1)
    return True


def _close_dialogs(display: Display, pid: int, dialogs: list) -> None:
    def left() -> list:
        shown = display.windows_of(pid)
        return [window for window in dialogs if window in shown]

    for window in reversed(dialogs):
        display.close(window)
    if not _wait(lambda: not left(), DIALOG_SECONDS):
        for window in reversed(left()):
            display.press(window, RETURN)
        _wait(lambda: not left(), DIALOG_SECONDS)


def _answer(display: Display, pid: int, asked: list) -> None:
    question = []

    def answered() -> bool:
        shown = display.windows_of(pid)
        question.extend(window for window in shown if window not in asked
                        and set(display.numbers(window, "WM_TRANSIENT_FOR")) & set(asked)
                        and display.atom("_NET_WM_STATE_MODAL") in display.numbers(window, "_NET_WM_STATE"))
        return bool(question) or not shown

    if _wait(answered, QUESTION_SECONDS) and question:
        display.press(question[0], TAB)
        display.press(question[0], RETURN)


def main() -> int:
    action, pid = sys.argv[1], int(sys.argv[2])
    display = Display(os.environ["DISPLAY"])
    windows = display.windows_of(pid)
    if not windows:
        return 1
    if action == "close":
        dialogs = [window for window in windows if display.numbers(window, "WM_TRANSIENT_FOR")]
        games = [window for window in windows if window not in dialogs]
        try:
            if dialogs:
                _close_dialogs(display, pid, dialogs)
            for window in games:
                display.close(window)
            _answer(display, pid, games)
        except (OSError, struct.error):
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
