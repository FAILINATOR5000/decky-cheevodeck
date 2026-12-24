import html
import os
import re
from pathlib import Path

import steam_shortcuts

_SETTING = re.compile(r'<string\s+name="(MediaDirectory|ROMDirectory)"\s+value="([^"]*)"')
_SYSTEM = re.compile(r"<system>(.*?)</system>", re.DOTALL)
_NAMED = re.compile(r"<(name|path)>(.*?)</\1>", re.DOTALL)
_COMMENT = re.compile(r"<!--.*?-->", re.DOTALL)
_IMAGE_TYPES = (".png", ".jpg", ".webp")


def is_es_de_folder(folder) -> bool:
    return os.path.isfile(os.path.join(folder, "settings", "es_settings.xml"))


def _read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def _by_folder(pairs) -> dict:
    found = {}
    for system, folder in dict.fromkeys(pairs):
        found.setdefault(folder, []).append(system)
    return found


def _above(folders: dict, folder: str, below: str):
    path = os.path.join(folder, below)
    part = folder
    while part:
        for system in folders.get(folder, ()):
            yield system, below, path
        folder, part = os.path.split(folder)
        below = os.path.join(part, below)


class EsDeLibrary:
    def __init__(self, folder, home):
        self._folder = Path(folder)
        self._home = str(home)
        found = dict(_SETTING.findall(_read(self._folder / "settings" / "es_settings.xml")))
        self._media = self._place(found.get("MediaDirectory"), self._folder / "downloaded_media")
        self._roms = self._place(found.get("ROMDirectory"), Path(home) / "ROMs")
        self._playlists = {}
        self._folders = self._system_folders()
        self._real_folders = None

    def _system_folders(self) -> dict:
        found = []
        custom = _COMMENT.sub("", _read(self._folder / "custom_systems" / "es_systems.xml"))
        for block in _SYSTEM.findall(custom):
            row = dict(_NAMED.findall(block))
            name = html.unescape(row.get("name", "")).strip()
            folder = os.path.normpath(str(self._place(row.get("path"), "")).replace("%ROMPATH%", str(self._roms)))
            if name and os.path.isabs(folder):
                found.append((name, folder))
        try:
            found += [(name, str(self._roms / name)) for name in sorted(os.listdir(self._roms))]
        except OSError:
            pass
        return _by_folder(found)

    def _place(self, value, default) -> Path:
        value = html.unescape(value or "").strip()
        if not value:
            return default
        return Path(self._home + value[1:] if value.startswith("~") else value)

    def _places(self, path: str):
        folder, name = os.path.split(os.path.normpath(path))
        yield from _above(self._folders, folder, name)
        if self._real_folders is None:
            self._real_folders = _by_folder(
                (system, os.path.realpath(place)) for place, systems in self._folders.items() for system in systems
            )
        yield from _above(self._real_folders, os.path.realpath(folder), name)

    def _playlists_in(self, folder: str) -> dict:
        found = self._playlists.get(folder)
        if found is None:
            found = self._playlists[folder] = {}
            try:
                names = sorted(name for name in os.listdir(folder) if name.lower().endswith(".m3u"))
            except OSError:
                names = []
            for name in names:
                playlist = os.path.join(folder, name)
                for disc in steam_shortcuts.expand_playlist(playlist):
                    found.setdefault(os.path.normpath(disc), []).append(playlist)
        return found

    def _entries(self, paths):
        for path in paths:
            yield from self._places(path)
        for path in paths:
            folder = os.path.dirname(path)
            for place in (folder, os.path.dirname(folder)):
                for playlist in self._playlists_in(place).get(os.path.normpath(path), ()):
                    yield from self._places(playlist)

    def images(self, paths, kinds) -> dict:
        found = {}
        for system, below, _path in self._entries(paths):
            stem = os.path.splitext(below)[0]
            for kind in kinds:
                if kind in found:
                    continue
                for ending in _IMAGE_TYPES:
                    path = self._media / system / kind / (stem + ending)
                    if os.path.isfile(path):
                        found[kind] = path
                        break
            if len(found) == len(kinds):
                break
        return found
