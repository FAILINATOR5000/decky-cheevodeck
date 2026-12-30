import hashlib
import json
import os
import re
import shlex
import shutil
import stat
import struct
import threading
import time
from pathlib import Path

import decky
import multiplayer_session as session
import steam_shortcuts
from utils import (
    atomic_file,
    child_owner,
    chown_to_data_owner,
    ensure_dir,
    user_file_target,
    write_all_or_nothing,
)

SUFFIX = ".azahar"
CONFIG_NAME = "qt-config.ini"
NOTE_NAME = "cheevodeck.json"
EXIT_POLL_SECONDS = 2
_PROFILES_MOVED = re.compile(r"profiles\\(size|\d+\\name)")

CONSOLE = Path("data", "0" * 32, "sysdata", "00010017", "00000000", "config")
EXTDATA = Path("data", "0" * 32, "extdata")
STORAGE = "Data%20Storage"
DIRECT_CONNECT = "Shortcuts\\Main%20Window\\Multiplayer%20Direct%20Connect%20to%20Room"
CONSOLE_SIZE = 0x8000
CONSOLE_BLOCKS_MAX = 1479
NAME_BLOCK = 0x000A0000
NAME_BYTES = 0x14
ID_BLOCKS = (0x00090000, 0x00090001)
RANDOM_BLOCK = 0x00090002
PLAYER_NAME = re.compile(r"[A-Za-z0-9_]{4,10}")


