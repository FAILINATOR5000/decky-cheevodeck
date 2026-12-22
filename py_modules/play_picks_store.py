import threading
from pathlib import Path

import decky

from utils import (
    NewerSchemaFile,
    game_id_from_key,
    is_game_id,
    is_newer_schema,
    is_non_ra_game,
    is_ra_game,
    keep_game_id,
    list_port_state,
    load_json_file,
    read_store_file,
    refuse_newer_file,
    report_newer_schema,
    save_json_file,
    split_by_target,
)


CURRENT_SCHEMA_VERSION = 1
FILENAME = "play_picks.json"
NRA_FILENAME = "play_picks_nra.json"
USES = ("play",)


def clean_pick(raw):
    if not isinstance(raw, dict):
        return None
    appid, kind, core = raw.get("appid"), raw.get("kind"), raw.get("core")
    if type(appid) is not int or not 0 <= appid <= 0xFFFFFFFF or not isinstance(kind, str) \
            or not isinstance(core, str) or len(kind) > 32 or len(core) > 128:
        return None
    if not appid and not kind:
        return None
    return {"appid": appid, "kind": kind, "core": core}


class PlayPicksStore:

    def __init__(self, *, base_dir: Path):
        self._base_dir = Path(base_dir)
        self._lock = threading.Lock()
        self.touch = keep_game_id

    def _path(self) -> Path:
        return self._base_dir / FILENAME

    def _nra_path(self) -> Path:
        return self._base_dir / NRA_FILENAME

    def _games(self, nra: bool = False) -> dict:
        path = self._nra_path() if nra else self._path()
        raw = load_json_file(path, {})
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(path)
            return {}
        return self._clean(raw, nra)

    def _clean(self, raw, nra: bool) -> dict:
        games = raw.get("games") if isinstance(raw, dict) else None
        if not isinstance(games, dict):
            return {}
        kept = {}
        for key, row in games.items():
            if nra:
                if not is_non_ra_game(game_id_from_key(key)):
                    continue
            elif not isinstance(key, str) or not key.isdigit():
                continue
            if not isinstance(row, dict):
                continue
            picks = {use: clean_pick(row.get(use)) for use in USES}
            picks = {use: pick for use, pick in picks.items() if pick is not None}
            if picks:
                kept[key] = picks
        return kept

    def get(self, game_id: int, use: str):
        game_id = self.touch("play_picks", game_id)
        if use not in USES or not is_game_id(game_id):
            return None
        with self._lock:
            row = self._games(is_non_ra_game(game_id)).get(str(game_id))
        return dict(row[use]) if row is not None and use in row else None

    def set(self, game_id: int, use: str, pick) -> bool:
        game_id = self.touch("play_picks", game_id)
        if use not in USES or not is_game_id(game_id):
            return False
        pick = clean_pick(pick) if pick is not None else None
        with self._lock:
            games = self._games(is_non_ra_game(game_id))
            row = games.get(str(game_id), {})
            if pick is None:
                if use not in row:
                    return True
                row.pop(use)
            else:
                row[use] = pick
            return self._save_row(games, game_id, row)

    def _save_row(self, games: dict, game_id: int, row: dict) -> bool:
        if row:
            games[str(game_id)] = row
        else:
            games.pop(str(game_id), None)
        path = self._nra_path() if is_non_ra_game(game_id) else self._path()
        try:
            self._write(path, games)
        except NewerSchemaFile:
            return False
        except OSError as e:
            decky.logger.warning("play: couldn't save the emulator pick (%s)", type(e).__name__)
            return False
        return True

    def _write(self, path: Path, games: dict) -> None:
        refuse_newer_file(path, CURRENT_SCHEMA_VERSION)
        save_json_file(path, {"schemaVersion": CURRENT_SCHEMA_VERSION, "games": games}, compact=True)

    def port_ids(self, mapping: dict) -> str:
        with self._lock:
            state = list_port_state(self._path(), self._nra_path(), mapping)
            if state != "ok":
                return state
            moved = False
            for step in split_by_target(mapping):
                moved = self._port_step(step) or moved
        return "moved" if moved else "none"

    def _port_step(self, step: dict) -> bool:
        games = self._clean(read_store_file(self._path())[1], False)
        pending = self._clean(read_store_file(self._nra_path())[1], True)

        def holder(game_id):
            return games if is_ra_game(game_id) else pending

        moving = sorted(source for source in step if str(source) in holder(source))
        if not moving:
            return False
        to_main = is_ra_game(step[moving[0]])
        home = games if to_main else pending
        for source in moving:
            target = step[source]
            row = home.get(str(target), {})
            for use in USES:
                if use not in row and use in holder(source)[str(source)]:
                    row[use] = holder(source)[str(source)][use]
            home[str(target)] = row
        for source in moving:
            holder(source).pop(str(source))
        lost_main = any(is_ra_game(source) for source in moving)
        lost_sidecar = any(not is_ra_game(source) for source in moving)
        if to_main:
            self._write(self._path(), games)
            if lost_sidecar:
                self._write(self._nra_path(), pending)
        else:
            self._write(self._nra_path(), pending)
            if lost_main:
                self._write(self._path(), games)
        return True
