import json
import os
import re
import shutil
import threading
import time
from pathlib import Path

import decky

import cheevo_check_systems
import disc_sets
import steam_shortcuts
from nearby_protocol import clean_title
from utils import (
    atomic_file, ensure_dir, game_id_from_key, is_non_ra_game, is_ra_game, read_store_file, save_json_file,
)


SCHEMA_VERSION = 1

FIRST_RELEASE_AT = 1792842812

MAX_UNLINKED = 10000

_SHARD_NAME = re.compile(r"[0-9a-f]{2}\.json")
_SEED = re.compile(r"[^:\s]+:[0-9a-f]{32}")
_HASH = re.compile(r"[0-9a-f]{32}")
_LINK = re.compile(r"[0-9]+:[0-9a-f]{32}")


def _is_int(value) -> bool:
    return type(value) is int


def _is_hash(value) -> bool:
    return isinstance(value, str) and _HASH.fullmatch(value) is not None


def _is_abs_path(value) -> bool:
    return isinstance(value, str) and value.startswith("/")


def shard(game_id: int) -> str:
    return f"{(-game_id) % NonRaIndexStore.SHARDS:02x}"


def _ra_paths(results: dict) -> set:
    found = set()
    for section in ("supportedGames", "noAchievements"):
        rows = results.get(section)
        if not isinstance(rows, list):
            continue
        for row in rows:
            if not isinstance(row, dict):
                continue
            paths = row.get("paths")
            if section == "noAchievements" and not isinstance(paths, list):
                paths = [row.get("path")]
            if not isinstance(paths, list):
                continue
            for path in paths:
                if isinstance(path, str):
                    found.add(path)
    return found


def _marker_shape(raw):
    if not isinstance(raw, dict):
        return None
    version = raw.get("schemaVersion", 0)
    if not _is_int(version):
        return None
    if version > SCHEMA_VERSION:
        return "newer"
    fingerprint = raw.get("fingerprint")
    if not isinstance(raw.get("root"), str) or not _is_int(raw.get("completedAt")):
        return None
    if not isinstance(fingerprint, list) or len(fingerprint) != 2 or not all(_is_int(part) for part in fingerprint):
        return None
    return raw


def _clean_id_row(game_id: int, row):
    if not isinstance(row, dict):
        return None
    seed = row.get("seed")
    method = row.get("method")
    if not isinstance(seed, str) or _SEED.fullmatch(seed) is None or not isinstance(method, str):
        return None
    clean = {"seed": seed, "method": method}
    if _is_int(row.get("at")):
        clean["at"] = row["at"]
    if _is_int(row.get("probe")):
        clean["probe"] = row["probe"]
    if is_non_ra_game(row.get("set")) and row["set"] != game_id:
        clean["set"] = row["set"]
    if row.get("provisional") is True:
        clean["provisional"] = True
    if row.get("regroup") is True:
        clean["regroup"] = True
    return clean


def _clean_alias(game_id, row):
    if not is_non_ra_game(game_id) or not isinstance(row, dict):
        return None
    if not is_ra_game(row.get("to")) or not _is_hash(row.get("hash")):
        return None
    if not _is_int(row.get("systemId")) or not _is_int(row.get("at")):
        return None
    return {"to": row["to"], "hash": row["hash"], "systemId": row["systemId"], "at": row["at"]}


def _clean_demoted(game_id, row):
    if not is_ra_game(game_id) or not isinstance(row, dict):
        return None
    if not is_non_ra_game(row.get("to")) or not _is_hash(row.get("hash")):
        return None
    if not _is_int(row.get("systemId")) or not _is_int(row.get("at")):
        return None
    images = row.get("images") if isinstance(row.get("images"), dict) else {}
    clean = {
        "to": row["to"],
        "hash": row["hash"],
        "systemId": row["systemId"],
        "at": row["at"],
        "title": row["title"] if isinstance(row.get("title"), str) else "",
        "images": {
            name: images[name] if isinstance(images.get(name), str) else ""
            for name in ("icon", "ingame", "boxart")
        },
    }
    if row.get("back") is True:
        clean["back"] = True
    return clean


def _ra_ids(values) -> list:
    if not isinstance(values, list):
        return []
    return sorted({value for value in values if is_ra_game(value)})


def _clean_demotions(raw: dict) -> dict:
    state = {"unlinked": {}, "pending": {}, "scan": None, "roots": {}, "holders": {}}
    holders = raw.get("holders")
    for root, rows in (holders if isinstance(holders, dict) else {}).items():
        if _is_abs_path(root) and isinstance(rows, dict):
            state["holders"][root] = {
                key: [path for path in paths if _is_abs_path(path)]
                for key, paths in rows.items() if is_ra_game(game_id_from_key(key)) and isinstance(paths, list)
            }
    unlinked = raw.get("unlinked")
    for key, row in (unlinked if isinstance(unlinked, dict) else {}).items():
        if _LINK.fullmatch(key) is None or not isinstance(row, dict):
            continue
        if not is_ra_game(row.get("from")) or not _is_int(row.get("at")):
            continue
        state["unlinked"][key] = {
            "from": row["from"],
            "at": row["at"],
            "title": row["title"] if isinstance(row.get("title"), str) else "",
            "icon": row["icon"] if isinstance(row.get("icon"), str) else "",
            **({"told": True} if row.get("told") is True else {}),
        }
    pending = raw.get("pending")
    for key, paths in (pending if isinstance(pending, dict) else {}).items():
        if is_ra_game(game_id_from_key(key)) and isinstance(paths, list):
            kept = sorted({path for path in paths if _is_abs_path(path)})
            if kept:
                state["pending"][key] = kept
    roots = raw.get("roots")
    for root, held in (roots if isinstance(roots, dict) else {}).items():
        if _is_abs_path(root):
            state["roots"][root] = _ra_ids(held)
    scan = raw.get("scan")
    if isinstance(scan, dict) and _is_abs_path(scan.get("root")) and _is_int(scan.get("completedAt")):
        lost = {}
        found = scan.get("lost")
        for key, items in (found if isinstance(found, dict) else {}).items():
            if not is_ra_game(game_id_from_key(key)) or not isinstance(items, list):
                continue
            kept = [
                {"seed": item["seed"], "path": item["path"]}
                for item in items
                if isinstance(item, dict) and isinstance(item.get("seed"), str)
                and _SEED.fullmatch(item["seed"]) is not None and _is_abs_path(item.get("path"))
            ]
            if kept:
                lost[key] = kept
        state["scan"] = {
            "root": scan["root"],
            "completedAt": scan["completedAt"],
            "clear": _ra_ids(scan.get("clear")),
            "matched": _ra_ids(scan.get("matched")),
            "lost": lost,
        }
    return state