class AzaharHome:
    KIND = "azahar"
    SUFFIX = SUFFIX
    OWN_FOLDERS = ("custom",)
    FLATPAK = session.AZAHAR_FLATPAK
    PROGRAM = "azahar-launcher -f"

    def __init__(self, *, user_home, session_dir, running, stopping):
        self._user_home = Path(user_home)
        self._session_dir = Path(session_dir)
        self._running = running
        self._stopping = stopping
        self._lock = threading.Lock()

    def swaps(self, shortcut) -> bool:
        found = self._config(shortcut)
        if found is None:
            return False
        try:
            return swapped(self._real_text(found[1]), "abxy") is not None
        except OSError:
            return False

    def needed(self, _shortcut, swap: str) -> bool:
        return bool(swap)

    def link_check(self, shortcut) -> tuple:
        if self._install(shortcut) != "appimage":
            return "link_needs_azahar_appimage", ""
        found = self._config(shortcut)
        if found is None:
            return "azahar_portable", ""
        try:
            text = self._real_text(found[1])
        except FileNotFoundError:
            return "azahar_first_start", ""
        except OSError:
            return "", ""
        data = self._data(found[0])
        nand = storage(text, data)[0]
        try:
            return "", console_id(self._console(nand))
        except FileNotFoundError:
            return "azahar_first_start" if nand.is_dir() or nand == data / "nand" else "", ""
        except OSError:
            return "", ""

    def build(self, sid: str, shortcut, swap: str, link=None):
        found = self._config(shortcut)
        if found is None:
            return None
        install, real = found
        text = self._real_text(real)
        changed = swapped(text, swap) if swap else None
        if changed is None and link is None:
            return None
        keys = set()
        if changed is not None:
            text, keys = changed
        home = self._home(sid)
        if link is not None:
            nand, sdmc = storage(text, self._data(install))
            for folder in (nand, sdmc):
                if not folder.is_dir():
                    raise FileNotFoundError(folder)
            console = consoled(self._console(nand), link["name"], link["standIn"])
            text, link_keys = linked(text, link, home / "nand", sdmc)
            keys = keys | link_keys
        self._make_folders(home, real)
        if link is not None:
            extdata = nand / EXTDATA
            if not os.path.lexists(extdata):
                user_file_target(extdata, child_owner())
                ensure_dir(extdata)
            _link_around(nand, home / "nand", CONSOLE.parts)
            _write(home / "nand" / CONSOLE, console)
        self._fill(home, install, real, text, keys)
        return home

    def _home(self, sid: str) -> Path:
        return self._session_dir / f"session-{sid}{self.SUFFIX}"

    def _make_folders(self, home: Path, real: Path) -> None:
        for path in (self._session_dir, home, home / real.parent.name):
            ensure_dir(path)
            chown_to_data_owner(path)

    def _fill(self, home: Path, install: str, real: Path, text: str, keys: set) -> None:
        folder = home / real.parent.name
        _write(home / NOTE_NAME, json.dumps({"install": install, "keys": sorted(keys), "made": text}).encode("utf-8"))
        _write(folder / CONFIG_NAME, _encode(text))
        for name in self.OWN_FOLDERS:
            own = real.parent / name
            if not os.path.lexists(own):
                user_file_target(own, child_owner())
                ensure_dir(own)
            _link(own, folder / name)
        for entry in real.parent.parent.iterdir():
            if entry.name != real.parent.name:
                _link(entry, home / entry.name)

    def launch_options(self, original: str, args: str, shortcut, home: Path, rom: str) -> str:
        composed = session.compose_launch_options(original, args) if args else original or ""
        if self._install(shortcut) != "flatpak":
            return session.rmg_launch_options(composed, "", home)
        before, mark, after = composed.partition("%command%")
        if not mark:
            before, after = "", composed
        folder = shlex.quote(str(home))
        command = session.in_the_reaper(f"flatpak run --filesystem={folder} --command=sh {self.FLATPAK} -c",
                                        f"export XDG_CONFIG_HOME={folder}; exec {self.PROGRAM} {session.quote(rom)}")
        return f"{before}{command} {after.strip()}".strip()

    def finish_soon(self, sid: str) -> None:
        if self._home(sid).is_dir():
            threading.Thread(target=self._finish, args=(sid,), name=f"{self.KIND}-settings-back", daemon=True).start()

    def finish_leftovers(self, held: set) -> None:
        folder = re.compile(rf"session-([0-9a-f]{{16}}){re.escape(self.SUFFIX)}")
        for entry in self._session_dir.iterdir():
            found = folder.fullmatch(entry.name)
            if found is not None and found.group(1) not in held:
                self.finish_soon(found.group(1))

    def _finish(self, sid: str) -> None:
        home = self._home(sid)
        try:
            while sid in self._running():
                if self._stopping():
                    return
                time.sleep(EXIT_POLL_SECONDS)
            with self._lock:
                if home.is_symlink() or not home.is_dir():
                    return
                self._carry_back(home)
                shutil.rmtree(home)
        except Exception as e:
            decky.logger.warning("%s: couldn't finish a launch's settings folder (%s)", self.KIND, type(e).__name__)

    def _carry_back(self, home: Path) -> None:
        self._carry(home, NOTE_NAME, lambda folder, _note: folder / CONFIG_NAME)

    def _carry(self, home: Path, note_name: str, file_in) -> None:
        try:
            note = json.loads(_read_owned(home / note_name))
            made = note["made"]
            keys = {("Controls", key) if isinstance(key, str) else tuple(key) for key in note["keys"]}
            folders = self._folders(note["install"])
            real = file_in(folders[0], note)
            after = _decode(_read_owned(file_in(home / folders[0].name, note)))
            now = self._real_text(real)
            if carried(now, made, after, keys) == now:
                return
        except (OSError, ValueError, KeyError, TypeError) as e:
            decky.logger.warning("%s: couldn't read the settings a launch left (%s)", self.KIND, type(e).__name__)
            return

        def change(previous):
            if previous is None and now:
                raise FileNotFoundError(real)
            return _encode(carried(_decode(previous or b""), made, after, keys))

        if write_all_or_nothing([(real, change)], owner=child_owner(), chown=chown_to_data_owner, tag=self.KIND):
            decky.logger.info("%s: kept the settings changed in the emulator during the game", self.KIND)

    def _install(self, shortcut) -> str:
        return session.install_type(self.KIND, shortcut["exe"], shortcut["launchOptions"], self._user_home)

    def _folders(self, install: str, start_dir: str = ""):
        return session.azahar_folders(self._user_home, install, start_dir)

    def _data(self, install: str) -> Path:
        return self._folders(install)[1]

    def _console(self, nand: Path) -> bytes:
        return _read_owned(user_file_target(nand / CONSOLE, child_owner()))

    def _config(self, shortcut):
        if shortcut is None:
            return None
        install = self._install(shortcut)
        folders = self._folders(install)
        start = steam_shortcuts.start_dir(shortcut["appid"], self._user_home)
        if folders is None or self._folders(install, start) != folders:
            return None
        return install, folders[0] / CONFIG_NAME

    def _real_text(self, real: Path) -> str:
        return _decode(_read_owned(user_file_target(real, child_owner())))


