import json
import os
import re
from pathlib import Path

import eden_saves
import multiplayer_session as session
from services.azahar_home import (
    CONFIG_NAME,
    STORAGE,
    AzaharHome,
    _edited,
    _encode,
    _link,
    _values,
    _write,
    with_values,
)
from utils import child_owner, chown_to_data_owner, ensure_dir, user_file_target

SUFFIX = ".eden"
GAME_NOTE_NAME = "cheevodeck-game.json"
DIRECT_CONNECT = "Shortcuts\\Main%20Window\\Direct%20Connect%20to%20Room\\KeySeq"
PLACES = (
    *((STORAGE, f"{name}_directory") for name in ("nand", "sdmc", "save", "load", "dump", "tas")),
    ("Screenshots", "screenshot_path"),
)
PLACE_KEYS = {(section, name) for section, key in PLACES for name in (key, f"{key}\\default")}
_TITLE = re.compile(r"[0-9A-F]{16}")


class EdenHome(AzaharHome):
    KIND = "eden"
    SUFFIX = SUFFIX
    OWN_FOLDERS = ("custom", "input")
    FLATPAK = session.EDEN_FLATPAK
    PROGRAM = "eden-launcher -f -g"

    def swaps(self, shortcut) -> bool:
        found = self._config(shortcut)
        if found is None:
            return False
        try:
            self._real_text(found[1])
        except OSError:
            return False
        return True

    def needed(self, shortcut, swap: str, title: str = "", players: int = 1, motion: bool = False,
               profile: str = "") -> bool:
        found = self._config(shortcut)
        try:
            return found is not None and any(self._changes(found, swap, title, players, motion, profile)[1])
        except OSError:
            return False

    def link_check(self, shortcut) -> tuple:
        found = self._config(shortcut)
        if found is None:
            return "eden_portable", ""
        install, real = found
        return "" if real.is_file() and session.eden_has_keys(self._data(install)) else "eden_no_keys", ""

    def build(self, sid: str, shortcut, swap: str, title: str = "", players: int = 1, motion: bool = False,
              profile: str = "", link=None):
        found = self._config(shortcut)
        if found is None:
            return None
        install, real = found
        (text, game_text), (changes, game_changes) = self._changes(found, swap, title, players, motion, profile)
        text, keys = _edited(text, changes), set(changes) | PLACE_KEYS
        if link is not None:
            if self._storage(install, _values(text)) is None:
                raise FileNotFoundError("Eden's folder for saves isn't there")
            text, link_keys = joining(text, link)
            keys |= link_keys
        home = self._home(sid)
        if not os.path.lexists(real.parent):
            user_file_target(real.parent, child_owner())
            ensure_dir(real.parent)
        self._make_folders(home, real)
        if game_changes:
            self._fill_game(home, install, real, title, _edited(game_text, game_changes), set(game_changes))
        self._fill(home, install, real, text, keys)
        for entry in real.parent.iterdir():
            if entry.name != CONFIG_NAME:
                _link(entry, home / real.parent.name / entry.name)
        return home

    def _real_text(self, real: Path) -> str:
        try:
            return super()._real_text(real)
        except FileNotFoundError:
            if real.name != CONFIG_NAME or any(os.path.lexists(at) and not at.exists() for at in (real, real.parent)):
                raise
            return ""

    def profiles(self, shortcut) -> list:
        found = self._config(shortcut)
        try:
            return self._users(found[0], _values(self._real_text(found[1]))) if found is not None else []
        except OSError:
            return []

    def player(self, shortcut, profile: str) -> str:
        found = self._config(shortcut)
        try:
            values = _values(self._real_text(found[1])) if found is not None else {}
        except OSError:
            return ""
        users = [user for user, _name in self._users(found[0], values)] if found is not None else []
        return profile if profile in users else session.eden_plays_as(values, users)

    def _users(self, install: str, values: dict) -> list:
        found = self._storage(install, values)
        return eden_saves.profiles(found[0]) if found is not None else []

    def _storage(self, install: str, values: dict):
        places = {key: value for (section, key), value in values.items() if section == STORAGE}
        return eden_saves.storage(places, self._data(install))

    def _changes(self, found: tuple, swap: str, title: str, players: int, motion: bool, profile: str) -> tuple:
        install, real = found
        own = _game_file(real.parent, title)
        texts = self._real_text(real), self._real_text(own) if own is not None and own.is_file() else ""
        files = [_values(text) for text in texts]
        changes = session.eden_controls(files, players, swap, motion)
        users = [user for user, _name in self._users(install, files[0])] if profile else []
        if profile in users:
            changes[0].update(session.eden_user(files[0], users.index(profile)))
        return texts, changes

    def _fill_game(self, home: Path, install: str, real: Path, title: str, text: str, keys: set) -> None:
        made = _game_file(home / real.parent.name, title)
        ensure_dir(made.parent)
        chown_to_data_owner(made.parent)
        note = {"install": install, "title": title, "keys": sorted(keys), "made": text}
        _write(home / GAME_NOTE_NAME, json.dumps(note).encode("utf-8"))
        _write(made, _encode(text))
        for entry in (real.parent / made.parent.name).iterdir():
            _link(entry, made.parent / entry.name)

    def _carry_back(self, home: Path) -> None:
        super()._carry_back(home)
        if os.path.lexists(home / GAME_NOTE_NAME):
            self._carry(home, GAME_NOTE_NAME, lambda folder, note: _game_file(folder, note["title"]))

    def _folders(self, install: str, start_dir: str = ""):
        return session.eden_folders(self._user_home, install, start_dir)

    def launch_options(self, original: str, args: str, shortcut, home: Path, rom: str) -> str:
        return session.no_self_update(super().launch_options(original, args, shortcut, home, rom))


def _game_file(folder: Path, title: str):
    return folder / "custom" / f"{title}.ini" if _TITLE.fullmatch(title) else None


def joining(text: str, link: dict) -> tuple:
    return with_values(text, {
        ("UI", "Multiplayer\\ip"): link["address"],
        ("UI", "Multiplayer\\port"): str(link["port"]),
        ("UI", "Multiplayer\\nickname"): link["name"],
        ("UI", DIRECT_CONNECT): "F19",
        ("UI", "check_for_updates"): "false",
        ("Services", "airplane_mode"): "false",
        ("Services", "network_interface"): "",
    })
