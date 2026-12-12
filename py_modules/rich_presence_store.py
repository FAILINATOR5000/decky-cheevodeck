import threading
import time
from pathlib import Path

import decky
from multiplayer_protocol import is_ulid
from utils import (
    NewerSchemaFile,
    is_newer_schema,
    load_json_file,
    refuse_newer_file,
    report_newer_schema,
    save_json_file,
)

CURRENT_SCHEMA_VERSION = 1
FOLDER = "rich_presence"
MAX_MESSAGE = 1024


class RichPresenceStore:
    def __init__(self, *, base_dir: Path):
        self._base = Path(base_dir)
        self._lock = threading.Lock()

    def _path(self, ulid, set_id):
        if not is_ulid(ulid) or type(set_id) is not int or not 0 < set_id < 1 << 31:
            return None
        return self._base / ulid / FOLDER / f"{set_id}.json"

    def _read(self, path: Path):
        raw = load_json_file(path, None)
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(path)
            return None
        if not isinstance(raw, dict) or not isinstance(raw.get("message"), str) or type(raw.get("at")) is not int:
            return None
        return raw

    def messages(self, ulid, set_ids) -> dict:
        found = {}
        with self._lock:
            for set_id in set_ids:
                path = self._path(ulid, set_id)
                row = self._read(path) if path is not None else None
                if row is not None and row["message"]:
                    found[str(set_id)] = row["message"]
        return found

    def remember(self, ulid, set_id, message: str, at: int) -> bool:
        path = self._path(ulid, set_id)
        if path is None or not message:
            return False
        message = message[:MAX_MESSAGE]
        with self._lock:
            row = self._read(path)
            if row is not None and (row["at"] > at or (row["at"] == at and row["message"] == message)):
                return False
            try:
                refuse_newer_file(path, CURRENT_SCHEMA_VERSION)
                save_json_file(path, {
                    "schemaVersion": CURRENT_SCHEMA_VERSION,
                    "message": message,
                    "at": at,
                    "seenAt": int(time.time()),
                }, compact=True)
            except NewerSchemaFile:
                return False
            except OSError as e:
                decky.logger.warning("rich presence: couldn't remember set %s's line (%s)", set_id, type(e).__name__)
                return False
        return True