def swapped(text: str, swap: str):
    controls = {key: value for (section, key), value in _values(text).items() if section == "Controls"}
    index = 0 if controls.get("profile\\default") == "true" else _number(controls.get("profile"))
    index = max(0, min(index, _number(controls.get("profiles\\size")) - 1))
    changes = {}
    for pair in session.FACE_SWAPS[swap]:
        first, second = (f"profiles\\{index + 1}\\button_{button}" for button in pair)
        if first not in controls or second not in controls:
            return None
        changes[first], changes[second] = controls[second], controls[first]
        changes[f"{first}\\default"] = changes[f"{second}\\default"] = "false"
    changes = {("Controls", key): value for key, value in changes.items()}
    return _edited(text, changes), set(changes)


def qt_value(values: dict, key: str) -> str:
    if values.get(f"{key}\\default") == "true":
        return ""
    value = values.get(key, "")
    if len(value) > 1 and value[0] == value[-1] == '"':
        value = value[1:-1]
    return re.sub(r'\\(["\\])', r"\1", value)


def _quoted(value) -> str:
    escaped = str(value).replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def storage(text: str, data: Path) -> tuple:
    values = {key: value for (section, key), value in _values(text).items() if section == STORAGE}
    custom = qt_value(values, "use_custom_storage") == "true"
    nand = qt_value(values, "nand_directory") if custom else ""
    sdmc = qt_value(values, "sdmc_directory") if custom else ""
    return Path(nand or data / "nand"), Path(sdmc or data / "sdmc")


def linked(text: str, link: dict, nand: Path, sdmc: Path) -> tuple:
    wanted = {
        (STORAGE, "use_custom_storage"): "true",
        (STORAGE, "nand_directory"): _quoted(f"{nand}/"),
        (STORAGE, "sdmc_directory"): _quoted(f"{sdmc}/"),
        ("Miscellaneous", "check_for_update_on_start"): "false",
        ("UI", "Multiplayer\\ip"): _quoted(link["address"]),
        ("UI", "Multiplayer\\port"): str(link["port"]),
        ("UI", "Multiplayer\\nickname"): _quoted(link["name"]),
        ("UI", "Paths\\inserted_cartridge"): _quoted(link["rom"]),
        ("UI", f"{DIRECT_CONNECT}\\KeySeq"): "F19",
        ("UI", f"{DIRECT_CONNECT}\\Context"): "2",
    }
    return with_values(text, wanted)


def with_values(text: str, wanted: dict) -> tuple:
    changes = {}
    for (section, key), value in wanted.items():
        changes[(section, key)] = value
        changes[(section, f"{key}\\default")] = "false"
    return _edited(text, changes), set(changes)


def _console_blocks(data: bytes) -> dict:
    count = struct.unpack_from("<H", data)[0] if len(data) == CONSOLE_SIZE else 0
    if not 0 < count <= CONSOLE_BLOCKS_MAX:
        raise OSError("not a console file")
    blocks = {}
    for index in range(count):
        entry = 4 + 12 * index
        block, offset, size, _flags = struct.unpack_from("<IIHH", data, entry)
        if size <= 4:
            offset = entry + 4
        if offset + size <= len(data):
            blocks.setdefault(block, (offset, size))
    for block, size in ((NAME_BLOCK, 0x1C), (ID_BLOCKS[0], 8), (ID_BLOCKS[1], 8), (RANDOM_BLOCK, 4)):
        if blocks.get(block, (0, 0))[1] != size:
            raise OSError(f"no block {block:#x} in the console file")
    return blocks


def console_id(data: bytes) -> str:
    offset, size = _console_blocks(data)[ID_BLOCKS[1]]
    return data[offset:offset + size].hex()


def player_names(users: list) -> list:
    names = []
    for seat, user in enumerate(users):
        base = name = re.sub(r"[^A-Za-z0-9]", "", user)[:10].ljust(4, "_") if user else ""
        for number in (seat, *range(10)):
            if not name or name not in names:
                break
            name = f"{base[:9]}{number}"
        names.append(name)
    return names


