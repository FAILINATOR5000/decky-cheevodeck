import math
import os
import select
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
AGAIN_QUESTION_SECONDS = 3
CLOSE_TRIES = 2
NO_WINDOW_SECONDS = 6
FOCUS_SECONDS = 1
LOOK_SECONDS = 0.1
GAME_WINDOW_SECONDS = 60
GAME_GONE_SECONDS = 6
KEY_SECONDS = 3
KEY_TRIES = 3
ANSWER_SECONDS = 12
JOIN_TRIES = 2
RETRY_SECONDS = 2
SETTLE_SECONDS = 10
WATCH_SECONDS = 2
KEYS = {"Escape": 9, "Tab": TAB, "Return": RETURN, "space": 65, "Home": 110, "Left": 113, "Right": 114, "Down": 116}
SHIFT, ALT = 1, 8
START_SECONDS = 60
MENU_TRIES = 3
MENU_SECONDS = 2
POINTER_SECONDS = 4
MAIN_SECONDS = 20
HOST_SECONDS = 45
HOST_TRIES = 5
LIST_SECONDS = 3
CONNECT_SECONDS = 12
JOIN_SECONDS = 60
PLAY_SECONDS = 60
GONE_SECONDS = 2
CLOSING_SECONDS = 10
IDLE_SECONDS = 0.25
GAME_SECONDS = 1
OVER_SECONDS = 3
SETTLE_TRIES = (1, 2.5, 5)
ANSWERED_SECONDS = 4
SESSION_SECONDS = 1
AGAIN_SECONDS = 1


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

    def letters(self) -> dict:
        reply = self._ask(struct.pack("<BxHBBxx", 101, 2, 8, 248))
        each, found = reply[1], {}
        symbols = struct.unpack_from(f"<{248 * each}I", reply, 32)
        for shift in range(min(each, 2)):
            for key in range(248):
                found.setdefault(symbols[key * each + shift], (key + 8, shift))
        return found

    def focus(self) -> int:
        return struct.unpack_from("<I", self._ask(struct.pack("<BxH", 43, 1)), 8)[0]

    def pointer(self) -> tuple:
        return struct.unpack_from("<hh", self._ask(struct.pack("<BxHI", 38, 2, self.root)), 16)

    def move_pointer(self, x: int, y: int) -> None:
        self._request(struct.pack("<BxHIIhhHHhh", 41, 6, 0, self.root, 0, 0, 0, 0, x, y))

    def box(self, window: int):
        size = self._ask(struct.pack("<BxHI", 14, 2, window))
        place = self._ask(struct.pack("<BxHIIhh", 40, 4, window, self.root, 0, 0))
        if size is None or place is None:
            return None
        width, height = struct.unpack_from("<HH", size, 16)
        x, y = struct.unpack_from("<hh", place, 12)
        return x, y, x + width, y + height

    def _send(self, window: int, mask: int, event: bytes) -> None:
        self._request(struct.pack("<BBHII", 25, 0, 11, window, mask) + event)
        self._ask(struct.pack("<BxH", 43, 1))

    def close(self, window: int) -> None:
        self._send(window, 0, struct.pack("<BBHII5I", CLIENT_MESSAGE, 32, 0, window, self.atom("WM_PROTOCOLS"),
                                          self.atom("WM_DELETE_WINDOW"), 0, 0, 0, 0))

    def _key(self, kind: int, window: int, key: int, state: int) -> bytes:
        return struct.pack("<BBHIIIIhhhhHBx", kind, key, 0, 0, self.root, window, 0, 0, 0, 0, 0, state, 1)

    def press(self, window: int, key: int, state: int = 0) -> None:
        for kind, mask in ((KEY_PRESS, 1), (KEY_RELEASE, 2)):
            self._send(window, mask, self._key(kind, window, key, state))
            time.sleep(0.05)

    def write(self, window: int, keys: list) -> None:
        out = b""
        for key, state in keys:
            for kind, mask in ((KEY_PRESS, 1), (KEY_RELEASE, 2)):
                self._sent = (self._sent + 1) & 0xFFFF
                out += struct.pack("<BBHII", 25, 0, 11, window, mask) + self._key(kind, window, key, state)
        self._sock.sendall(out)
        self._ask(struct.pack("<BxH", 43, 1))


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


