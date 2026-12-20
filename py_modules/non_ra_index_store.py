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
from utils import atomic_file, ensure_dir, game_id_from_key, is_non_ra_game, save_json_file


SCHEMA_VERSION = 1

FIRST_RELEASE_AT = 1792842812

_SHARD_NAME = re.compile(r"[0-9a-f]{2}\.json")
_SEED = re.compile(r"[^:\s]+:[0-9a-f]{32}")
_HASH = re.compile(r"[0-9a-f]{32}")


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
    return clean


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


def _retitle(entry: dict, rom_titles) -> None:
    if entry.get("playlist"):
        name = os.path.splitext(os.path.basename(entry["playlist"]))[0]
    else:
        first = entry["files"][0]
        name = rom_titles.title_source(os.path.basename(first["path"]), first.get("innerName", ""))
    title, tags = rom_titles.title_and_tags(name)
    if entry.get("discs"):
        tags = [tag for tag in tags if tag[0] != "disc"]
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
    def __init__(self, ids: dict, seeds: dict, taken, derive_id, method: str):
        self.ids = dict(ids)
        for game_id, row in ids.items():
            if "set" in row and row["set"] not in ids:
                self.ids[game_id] = {key: value for key, value in row.items() if key != "set"}
        self.seeds = dict(seeds)
        self._taken = taken
        self._derive_id = derive_id
        self._method = method
        self._named = set()
        for row in self.ids.values():
            if "set" in row:
                self._named.add(row["set"])
        self.added = 0

    def own_id(self, seed: str) -> int:
        found = self.seeds.get(seed)
        if found is not None:
            return found
        probe = 0
        while True:
            game_id = self._derive_id(self._method, seed, probe)
            if game_id not in self.ids and game_id not in self._taken:
                break
            probe += 1
        row = {"seed": seed, "method": self._method, "at": int(time.time())}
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

    def _stamp(self, folder: Path):
        try:
            found = os.stat(folder)
        except FileNotFoundError:
            return None
        return (found.st_mtime_ns, found.st_ino)

    def _load_unlocked(self) -> None:
        try:
            ids_stamp = self._stamp(self._ids_dir())
            if self._ids is None or ids_stamp != self._ids_stamp:
                self._ids = None
                self._seeds = None
                loaded, ids_stamp = self._load_half(self._ids_dir(), "ids", ids_stamp)
                self._ids = loaded
                self._seeds = self._seed_index(loaded)
                self._ids_stamp = ids_stamp
            games_stamp = self._stamp(self._games_dir())
            if self._games is None or games_stamp != self._games_stamp:
                self._games = None
                self._stale = set()
                loaded, games_stamp = self._load_half(self._games_dir(), "games", games_stamp)
                self._games = loaded
                self._games_stamp = games_stamp
        except _Newer:
            self._read_only = True
        except OSError as exc:
            decky.logger.warning("non-ra: reading the index failed: %s", type(exc).__name__)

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
        except ValueError:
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

        registry = _Registry(self._ids, self._seeds, self._games, non_ra_ids.derive_id, non_ra_ids.METHOD_RA)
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
                ensure_dir(self._ids_dir())
                for name in ids_changed:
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
        if ids_changed or games_changed:
            decky.logger.info(
                "non-ra: indexed %d game(s) from %s (%d new id(s))", unit_count, root, registry.added,
            )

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
        except (OSError, ValueError):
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
        return ["non_ra games"] if had else []

    def forget(self) -> None:
        with self._lock:
            self._generation += 1
            self._drop_memory()
            self._read_only = False

    def start_bootstrap_if_due(self, settings_store, cheevo_check_store) -> bool:
        fingerprint = cheevo_check_store.results_fingerprint()
        has_marker = self._marker_path().exists()
        if fingerprint is None and not has_marker:
            return False
        if not settings_store.front_end_on(settings_store.load_config()):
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
