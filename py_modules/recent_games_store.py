import threading
import time
from pathlib import Path
from typing import Any

from utils import (
    ensure_dir,
    is_game_id,
    is_newer_schema,
    is_non_ra_game,
    is_ra_game,
    load_json_file,
    norm_game_id,
    refuse_newer_file,
    refuses_newer_schema,
    report_newer_schema,
    save_json_file,
    to_int,
)


CURRENT_SCHEMA_VERSION = 1
FILENAME = "recent_games.json"
NRA_FILENAME = "recent_games_nra.json"

MAX_GAMES = 100


class RecentGamesStore:
    def __init__(self, *, base_dir: Path):
        self._base_dir = base_dir
        self._lock = threading.Lock()
        ensure_dir(self._base_dir)

    def repoint(self, base_dir: Path) -> None:
        with self._lock:
            self._base_dir = base_dir
            ensure_dir(self._base_dir)

    def _path(self) -> Path:
        return self._base_dir / FILENAME

    def _nra_path(self) -> Path:
        return self._base_dir / NRA_FILENAME

    def _read(self, path: Path, nra: bool) -> list:
        raw = load_json_file(path, {})
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(path)
            return []
        if not isinstance(raw, dict) or to_int(raw.get("schemaVersion"), 0) != CURRENT_SCHEMA_VERSION \
                or not isinstance(raw.get("games"), list):
            return []

        newest = {}
        for item in raw["games"]:
            if not isinstance(item, dict):
                continue
            game_id = norm_game_id(item.get("gameId"))
            played_at = max(0, to_int(item.get("playedAt"), 0))
            if game_id is None or not (is_non_ra_game(game_id) if nra else is_ra_game(game_id)):
                continue
            if played_at > newest.get(game_id, -1):
                newest[game_id] = played_at
        games = [{"gameId": game_id, "playedAt": played_at} for game_id, played_at in newest.items()]
        games.sort(key=lambda game: game["playedAt"], reverse=True)
        return games[:MAX_GAMES]

    def _load(self) -> list:
        games = self._read(self._path(), False) + self._read(self._nra_path(), True)
        games.sort(key=lambda game: game["playedAt"], reverse=True)
        return games[:MAX_GAMES]

    def list_ids(self) -> list:
        with self._lock:
            games = self._load()
        return [game["gameId"] for game in games]

    @refuses_newer_schema
    def note_played(self, game_id: Any) -> None:
        game_id = norm_game_id(game_id)
        if not is_game_id(game_id):
            return
        nra = is_non_ra_game(game_id)
        with self._lock:
            path = self._nra_path() if nra else self._path()
            games = [game for game in self._read(path, nra) if game["gameId"] != game_id]
            games.insert(0, {"gameId": game_id, "playedAt": int(time.time())})
            refuse_newer_file(path, CURRENT_SCHEMA_VERSION)
            save_json_file(path, {"schemaVersion": CURRENT_SCHEMA_VERSION, "games": games[:MAX_GAMES]},
                           compact=True)