def _answer(display: Display, pid: int, asked: list, keys: tuple, seconds: float = QUESTION_SECONDS) -> None:
    question = []

    def answered() -> bool:
        shown = display.windows_of(pid)
        question.extend(window for window in shown if window not in asked
                        and set(display.numbers(window, "WM_TRANSIENT_FOR")) & set(asked)
                        and display.atom("_NET_WM_STATE_MODAL") in display.numbers(window, "_NET_WM_STATE"))
        return bool(question) or not shown

    if _wait(answered, seconds) and question:
        _wait(lambda: display.focus() == question[0], FOCUS_SECONDS)
        for key in keys:
            display.press(question[0], key)


def _close_until_gone(display: Display, pid: int, host_pid: int, windows: list, keys: tuple) -> None:
    for _ in range(CLOSE_TRIES):
        _close_all(display, pid, windows, keys, AGAIN_QUESTION_SECONDS)
        hidden = _wait(lambda: not display.windows_of(pid), AGAIN_QUESTION_SECONDS)
        if hidden and _wait(lambda: not os.path.exists(f"/proc/{host_pid}"), NO_WINDOW_SECONDS):
            return
        windows = display.windows_of(pid)
        if hidden and not windows:
            os.kill(host_pid, signal.SIGKILL)
            return


def _close_all(display: Display, pid: int, windows: list, keys: tuple, seconds: float) -> None:
    dialogs = [window for window in windows if display.numbers(window, "WM_TRANSIENT_FOR")]
    games = [window for window in windows if window not in dialogs]
    if dialogs:
        _close_dialogs(display, pid, dialogs)
    for window in games:
        display.close(window)
    _answer(display, pid, games, keys, seconds)


class Windows:
    def __init__(self, display: Display, pid: int):
        self._display = display
        self._pid = pid

    def _windows(self) -> list:
        return self._display.windows_of(self._pid)

    def _over(self, window: int) -> list:
        return self._display.numbers(window, "WM_TRANSIENT_FOR")

    def _modal(self, window: int) -> bool:
        return self._display.atom("_NET_WM_STATE_MODAL") in self._display.numbers(window, "_NET_WM_STATE")


class RoomJoin(Windows):
    AFTER_NAME = "("

    def __init__(self, display: Display, pid: int, room: str):
        super().__init__(display, pid)
        self._room = room
        self._games = []

    def _running(self) -> bool:
        return os.path.exists(f"/proc/{self._pid}")

    def _over_the_game(self, window: int) -> bool:
        return bool(set(self._over(window)) & set(self._games))

    def _room_windows(self) -> list:
        return [window for window in self._windows() if self._over_the_game(window) and not self._modal(window)]

    def _errors(self) -> list:
        shown = self._windows()
        return [window for window in shown
                if self._over(window) and not set(self._over(window)) & set(shown) and self._modal(window)]

    def _joined(self) -> bool:
        return any(self._display.title(window).startswith(f"{self._room} {self.AFTER_NAME}") for window in self._room_windows())

    def _put_away(self, before=()) -> list:
        errors = self._errors()
        for window in reversed(self._room_windows() + errors):
            if window not in before:
                self._display.close(window)
        return errors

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
            self._connect(opened[0])
        joined = self._joined()
        self._put_away(before)
        _wait(lambda: not forms(), DIALOG_SECONDS)
        return joined

    def _connect(self, form: int) -> None:
        self._display.press(form, RETURN)
        _wait(lambda: self._joined() or self._errors(), ANSWER_SECONDS)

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
            errors = self._errors()
            settling = time.monotonic() < settled
            if settling or (joined and errors):
                errors = self._put_away()
            else:
                for window in errors:
                    self._display.close(window)
            if joined and errors:
                _say("lost")
                return
            self._look()
            time.sleep(LOOK_SECONDS if settling else WATCH_SECONDS)

    def _look(self) -> None:
        pass


class EdenRoomJoin(RoomJoin):
    AFTER_NAME = "- "

    def __init__(self, display: Display, pid: int, room: str):
        super().__init__(display, pid, room)
        self._playing = ""

    def _connect(self, form: int) -> None:
        super()._connect(form)
        asked = self._errors()
        if not asked:
            return
        for _ in range(KEY_TRIES):
            _wait(lambda: self._display.focus() == asked[0], FOCUS_SECONDS)
            self._display.press(asked[0], RETURN)
            if _wait(lambda: asked[0] not in self._windows(), DIALOG_SECONDS):
                break
        _wait(lambda: self._joined() or self._errors(), ANSWER_SECONDS)

    def _game_over(self) -> bool:
        title = self._display.title(self._games[0]) if self._games else ""
        if title and not self._playing.startswith(f"{title} | "):
            self._playing = title
            return False
        return bool(title)

    def _look(self) -> None:
        if self._game_over() and not _wait(lambda: not self._game_over(), GAME_GONE_SECONDS):
            self._display.close(self._games[0])

    def run(self) -> None:
        super().run()
        while self._running():
            self._look()
            time.sleep(WATCH_SECONDS)


