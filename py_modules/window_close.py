import os
import signal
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
F19 = 197
DIALOG_SECONDS = 1
QUESTION_SECONDS = 6
FOCUS_SECONDS = 1
LOOK_SECONDS = 0.1
GAME_WINDOW_SECONDS = 60
KEY_SECONDS = 3
KEY_TRIES = 3
ANSWER_SECONDS = 12
JOIN_TRIES = 2
RETRY_SECONDS = 2
SETTLE_SECONDS = 10
WATCH_SECONDS = 2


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

    def _property(self, window: int, name: str):
        return self._ask(struct.pack("<BBHIIIII", 20, 0, 6, window, self.atom(name), 0, 0, 64))

    def numbers(self, window: int, name: str) -> list:
        reply = self._property(window, name)
        if reply is None or reply[1] != 32:
            return []
        count = struct.unpack_from("<I", reply, 16)[0]
        return list(struct.unpack_from(f"<{count}I", reply, 32))

    def title(self, window: int) -> str:
        reply = self._property(window, "_NET_WM_NAME")
        if reply is None or reply[1] != 8:
            return ""
        size = struct.unpack_from("<I", reply, 16)[0]
        return reply[32:32 + size].decode("utf-8", "replace")

    def _shown(self, window: int) -> bool:
        reply = self._ask(struct.pack("<BxHI", 3, 2, window))
        return reply is not None and reply[26] == MAP_STATE_VIEWABLE

    def windows_of(self, pid: int) -> list:
        reply = self._ask(struct.pack("<BxHI", 15, 2, self.root))
        count = struct.unpack_from("<H", reply, 16)[0]
        return [window for window in struct.unpack_from(f"<{count}I", reply, 32)
                if self.numbers(window, "_NET_WM_PID") == [pid] and self._shown(window)
                and self.atom("WM_DELETE_WINDOW") in self.numbers(window, "WM_PROTOCOLS")]

    def focus(self) -> int:
        return struct.unpack_from("<I", self._ask(struct.pack("<BxH", 43, 1)), 8)[0]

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
        time.sleep(LOOK_SECONDS)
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


def _answer(display: Display, pid: int, asked: list, keys: tuple) -> None:
    question = []

    def answered() -> bool:
        shown = display.windows_of(pid)
        question.extend(window for window in shown if window not in asked
                        and set(display.numbers(window, "WM_TRANSIENT_FOR")) & set(asked)
                        and display.atom("_NET_WM_STATE_MODAL") in display.numbers(window, "_NET_WM_STATE"))
        return bool(question) or not shown

    if _wait(answered, QUESTION_SECONDS) and question:
        _wait(lambda: display.focus() == question[0], FOCUS_SECONDS)
        for key in keys:
            display.press(question[0], key)


class RoomJoin:
    def __init__(self, display: Display, pid: int, room: str):
        self._display = display
        self._pid = pid
        self._room = room
        self._games = []

    def _windows(self) -> list:
        return self._display.windows_of(self._pid)

    def _running(self) -> bool:
        return os.path.exists(f"/proc/{self._pid}")

    def _over(self, window: int) -> list:
        return self._display.numbers(window, "WM_TRANSIENT_FOR")

    def _modal(self, window: int) -> bool:
        return self._display.atom("_NET_WM_STATE_MODAL") in self._display.numbers(window, "_NET_WM_STATE")

    def _over_the_game(self, window: int) -> bool:
        return bool(set(self._over(window)) & set(self._games))

    def _room_windows(self) -> list:
        return [window for window in self._windows() if self._over_the_game(window) and not self._modal(window)]

    def _errors(self) -> list:
        shown = self._windows()
        return [window for window in shown
                if self._over(window) and not set(self._over(window)) & set(shown) and self._modal(window)]

    def _joined(self) -> bool:
        return any(self._display.title(window).startswith(f"{self._room} (") for window in self._room_windows())

    def _put_away(self, before=()) -> None:
        for window in reversed(self._room_windows() + self._errors()):
            if window not in before:
                self._display.close(window)

    def _find_game(self) -> bool:
        def found() -> bool:
            self._games = [window for window in self._windows() if not self._over(window)]
            return bool(self._games) or not self._running()

        _wait(found, GAME_WINDOW_SECONDS)
        return bool(self._games)

    def _try(self) -> bool:
        before = self._windows()

        def forms() -> list:
            return [window for window in self._room_windows() if window not in before]

        for _ in range(KEY_TRIES):
            self._display.press(self._games[0], F19)
            if _wait(lambda: self._joined() or forms(), KEY_SECONDS):
                break
        opened = forms()
        if opened and not self._joined():
            self._display.press(opened[0], RETURN)
            _wait(lambda: self._joined() or self._errors(), ANSWER_SECONDS)
        joined = self._joined()
        self._put_away(before)
        _wait(lambda: not forms(), DIALOG_SECONDS)
        return joined

    def _join(self) -> bool:
        if not self._find_game():
            return False
        for left in reversed(range(JOIN_TRIES)):
            if self._try():
                return True
            if left:
                time.sleep(RETRY_SECONDS)
        return False

    def run(self) -> None:
        joined = self._join()
        if not self._running():
            return
        _say("joined" if joined else "failed")
        settled = time.monotonic() + SETTLE_SECONDS
        while self._running():
            lost = joined and bool(self._errors())
            settling = time.monotonic() < settled
            if lost or settling:
                self._put_away()
            elif not joined:
                for window in self._errors():
                    self._display.close(window)
            if lost:
                _say("lost")
                return
            time.sleep(LOOK_SECONDS if settling else WATCH_SECONDS)


def _say(word: str) -> None:
    try:
        print(word, flush=True)
    except OSError:
        pass


def main() -> int:
    action, pid = sys.argv[1], int(sys.argv[2])
    display = Display(os.environ["DISPLAY"])
    if action == "join":
        try:
            RoomJoin(display, pid, sys.argv[3]).run()
        except (OSError, struct.error):
            pass
        return 0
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
            _answer(display, pid, games, (TAB, RETURN))
        except (OSError, struct.error):
            pass
    if action == "quit":
        os.kill(int(sys.argv[3]), signal.SIGTERM)
        try:
            _answer(display, pid, windows, (RETURN,))
        except (OSError, struct.error):
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
