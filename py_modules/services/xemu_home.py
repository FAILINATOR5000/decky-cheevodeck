import hashlib
import json
import os
import shutil
import threading
from pathlib import Path

import decky
import multiplayer_session as session
import xbox_eeprom
import xbox_lock
import xemu_files
import xemu_toml
from services.azahar_home import (
    NOTE_NAME,
    AzaharHome,
    _decode,
    _encode,
    _read_owned,
    _write,
)
from services.xemu_flush import Keeper
from utils import child_owner, chown_to_data_owner, ensure_dir, user_file_target, write_all_or_nothing

SUFFIX = ".xemu"
SOCKET_NAME = "qmp"
SOCKET_PATH_MAX = 107
AUTO_BIND = ("input", "auto_bind")
BINDINGS = ("input", "bindings")
WELCOME = ("general", "show_welcome")
ASPECT = ("display", "ui", "aspect_ratio")
FIT = ("display", "ui", "fit")
EEPROM = ("sys", "files", "eeprom_path")
NET_ENABLE = ("net", "enable")
NET_BACKEND = ("net", "backend")
NET_BIND = ("net", "udp", "bind_addr")
NET_REMOTE = ("net", "udp", "remote_addr")
EEPROM_NAME = "eeprom.bin"


class XemuHome(AzaharHome):
    KIND = "xemu"
    SUFFIX = SUFFIX
    FLATPAK = session.XEMU_FLATPAK

    def __init__(self, *, permissions, **shared):
        super().__init__(**shared)
        self._permissions = permissions
        self._keepers = {}
        self._keepers_lock = threading.Lock()

    def swaps(self, _shortcut) -> bool:
        return False

    def lacks(self, shortcut, planned_drives) -> tuple:
        if self._names_settings(shortcut):
            return "", {}
        install = self._install(shortcut)
        return xemu_files.lacks(self._user_home, install, install in planned_drives)

    def links(self, shortcut) -> bool:
        return self._config(shortcut) is not None

    def drive_busy(self, shortcut) -> bool:
        if self._names_settings(shortcut):
            return False
        drive = xemu_files.read_places(self._user_home, self._install(shortcut)).get("drive")
        if drive is None:
            return False
        try:
            with open(drive.path, "rb") as handle:
                return xbox_lock.in_use(handle.fileno()) is True
        except OSError:
            return False

    def build(self, sid: str, shortcut, together: bool = False, wide: str = "", stretch: bool = False,
              link=None):
        found = self._config(shortcut)
        if found is None:
            return None
        install, real = found
        home = self._home(sid)
        try:
            own = self._own_text(real)
            places = xemu_files.places(self._user_home, install, own or "")
            changes = _changes(own or "", places, together)
            if wide or stretch:
                changes[ASPECT] = "'16x9'" if stretch else "'auto'"
                changes[FIT] = "'scale'"
            if link is not None:
                changes[NET_ENABLE] = "true"
                changes[NET_BACKEND] = "'udp'"
                changes[NET_BIND] = "'127.0.0.1:0'"
                changes[NET_REMOTE] = f"'127.0.0.1:{link['port']}'"
            _make_eeprom_folder(_file_path(own or "", "eeprom_path"))
            eeprom = _own_eeprom(own or "", real) if wide or link is not None else None
            if eeprom is not None:
                changes[EEPROM] = xemu_toml.quoted(str(home / EEPROM_NAME))
            made = xemu_toml.edited(own or "", changes)
            for path in (self._session_dir, home):
                ensure_dir(path)
                chown_to_data_owner(path)
            drive = places.get("drive")
            note = {"install": install, "own": own, "together": together, "keys": sorted(changes),
                    "drive": drive.path if drive is not None else ""}
            if eeprom is not None:
                path, data = eeprom
                note["eeprom"] = {"path": str(path), "was": hashlib.sha256(data).hexdigest(), "wide": bool(wide)}
                if wide:
                    data = xbox_eeprom.with_widescreen(data, wide == "on")
                if link is not None:
                    data = xbox_eeprom.with_address(data, link["address"])
                _write(home / EEPROM_NAME, data)
            _write(home / NOTE_NAME, json.dumps(note).encode("utf-8"))
            _write(home / xemu_files.CONFIG_NAME, _encode(made))
        except (OSError, ValueError) as e:
            decky.logger.warning("xemu: no settings folder for this launch, it uses xemu's own settings (%s: %s)",
                                 type(e).__name__, e)
            shutil.rmtree(home, ignore_errors=True)
            return None
        self._keep(home, note["drive"])
        return home

    def launch_options(self, original: str, args: str, shortcut, home, rom: str) -> str:
        disc = xemu_files.disc_argument(rom)
        if args and "-dvd_path" in self._script(shortcut):
            args = session.quote(disc)
        composed = session.compose_launch_options(original, args) if args else original or ""
        more = _arguments(home) if home is not None else ""
        install = self._install(shortcut)
        opened = self._folders_to_open(home) if home is not None and install == "flatpak" else []
        direct = os.path.basename(next(iter(session.shortcut_words(shortcut["exe"], "")), "")) == "flatpak"
        if opened and not direct and not session.flatpak_can_write(self._permissions(), opened, self._user_home):
            return session.xemu_flatpak_options(original, f"-full-screen -dvd_path {session.quote(disc)} {more}", opened)
        swapped = None
        if not args and disc != rom:
            swapped = _disc_word(shortcut, rom), disc
        return session.xemu_options(f"{composed} {more}".strip(), opened if direct else [], swapped)

    def drive(self, shortcut):
        if self._names_settings(shortcut):
            return None
        found = xemu_files.read_places(self._user_home, self._install(shortcut)).get("drive")
        return Path(found.path) if found is not None else None

    def flush(self, image: str) -> bool:
        real = os.path.realpath(image)
        with self._keepers_lock:
            keeper = next((each for each in self._keepers.values() if os.path.realpath(each.image) == real), None)
        return keeper is not None and keeper.flush()

    def finish_leftovers(self, held: set) -> None:
        for entry in self._session_dir.iterdir():
            if entry.name.endswith(SUFFIX) and (entry / SOCKET_NAME).exists():
                try:
                    drive = json.loads(_read_owned(entry / NOTE_NAME))["drive"]
                except (OSError, ValueError, KeyError, TypeError):
                    continue
                self._keep(entry, drive)
        super().finish_leftovers(held)

    def _keep(self, home: Path, drive: str) -> None:
        path = home / SOCKET_NAME
        if not drive or len(os.fsencode(path)) > SOCKET_PATH_MAX:
            return
        with self._keepers_lock:
            if home.name in self._keepers:
                return
            keeper = Keeper(path=path, image=drive, stopping=self._stopping, ended=lambda: self._forget(home.name))
            self._keepers[home.name] = keeper
        keeper.start()

    def _forget(self, name: str) -> None:
        with self._keepers_lock:
            self._keepers.pop(name, None)

    def _config(self, shortcut):
        if shortcut is None or self._names_settings(shortcut):
            return None
        install = self._install(shortcut)
        folder = xemu_files.own_folder(self._user_home, install)
        return (install, folder / xemu_files.CONFIG_NAME) if folder is not None else None

    def _names_settings(self, shortcut) -> bool:
        command = f"{shortcut['exe']} {shortcut['launchOptions']}"
        if "-config_path" in command:
            return True
        return "-config_path" in self._script(shortcut)

    def _script(self, shortcut) -> str:
        return session.shortcut_script(shortcut["exe"], shortcut["launchOptions"], self._user_home)

    def _own_text(self, real: Path):
        try:
            return self._real_text(real)
        except FileNotFoundError:
            if os.path.lexists(real):
                raise
            return None

    def _folders_to_open(self, home: Path) -> list:
        text = _decode(_read_owned(home / xemu_files.CONFIG_NAME))
        folders = [str(home), os.path.realpath(home)]
        for path in (_file_path(text, "hdd_path"), _file_path(text, "eeprom_path")):
            if not path:
                continue
            folder = os.path.dirname(path)
            folders += [folder, os.path.realpath(folder), os.path.dirname(os.path.realpath(path))]
        return list(dict.fromkeys(folders))

    def _carry_back(self, home: Path) -> None:
        self._carry_eeprom_back(home)
        try:
            note = json.loads(_read_owned(home / NOTE_NAME))
            own = note["own"]
            real = xemu_files.own_folder(self._user_home, note["install"]) / xemu_files.CONFIG_NAME
            after = _decode(_read_owned(home / xemu_files.CONFIG_NAME))
            merged = carried(own or "", after, [tuple(key) for key in note["keys"]],
                             [BINDINGS] if note["together"] else [])
            if xemu_toml.values(merged) == xemu_toml.values(own or ""):
                return
            if self._own_text(real) != own:
                decky.logger.info("xemu: its settings changed during the game, so this launch's own changes are left out")
                return
        except (OSError, ValueError, KeyError, TypeError) as e:
            decky.logger.warning("xemu: couldn't read the settings a launch left (%s)", type(e).__name__)
            return

        def change(previous):
            if (None if previous is None else _decode(previous)) != own:
                raise ValueError("xemu's settings changed meanwhile")
            return _encode(merged)

        if write_all_or_nothing([(real, change)], owner=child_owner(), chown=chown_to_data_owner, tag="xemu"):
            decky.logger.info("xemu: kept the settings changed in the emulator during the game")

    def _carry_eeprom_back(self, home: Path) -> None:
        try:
            lent = json.loads(_read_owned(home / NOTE_NAME)).get("eeprom")
            if lent is None:
                return
            real = Path(lent["path"])
            own = _read_owned(user_file_target(real, child_owner()))
            after = _read_owned(home / EEPROM_NAME)
        except (OSError, ValueError, KeyError, AttributeError) as e:
            decky.logger.warning("xemu: couldn't read the eeprom.bin a launch left (%s)", type(e).__name__)
            return
        if hashlib.sha256(own).hexdigest() != lent["was"] or not xbox_eeprom.sound(after):
            return
        kept = xbox_eeprom.with_address(after, own[xbox_eeprom.ADDRESS])
        if lent["wide"]:
            kept = xbox_eeprom.with_widescreen(kept, xbox_eeprom.widescreen(own))
        if kept != own:
            write_all_or_nothing([(real, kept)], owner=child_owner(), chown=chown_to_data_owner, tag="xemu")


