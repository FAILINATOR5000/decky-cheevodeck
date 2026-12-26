import os
import re
import threading
from pathlib import Path

import decky

from utils import is_non_ra_game, read_store_file, save_json_file

SCHEMA_VERSION = 1
TEXT_MAX_LEN = 200
FIELDS = ("title", "summary", "developer", "publisher", "genre", "released", "players")
_NAME = re.compile(r"(-\d{15})\.json")


def _clean_line(value: str) -> str:
    spaced = "".join(" " if char.isspace() else char for char in value)
    return "".join(char for char in spaced if char.isprintable()).rstrip()


def _clean_text(value) -> str:
    if not isinstance(value, str):
        return ""
    return _clean_line(value).strip()[:TEXT_MAX_LEN].strip()


def _clean_summary(value) -> str:
    if not isinstance(value, str):
        return ""
    lines = value.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    return "\n".join(_clean_line(line) for line in lines).strip()


def _clean_fields(raw: dict) -> dict:
    texts = {name: _clean_summary(raw.get(name)) if name == "summary" else _clean_text(raw.get(name)) for name in FIELDS}
    return {name: text for name, text in texts.items() if text}


class GameInfoStore:
    def __init__(self, folder):
        self._folder = Path(folder)
        self._lock = threading.Lock()
        self._games = None
        self._newer = set()

    def _load(self) -> dict:
        if self._games is None:
            games = {}
            newer = set()
            try:
                names = os.listdir(self._folder)
            except OSError:
                names = []
            for name in names:
                parts = _NAME.fullmatch(name)
                if parts is None or not is_non_ra_game(int(parts.group(1))):
                    continue
                game_id = int(parts.group(1))
                try:
                    found, raw = read_store_file(self._folder / name)
                except OSError:
                    continue
                if found == "newer":
                    newer.add(game_id)
                    continue
                fields = _clean_fields(raw) if found == "ok" else {}
                if fields:
                    games[game_id] = fields
            self._games = games
            self._newer = newer
        return self._games

    def _write(self, game_id: int, fields: dict) -> bool:
        path = self._folder / f"{game_id}.json"
        try:
            if fields:
                save_json_file(path, {"schemaVersion": SCHEMA_VERSION, **fields}, compact=True)
                self._games[game_id] = fields
            else:
                path.unlink(missing_ok=True)
                self._games.pop(game_id, None)
        except OSError as exc:
            decky.logger.warning("game info: couldn't write %s (%s)", path.name, type(exc).__name__)
            return False
        return True

    def get(self, game_id: int) -> dict:
        with self._lock:
            return dict(self._load().get(game_id, {}))

    def game_ids(self) -> list:
        with self._lock:
            return sorted(self._load())

    def save(self, game_id: int, field: str, text: str) -> bool:
        with self._lock:
            games = self._load()
            if game_id in self._newer:
                return False
            return self._write(game_id, _clean_fields({**games.get(game_id, {}), field: text}))

    def drop(self, game_id: int) -> None:
        with self._lock:
            if game_id in self._load():
                self._write(game_id, {})

    def hand_over(self, old: int, new: int) -> None:
        with self._lock:
            games = self._load()
            if old not in games or new in self._newer:
                return
            if self._write(new, {**games[old], **games.get(new, {})}):
                self._write(old, {})

    def forget(self) -> None:
        with self._lock:
            self._games = None
