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
    load_json_file,
    norm_game_id,
    refuse_newer_file,
    refuses_newer_schema,
    report_newer_schema,
    save_json_file,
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
        ensure_dir(self._base_dir)

    def repoint(self, base_dir: Path) -> None:
        with self._lock:
            self._base_dir = base_dir
            ensure_dir(self._base_dir)

    def _path(self) -> Path:
        return self._base_dir / FILENAME

    def _nra_path(self) -> Path:
        return self._base_dir / NRA_FILENAME

    def _load(self) -> dict:
        raw = load_json_file(self._path(), {})
        collections = []
        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(self._path())
        elif isinstance(raw, dict) and to_int(raw.get("schemaVersion"), 0) == CURRENT_SCHEMA_VERSION \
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
        self._merge_nra(collections)
        return {"schemaVersion": CURRENT_SCHEMA_VERSION, "collections": collections}

    def _merge_nra(self, collections: list) -> None:
        sidecar = self._nra_path()
        raw = load_json_file(sidecar, {})
        if is_newer_schema(raw, NRA_SCHEMA_VERSION):
            report_newer_schema(sidecar)
            return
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

    def _save(self, data: dict, *, main: bool = True, nra: bool = False) -> None:
        refuse_newer_file(self._path(), CURRENT_SCHEMA_VERSION)
        if nra:
            refuse_newer_file(self._nra_path(), NRA_SCHEMA_VERSION)
        if main:
            save_json_file(self._path(), _main_file(data), compact=True)
        if nra:
            save_json_file(self._nra_path(), _nra_file(data), compact=True)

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
        with self._lock:
            data = self._load()
        return {"ok": True, "collections": data["collections"]}

    @refuses_newer_schema
    def create(self, name: Any, reserved: Any, game: Any = None) -> dict:
        clean_name = _text(name, NAME_MAX_LEN)
        first_game = clean_game(game) if game is not None else None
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