def _file_path(text: str, key: str) -> str:
    raw = xemu_toml.values(text).get(("sys", "files", key))
    try:
        path = xemu_toml.string(raw) if raw is not None else ""
    except ValueError:
        return ""
    return path if os.path.isabs(path) else ""


def _make_eeprom_folder(path: str) -> None:
    folder = Path(path).parent
    if not path or os.path.lexists(folder):
        return
    try:
        above = user_file_target(folder.parent, child_owner())
        if xemu_files.is_there(above):
            ensure_dir(above / folder.name, trusted=above)
    except OSError as e:
        decky.logger.warning("xemu: couldn't make the folder for its eeprom.bin (%s)", type(e).__name__)


def _own_eeprom(text: str, real: Path):
    path = Path(_file_path(text, "eeprom_path") or real.parent / EEPROM_NAME)
    try:
        data = _read_owned(user_file_target(path, child_owner()))
    except OSError as e:
        decky.logger.info("xemu: no eeprom.bin to copy (%s), xemu uses its own", type(e).__name__)
        return None
    if not xbox_eeprom.sound(data):
        decky.logger.info("xemu: the eeprom.bin isn't a sound one, xemu gets it as it is")
        return None
    return path, data


def _changes(text: str, places: dict, together: bool) -> dict:
    changes = {WELCOME: "false"}
    for place in places.values():
        if not place.named and os.path.isfile(place.path):
            changes[xemu_files.setting(place)] = xemu_toml.quoted(place.path)
    if together and xemu_toml.values(text).get(AUTO_BIND) == "false":
        changes[AUTO_BIND] = "true"
    return changes


def carried(own: str, after: str, keys, kept_sections) -> str:
    before, now = xemu_toml.values(own), xemu_toml.values(after)
    if not after.endswith("\n") or any(("sys", "files", key) not in now
                                       for key in ("bootrom_path", "flashrom_path", "hdd_path")):
        raise ValueError("not a finished settings file")
    back = {key: before.get(key) for key in keys}
    for key in {*before, *now}:
        if any(key[:len(section)] == section for section in kept_sections):
            back[key] = before.get(key)
    return xemu_toml.edited(after, {key: raw for key, raw in back.items() if raw is not None or key in now})


def _arguments(home: Path) -> str:
    more = f"-config_path {session.quote(str(home / xemu_files.CONFIG_NAME))}"
    path = home / SOCKET_NAME
    if len(os.fsencode(path)) > SOCKET_PATH_MAX:
        return more
    address = str(path).replace(",", ",,")
    return f"{more} -qmp {session.quote(f'unix:{address},server=on,wait=off')}"


def _disc_word(shortcut, rom: str) -> str:
    real = os.path.realpath(rom)
    words = session.shortcut_words(shortcut["exe"], shortcut["launchOptions"])
    return next((word for word in words if os.path.isabs(word) and os.path.realpath(word) == real), rom)
