import secrets
import threading
import time
from pathlib import Path
from typing import Any, Optional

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
FILENAME = "game_collections.json"
NRA_SCHEMA_VERSION = 1
NRA_FILENAME = "game_collections_nra.json"

FAVORITES_ID = "favorites"

NAME_MAX_LEN = 40
ID_MAX_LEN = 32
TITLE_MAX_LEN = 200
CONSOLE_NAME_MAX_LEN = 60
ICON_MAX_LEN = 300


def _text(value: Any, limit: int) -> str:
    if not isinstance(value, str):
        return ""
    return value.strip()[:limit].strip()


def clean_game(raw: Any) -> Optional[dict]:
    if not isinstance(raw, dict):
        return None
    game_id = norm_game_id(raw.get("gameId"))
    title = _text(raw.get("title"), TITLE_MAX_LEN)
    if not is_game_id(game_id) or not title:
        return None
    return {
        "gameId": game_id,
        "title": title,
        "imageIcon": _text(raw.get("imageIcon"), ICON_MAX_LEN),
        "consoleName": _text(raw.get("consoleName"), CONSOLE_NAME_MAX_LEN),
        "maxPossible": max(0, to_int(raw.get("maxPossible"), 0)),
        "addedAt": max(0, to_int(raw.get("addedAt"), 0)),
    }


def _clean_collection(raw: Any) -> Optional[dict]:
    if not isinstance(raw, dict):
        return None
    collection_id = _text(raw.get("id"), ID_MAX_LEN)
    if not collection_id:
        return None
    name = "" if collection_id == FAVORITES_ID else _text(raw.get("name"), NAME_MAX_LEN)
    if collection_id != FAVORITES_ID and not name:
        return None

    games = []
    seen = set()
    for item in raw.get("games") if isinstance(raw.get("games"), list) else []:
        game = clean_game(item)
        if game is None or not is_ra_game(game["gameId"]) or game["gameId"] in seen:
            continue
        seen.add(game["gameId"])
        games.append(game)

    return {
        "id": collection_id,
        "name": name,
        "createdAt": max(0, to_int(raw.get("createdAt"), 0)),
        "games": games,
    }


def merge_nra(collections: list, raw) -> None:
    if not isinstance(raw, dict) or to_int(raw.get("schemaVersion"), 0) != NRA_SCHEMA_VERSION \
            or not isinstance(raw.get("collections"), dict):
        return
    for collection in collections:
        rows = raw["collections"].get(collection["id"])
        if not isinstance(rows, list):
            continue
        seen = {game["gameId"] for game in collection["games"]}
        for item in rows:
            game = clean_game(item)
            if game is None or not is_non_ra_game(game["gameId"]) or game["gameId"] in seen:
                continue
            seen.add(game["gameId"])
            collection["games"].append(game)


def _earliest(rows: list) -> int:
    known = [row["addedAt"] for row in rows if row["addedAt"] > 0]
    return min(known) if known else 0


def _port_rows(collection: dict, mapping: dict, identities: dict) -> bool:
    moving = sorted((row for row in collection["games"] if row["gameId"] in mapping), key=lambda row: row["gameId"])
    if not moving:
        return False
    staying = {row["gameId"] for row in collection["games"] if row["gameId"] not in mapping}
    by_target = {}
    for row in moving:
        by_target.setdefault(mapping[row["gameId"]], []).append(row)

    rows = []
    for row in collection["games"]:
        game_id = row["gameId"]
        if game_id not in mapping:
            if game_id in by_target:
                row = {**row, "addedAt": _earliest([row] + by_target[game_id])}
            rows.append(row)
            continue
        target = mapping[game_id]
        group = by_target[target]
        if target in staying or row is not group[0]:
            continue
        row = {**row, "gameId": target, "addedAt": _earliest(group)}
        if is_ra_game(target):
            identity = identities.get(target)
            if identity is None:
                row["imageIcon"] = ""
            else:
                title, console, icon, achievements = identity
                row["title"] = _text(title, TITLE_MAX_LEN) or row["title"]
                row["consoleName"] = _text(console, CONSOLE_NAME_MAX_LEN) or row["consoleName"]
                row["imageIcon"] = _text(icon, ICON_MAX_LEN)
                row["maxPossible"] = max(0, to_int(achievements, 0))
        rows.append(row)
    collection["games"] = rows
    return True