class Over(Exception):
    pass


class InTheWay(Exception):
    pass


class Netplay(Windows):
    SESSION = ""
    START = ()

    def __init__(self, display: Display, pid: int, host_pid: int):
        super().__init__(display, pid)
        self._host_pid = host_pid
        self._letters = {}
        self._text = b""
        self._go = False
        self._deaf = False

    def _running(self) -> bool:
        return os.path.exists(f"/proc/{self._host_pid}")

    def _listen(self) -> None:
        while not self._deaf and select.select([0], [], [], 0)[0]:
            part = os.read(0, 4096)
            if not part:
                raise Over
            self._text += part
            *lines, self._text = self._text.split(b"\n")
            self._go = self._go or b"go" in lines

    def _until(self, done, seconds: float = math.inf, idle: float = IDLE_SECONDS):
        deadline = time.monotonic() + seconds
        while True:
            self._listen()
            if not self._running():
                raise Over
            found = done()
            if found or time.monotonic() >= deadline:
                return found
            time.sleep(idle if seconds == math.inf else LOOK_SECONDS)

    def _titled(self, title: str) -> int:
        return next((window for window in self._windows() if self._display.title(window) == title), 0)

    def _questions(self, titles: tuple) -> list:
        return [window for window in self._windows() if self._modal(window) and self._display.title(window) in titles]

    def _alone(self) -> list:
        return [window for window in self._windows() if not self._over(window) and not self._modal(window)]

    def _focused(self, window: int) -> bool:
        return bool(window) and self._display.focus() == window

    def _code(self, key: str) -> tuple:
        if key in KEYS:
            return KEYS[key], 0
        self._letters = self._letters or self._display.letters()
        if ord(key) not in self._letters:
            raise InTheWay
        return self._letters[ord(key)]

    def _press(self, window: int, *steps) -> None:
        for step in steps:
            if not self._until(lambda: self._focused(window), FOCUS_SECONDS * 2):
                raise InTheWay
            *held, key = step.split("+")
            code, state = self._code(key)
            self._display.press(window, code, state | (SHIFT if "shift" in held else 0) | (ALT if "alt" in held else 0))

    def _pointed(self) -> bool:
        x, y = self._display.pointer()
        boxes = [self._display.box(window) for window in self._menus()]
        return any(box and box[0] <= x < box[2] and box[1] <= y < box[3] for box in boxes)

    def _pick(self, window: int, *keys) -> None:
        if not self._until(self._menus, MENU_SECONDS):
            return
        deadline = time.monotonic() + POINTER_SECONDS
        while self._pointed() and time.monotonic() < deadline:
            corner = self._display.box(window)
            if corner:
                self._display.move_pointer(corner[2] - 2, corner[3] - 2)
            self._until(self._pointed, 0.3)
        codes = [self._code(key) for key in keys]
        if len(self._menus()) == 1 and self._focused(window) and not self._pointed():
            self._display.write(window, codes)

    def _shut_menus(self, window: int) -> None:
        for _ in range(2):
            if self._menus():
                self._press(window, "Escape")

    def _drop(self, shut: list) -> None:
        for window in reversed(shut):
            self._display.close(window)
        self._until(lambda: not set(shut) & set(self._windows()), DIALOG_SECONDS)

    def _try(self, steps) -> bool:
        try:
            return bool(steps())
        except InTheWay:
            return False

    def _held(self, done, seconds: float = math.inf) -> bool:
        deadline = time.monotonic() + seconds
        while True:
            found = self._until(lambda: "done" if done() else "gone" if not self._titled(self.SESSION) else "",
                                deadline - time.monotonic())
            if found != "gone":
                return bool(found)
            if not self._until(lambda: done() or self._titled(self.SESSION), GONE_SECONDS):
                return False

    def _start(self) -> bool:
        if not self._held(lambda: self._playing() or (self._focused(self._titled(self.SESSION)) and not self._menus())):
            return False
        if not self._playing():
            self._press(self._titled(self.SESSION), *self.START)
        self._held(lambda: self._playing() or self._refused(), PLAY_SECONDS)
        if self._playing():
            return True
        self._drop(self._refused())
        return False

    def guest(self) -> bool:
        if not self._try(self._join):
            self._fail()
        while True:
            self._until(lambda: self._titled(self.SESSION) or self._playing())
            if self._playing():
                _say("playing")
                return True
            _say("in")
            self._until(lambda: self._playing() or not self._titled(self.SESSION))
            if not self._playing():
                _say("out")

    def _fail(self) -> None:
        self._until(self._windows, CLOSING_SECONDS)
        _say("failed")

    def _lost_player(self) -> list:
        return []

    def _stay(self) -> None:
        self._deaf = True
        while True:
            self._until(lambda: not self._playing() or self._lost_player(), idle=GAME_SECONDS)
            self._drop(self._lost_player())
            if not self._until(self._playing, OVER_SECONDS):
                break
        for window in self._alone():
            self._display.close(window)

    def run(self, role: str) -> None:
        try:
            if self.host() if role == "host" else self.guest():
                self._stay()
        except Over:
            pass