def held_ids(results: dict) -> list:
    found = set()
    for section in ("supportedGames", "noAchievements"):
        rows = results.get(section)
        for row in rows if isinstance(rows, list) else ():
            if isinstance(row, dict) and is_ra_game(row.get("gameId")):
                found.add(row["gameId"])
    return sorted(found)


def held_paths(results: dict) -> dict:
    found = {}
    for section in ("supportedGames", "noAchievements"):
        rows = results.get(section)
        for row in rows if isinstance(rows, list) else ():
            if not isinstance(row, dict) or not is_ra_game(row.get("gameId")):
                continue
            paths = row.get("paths")
            paths = paths if isinstance(paths, list) else [row.get("path")]
            found.setdefault(row["gameId"], set()).update(path for path in paths if _is_abs_path(path))
    return found


def _clean_entry(entry):
    if not isinstance(entry, dict):
        return None, False
    if not isinstance(entry.get("seed"), str) or not _is_int(entry.get("systemId")):
        return None, False
    if not isinstance(entry.get("name"), str) or not isinstance(entry.get("files"), list):
        return None, False
    files = []
    for item in entry["files"]:
        if not isinstance(item, dict) or not _is_abs_path(item.get("path")) or not _is_hash(item.get("hash")):
            continue
        copy = {"path": item["path"], "hash": item["hash"]}
        if isinstance(item.get("innerName"), str):
            copy["innerName"] = item["innerName"]
        files.append(copy)
    if not files:
        return None, False
    clean = {
        "seed": entry["seed"],
        "systemId": entry["systemId"],
        "name": entry["name"],
        "files": files,
    }
    title = entry.get("title")
    tags = entry.get("tags")
    good_tags = isinstance(tags, list) and all(
        isinstance(tag, list) and len(tag) == 2 and all(isinstance(part, str) for part in tag) for tag in tags
    )
    recompute = not isinstance(title, str) or not good_tags
    if not recompute:
        clean["title"] = title
        clean["tags"] = [list(tag) for tag in tags]
    discs = entry.get("discs")
    if isinstance(discs, list) and all(_is_hash(disc) for disc in discs):
        clean["discs"] = list(discs)
    if _is_abs_path(entry.get("playlist")):
        clean["playlist"] = entry["playlist"]
    return clean, recompute


def picked_entry(pick: dict) -> dict:
    import rom_titles
    title, tags = rom_titles.title_and_tags(rom_titles.title_source(os.path.basename(pick["path"])))
    return {"title": title, "systemId": pick["systemId"], "tags": tags}


def _retitle(entry: dict, rom_titles) -> None:
    if entry.get("playlist"):
        name = os.path.splitext(os.path.basename(entry["playlist"]))[0]
    else:
        first = entry["files"][0]
        name = rom_titles.title_source(os.path.basename(first["path"]), first.get("innerName", ""))
    title, tags = rom_titles.title_and_tags(name)
    if entry.get("discs"):
        tags = [tag for tag in tags if tag[0] != "disc"]
    if entry["systemId"] == cheevo_check_systems.XBOX:
        for item in entry["files"]:
            _title, own = rom_titles.title_and_tags(rom_titles.title_source(os.path.basename(item["path"])))
            tags = [tag for tag in tags if tag in own]
    entry["name"] = name
    entry["title"] = title
    entry["tags"] = [list(tag) for tag in tags]


def _group(rows: dict) -> dict:
    grouped = {}
    for game_id, row in rows.items():
        grouped.setdefault(shard(game_id), {})[game_id] = row
    return grouped


class _Unreadable(Exception):
    pass


class _Newer(Exception):
    pass


class _Registry:
    def __init__(self, ids: dict, seeds: dict, taken, derive_id):
        self.ids = dict(ids)
        for game_id, row in ids.items():
            if "set" in row and row["set"] not in ids:
                self.ids[game_id] = {key: value for key, value in row.items() if key != "set"}
        self.seeds = dict(seeds)
        self._taken = taken
        self._derive_id = derive_id
        self._named = set()
        for row in self.ids.values():
            if "set" in row:
                self._named.add(row["set"])
        self.added = 0

    def own_id(self, seed: str) -> int:
        found = self.seeds.get(seed)
        if found is not None:
            return found
        method = cheevo_check_systems.by_console_id(int(seed.partition(":")[0])).id_method
        probe = 0
        while True:
            game_id = self._derive_id(method, seed, probe)
            if game_id not in self.ids and game_id not in self._taken:
                break
            probe += 1
        row = {"seed": seed, "method": method, "at": int(time.time())}
        if probe:
            row["probe"] = probe
        self.ids[game_id] = row
        self.seeds[seed] = game_id
        self.added += 1
        return game_id

    def resolve(self, game_id: int) -> int:
        seen = set()
        while game_id not in seen:
            seen.add(game_id)
            row = self.ids.get(game_id)
            if row is None or "set" not in row:
                return game_id
            game_id = row["set"]
        return game_id

    def sticky(self, game_id: int):
        row = self.ids.get(game_id)
        if (row is not None and "set" in row) or game_id in self._named:
            return self.resolve(game_id)
        return None

    def unlink(self, members: set) -> None:
        for member in members:
            row = self.edit(member)
            for key in ("set", "provisional", "regroup"):
                row.pop(key, None)
        self._named -= members

    def provisional(self, game_id: int) -> bool:
        row = self.ids.get(game_id)
        return row is not None and row.get("provisional") is True

    def edit(self, game_id: int) -> dict:
        row = dict(self.ids[game_id])
        self.ids[game_id] = row
        return row