def _favorites() -> dict:
    return {"id": FAVORITES_ID, "name": "", "createdAt": int(time.time()), "games": []}


def _main_file(data: dict) -> dict:
    return {
        "schemaVersion": CURRENT_SCHEMA_VERSION,
        "collections": [
            {**collection, "games": [game for game in collection["games"] if is_ra_game(game["gameId"])]}
            for collection in data["collections"]
        ],
    }


def _nra_file(data: dict) -> dict:
    collections = {}
    for collection in data["collections"]:
        games = [game for game in collection["games"] if is_non_ra_game(game["gameId"])]
        if games:
            collections[collection["id"]] = games
    return {"schemaVersion": NRA_SCHEMA_VERSION, "collections": collections}


class GameCollectionsStore:
    def __init__(self, *, base_dir: Path):
        self._base_dir = base_dir
        self._lock = threading.Lock()
        self.touch = keep_game_id
        ensure_dir(self._base_dir)

    def repoint(self, base_dir: Path) -> None:
        with self._lock:
            self._base_dir = base_dir
            ensure_dir(self._base_dir)

    def _path(self, base: Path | None = None) -> Path:
        return (base or self._base_dir) / FILENAME

    def _nra_path(self, base: Path | None = None) -> Path:
        return (base or self._base_dir) / NRA_FILENAME

    def _load(self) -> dict:
        raw = load_json_file(self._path(), {})
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(self._path())
            raw = None
        pending = load_json_file(self._nra_path(), {})
        if is_newer_schema(pending, NRA_SCHEMA_VERSION):
            report_newer_schema(self._nra_path())
            pending = None
        return self._clean(raw, pending)

    def _clean(self, raw, pending) -> dict:
        collections = []
        if isinstance(raw, dict) and to_int(raw.get("schemaVersion"), 0) == CURRENT_SCHEMA_VERSION \
                and isinstance(raw.get("collections"), list):
            seen = set()
            for item in raw["collections"]:
                collection = _clean_collection(item)
                if collection is None or collection["id"] in seen:
                    continue
                seen.add(collection["id"])
                collections.append(collection)

        if not any(collection["id"] == FAVORITES_ID for collection in collections):
            collections.insert(0, _favorites())
        merge_nra(collections, pending)
        return {"schemaVersion": CURRENT_SCHEMA_VERSION, "collections": collections}

    def _save(self, data: dict, *, main: bool = True, nra: bool = False, base: Path | None = None,
              sidecar_first: bool = False) -> None:
        refuse_newer_file(self._path(base), CURRENT_SCHEMA_VERSION)
        if nra:
            refuse_newer_file(self._nra_path(base), NRA_SCHEMA_VERSION)
        if nra and sidecar_first:
            save_json_file(self._nra_path(base), _nra_file(data), compact=True)
        if main:
            save_json_file(self._path(base), _main_file(data), compact=True)
        if nra and not sidecar_first:
            save_json_file(self._nra_path(base), _nra_file(data), compact=True)

    def _touch_row(self, row: dict) -> None:
        game_id = self.touch("collections", row["gameId"])
        if game_id != row["gameId"]:
            if is_non_ra_game(row["gameId"]) and is_ra_game(game_id):
                row["imageIcon"] = ""
            row["gameId"] = game_id

    def port_ids(self, base: Path, mapping: dict, identities: dict) -> str:
        with self._lock:
            if not is_real_dir(base):
                return "none"
            state = list_port_state(self._path(base), self._nra_path(base), mapping)
            if state != "ok":
                return state
            moved = False
            for step in split_by_target(mapping):
                data = self._clean(read_store_file(self._path(base))[1], read_store_file(self._nra_path(base))[1])
                changed = False
                for collection in data["collections"]:
                    changed = _port_rows(collection, step, identities) or changed
                if changed:
                    to_main = is_ra_game(next(iter(step.values())))
                    self._save(data, main=True, nra=True, base=base, sidecar_first=not to_main)
                    moved = True
        return "moved" if moved else "none"

    def _find(self, data: dict, collection_id: Any) -> Optional[dict]:
        for collection in data["collections"]:
            if collection["id"] == collection_id:
                return collection
        return None

    def _name_taken(self, data: dict, name: str, reserved: Any, skip_id: str = "") -> bool:
        wanted = name.casefold()
        if wanted in ("favorites", _text(reserved, NAME_MAX_LEN).casefold()):
            return True
        return any(collection["name"].casefold() == wanted
                   for collection in data["collections"] if collection["id"] != skip_id)

    def _new_id(self, data: dict) -> str:
        while True:
            collection_id = "c" + secrets.token_hex(6)
            if self._find(data, collection_id) is None:
                return collection_id

    def list_all(self) -> dict:
        self.touch("collections", None)
        with self._lock:
            data = self._load()
        return {"ok": True, "collections": data["collections"]}

    @refuses_newer_schema
    def create(self, name: Any, reserved: Any, game: Any = None) -> dict:
        clean_name = _text(name, NAME_MAX_LEN)
        first_game = clean_game(game) if game is not None else None
        if first_game is not None:
            self._touch_row(first_game)
        with self._lock:
            data = self._load()
            if not clean_name or (game is not None and first_game is None):
                return {"ok": False, "error": "invalid", "collections": data["collections"]}
            if self._name_taken(data, clean_name, reserved):
                return {"ok": False, "error": "duplicate", "collections": data["collections"]}

            now = int(time.time())
            collection = {"id": self._new_id(data), "name": clean_name, "createdAt": now, "games": []}
            if first_game is not None:
                first_game["addedAt"] = now
                collection["games"].append(first_game)
            data["collections"].append(collection)
            self._save(data, nra=first_game is not None and is_non_ra_game(first_game["gameId"]))
        return {"ok": True, "id": collection["id"], "collections": data["collections"]}

    @refuses_newer_schema
    def rename(self, collection_id: Any, name: Any, reserved: Any) -> dict:
        clean_name = _text(name, NAME_MAX_LEN)
        with self._lock:
            data = self._load()
            collection = self._find(data, collection_id)
            error = None
            if collection is None:
                error = "notFound"
            elif collection["id"] == FAVORITES_ID:
                error = "builtin"
            elif not clean_name:
                error = "invalid"
            elif clean_name.casefold() != collection["name"].casefold() \
                    and self._name_taken(data, clean_name, reserved, collection["id"]):
                error = "duplicate"
            if error:
                return {"ok": False, "error": error, "collections": data["collections"]}

            if collection["name"] != clean_name:
                collection["name"] = clean_name
                self._save(data)
        return {"ok": True, "id": collection["id"], "collections": data["collections"]}

    @refuses_newer_schema
    def delete(self, collection_id: Any) -> dict:
        with self._lock:
            data = self._load()
            collection = self._find(data, collection_id)
            if collection is None or collection["id"] == FAVORITES_ID:
                error = "notFound" if collection is None else "builtin"
                return {"ok": False, "error": error, "collections": data["collections"]}

            held_nra = any(is_non_ra_game(game["gameId"]) for game in collection["games"])
            data["collections"].remove(collection)
            self._save(data, nra=held_nra)
        return {"ok": True, "collections": data["collections"]}

    @refuses_newer_schema
    def add_game(self, collection_id: Any, game: Any) -> dict:
        row = clean_game(game)
        if row is not None:
            self._touch_row(row)
        with self._lock:
            data = self._load()
            collection = self._find(data, collection_id)
            if collection is None or row is None:
                error = "notFound" if collection is None else "invalid"
                return {"ok": False, "error": error, "collections": data["collections"]}

            if all(saved["gameId"] != row["gameId"] for saved in collection["games"]):
                row["addedAt"] = int(time.time())
                collection["games"].append(row)
                nra = is_non_ra_game(row["gameId"])
                self._save(data, main=not nra, nra=nra)
        return {"ok": True, "collections": data["collections"]}

    @refuses_newer_schema
    def remove_game(self, collection_id: Any, game_id: Any) -> dict:
        target = norm_game_id(game_id)
        if target is not None:
            target = self.touch("collections", target)
        with self._lock:
            data = self._load()
            collection = self._find(data, collection_id)
            if collection is None:
                return {"ok": False, "error": "notFound", "collections": data["collections"]}

            kept = [saved for saved in collection["games"] if saved["gameId"] != target]
            if len(kept) != len(collection["games"]):
                collection["games"] = kept
                nra = is_non_ra_game(target)
                self._save(data, main=not nra, nra=nra)
        return {"ok": True, "collections": data["collections"]}
