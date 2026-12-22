import os
import shutil
import threading
from pathlib import Path

import decky
from multiplayer_protocol import is_ulid
from utils import (
    NewerSchemaFile,
    ensure_dir,
    is_game_id,
    is_newer_schema,
    is_real_dir,
    keep_game_id,
    load_json_file,
    read_store_file,
    refuse_newer_file,
    report_newer_schema,
    save_json_file,
)

CURRENT_SCHEMA_VERSION = 1
FOLDER = "save_backup_settings"
CONSOLES_FILE = "consoles.json"
INTERVALS = (0, 5, 10, 15, 30, 60, 120)
DEFAULT_INTERVAL = 60
DEFAULTS = {"interval": DEFAULT_INTERVAL, "off": False}


class SaveBackupSettingsStore:

    def __init__(self, *, base_dir: Path, settings_store):
        self._root = Path(base_dir) / FOLDER
        self._settings_store = settings_store
        self._lock = threading.Lock()
        self.touch = keep_game_id

    def _account(self) -> str:
        ulid = str(self._settings_store.load_config().get("activeUlid") or "")
        return ulid if is_ulid(ulid) else ""

    def _path(self, game_id: int):
        ulid = self._account()
        if not ulid or not is_game_id(game_id):
            return None
        return self._root / ulid / f"{game_id}.json"

    def _read(self, path: Path) -> dict:
        raw = load_json_file(path, {})
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(path)
            return {}
        return self._clean(raw)

    def _clean(self, raw) -> dict:
        if not isinstance(raw, dict):
            return {}
        kept = {}
        if raw.get("interval") in INTERVALS and type(raw.get("interval")) is int:
            kept["interval"] = raw["interval"]
        if raw.get("off") is True:
            kept["off"] = True
        return kept

    def get(self, game_id: int) -> dict:
        game_id = self.touch("backup_settings", game_id)
        path = self._path(game_id)
        if path is None:
            return dict(DEFAULTS)
        with self._lock:
            return {**DEFAULTS, **self._read(path)}

    def set(self, game_id: int, *, interval=None, off=None):
        game_id = self.touch("backup_settings", game_id)
        path = self._path(game_id)
        if path is None or (interval is not None and (type(interval) is not int or interval not in INTERVALS)):
            return None
        with self._lock:
            row = self._read(path)
            if interval is not None:
                row["interval"] = interval
            if off is not None:
                row["off"] = bool(off)
            row = {key: value for key, value in row.items() if value != DEFAULTS[key]}
            try:
                refuse_newer_file(path, CURRENT_SCHEMA_VERSION)
                if row:
                    ensure_dir(path.parent)
                    save_json_file(path, {"schemaVersion": CURRENT_SCHEMA_VERSION, **row}, compact=True)
                else:
                    try:
                        os.unlink(path)
                    except FileNotFoundError:
                        pass
            except NewerSchemaFile:
                return None
            except OSError as e:
                decky.logger.warning("save backups: couldn't save the game's backup settings (%s)", type(e).__name__)
                return None
            return {**DEFAULTS, **row}

    def _consoles_path(self):
        ulid = self._account()
        return self._root / ulid / CONSOLES_FILE if ulid else None

    def _consoles(self, path: Path) -> list:
        raw = load_json_file(path, {})
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(path)
            return []
        off = raw.get("off") if isinstance(raw, dict) else None
        if not isinstance(off, list):
            return []
        return sorted({system for system in off if type(system) is int and 0 < system < 1000})

    def console_off(self, system_id: int) -> bool:
        path = self._consoles_path()
        if path is None or not system_id:
            return False
        with self._lock:
            return system_id in self._consoles(path)

    def set_console(self, system_id: int, off: bool):
        path = self._consoles_path()
        if path is None or type(system_id) is not int or not 0 < system_id < 1000:
            return None
        with self._lock:
            consoles = set(self._consoles(path))
            if off:
                consoles.add(system_id)
            else:
                consoles.discard(system_id)
            try:
                refuse_newer_file(path, CURRENT_SCHEMA_VERSION)
                if consoles:
                    ensure_dir(path.parent)
                    save_json_file(path, {"schemaVersion": CURRENT_SCHEMA_VERSION, "off": sorted(consoles)},
                                   compact=True)
                else:
                    try:
                        os.unlink(path)
                    except FileNotFoundError:
                        pass
            except NewerSchemaFile:
                return None
            except OSError as e:
                decky.logger.warning("save backups: couldn't save the console's backup setting (%s)",
                                     type(e).__name__)
                return None
            return bool(off)

    def remove_account(self, ulid) -> None:
        if not is_ulid(ulid):
            return
        folder = self._root / ulid
        with self._lock:
            try:
                if folder.is_dir() and not folder.is_symlink():
                    shutil.rmtree(folder)
            except OSError as e:
                decky.logger.warning("save backups: couldn't remove the account's backup settings (%s)",
                                     type(e).__name__)

    def port_game(self, ulid: str, old: int, new: int) -> str:
        source = self._root / ulid / f"{old}.json"
        destination = self._root / ulid / f"{new}.json"
        with self._lock:
            if not is_real_dir(source.parent):
                return "none"
            found, raw = read_store_file(source)
            if found == "missing":
                return "none"
            held, kept = read_store_file(destination)
            if found != "ok" or held not in ("ok", "missing"):
                return "stuck"
            incoming = self._clean(raw)
            row = self._clean(kept)
            merged = dict(row)
            for key in DEFAULTS:
                if key not in merged and key in incoming:
                    merged[key] = incoming[key]
            merged = {key: value for key, value in merged.items() if value != DEFAULTS[key]}
            if merged and (held != "ok" or merged != row):
                save_json_file(destination, {"schemaVersion": CURRENT_SCHEMA_VERSION, **merged}, compact=True)
            source.unlink(missing_ok=True)
        return "moved"