class NonRaIndexStore:
    SHARDS = 64

    def __init__(self, *, base_dir: Path):
        self._base_dir = base_dir
        self._lock = threading.Lock()
        self._ids = None
        self._games = None
        self._seeds = None
        self._ids_stamp = None
        self._games_stamp = None
        self._stale = set()
        self._read_only = False
        self._generation = 0
        self._aliases = None
        self._aliases_read_only = False
        self._demoted = {}
        self._final = None
        self._entries = None
        self._library_stamp = 0
        self._registry_listener = None
        self._demotions_lock = threading.Lock()
        self._demotions_newer = False

    @property
    def generation(self) -> int:
        return self._generation

    def _dir(self) -> Path:
        return self._base_dir / "cheevo_check" / "non_ra"

    def _ids_dir(self) -> Path:
        return self._dir() / "ids"

    def _games_dir(self) -> Path:
        return self._dir() / "games"

    def _marker_path(self) -> Path:
        return self._dir() / "absorbed.json"

    def _aliases_path(self) -> Path:
        return self._dir() / "game_aliases.json"

    def _demotions_path(self) -> Path:
        return self._dir() / "demotions.json"

    def _stamp(self, folder: Path):
        try:
            found = os.stat(folder)
        except FileNotFoundError:
            return None
        return (found.st_mtime_ns, found.st_ino)

    def _load_unlocked(self) -> None:
        if self._read_only:
            return
        reloaded = False
        try:
            ids_stamp = self._stamp(self._ids_dir())
            if self._ids is None or ids_stamp != self._ids_stamp:
                reloaded = True
                self._ids = None
                self._seeds = None
                loaded, ids_stamp = self._load_half(self._ids_dir(), "ids", ids_stamp)
                self._ids = loaded
                self._seeds = self._seed_index(loaded)
                self._ids_stamp = ids_stamp
            games_stamp = self._stamp(self._games_dir())
            if self._games is None or games_stamp != self._games_stamp:
                reloaded = True
                self._games = None
                self._stale = set()
                loaded, games_stamp = self._load_half(self._games_dir(), "games", games_stamp)
                self._games = loaded
                self._games_stamp = games_stamp
                self._publish_unlocked(loaded)
        except _Newer:
            self._read_only = True
        except OSError as exc:
            decky.logger.warning("non-ra: reading the index failed: %s", type(exc).__name__)
        if reloaded and self._final is not None:
            self._build_final_unlocked()

    def _load_half(self, folder: Path, kind: str, stamp):
        if stamp is None:
            return {}, None
        rows = {}
        moved = False
        stale = set()
        for name in sorted(os.listdir(folder)):
            if _SHARD_NAME.fullmatch(name) is None:
                continue
            path = folder / name
            try:
                found, old_titles = self._read_shard(path, kind, name[:2])
            except _Unreadable:
                self._move_aside(path)
                moved = True
                continue
            rows.update(found)
            if old_titles:
                stale.add(name[:2])
        if kind == "games":
            self._retitle_stale(rows, stale)
            self._stale = stale
        if moved:
            stamp = self._stamp(folder)
        return rows, stamp

    def _read_shard(self, path: Path, kind: str, shard_name: str):
        try:
            with open(path, "rb") as handle:
                blob = handle.read()
        except FileNotFoundError:
            return {}, False
        try:
            raw = json.loads(blob)
        except (ValueError, RecursionError):
            raise _Unreadable() from None
        if isinstance(raw, dict) and _is_int(raw.get("schemaVersion")) and raw["schemaVersion"] > SCHEMA_VERSION:
            decky.logger.warning("non-ra: %s was written by a newer CheevoDeck; leaving the index alone", path)
            raise _Newer()
        if not isinstance(raw, dict) or not isinstance(raw.get(kind), dict):
            raise _Unreadable()

        rows = {}
        stale = False
        for key, row in raw[kind].items():
            game_id = game_id_from_key(key)
            if not is_non_ra_game(game_id) or shard(game_id) != shard_name:
                continue
            if kind == "ids":
                clean = _clean_id_row(game_id, row)
                if clean is not None:
                    rows[game_id] = clean
                continue
            clean, recompute = _clean_entry(row)
            if clean is None:
                continue
            rows[game_id] = clean
            if recompute:
                stale = True
        if kind == "games":
            import rom_titles
            titles = raw.get("titles")
            if not _is_int(titles) or titles < rom_titles.TITLES_VERSION:
                stale = True
        return rows, stale

    def _retitle_stale(self, rows: dict, stale: set) -> None:
        if not stale:
            return
        import rom_titles
        for game_id, entry in rows.items():
            if shard(game_id) in stale:
                _retitle(entry, rom_titles)

    def _move_aside(self, path: Path) -> None:
        os.replace(path, path.with_name(path.name + ".unreadable"))
        decky.logger.warning("non-ra: %s would not read; moved it aside", f"{path.parent.name}/{path.name}")

    def _seed_index(self, ids: dict) -> dict:
        import non_ra_ids
        seeds = {}
        for game_id in sorted(ids):
            row = ids[game_id]
            held = seeds.get(row["seed"])
            if held is None:
                seeds[row["seed"]] = game_id
                continue
            held_row = ids[held]
            if held == non_ra_ids.derive_id(held_row["method"], held_row["seed"], held_row.get("probe", 0)):
                continue
            if game_id == non_ra_ids.derive_id(row["method"], row["seed"], row.get("probe", 0)):
                seeds[row["seed"]] = game_id
        return seeds

    def _drop_memory(self) -> None:
        self._ids = None
        self._games = None
        self._seeds = None
        self._final = None
        self._entries = None

    def _publish_unlocked(self, games: dict) -> None:
        entries = dict(games)
        if self._demoted:
            self._put_ra_titles(entries)
        self._entries = entries
        self._library_stamp += 1

    def _put_ra_titles(self, entries: dict) -> None:
        import non_ra_promotion
        for ra_id in sorted(self._demoted, reverse=True):
            game_id = non_ra_promotion.final(self._ids or {}, self._aliases or {}, self._demoted, ra_id)
            title = clean_title(self._demoted[ra_id]["title"])
            if title and game_id in entries:
                entries[game_id] = {**entries[game_id], "title": title}

    def entries(self) -> dict:
        entries = self._entries
        if entries is None:
            with self._lock:
                self._load_unlocked()
                entries = self._entries
                if entries is None and not self._read_only:
                    self._library_stamp += 1
        return {} if entries is None else entries

    def library_stamp(self) -> int:
        return self._library_stamp

    def _load_aliases_unlocked(self) -> bool:
        if self._aliases_read_only:
            return True
        path = self._aliases_path()
        try:
            with open(path, "rb") as handle:
                blob = handle.read()
        except FileNotFoundError:
            self._set_aliases({}, {})
            return True
        except OSError as exc:
            decky.logger.warning("non-ra: reading the index failed: %s", type(exc).__name__)
            return False
        try:
            raw = json.loads(blob)
        except (ValueError, RecursionError):
            raw = None
        if isinstance(raw, dict) and _is_int(raw.get("schemaVersion")) and raw["schemaVersion"] > SCHEMA_VERSION:
            decky.logger.warning("non-ra: %s was written by a newer CheevoDeck; leaving the index alone", path)
            self._aliases_read_only = True
            self._set_aliases({}, {})
            return True
        if not isinstance(raw, dict) or not isinstance(raw.get("aliases"), dict):
            try:
                self._move_aside(path)
            except OSError as exc:
                decky.logger.warning("non-ra: reading the index failed: %s", type(exc).__name__)
                return False
            self._set_aliases({}, {})
            return True
        rows = {}
        for key, row in raw["aliases"].items():
            game_id = game_id_from_key(key)
            clean = _clean_alias(game_id, row)
            if clean is not None:
                rows[game_id] = clean
        demoted = {}
        found = raw.get("demoted")
        for key, row in (found if isinstance(found, dict) else {}).items():
            game_id = game_id_from_key(key)
            clean = _clean_demoted(game_id, row)
            if clean is not None:
                demoted[game_id] = clean
        self._set_aliases(rows, demoted)
        return True

    def _set_aliases(self, rows: dict, demoted: dict) -> None:
        if rows == self._aliases and demoted == self._demoted:
            return
        retitle = demoted != self._demoted
        self._aliases = rows
        self._demoted = demoted
        if self._final is not None:
            self._build_final_unlocked()
        if retitle and self._games is not None:
            self._publish_unlocked(self._games)

    def _build_final_unlocked(self) -> None:
        import non_ra_promotion
        if self._ids is None:
            self._final = {}
        else:
            if self._aliases is None:
                self._load_aliases_unlocked()
            self._final = non_ra_promotion.move_map(self._ids, self._aliases or {}, self._demoted)
        self._library_stamp += 1

    def _final_unlocked(self) -> dict:
        if self._final is None:
            self._load_unlocked()
            if self._final is None:
                self._build_final_unlocked()
        return self._final

    @property
    def has_demotions(self) -> bool:
        return bool(self._demoted)

    def is_demoted(self, game_id) -> bool:
        row = self._demoted.get(game_id) if is_ra_game(game_id) else None
        return row is not None and not row.get("back")

    def demoted_rows(self) -> dict:
        return {game_id: dict(row) for game_id, row in self._demoted.items()}

    def load_demoted(self) -> None:
        with self._lock:
            self._load_aliases_unlocked()

    def resolve(self, game_id):
        if not is_non_ra_game(game_id) and (not self._demoted or not is_ra_game(game_id)):
            return game_id
        final = self._final
        if final is None:
            with self._lock:
                final = self._final_unlocked()
        return final.get(game_id, game_id)

    def resolve_built(self, game_id):
        final = self._final
        if final is None:
            return game_id
        if not is_non_ra_game(game_id) and (not self._demoted or not is_ra_game(game_id)):
            return game_id
        return final.get(game_id, game_id)

    def move_map(self) -> dict:
        with self._lock:
            return dict(self._final_unlocked())

    def files_of(self, game_id: int) -> list:
        with self._lock:
            self._load_unlocked()
            if self._read_only or self._games is None:
                return []
            entry = self._games.get(game_id)
            if entry is None:
                return []
            return sorted({os.path.basename(item["path"]) for item in entry["files"]})

    def hashes_of(self, game_id: int) -> set:
        with self._lock:
            self._load_unlocked()
            import non_ra_promotion
            return non_ra_promotion.hashes_of(self._ids or {}, game_id)

    def console_of(self, game_id: int) -> int:
        with self._lock:
            self._load_unlocked()
            row = (self._ids or {}).get(game_id)
            return int(row["seed"].partition(":")[0]) if row is not None else 0

    def console_ids(self) -> set:
        with self._lock:
            self._load_unlocked()
            if self._read_only or self._games is None:
                return set()
            return {entry["systemId"] for entry in self._games.values()}

    def plan_aliases(self, consoles: dict):
        with self._lock:
            self._load_unlocked()
            if self._read_only:
                return "read-only"
            loaded = self._load_aliases_unlocked()
            if self._aliases_read_only:
                return "read-only"
            if not loaded or self._ids is None or self._games is None:
                return None
            import non_ra_promotion
            added, moved = non_ra_promotion.place(self._ids, self._aliases, consoles)
            return {"added": added, "moved": moved}

    def write_aliases(self, plan: dict) -> bool:
        with self._lock:
            if self._read_only or not self._load_aliases_unlocked() or self._aliases_read_only:
                return False
            rows = dict(self._aliases)
            demoted = dict(self._demoted)
            added = 0
            moved = 0
            settled = 0
            dropped = 0
            for game_id in sorted(plan["added"]):
                if game_id not in rows:
                    rows[game_id] = dict(plan["added"][game_id])
                    added += 1
            for game_id in sorted(plan["moved"]):
                row = plan["moved"][game_id]
                held = rows.get(game_id)
                if held is not None and held["hash"] == row["hash"] and held["to"] != row["to"]:
                    rows[game_id] = {**held, "to": row["to"]}
                    moved += 1
            for game_id in plan.get("drop", ()):
                if rows.pop(game_id, None) is not None:
                    dropped += 1
            for game_id in sorted(plan.get("delete", ())):
                if demoted.pop(game_id, None) is not None:
                    settled += 1
            for game_id in sorted(plan.get("back", ())):
                held = demoted.get(game_id)
                if held is not None and not held.get("back"):
                    demoted[game_id] = {**held, "back": True}
                    settled += 1
            demoting = [
                game_id for game_id in sorted(plan.get("demote", {}))
                if game_id not in demoted or demoted[game_id].get("back")
            ]
            for game_id in demoting:
                demoted[game_id] = dict(plan["demote"][game_id])
            if not added and not moved and not dropped and not settled and not demoting:
                return True
            if not self._save_aliases_unlocked(rows, demoted):
                return False
            if added or moved:
                decky.logger.info("non-ra: %d game(s) now on RetroAchievements (%d moved)", added, moved)
            if demoting:
                decky.logger.info("non-ra: %d game(s) no longer on RetroAchievements", len(demoting))
            if dropped:
                decky.logger.info("non-ra: %d non-RA game(s) on their own again", dropped)
            return True

    def _save_aliases_unlocked(self, rows: dict, demoted: dict) -> bool:
        body = {"schemaVersion": SCHEMA_VERSION, "aliases": {str(key): rows[key] for key in sorted(rows)}}
        if demoted:
            body["demoted"] = {str(key): demoted[key] for key in sorted(demoted)}
        blob = json.dumps(body, separators=(",", ":")).encode("utf-8")
        try:
            ensure_dir(self._dir())
            with atomic_file(self._aliases_path()) as fh:
                fh.write(blob)
                fh.flush()
                os.fsync(fh.fileno())
            self._sync_dir(self._dir())
        except OSError as exc:
            decky.logger.warning("non-ra: writing the index failed: %s", type(exc).__name__)
            return False
        self._set_aliases(rows, demoted)
        return True

    def forget_ra_images(self, game_id, slots) -> bool:
        with self._lock:
            loaded = self._load_aliases_unlocked()
            final = self._final_unlocked()
            demoted = dict(self._demoted)
            for ra_id, row in self._demoted.items():
                if game_id is None or final.get(row["to"], row["to"]) == game_id:
                    demoted[ra_id] = {**row, "images": {**row["images"], **dict.fromkeys(slots, "")}}
            if demoted == self._demoted:
                return True
            if not loaded or self._read_only or self._aliases_read_only:
                return False
            return self._save_aliases_unlocked(self._aliases, demoted)

    def absorb_scan(self, results: dict, copies: list, walked: set, fingerprint, generation: int) -> None:
        with self._lock:
            if self._read_only or generation != self._generation:
                return
            self._absorb_unlocked(
                results["root"], results["completedAt"], fingerprint, copies, walked,
                _ra_paths(results), keep_unseen=False,
            )

    def _absorb_unlocked(self, root, completed_at, fingerprint, rows, walked, ra_paths, keep_unseen) -> None:
        try:
            self._absorb_steps(root, completed_at, fingerprint, rows, walked, ra_paths, keep_unseen)
        except BaseException:
            self._drop_memory()
            raise

    def _absorb_steps(self, root, completed_at, fingerprint, rows, walked, ra_paths, keep_unseen) -> None:
        self._load_unlocked()
        if self._read_only or self._ids is None or self._games is None:
            return
        import non_ra_ids
        import rom_titles

        fresh = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            path = row.get("path")
            system_id = row.get("systemId")
            digest = row.get("raHash")
            if not _is_abs_path(path) or "\0" in path:
                continue
            if not _is_int(system_id) or cheevo_check_systems.by_console_id(system_id) is None:
                continue
            if not isinstance(digest, str) or _HASH.fullmatch(digest) is None:
                continue
            name = row.get("file")
            item = {
                "path": path,
                "systemId": system_id,
                "hash": digest,
                "file": name if isinstance(name, str) and name else os.path.basename(path),
            }
            inner = row.get("innerName")
            if isinstance(inner, str) and inner:
                item["innerName"] = inner
            if system_id in disc_sets.SYSTEMS:
                item["real"] = os.path.realpath(path)
            fresh.append(item)

        folders = {}
        for item in fresh:
            if "real" in item:
                folder = os.path.dirname(item["path"])
                folders[folder] = None
                folders[os.path.dirname(folder)] = None
        listed = set()
        playlists = {}
        for folder in folders:
            try:
                names = os.listdir(folder)
            except OSError:
                continue
            listed.add(folder)
            for name in sorted(names):
                if not name.lower().endswith(".m3u"):
                    continue
                path = os.path.join(folder, name)
                if path in playlists:
                    continue
                playlists[path] = [
                    os.path.realpath(entry) for entry in steam_shortcuts.expand_playlist(path) if "\0" not in entry
                ]

        gone = set(path for path in ra_paths if isinstance(path, str))
        ra_reals = set()
        for path in ra_paths:
            if not _is_abs_path(path) or "\0" in path:
                continue
            folder = os.path.dirname(path)
            if folder in listed or os.path.dirname(folder) in listed:
                ra_reals.add(os.path.realpath(path))
        if ra_reals:
            attached = set()
            for entries in playlists.values():
                if any(entry in ra_reals for entry in entries):
                    attached.update(entries)
            kept = []
            for item in fresh:
                if item.get("real") in attached:
                    gone.add(item["path"])
                else:
                    kept.append(item)
            fresh = kept

        registry = _Registry(self._ids, self._seeds, self._games, non_ra_ids.derive_id)
        regrouped = {} if keep_unseen else self._forget_discs(registry, fresh)
        found_units = non_ra_ids.units(fresh, playlists, registry)

        for unit in found_units:
            unit_id = unit["id"]
            for own in unit["members"].values():
                if own != unit_id and registry.ids[own].get("set") != unit_id:
                    registry.edit(own)["set"] = unit_id
            for key in unit["retired"]:
                row = registry.edit(key)
                row["set"] = unit_id
                row.pop("provisional", None)
            row = registry.edit(unit_id)
            if unit["provisional"]:
                row["provisional"] = True
            else:
                row.pop("provisional", None)

        games = dict(self._games)
        changed = set()
        unit_of = {node: unit["id"] for unit in found_units for node in unit["nodes"]}
        placed_ids = {own for unit in found_units for own in unit["members"].values()}
        for game_id, (members, first_disc) in regrouped.items():
            heir = unit_of[first_disc]
            for member in members - placed_ids - {heir}:
                registry.edit(member)["set"] = heir
            if game_id in games:
                entry = {key: value for key, value in games[game_id].items() if key != "playlist"}
                games[game_id] = {**entry, "files": list(entry["files"])}
                changed.add(game_id)

        def files_of(game_id):
            if game_id not in changed:
                games[game_id] = dict(games[game_id])
                games[game_id]["files"] = list(games[game_id]["files"])
                changed.add(game_id)
            return games[game_id]["files"]

        new_paths = set(item["path"] for item in fresh)
        prefix = root.rstrip("/") + "/"
        for game_id, entry in self._games.items():
            keep = []
            for item in entry["files"]:
                path = item["path"]
                if path in new_paths:
                    continue
                if path == root or path.startswith(prefix):
                    if keep_unseen:
                        if path in gone:
                            continue
                    elif path not in walked or path in gone:
                        continue
                keep.append(item)
            if len(keep) != len(entry["files"]):
                files_of(game_id)[:] = keep

        holders = {}
        for game_id, entry in games.items():
            for item in entry["files"]:
                holders.setdefault((entry["systemId"], item["hash"]), set()).add(game_id)

        newest = {}
        for unit in found_units:
            unit_id = unit["id"]
            moved = []
            for node in unit["nodes"]:
                for holder in sorted(holders.pop(node, ())):
                    files = files_of(holder)
                    keep = []
                    for item in files:
                        if item["hash"] == node[1]:
                            moved.append(item)
                        else:
                            keep.append(item)
                    files[:] = keep
            if unit_id not in games:
                games[unit_id] = {"seed": registry.ids[unit_id]["seed"], "systemId": unit["nodes"][0][0], "files": []}
                changed.add(unit_id)
            placed = {}
            for item in files_of(unit_id) + moved:
                placed[item["path"]] = item
            for row in unit["rows"]:
                item = {"path": row["path"], "hash": row["hash"]}
                if "innerName" in row:
                    item["innerName"] = row["innerName"]
                placed[item["path"]] = item
            files_of(unit_id)[:] = list(placed.values())
            for node in unit["nodes"]:
                holders.setdefault(node, set()).add(unit_id)
            newest[unit_id] = unit

        for game_id in sorted(games):
            target = registry.resolve(game_id)
            if target == game_id or not games[game_id]["files"]:
                continue
            moving = files_of(game_id)
            if target not in games:
                games[target] = {"seed": registry.ids[target]["seed"], "systemId": games[game_id]["systemId"], "files": []}
                changed.add(target)
            placed = {item["path"]: item for item in files_of(target)}
            for item in moving:
                placed.setdefault(item["path"], item)
            files_of(target)[:] = list(placed.values())
            moving[:] = []

        for game_id in self._games:
            if shard(game_id) in self._stale:
                changed.add(game_id)
        for game_id in sorted(changed):
            entry = games.get(game_id)
            if entry is None:
                continue
            if not entry["files"]:
                del games[game_id]
                continue
            games[game_id] = self._rebuilt(game_id, entry, registry, newest.get(game_id), rom_titles)

        self._write(registry, games, root, completed_at, fingerprint, len(found_units))

    def _forget_discs(self, registry: _Registry, fresh: list) -> dict:
        import non_ra_ids
        first_paths = {}
        for item in sorted(fresh, key=lambda item: item["path"]):
            first_paths.setdefault((item["systemId"], item["hash"]), item["path"])
        regrouped = {}
        for game_id in [each for each, row in registry.ids.items() if row.get("regroup")]:
            members = {each for each in registry.ids if registry.resolve(each) == game_id}
            seeds = {registry.ids[member]["seed"] for member in members}
            found = [node for node in first_paths if non_ra_ids.seed_key(*node) in seeds]
            if not found:
                continue
            order = self._games.get(game_id, {}).get("discs", [])
            found.sort(key=lambda node: (order.index(node[1]) if node[1] in order else len(order), first_paths[node]))
            regrouped[game_id] = (members, found[0])
        for members, _first_disc in regrouped.values():
            registry.unlink(members)
        return regrouped

    def _rebuilt(self, game_id: int, entry: dict, registry: _Registry, unit, rom_titles) -> dict:
        files = entry["files"]
        first_path = {}
        for item in sorted(files, key=lambda item: item["path"]):
            first_path.setdefault(item["hash"], item["path"])
        order = []
        if unit is not None:
            for node in unit["nodes"]:
                if node[1] in first_path and node[1] not in order:
                    order.append(node[1])
        for digest in entry.get("discs", ()):
            if digest in first_path and digest not in order:
                order.append(digest)
        for digest in sorted(first_path, key=lambda digest: first_path[digest]):
            if digest not in order:
                order.append(digest)
        place = {digest: index for index, digest in enumerate(order)}

        row = registry.ids.get(game_id)
        rebuilt = {
            "seed": row["seed"] if row is not None else entry["seed"],
            "systemId": entry["systemId"],
            "files": sorted(files, key=lambda item: (place[item["hash"]], item["path"])),
        }
        if len(order) >= 2:
            rebuilt["discs"] = order
        playlist = unit["playlist"] if unit is not None else ""
        if not playlist and entry.get("playlist") and os.path.exists(entry["playlist"]):
            playlist = entry["playlist"]
        if playlist:
            rebuilt["playlist"] = playlist
        _retitle(rebuilt, rom_titles)
        return {
            "seed": rebuilt["seed"],
            "systemId": rebuilt["systemId"],
            "name": rebuilt["name"],
            "title": rebuilt["title"],
            "tags": rebuilt["tags"],
            "files": rebuilt["files"],
            **({"discs": rebuilt["discs"]} if "discs" in rebuilt else {}),
            **({"playlist": rebuilt["playlist"]} if "playlist" in rebuilt else {}),
        }

    def _write(self, registry: _Registry, games: dict, root, completed_at, fingerprint, unit_count: int) -> None:
        import rom_titles
        old_ids = _group(self._ids)
        new_ids = _group(registry.ids)
        old_games = _group(self._games)
        new_games = _group(games)
        ids_changed = sorted(name for name in set(old_ids) | set(new_ids) if old_ids.get(name, {}) != new_ids.get(name, {}))
        games_changed = sorted(
            name for name in set(old_games) | set(new_games) | self._stale
            if name in self._stale or old_games.get(name, {}) != new_games.get(name, {})
        )
        try:
            if ids_changed:
                self._write_ids(ids_changed, old_ids, new_ids)
            if games_changed:
                ensure_dir(self._games_dir())
                for name in games_changed:
                    rows = new_games.get(name, {})
                    save_json_file(
                        self._games_dir() / f"{name}.json",
                        {
                            "schemaVersion": SCHEMA_VERSION,
                            "titles": rom_titles.TITLES_VERSION,
                            "games": {str(key): rows[key] for key in sorted(rows)},
                        },
                        compact=True,
                    )
                    for key in old_games.get(name, {}):
                        self._games.pop(key, None)
                    self._games.update(rows)
                    self._stale.discard(name)
            self._write_marker(root, completed_at, fingerprint)
        except OSError as exc:
            decky.logger.warning("non-ra: writing the index failed: %s", type(exc).__name__)
            self._drop_memory()
            return
        self._ids_stamp = self._stamp(self._ids_dir())
        self._games_stamp = self._stamp(self._games_dir())
        if self._final is not None:
            self._build_final_unlocked()
        self._publish_unlocked(self._games)
        if ids_changed or games_changed:
            decky.logger.info(
                "non-ra: indexed %d game(s) from %s (%d new id(s))", unit_count, root, registry.added,
            )
        if ids_changed:
            self._notify_registry()

    def _write_ids(self, names: list, old_ids: dict, new_ids: dict) -> None:
        ensure_dir(self._ids_dir())
        for name in names:
            rows = new_ids.get(name, {})
            blob = json.dumps(
                {"schemaVersion": SCHEMA_VERSION, "ids": {str(key): rows[key] for key in sorted(rows)}},
                separators=(",", ":"),
            ).encode("utf-8")
            with atomic_file(self._ids_dir() / f"{name}.json") as fh:
                fh.write(blob)
                fh.flush()
                os.fsync(fh.fileno())
            for key in old_ids.get(name, {}):
                self._ids.pop(key, None)
            self._ids.update(rows)
        self._sync_dir(self._ids_dir())
        self._seeds = self._seed_index(self._ids)

    def regroup(self, game_id: int) -> bool:
        with self._lock:
            self._load_unlocked()
            if self._read_only or self._ids is None or self._games is None:
                return False
            if game_id not in self._ids or not self._games.get(game_id, {}).get("discs"):
                return False
            old_ids = _group(self._ids)
            new_ids = _group({**self._ids, game_id: {**self._ids[game_id], "regroup": True}})
            try:
                self._write_ids([shard(game_id)], old_ids, new_ids)
            except OSError as exc:
                decky.logger.warning("non-ra: writing the index failed: %s", type(exc).__name__)
                self._drop_memory()
                return False
            self._ids_stamp = self._stamp(self._ids_dir())
            return True

    def is_regrouping(self, game_id: int) -> bool:
        with self._lock:
            self._load_unlocked()
            return bool((self._ids or {}).get(game_id, {}).get("regroup"))

    def listen_for_registry(self, callback) -> None:
        self._registry_listener = callback

    def _notify_registry(self) -> None:
        listener = self._registry_listener
        if listener is None:
            return
        try:
            listener()
        except Exception as exc:
            decky.logger.warning("non-ra: the registry listener failed: %s", type(exc).__name__)

    def _sync_dir(self, folder: Path) -> None:
        fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)

    def _write_marker(self, root, completed_at, fingerprint) -> None:
        ensure_dir(self._dir())
        save_json_file(
            self._marker_path(),
            {
                "schemaVersion": SCHEMA_VERSION,
                "root": root,
                "completedAt": completed_at,
                "fingerprint": list(fingerprint) if fingerprint is not None else None,
            },
            compact=True,
        )

    def _read_marker(self):
        try:
            with open(self._marker_path(), "rb") as handle:
                raw = json.loads(handle.read())
        except (OSError, ValueError, RecursionError):
            return None
        return _marker_shape(raw)

    def clear_games(self) -> list:
        with self._lock:
            return self._clear_games_unlocked()

    def _clear_games_unlocked(self) -> list:
        had = False
        try:
            os.unlink(self._marker_path())
            had = True
        except FileNotFoundError:
            pass
        except OSError as exc:
            decky.logger.warning("non-ra: clearing the index failed: %s", type(exc).__name__)
            return []
        if self._games_dir().exists():
            had = True
        shutil.rmtree(self._games_dir(), ignore_errors=True)
        self._games = None
        self._stale = set()
        self._publish_unlocked({})
        return ["non_ra games"] if had else []

    def forget(self) -> None:
        with self._lock:
            self._generation += 1
            self._drop_memory()
            self._read_only = False
            self._aliases = {}
            self._aliases_read_only = False
            self._demoted = {}
            self._final = {}
            self._publish_unlocked({})

    def start_bootstrap_if_due(self, cheevo_check_store) -> bool:
        fingerprint = cheevo_check_store.results_fingerprint()
        has_marker = self._marker_path().exists()
        if fingerprint is None and not has_marker:
            return False
        marker = self._read_marker() if has_marker else None
        if marker == "newer":
            return False
        if marker is not None and fingerprint is not None and marker["fingerprint"] == list(fingerprint):
            return False
        generation = self._generation
        threading.Thread(
            target=self._bootstrap,
            args=(cheevo_check_store, generation),
            name="non-ra-index",
            daemon=True,
        ).start()
        return True

    def _bootstrap(self, cheevo_check_store, generation: int) -> None:
        try:
            with self._lock:
                if generation != self._generation:
                    return
                self._load_unlocked()
                if self._read_only or self._ids is None or self._games is None:
                    return
                self._bootstrap_unlocked(cheevo_check_store)
        except Exception as exc:
            decky.logger.warning("non-ra: bootstrap failed: %s", type(exc).__name__)

    def _bootstrap_unlocked(self, cheevo_check_store) -> None:
        before = cheevo_check_store.results_fingerprint()
        results = cheevo_check_store.load_results()
        after = cheevo_check_store.results_fingerprint()
        if before != after:
            return
        if results is None:
            if self._marker_path().exists():
                self._clear_games_unlocked()
            if before is not None:
                self._skip(None, None, before)
            return
        root = results.get("root")
        completed_at = results.get("completedAt")
        if not isinstance(root, str) or not root.startswith("/") or not _is_int(completed_at):
            self._skip(root, completed_at, before)
            return
        if completed_at < FIRST_RELEASE_AT:
            self._skip(root, completed_at, before)
            return
        marker = self._read_marker()
        if isinstance(marker, dict) and marker["root"] == root and marker["completedAt"] == completed_at:
            self._save_marker(root, completed_at, before)
            return
        self._absorb_unlocked(
            root, completed_at, before, results.get("unsupported") or [], set(),
            _ra_paths(results), keep_unseen=True,
        )
        self.save_scan_evidence(root, held_ids(results), None)

    def _skip(self, root, completed_at, fingerprint) -> None:
        self._save_marker(
            root if isinstance(root, str) else "",
            completed_at if _is_int(completed_at) else 0,
            fingerprint,
        )

    def _save_marker(self, root, completed_at, fingerprint) -> None:
        try:
            self._write_marker(root, completed_at, fingerprint)
        except OSError as exc:
            decky.logger.warning("non-ra: writing the index failed: %s", type(exc).__name__)

    def _read_demotions(self):
        found, raw = read_store_file(self._demotions_path())
        if found == "newer":
            if not self._demotions_newer:
                self._demotions_newer = True
                decky.logger.warning(
                    "non-ra: %s was written by a newer CheevoDeck; leaving the index alone", self._demotions_path(),
                )
            return None
        if found != "ok":
            return {"unlinked": {}, "pending": {}, "scan": None, "roots": {}, "holders": {}}
        return _clean_demotions(raw)

    def _write_demotions(self, state: dict) -> None:
        ensure_dir(self._dir())
        save_json_file(self._demotions_path(), {"schemaVersion": SCHEMA_VERSION, **state}, compact=True)

    def record_unlinked(self, rows: dict) -> None:
        with self._demotions_lock:
            state = self._read_demotions()
            if state is None:
                return
            now = int(time.time())
            for key in sorted(rows):
                if _LINK.fullmatch(key) is not None:
                    state["unlinked"][key] = {**rows[key], "at": now}
            unlinked = state["unlinked"]
            if len(unlinked) > MAX_UNLINKED:
                kept = sorted(unlinked, key=lambda key: (unlinked[key]["at"], key))[-MAX_UNLINKED:]
                state["unlinked"] = {key: unlinked[key] for key in sorted(kept)}
            try:
                self._write_demotions(state)
            except OSError as exc:
                decky.logger.warning("non-ra: writing the index failed: %s", type(exc).__name__)

    def demotion_state(self):
        with self._demotions_lock:
            return self._read_demotions()

    def save_scan_evidence(self, root: str, held: list, verdict, holders=None) -> None:
        with self._demotions_lock:
            state = self._read_demotions()
            if state is None:
                return
            changed = state["roots"].get(root) != held
            state["roots"][root] = held
            if holders is not None and holders != state["holders"]:
                state["holders"] = holders
                changed = True
            if verdict is not None:
                state["scan"] = {
                    "root": root,
                    "completedAt": verdict["completedAt"],
                    "clear": verdict["clear"],
                    "matched": verdict["matched"],
                    "lost": verdict["lost"],
                }
                state["pending"] = verdict["pending"]
                changed = True
            if not changed:
                return
            try:
                self._write_demotions(state)
            except OSError as exc:
                decky.logger.warning("non-ra: writing the index failed: %s", type(exc).__name__)
                return
        self._notify_registry()

    def settle_demotions(self, prune: list, demoted, stamp, told=()) -> tuple:
        with self._demotions_lock:
            before = stamp()
            state = self._read_demotions()
            if state is None:
                return False, before, before
            changed = False
            for key in prune:
                if state["unlinked"].pop(key, None) is not None:
                    changed = True
            for key in told:
                row = state["unlinked"].get(key)
                if row is not None and not row.get("told"):
                    row["told"] = True
                    changed = True
            scan = state["scan"]
            if scan is not None:
                linked = {key.partition(":")[2] for key in prune}
                lost = {}
                for key, items in scan["lost"].items():
                    kept = [item for item in items if item["seed"].partition(":")[2] not in linked]
                    if kept:
                        lost[key] = kept
                if lost != scan["lost"]:
                    scan["lost"] = lost
                    changed = True
                clear = [game_id for game_id in scan["clear"] if game_id not in demoted]
                if clear != scan["clear"]:
                    scan["clear"] = clear
                    changed = True
            if not changed:
                return True, before, before
            try:
                self._write_demotions(state)
            except OSError as exc:
                decky.logger.warning("non-ra: writing the index failed: %s", type(exc).__name__)
                return False, before, stamp()
            return True, before, stamp()

    def plan_demotions(self, consoles: dict, picked, hashes: dict):
        with self._lock:
            self._load_unlocked()
            if self._read_only or self._ids is None or self._games is None:
                return None
            if not self._load_aliases_unlocked() or self._aliases_read_only:
                return None
            with self._demotions_lock:
                state = self._read_demotions()
            if state is None:
                return None
            import non_ra_promotion
            return non_ra_promotion.plan_demotions(
                self._ids, self._seeds, self._games, self._aliases, self._demoted, state, consoles, picked, hashes,
            )