class DolphinNetplay(Netplay):
    SESSION, SETUP = "NetPlay", "NetPlay Setup"
    ERRORS = ("Error", "Failed to open server", "Warning")
    CONNECT = ("shift+Tab", "shift+Tab", "space")
    HOST_PAGE = ("Tab", "Tab", "Right", *["shift+Tab"] * 6)
    HOST = ("Home", "space", "Tab", "Tab", "space")
    START = ("shift+Tab", "shift+Tab", "shift+Tab", "space")

    def _playing(self) -> bool:
        return any(" | " in self._display.title(window) for window in self._alone())

    def _menus(self) -> list:
        return [window for window in self._windows() if self._over(window) and not self._modal(window)
                and self._display.title(window) not in (self.SESSION, self.SETUP)]

    def _setup(self) -> int:
        main = self._until(self._alone, START_SECONDS)
        if not main:
            return 0
        self._until(lambda: False, 0.3)
        for left in reversed(range(MENU_TRIES)):
            if not self._until(lambda: self._titled(self.SETUP) or (self._focused(main[0]) and not self._playing()),
                               MAIN_SECONDS):
                return 0
            if not self._titled(self.SETUP):
                if left < MENU_TRIES - 1:
                    self._press(main[0], "Escape", "Escape")
                self._press(main[0], "alt+t")
                self._pick(main[0], "n", "Return")
            window = self._until(lambda: self._titled(self.SETUP), MENU_SECONDS)
            if window:
                self._until(lambda: False, 0.2)
                return window
        self._shut_menus(main[0])
        return 0

    def _create(self) -> bool:
        window = self._setup()
        if not window:
            return False
        self._press(window, *self.HOST_PAGE, *self.HOST)
        for left in reversed(range(HOST_TRIES)):
            self._until(lambda: self._titled(self.SESSION) or self._questions(self.ERRORS), HOST_SECONDS)
            if self._titled(self.SESSION) or not left or not self._questions(("Error",)):
                break
            self._drop(self._questions(self.ERRORS))
            self._press(window, "Escape")
            self._until(lambda: False, LIST_SECONDS)
            window = self._setup()
            if not window:
                break
            self._press(window, "shift+Tab", "shift+Tab", *self.HOST)
        self._drop(self._questions(self.ERRORS))
        return bool(self._titled(self.SESSION))

    def _join(self) -> bool:
        window = self._setup()
        if not window:
            return False
        self._press(window, *self.CONNECT)
        deadline = time.monotonic() + JOIN_SECONDS
        while True:
            asked = time.monotonic()
            self._until(lambda: self._titled(self.SESSION) or self._questions(self.ERRORS), CONNECT_SECONDS)
            if self._titled(self.SESSION):
                self._until(lambda: False, time.monotonic() - asked)
                return True
            if not self._questions(self.ERRORS):
                return False
            self._drop(self._questions(self.ERRORS))
            if time.monotonic() >= deadline:
                return False
            self._press(window, "space")

    def _refused(self) -> list:
        return self._questions((*self.ERRORS, "Confirmation"))

    def host(self) -> bool:
        if not self._try(self._create):
            self._fail()
        while True:
            self._until(lambda: self._titled(self.SESSION) or self._playing())
            if not self._playing():
                _say("open")
            if self._held(lambda: self._go or self._playing()):
                if not self._playing() and not self._try(self._start):
                    self._fail()
                self._until(self._playing)
                _say("playing")
                return True
            self._fail()


