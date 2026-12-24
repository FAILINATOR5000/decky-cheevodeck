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
    is_real_dir,
    keep_game_id,
    list_port_state,
    load_json_file,
    norm_game_id,
    read_store_file,
    refuse_newer_file,
    refuses_newer_schema,
    report_newer_schema,
    save_json_file,
    split_by_target,
    to_int,
)


CURRENT_SCHEMA_VERSION = 1
FILENAME = "recent_games.json"
NRA_FILENAME = "recent_games_nra.json"

MAX_GAMES = 100


def read_games(path: Path, nra: bool) -> list:
    raw = load_json_file(path, {})
    if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
        report_newer_schema(path)
        return []
    return clean_games(raw, nra)


def clean_games(raw, nra: bool) -> list:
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


def _merged(games: list, arriving: list) -> list:
    newest = {}
    for game in games + arriving:
        if game["playedAt"] > newest.get(game["gameId"], -1):
            newest[game["gameId"]] = game["playedAt"]
    merged = [{"gameId": game_id, "playedAt": played_at} for game_id, played_at in newest.items()]
    merged.sort(key=lambda game: game["playedAt"], reverse=True)
    return merged[:MAX_GAMES]


def newest_played(runtime_dir: Path):
    return max((game["playedAt"] for name, nra in ((FILENAME, False), (NRA_FILENAME, True))
                for path in runtime_dir.glob(f"*/{name}") for game in read_games(path, nra)), default=None)


class RecentGamesStore:
    def __init__(self, *, base_dir: Path):
        self._base_dir = base_dir
        self._lock = threading.Lock()
        self.touch = keep_game_id
        ensure_dir(self._base_dir)

    def repoint(self, base_dir: Path) -> None:
        with self._lock:
            self._base_dir = base_dir
            ensure_dir(self._base_dir)

    def _path(self) -> Path:
        return self._base_dir / FILENAME

    def _nra_path(self) -> Path:
        return self._base_dir / NRA_FILENAME

    def _load(self) -> list:
        games = read_games(self._path(), False) + read_games(self._nra_path(), True)
        games.sort(key=lambda game: game["playedAt"], reverse=True)
        return games[:MAX_GAMES]

    def list_ids(self) -> list:
        self.touch("recent", None)
        with self._lock:
            games = self._load()
        return [game["gameId"] for game in games]

    @refuses_newer_schema
    def note_played(self, game_id: Any) -> None:
        game_id = norm_game_id(game_id)
        if not is_game_id(game_id):
            return
        game_id = self.touch("recent", game_id)
        nra = is_non_ra_game(game_id)
        with self._lock:
            path = self._nra_path() if nra else self._path()
            games = [game for game in read_games(path, nra) if game["gameId"] != game_id]
            games.insert(0, {"gameId": game_id, "playedAt": int(time.time())})
            refuse_newer_file(path, CURRENT_SCHEMA_VERSION)
            save_json_file(path, {"schemaVersion": CURRENT_SCHEMA_VERSION, "games": games[:MAX_GAMES]},
                           compact=True)

    def port_ids(self, base: Path, mapping: dict) -> str:
        main, sidecar = base / FILENAME, base / NRA_FILENAME
        with self._lock:
            if not is_real_dir(base):
                return "none"
            state = list_port_state(main, sidecar, mapping)
            if state != "ok":
                return state
            moved = False
            for step in split_by_target(mapping):
                moved = _port_step(main, sidecar, step) or moved
        return "moved" if moved else "none"


def _port_step(main: Path, sidecar: Path, step: dict) -> bool:
    held = clean_games(read_store_file(main)[1], False)
    pending = clean_games(read_store_file(sidecar)[1], True)
    moving = [game for game in held + pending if game["gameId"] in step]
    if not moving:
        return False
    arriving = [{"gameId": step[game["gameId"]], "playedAt": game["playedAt"]} for game in moving]
    held_after = [game for game in held if game["gameId"] not in step]
    pending_after = [game for game in pending if game["gameId"] not in step]
    to_main = is_ra_game(arriving[0]["gameId"])
    writes = []
    if to_main:
        writes.append((main, _merged(held_after, arriving)))
        if len(pending_after) != len(pending):
            writes.append((sidecar, _merged(pending_after, [])))
    else:
        writes.append((sidecar, _merged(pending_after, arriving)))
        if len(held_after) != len(held):
            writes.append((main, _merged(held_after, [])))
    for path, games in writes:
        save_json_file(path, {"schemaVersion": CURRENT_SCHEMA_VERSION, "games": games}, compact=True)
    return True
