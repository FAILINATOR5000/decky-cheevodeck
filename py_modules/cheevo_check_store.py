import os
import re
from pathlib import Path, PurePosixPath

import threading
import time
from types import MappingProxyType

import decky
import cheevo_check_systems as systems

from utils import (
    NewerSchemaFile,
    ensure_dir,
    game_id_from_key,
    is_newer_schema,
    is_non_ra_game,
    is_ra_game,
    load_json_file,
    read_store_file,
    refuse_newer_file,
    report_newer_schema,
    save_json_file,
    to_int,
)


CURRENT_SCHEMA_VERSION = 1

MAX_ROWS_PER_SECTION = 10000

MAX_SUPPORTED_ROWS = 25000

MAX_NO_SET_ROWS = 25000

PICKED_SCHEMA_VERSION = 1
MAX_PICKED_GAMES = 500
_PICKED_HASH = re.compile(r"^[0-9a-f]{32}$")

FOLDER_SYSTEMS_SCHEMA_VERSION = 1
MAX_FOLDER_SYSTEMS = 5000


class CheevoCheckStore:
    """Everything Cheevo Check keeps on disk, which is four separate files.

    Deliberately isolated from the rest of the plugin: its own directory, its
    own RA data, its own idea of freshness. It does not share
    games_list_cache_store, which is a decision rather than an oversight,
    because the set picker's list is filtered to games that have achievements
    and that is exactly the distinction this feature exists to draw.

    Global rather than per-account, so the directory sits at the runtime_dir
    root and never repoints. None of the files depend on who is signed in:
    ra_data.json is RA's public hash list, identical for everyone, and the rest
    describe the user's own files on their own drive.

    ``results.json``
        The last scan's verdict. Written once, at the end, as a replacement, so
            an
        interrupted scan leaves the previous results whole rather than a
            truncated
        list that looks complete.

    ``ra_data.json``
        Every hash RetroAchievements knows, for every console fetched so far:
        by a Scan, by Download RA Game Data, or when a subset needed its
        console. Each console carries its own fetchedAt and is replaced whole
        when it is fetched again, so the file need not hold every console.

    ``hashes.json``
        The hashes computed for the user's own files, behind the Cache Local
            Hashes
        toggle. Keyed on (console, realpath, size, mtime_ns), and the mtime is
            what
        makes a swapped-in different dump of the same size re-hash instead of
            silently
        returning the old answer.

    ``verify_results.json``
        What the full-hash check made of those same files, when the Verify Full
            Hashes
        toggle was on. A separate file rather than more keys in results.json,
            and the
        reason is one-directional: save_results runs at the end of every scan,
            so
        verification living in there would mean a single Scan with the toggle
            off
        silently destroying an hour of work. Separate file, same lifetime:
        clear_results drops both, because these rows describe the files that
            scan
        found and mean nothing once it is gone.
    """

    def __init__(self, *, base_dir: Path):
        self._base_dir = base_dir
        self._lock = threading.Lock()
        self._read_lock = threading.Lock()
        self._results_lock = threading.Lock()
        self._results_cache = (None, None)
        self._verify_cache = (None, None)
        self._summary_cache = (None, None)
        self._consoles_cache = (None, frozenset())
        self._hash_cache = (None, {})
        self._hash_lock = threading.Lock()
        self._ra_data_listener = None
        self._unlinked_listener = None

    def _dir(self) -> Path:
        return self._base_dir / "cheevo_check"

    def _results_path(self) -> Path:
        return self._dir() / "results.json"

    def _ra_data_path(self) -> Path:
        return self._dir() / "ra_data.json"

    def _hash_cache_path(self) -> Path:
        return self._dir() / "hashes.json"

    def _verify_results_path(self) -> Path:
        return self._dir() / "verify_results.json"

    def _picked_path(self) -> Path:
        return self._dir() / "picked_games.json"

    def _picked_nra_path(self) -> Path:
        return self._dir() / "picked_games_nra.json"

    def _folder_systems_path(self) -> Path:
        return self._dir() / "folder_systems.json"

    _SECTIONS = (
        ("unsupported", MAX_ROWS_PER_SECTION),
        ("noAchievements", MAX_NO_SET_ROWS),
        ("failed", MAX_ROWS_PER_SECTION),
        ("supportedGames", MAX_SUPPORTED_ROWS),
    )

    def results_fingerprint(self):
        """What identifies the current results file, without reading it.

        The library badge asks on every game page a user opens, and on a big
        library results.json is megabytes, so parsing the whole thing to read
        one timestamp is the wrong shape entirely. A stat is microseconds and
        moves whenever save_results replaces the file, which is the only way
        the contents ever change.

        None when there is no file, which is the same answer an empty scan
        gives and needs no special case at the caller.
        """
        try:
            stat = self._results_path().stat()
        except OSError:
            return None
        return (stat.st_mtime_ns, stat.st_size)

    def load_results(self):
        """The last scan's verdict, with every list field guaranteed present.

        The filling-in is the point. A results file written before a section
        existed passes the version check and comes back missing that key, and
        the page then reads .length off undefined and takes the whole plugin
        down with it. Sections get added; a read of an older file has to heal
        rather than half-answer.
        """
        stamp = self.results_fingerprint()
        if stamp is None:
            return None
        cached = self._results_cache
        if cached[0] == stamp:
            return cached[1]
        with self._read_lock:
            if self._results_cache[0] != stamp:
                found = self._read_results()
                if found is None:
                    return None
                self._results_cache = (stamp, found)
            return self._results_cache[1]

    def _read_results(self):
        raw = load_json_file(self._results_path(), None)
        if not isinstance(raw, dict):
            return None
        if to_int(raw.get("schemaVersion", 0), 0) != CURRENT_SCHEMA_VERSION:
            return None
        for section, _ in self._SECTIONS:
            if not isinstance(raw.get(section), list):
                raw[section] = []
        if not isinstance(raw.get("missingConsoles"), list):
            raw["missingConsoles"] = []
        return raw

    def save_results(self, results: dict) -> None:
        with self._results_lock:
            self._write_results(results)

    def _write_results(self, results: dict) -> None:
        payload = dict(results)
        payload["schemaVersion"] = CURRENT_SCHEMA_VERSION
        for section, cap in self._SECTIONS:
            rows = payload.get(section)
            payload[section] = list(rows)[:cap] if isinstance(rows, list) else []
            if isinstance(rows, list) and len(rows) > cap:
                decky.logger.warning(
                    "cheevocheck: %s truncated to %d rows, %d dropped from the results file",
                    section, cap, len(rows) - cap,
                )
        ensure_dir(self._dir())
        save_json_file(self._results_path(), payload, compact=True)
        self._drop_foreign_verify_results(str(payload.get("root") or ""))

    def add_result_file(self, splice) -> bool:
        with self._results_lock:
            raw = self._read_results()
            if raw is None:
                return False
            updated = splice(raw)
            if updated is None:
                return False
            self._write_results(updated)
            return True

    def _drop_foreign_verify_results(self, root: str) -> None:
        stored = self.load_verify_results()
        if stored is None or str(stored.get("root") or "") == root:
            return
        decky.logger.info(
            "cheevocheck: dropped verification results describing %s",
            stored.get("root") or "an earlier build",
        )
        self._unlink(self._verify_results_path())

    def clear_results(self) -> list:
        with self._results_lock:
            return self._unlink(self._results_path()) + self._unlink(self._verify_results_path())

    def clear_picked(self) -> list:
        return self._unlink(self._picked_path()) + self._unlink(self._picked_nra_path())

    def picked_fingerprint(self):
        stamps = (_file_stamp(self._picked_path()), _file_stamp(self._picked_nra_path()))
        return None if stamps == (None, None) else stamps

    def load_picked(self) -> dict:
        return {**self._load_picks(self._picked_path(), str.isdigit),
                **self._load_picks(self._picked_nra_path(), _non_ra_key)}

    def _load_picks(self, path: Path, owned) -> dict:
        raw = load_json_file(path, {})
        if is_newer_schema(raw, PICKED_SCHEMA_VERSION):
            report_newer_schema(path)
            return {}
        return _clean_picked(raw.get("games") if isinstance(raw, dict) else None, owned)

    def _write_picked(self, game_id: int, edit) -> bool:
        path, owned = self._picked_path(), str.isdigit
        if is_non_ra_game(game_id):
            path, owned = self._picked_nra_path(), _non_ra_key
        with self._lock:
            raw = load_json_file(path, {})
            games = _clean_picked(raw.get("games") if isinstance(raw, dict) else None, owned)
            edit(games)
            try:
                refuse_newer_file(path, PICKED_SCHEMA_VERSION)
                ensure_dir(self._dir())
                save_json_file(path, {"schemaVersion": PICKED_SCHEMA_VERSION, "games": _clean_picked(games, owned)},
                               compact=True)
            except NewerSchemaFile:
                return False
            except OSError as e:
                decky.logger.warning("cheevocheck: couldn't save a picked game (%s)", type(e).__name__)
                return False
        return True

    def read_picked(self):
        found, raw = read_store_file(self._picked_path())
        if found == "missing":
            return {}
        if found != "ok":
            return None
        return _clean_picked(raw.get("games"))

    def forget_picked_hash(self, game_id: int, digest: str) -> bool:
        with self._lock:
            found, raw = read_store_file(self._picked_path())
            if found != "ok":
                return False
            games = _clean_picked(raw.get("games"))
            row = games.get(str(game_id))
            if row is None or row["raHash"] != digest:
                return False
            del games[str(game_id)]
            try:
                save_json_file(self._picked_path(), {"schemaVersion": PICKED_SCHEMA_VERSION, "games": games},
                               compact=True)
            except OSError as e:
                decky.logger.warning("cheevocheck: couldn't save a picked game (%s)", type(e).__name__)
                return False
        return True

    def save_picked(self, game_id: int, row: dict) -> bool:
        return self._write_picked(game_id, lambda games: games.__setitem__(str(game_id), row))

    def forget_picked(self, game_id: int) -> bool:
        return self._write_picked(game_id, lambda games: games.pop(str(game_id), None))

    def load_folder_systems(self) -> dict:
        raw = load_json_file(self._folder_systems_path(), {})
        if is_newer_schema(raw, FOLDER_SYSTEMS_SCHEMA_VERSION):
            report_newer_schema(self._folder_systems_path())
            return {}
        return _clean_folder_systems(raw.get("folders") if isinstance(raw, dict) else None)

    def save_folder_systems(self, root: str, changes: dict) -> bool:
        with self._lock:
            raw = load_json_file(self._folder_systems_path(), {})
            folders = _clean_folder_systems(raw.get("folders") if isinstance(raw, dict) else None)
            for path, value in (changes if isinstance(changes, dict) else {}).items():
                key = _folder_key(path)
                if not key:
                    continue
                if value is None:
                    folders.pop(key, None)
                    continue
                entry = _clean_folder_entry(value)
                if entry is not None:
                    folders[key] = entry
            _prune_folder_systems(folders, _folder_key(root))
            try:
                refuse_newer_file(self._folder_systems_path(), FOLDER_SYSTEMS_SCHEMA_VERSION)
                ensure_dir(self._dir())
                save_json_file(self._folder_systems_path(), {"schemaVersion": FOLDER_SYSTEMS_SCHEMA_VERSION,
                                                             "folders": _clean_folder_systems(folders)})
            except NewerSchemaFile:
                return False
            except OSError as e:
                decky.logger.warning("cheevocheck: couldn't save the folder systems (%s)", type(e).__name__)
                return False
        return True

    _VERIFY_SECTIONS = (
        "verified",
        "raFull",
        "raPartial",
        "mismatch",
        "unrecognised",
        "unverifiable",
    )

    def load_verify_results(self):
        try:
            st = self._verify_results_path().stat()
        except OSError:
            return None
        stamp = (st.st_mtime_ns, st.st_size)
        cached = self._verify_cache
        if cached[0] == stamp:
            return cached[1]
        with self._read_lock:
            if self._verify_cache[0] != stamp:
                found = self._read_verify_results()
                if found is None:
                    return None
                self._verify_cache = (stamp, found)
            return self._verify_cache[1]

    def _read_verify_results(self):
        raw = load_json_file(self._verify_results_path(), None)
        if not isinstance(raw, dict):
            return None
        if to_int(raw.get("schemaVersion", 0), 0) != CURRENT_SCHEMA_VERSION:
            return None
        for section in self._VERIFY_SECTIONS:
            if not isinstance(raw.get(section), list):
                raw[section] = []
        return raw

    def save_verify_results(self, results: dict) -> None:
        payload = dict(results)
        payload["schemaVersion"] = CURRENT_SCHEMA_VERSION
        for section in self._VERIFY_SECTIONS:
            rows = payload.get(section)
            payload[section] = list(rows)[:MAX_ROWS_PER_SECTION] if isinstance(rows, list) else []
            if isinstance(rows, list) and len(rows) > MAX_ROWS_PER_SECTION:
                decky.logger.warning(
                    "cheevocheck: verify %s truncated to %d rows, %d dropped from the results file",
                    section, MAX_ROWS_PER_SECTION, len(rows) - MAX_ROWS_PER_SECTION,
                )
        ensure_dir(self._dir())
        save_json_file(self._verify_results_path(), payload, compact=True)

    def load_ra_data(self):
        raw = load_json_file(self._ra_data_path(), None)
        if not isinstance(raw, dict):
            return None
        if to_int(raw.get("schemaVersion", 0), 0) != CURRENT_SCHEMA_VERSION:
            return None
        if not isinstance(raw.get("consoles"), dict):
            return None
        return raw

    def ra_data_stamp(self):
        try:
            stat = self._ra_data_path().stat()
        except OSError:
            return None
        return (stat.st_mtime_ns, stat.st_size, stat.st_ino)

    def ra_data_summary(self) -> dict:
        """What the page needs to know without loading megabytes of hashes.

        Two questions, and both come off the same read: is Offline Scan allowed
        (does any data exist), and how old is what it would use.
        """
        try:
            st = self._ra_data_path().stat()
        except OSError:
            return {"available": False, "builtAt": 0, "consoles": 0}
        stamp = (st.st_mtime_ns, st.st_size, st.st_ino)
        cached = self._summary_cache
        if cached[0] != stamp:
            data = self.load_ra_data()
            self._consoles_cache = (stamp, frozenset((data or {}).get("consoles") or {}))
            if data is None or data.get("partial"):
                summary = {"available": False, "builtAt": 0, "consoles": 0}
            else:
                built_at = to_int(data.get("builtAt", 0), 0)
                consoles = data.get("consoles") or {}
                summary = {
                    "available": True,
                    "builtAt": min((to_int(console.get("fetchedAt", built_at), built_at) for console in consoles.values()
                                    if isinstance(console, dict)), default=built_at),
                    "consoles": len(consoles),
                }
            cached = self._summary_cache = (stamp, summary)
        return dict(cached[1])

    def ra_data_consoles(self) -> frozenset:
        try:
            st = self._ra_data_path().stat()
        except OSError:
            return frozenset()
        stamp = (st.st_mtime_ns, st.st_size, st.st_ino)
        cached = self._consoles_cache
        if cached[0] != stamp:
            data = self.load_ra_data()
            cached = self._consoles_cache = (stamp, frozenset((data or {}).get("consoles") or {}))
        return cached[1]

    def save_ra_data(self, consoles: dict, complete: bool = False) -> None:
        """Merge freshly fetched consoles into the database.

        Each console in ``consoles`` replaces its old entry whole and is stamped
        with fetchedAt. Every other console is kept. Written through a sibling
        .tmp and a rename, so an interrupted save leaves the previous file
        intact.
        """
        with self._lock:
            now = int(time.time())
            loaded = self.load_ra_data()
            current = loaded or {}
            partial = (bool(current.get("partial")) if loaded is not None else True) and not complete
            old_built = to_int(current.get("builtAt", 0), 0)
            merged = {}
            for key, entry in (current.get("consoles") or {}).items():
                if isinstance(entry, dict):
                    merged[key] = entry if "fetchedAt" in entry else {**entry, "fetchedAt": old_built, "backfilled": True}
            lost = {}
            for key, entry in consoles.items():
                lost.update(_lost_links(key, merged.get(key), entry))
                merged[key] = {**entry, "fetchedAt": now}
            ensure_dir(self._dir())
            save_json_file(
                self._ra_data_path(),
                {
                    "schemaVersion": CURRENT_SCHEMA_VERSION,
                    "builtAt": now,
                    "consoles": merged,
                    **({"partial": True} if partial else {}),
                },
                compact=True,
            )
        listener = self._unlinked_listener
        if lost and listener is not None:
            try:
                listener(lost)
            except Exception as exc:
                decky.logger.warning("cheevocheck: the lost-links listener failed: %s", type(exc).__name__)
        listener = self._ra_data_listener
        if listener is not None:
            try:
                listener()
            except Exception as exc:
                decky.logger.warning("cheevocheck: the table listener failed: %s", type(exc).__name__)

    def listen_for_ra_data(self, callback) -> None:
        self._ra_data_listener = callback

    def listen_for_unlinked(self, callback) -> None:
        self._unlinked_listener = callback

    def clear_ra_data(self) -> list:
        return self._unlink(self._ra_data_path())

    def load_hash_cache(self) -> dict:
        return dict(self._hash_entries())

    def hash_cache_view(self):
        return MappingProxyType(self._hash_entries())

    def _hash_entries(self) -> dict:
        try:
            st = self._hash_cache_path().stat()
        except OSError:
            return {}
        stamp = (st.st_mtime_ns, st.st_size)
        if self._hash_cache[0] != stamp:
            with self._hash_lock:
                if self._hash_cache[0] != stamp:
                    found = self._read_hash_cache()
                    if found is None:
                        return {}
                    self._hash_cache = (stamp, found)
        return self._hash_cache[1]

    def _read_hash_cache(self):
        raw = load_json_file(self._hash_cache_path(), None)
        if not isinstance(raw, dict):
            return None
        if to_int(raw.get("schemaVersion", 0), 0) != CURRENT_SCHEMA_VERSION:
            return None
        entries = raw.get("entries")
        return entries if isinstance(entries, dict) else None

    def save_hash_cache(self, entries: dict) -> None:
        with self._hash_lock:
            self._write_hash_cache(entries)

    def add_hashes(self, entries: dict) -> bool:
        with self._hash_lock:
            try:
                st = self._hash_cache_path().stat()
                stamp = (st.st_mtime_ns, st.st_size)
            except OSError:
                stamp = None
            if stamp is None:
                current = {}
            elif self._hash_cache[0] == stamp:
                current = self._hash_cache[1]
            else:
                current = self._read_hash_cache()
                if current is None:
                    return False
            self._write_hash_cache({**current, **entries})
        return True

    def _write_hash_cache(self, entries: dict) -> None:
        ensure_dir(self._dir())
        save_json_file(
            self._hash_cache_path(),
            {
                "schemaVersion": CURRENT_SCHEMA_VERSION,
                "entries": entries,
            },
            compact=True,
        )
        try:
            st = self._hash_cache_path().stat()
        except OSError:
            return
        self._hash_cache = ((st.st_mtime_ns, st.st_size), dict(entries))

    def has_hash_cache(self) -> bool:
        return self._hash_cache_path().exists()

    def clear_hash_cache(self) -> list:
        return self._unlink(self._hash_cache_path())

    def _unlink(self, path: Path) -> list:
        with self._lock:
            try:
                path.unlink()
            except (FileNotFoundError, OSError):
                return []
        return [path.name]


