import json
import os
import re
import shlex
import shutil
import stat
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
_FOLDER = re.compile(r"^session-([0-9a-f]{16})\.azahar$")
_PROFILES_MOVED = re.compile(r"profiles\\(size|\d+\\name)")


class AzaharHome:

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

    def build(self, sid: str, shortcut, swap: str):
        found = self._config(shortcut)
        if found is None:
            return None
        install, real = found
        changed = swapped(self._real_text(real), swap)
        if changed is None:
            return None
        text, keys = changed
        home = self._session_dir / f"session-{sid}{SUFFIX}"
        folder = home / real.parent.name
        for path in (self._session_dir, home, folder):
            ensure_dir(path)
            chown_to_data_owner(path)
        _write(home / NOTE_NAME, json.dumps({"install": install, "keys": sorted(keys), "made": text}).encode("utf-8"))
        _write(folder / CONFIG_NAME, _encode(text))
        custom = real.parent / "custom"
        if not os.path.lexists(custom):
            user_file_target(custom, child_owner())
            ensure_dir(custom)
        _link(custom, folder / "custom")
        for entry in real.parent.parent.iterdir():
            if entry.name != real.parent.name:
                _link(entry, home / entry.name)
        return home

    def launch_options(self, original: str, args: str, shortcut, home: Path, rom: str) -> str:
        composed = session.compose_launch_options(original, args) if args else original or ""
        if self._install(shortcut) != "flatpak":
            return session.rmg_launch_options(composed, "", home)
        before, mark, after = composed.partition("%command%")
        if not mark:
            before, after = "", composed
        folder = shlex.quote(str(home))
        inner = shlex.quote(f"export XDG_CONFIG_HOME={folder}; exec azahar-launcher -f {session.quote(rom)}")
        return (f"{before}flatpak run --filesystem={folder} --command=sh {session.AZAHAR_FLATPAK} -c {inner} "
                f"# %command% {after.strip()}").strip()

    def finish_soon(self, sid: str) -> None:
        if (self._session_dir / f"session-{sid}{SUFFIX}").is_dir():
            threading.Thread(target=self._finish, args=(sid,), name="azahar-settings-back", daemon=True).start()

    def finish_leftovers(self, held: set) -> None:
        for entry in self._session_dir.iterdir():
            found = _FOLDER.match(entry.name)
            if found is not None and found.group(1) not in held:
                self.finish_soon(found.group(1))

    def _finish(self, sid: str) -> None:
        home = self._session_dir / f"session-{sid}{SUFFIX}"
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
            decky.logger.warning("azahar: couldn't finish a launch's settings folder (%s)", type(e).__name__)

    def _carry_back(self, home: Path) -> None:
        try:
            note = json.loads(_read_owned(home / NOTE_NAME))
            made, keys = note["made"], set(note["keys"])
            folders = session.azahar_folders(self._user_home, note["install"])
            real = folders[0] / CONFIG_NAME
            after = _decode(_read_owned(home / folders[0].name / CONFIG_NAME))
            now = self._real_text(real)
            if carried(now, made, after, keys) == now:
                return
        except (OSError, ValueError, KeyError, TypeError) as e:
            decky.logger.warning("azahar: couldn't read the settings a launch left (%s)", type(e).__name__)
            return

        def change(previous):
            if previous is None:
                raise FileNotFoundError(real)
            return _encode(carried(_decode(previous), made, after, keys))

        if write_all_or_nothing([(real, change)], owner=child_owner(), chown=chown_to_data_owner, tag="azahar"):
            decky.logger.info("azahar: kept the settings changed in Azahar during the game")

    def _install(self, shortcut) -> str:
        return session.install_type("azahar", shortcut["exe"], shortcut["launchOptions"], self._user_home)

    def _config(self, shortcut):
        if shortcut is None:
            return None
        install = self._install(shortcut)
        folders = session.azahar_folders(self._user_home, install)
        start = steam_shortcuts.start_dir(shortcut["appid"], self._user_home)
        if folders is None or session.azahar_folders(self._user_home, install, start) != folders:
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
    return _edited(text, {("Controls", key): value for key, value in changes.items()}), set(changes)


def carried(real: str, made: str, after: str, keys: set) -> str:
    own, before, now = _values(real), _values(made), _values(after)
    if not any(section == "Controls" for section, _key in now):
        return real
    changes = {at: now.get(at) for at in {**before, **now} if before.get(at) != now.get(at)}
    moved = any(
        section == "Controls" and _PROFILES_MOVED.fullmatch(key)
        and (before.get((section, key)), value) != ("default", "Default")
        for (section, key), value in changes.items()
    )
    changes = {
        (section, key): value for (section, key), value in changes.items()
        if own.get((section, key)) == before.get((section, key))
        and not (section == "Controls" and (moved or key in keys))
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


def _read_owned(path: Path) -> bytes:
    owner = child_owner()
    with open(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC), "rb") as handle:
        st = os.fstat(handle.fileno())
        if not stat.S_ISREG(st.st_mode) or (owner is not None and st.st_uid != owner[0]):
            raise PermissionError(path)
        return handle.read()


def _write(path: Path, data: bytes) -> None:
    with atomic_file(path) as out:
        out.write(data)


def _link(target: Path, link: Path) -> None:
    if not os.path.lexists(link):
        os.symlink(target, link)
        chown_to_data_owner(link)