def consoled(data: bytes, name: str, stand_in: str) -> bytes:
    if PLAYER_NAME.fullmatch(name) is None:
        raise OSError("not a name for a room")
    blocks = _console_blocks(data)
    out = bytearray(data)
    at = blocks[NAME_BLOCK][0]
    out[at:at + NAME_BYTES] = name.encode("utf-16-le").ljust(NAME_BYTES, b"\0")
    if stand_in:
        digest = hashlib.sha256(f"cheevodeck{stand_in}{console_id(data)}".encode()).digest()
        number, random = struct.unpack_from("<QH", digest)
        console = struct.pack("<Q", number & 0x3FFFFFFFF | random << 48)
        for block in ID_BLOCKS:
            at = blocks[block][0]
            out[at:at + 8] = console
        struct.pack_into("<I", out, blocks[RANDOM_BLOCK][0], random)
    return bytes(out)


def carried(real: str, made: str, after: str, keys: set) -> str:
    own, before, now = _values(real), _values(made), _values(after)
    if not after.endswith("\n") or not any(section == "Controls" for section, _key in now):
        return real
    changes = {at: value for at, value in now.items() if before.get(at) != value}
    moved = any(
        section == "Controls" and _PROFILES_MOVED.fullmatch(key)
        and (before.get((section, key)), value) != ("default", "Default")
        for (section, key), value in changes.items()
    )
    changes = {
        (section, key): value for (section, key), value in changes.items()
        if own.get((section, key)) == before.get((section, key))
        and (section, key) not in keys and not (section == "Controls" and moved)
    }
    return _edited(real, changes) if changes else real


def _values(text: str) -> dict:
    section, values = "", {}
    for line in text.split("\n"):
        line = line.strip("\r")
        if _is_header(line):
            section = line[1:-1]
        elif "=" in line and not line.startswith(";"):
            key, _sep, value = line.partition("=")
            values[(section, key)] = value
    return values


def _edited(text: str, changes: dict) -> str:
    end = "\r" if "\r\n" in text else ""
    left = {at: value for at, value in changes.items() if value is not None}
    out = []

    def add_missing(section):
        at = len(out)
        while at and not out[at - 1].strip():
            at -= 1
        missing = [found for found in left if found[0] == section]
        out[at:at] = [f"{found[1]}={left.pop(found)}{end}" for found in missing]

    section = ""
    for line in text.split("\n"):
        bare = line.strip("\r")
        if _is_header(bare):
            add_missing(section)
            section = bare[1:-1]
        elif "=" in bare and not bare.startswith(";"):
            at = (section, bare.partition("=")[0])
            if at in changes:
                if at in left:
                    out.append(f"{at[1]}={left.pop(at)}{end}")
                continue
        out.append(line)
    add_missing(section)
    for name in dict.fromkeys(found[0] for found in left):
        while out and not out[-1].strip():
            out.pop()
        out += [end, f"[{name}]{end}"]
        add_missing(name)
        out.append("")
    return "\n".join(out)


def _is_header(line: str) -> bool:
    return line.startswith("[") and line.endswith("]")


def _number(value) -> int:
    return int(value) if value and value.isdecimal() else 0


def _decode(data: bytes) -> str:
    return data.decode("utf-8", "surrogateescape")


def _encode(text: str) -> bytes:
    return text.encode("utf-8", "surrogateescape")


def _read_owned(path: Path, start: int = 0) -> bytes:
    owner = child_owner()
    with open(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC), "rb") as handle:
        st = os.fstat(handle.fileno())
        if not stat.S_ISREG(st.st_mode) or (owner is not None and st.st_uid != owner[0]):
            raise PermissionError(path)
        handle.seek(start)
        return handle.read()


def _write(path: Path, data: bytes) -> None:
    with atomic_file(path) as out:
        out.write(data)


def _link(target: Path, link: Path) -> None:
    if not os.path.lexists(link):
        os.symlink(target, link)
        chown_to_data_owner(link)


def _link_around(real: Path, made: Path, parts: tuple) -> None:
    ensure_dir(made)
    chown_to_data_owner(made)
    for entry in real.iterdir():
        if entry.name != parts[0]:
            _link(entry, made / entry.name)
    if len(parts) > 1:
        _link_around(real / parts[0], made / parts[0], parts[1:])