def _lost_links(key, before, after) -> dict:
    old = before.get("hashes") if isinstance(before, dict) else None
    new = after.get("hashes") if isinstance(after, dict) else None
    if not isinstance(old, dict) or not isinstance(new, dict) or not new:
        return {}
    gone = {digest: game_id for digest, game_id in old.items() if digest not in new}
    if not gone:
        return {}
    if len(gone) > max(50, len(old) // 4):
        decky.logger.warning(
            "cheevocheck: %s lost %d of %d hashes at once; not recording them", key, len(gone), len(old),
        )
        return {}
    games = before.get("games") if isinstance(before.get("games"), dict) else {}
    rows = {}
    for digest, game_id in gone.items():
        if not isinstance(digest, str) or not _PICKED_HASH.match(digest) or not is_ra_game(game_id):
            continue
        game = games.get(str(game_id))
        game = game if isinstance(game, dict) else {}
        rows[f"{key}:{digest}"] = {
            "from": game_id,
            "title": str(game.get("title") or ""),
            "icon": str(game.get("imageIcon") or ""),
        }
    return rows


def _folder_key(value) -> str:
    text = value if isinstance(value, str) else ""
    if not text.startswith("/") or "\0" in text or len(text) > 4096:
        return ""
    return str(PurePosixPath(text))


def _clean_folder_entry(value):
    if not isinstance(value, dict):
        return None
    if value.get("skip") is True:
        return {"skip": True}
    console_id = value.get("consoleId")
    if type(console_id) is int and systems.by_console_id(console_id) is not None:
        return {"consoleId": console_id}
    return None


def _clean_folder_systems(raw) -> dict:
    folders = {}
    for path, value in (raw if isinstance(raw, dict) else {}).items():
        if len(folders) >= MAX_FOLDER_SYSTEMS:
            break
        key = _folder_key(path)
        entry = _clean_folder_entry(value)
        if key and entry is not None:
            folders[key] = entry
    return folders


def _prune_folder_systems(folders: dict, root: str) -> None:
    if not root:
        return
    inside = root.rstrip("/") + "/"
    for key in list(folders):
        if key != root and not key.startswith(inside):
            continue
        parent = os.path.dirname(key)
        if not os.path.isdir(parent) or not os.access(parent, os.R_OK | os.X_OK):
            continue
        try:
            with os.scandir(parent) as entries:
                if next(entries, None) is None:
                    continue
        except OSError:
            continue
        if not os.path.lexists(key):
            del folders[key]


def _picked_text(value, limit: int) -> str:
    return value if isinstance(value, str) and len(value) <= limit else ""


def _file_stamp(path: Path):
    try:
        stat = path.stat()
    except OSError:
        return None
    return (stat.st_mtime_ns, stat.st_size)


def _non_ra_key(key: str) -> bool:
    return is_non_ra_game(game_id_from_key(key))


def _clean_picked(raw, owned=str.isdigit) -> dict:
    games = {}
    for key, row in (raw if isinstance(raw, dict) else {}).items():
        if len(games) >= MAX_PICKED_GAMES:
            break
        if not isinstance(key, str) or not owned(key) or not isinstance(row, dict):
            continue
        path = _picked_text(row.get("path"), 4096)
        ra_hash = _picked_text(row.get("raHash"), 32).lower()
        system_id = row.get("systemId")
        size, mtime = row.get("size"), row.get("mtimeNs")
        if not path.startswith("/") or "\0" in path or not _PICKED_HASH.match(ra_hash):
            continue
        if type(system_id) is not int or system_id <= 0 or type(size) is not int or type(mtime) is not int:
            continue
        games[key] = {
            "path": path,
            "raHash": ra_hash,
            "label": _picked_text(row.get("label"), 300),
            "systemId": system_id,
            "title": _picked_text(row.get("title"), 300),
            "imageIcon": _picked_text(row.get("imageIcon"), 300),
            "size": size,
            "mtimeNs": mtime,
        }
    return games
