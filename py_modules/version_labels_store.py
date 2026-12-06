import threading
import time
from pathlib import Path

import decky
from utils import ensure_dir, is_newer_schema, load_json_file, report_newer_schema, save_json_file

CURRENT_SCHEMA_VERSION = 1
FILENAME = "version_labels.json"
FRESH_SECONDS = 30 * 24 * 3600
MAX_GAMES = 3000
MAX_ROWS = 200


def clean_rows(raw) -> dict:
    rows = {}
    if not isinstance(raw, list):
        return rows
    for row in raw[:MAX_ROWS]:
        if not isinstance(row, dict):
            continue
        md5 = str(row.get("md5") or "").strip().lower()
        if len(md5) != 32 or any(ch not in "0123456789abcdef" for ch in md5):
            continue
        labels = row.get("labels")
        rows[md5] = {
            "name": str(row.get("name") or "")[:300],
            "labels": [str(label)[:40] for label in labels[:20]] if isinstance(labels, list) else [],
        }
    return rows


class VersionLabelsStore:

    def __init__(self, *, base_dir: Path):
        self._path = Path(base_dir) / "cheevo_check" / FILENAME
        self._lock = threading.Lock()
        self._cache = (None, {})

    def _games(self) -> dict:
        try:
            stat = self._path.stat()
            stamp = (stat.st_mtime_ns, stat.st_size)
        except OSError:
            self._cache = (None, {})
            return {}
        if self._cache[0] == stamp:
            return self._cache[1]
        raw = load_json_file(self._path, {})
        games = {}
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(self._path)
        elif isinstance(raw, dict) and isinstance(raw.get("games"), dict):
            for key, entry in raw["games"].items():
                if not str(key).isdigit() or not isinstance(entry, dict):
                    continue
                at = entry.get("at")
                if type(at) not in (int, float):
                    continue
                games[str(key)] = {"at": at, "rows": clean_rows(entry.get("rows"))}
        self._cache = (stamp, games)
        return games

    def rows(self, game_id: int):
        with self._lock:
            entry = self._games().get(str(game_id))
        if entry is None or time.time() - entry["at"] > FRESH_SECONDS:
            return None
        return entry["rows"]

    def save(self, game_id: int, rows: list) -> None:
        with self._lock:
            games = dict(self._games())
            games[str(game_id)] = {"at": int(time.time()), "rows": clean_rows(rows)}
            if len(games) > MAX_GAMES:
                for key in sorted(games, key=lambda each: games[each]["at"])[:len(games) - MAX_GAMES]:
                    del games[key]
            payload = {key: {"at": entry["at"],
                             "rows": [{"md5": md5, **row} for md5, row in entry["rows"].items()]}
                       for key, entry in games.items()}
            try:
                ensure_dir(self._path.parent)
                save_json_file(self._path, {"schemaVersion": CURRENT_SCHEMA_VERSION, "games": payload}, compact=True)
            except OSError as e:
                decky.logger.warning("versions: couldn't save RetroAchievements' names (%s)", type(e).__name__)
                return
            self._cache = (None, {})

    def clear(self) -> list:
        with self._lock:
            self._cache = (None, {})
            try:
                self._path.unlink()
            except FileNotFoundError:
                return []
            except OSError as e:
                decky.logger.warning("versions: couldn't clear RetroAchievements' names (%s)", type(e).__name__)
                return []
            return [FILENAME]