class RmgNetplay(Netplay):
    SESSION, CREATE, BROWSE = "Netplay Session", "Create Netplay Session", "Netplay Session Browser"
    START = ("Return",)
    MAIN = "Rosalie's Mupen GUI (v"

    def __init__(self, display: Display, pid: int, host_pid: int, name: str):
        super().__init__(display, pid, host_pid)
        self._name = name

    def _main(self) -> int:
        return next((window for window in self._windows() if self.MAIN in self._display.title(window)), 0)

    def _playing(self) -> bool:
        return f" - {self.MAIN}" in self._display.title(self._main())

    def _menus(self) -> list:
        return [window for window in self._windows() if not self._modal(window)
                and self._display.title(window) == "Rosalie's Mupen GUI"]

    def _refused(self) -> list:
        return self._questions(("Error",))

    def _type(self, window: int, *more) -> None:
        if not self._until(lambda: self._focused(window), FOCUS_SECONDS * 2):
            raise InTheWay
        self._display.write(window, [self._code(key) for key in (*self._name, *more)])

    def _shut(self, title: str) -> None:
        self._drop(self._refused())
        self._drop([window for window in self._windows() if self._display.title(window) == title])

    def _tries(self, title: str, entry: tuple, fill, ready=lambda: None) -> float:
        if not self._until(self._main, START_SECONDS):
            return 0
        for settle in SETTLE_TRIES:
            self._shut(title)
            main = self._main()
            if not self._until(lambda window=main: self._focused(window) and not self._playing(), MAIN_SECONDS):
                return 0
            ready()
            self._press(main, "alt+l")
            self._pick(main, *entry, "Return")
            window = self._until(lambda: self._titled(title), MENU_SECONDS)
            if window:
                self._until(lambda: False, settle)
                self._try(lambda opened=window: fill(opened))
                self._until(lambda: self._titled(self.SESSION) or self._refused() or not self._titled(title), ANSWERED_SECONDS)
                if self._until(lambda: self._titled(self.SESSION), SESSION_SECONDS):
                    return settle
                self._shut(title)
            else:
                self._shut_menus(main)
            self._until(lambda: False, AGAIN_SECONDS)
        return 0

    def _create(self) -> bool:
        def fill(window: int) -> None:
            self._press(window, "Tab", "Tab", "Tab")
            self._type(window)
            self._press(window, "Tab", "Tab", "space", "Tab", "space")

        return bool(self._tries(self.CREATE, ("Left",), fill))

    def _join(self) -> bool:
        def fill(window: int) -> None:
            self._press(window, "Tab", "Tab", "Tab")
            self._type(window, "Return")

        def ready() -> None:
            self._go = False
            _say("ready")
            self._until(lambda: self._go)

        settle = self._tries(self.BROWSE, ("Left", "Down"), fill, ready)
        self._until(lambda: False, settle)
        return bool(settle)

    def _uncover(self) -> None:
        self._drop([window for window in self._windows() if self._display.title(window) == self.SESSION])

    def host(self) -> bool:
        if not self._try(self._create):
            self._fail()
            return False
        _say("open")
        if not self._held(lambda: self._go or self._playing()):
            self._fail()
            return False
        if not self._playing() and not self._try(self._start):
            self._fail()
        self._until(self._playing)
        _say("playing")
        return True

    def _lost_player(self) -> list:
        return self._refused()

    def _stay(self) -> None:
        self._uncover()
        super()._stay()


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
            join = EdenRoomJoin if sys.argv[4:] == ["eden"] else RoomJoin
            join(display, pid, sys.argv[3]).run()
        except (OSError, struct.error):
            pass
        return 0
    if action == "netplay":
        try:
            netplay = DolphinNetplay if sys.argv[4] == "dolphin" else RmgNetplay
            netplay(display, pid, int(sys.argv[3]), *sys.argv[6:]).run(sys.argv[5])
        except (OSError, struct.error):
            pass
        return 0
    windows = display.windows_of(pid)
    if not windows:
        return 1
    if action == "close":
        keys = tuple(KEYS[name] for name in sys.argv[3:4]) or (TAB, RETURN)
        try:
            if sys.argv[4:]:
                _close_until_gone(display, pid, int(sys.argv[4]), windows, keys)
            else:
                _close_all(display, pid, windows, keys, QUESTION_SECONDS)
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
