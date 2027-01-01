"""The Cheevo Check worker: walk a ROM directory, hash everything, and say which
games RetroAchievements doesn't cover.

The sequence it follows is the one ra-scan demonstrated: work out the console
from the folder, pull RA's hash lists for the consoles that turned up, hash
each file, then look the hash up locally.
https://github.com/TheDragonary/RetroAchievements-ROM-Scanner, GPL-3.0. None of
its code is here; see ATTRIBUTIONS.md.

Not a ticking daemon, so it does not inherit _tick_common. One run per user
request, on its own thread, and the "a scan is running" flag lives in memory
rather than on disk so a reload or a reboot can never leave a stale one behind.
"""

from pathlib import Path, PurePosixPath

import bisect
import copy
import errno
import hashlib
import os
import re
import shlex
import shutil
import stat
import threading
import time
import urllib.error
import zipfile
import zlib

import decky
import cdi_reader
import chd_reader
import cheevo_check_tools
import cheevo_check_systems as systems
import dat_index
import rom_headers
import subprocess_util
import switch_container
import switch_titles
import xbox_titles

from dolphin_ini import DOLPHIN_FLATPAK_APP_ID
from non_ra_index_store import held_ids, held_paths
from notifications import emit_notification
from utils import (
    child_owner, chown_to_data_owner, exclusive_file, open_dir, to_int, write_file_atomic,
)


HASHER_BATCH_SIZE = 24

HASHER_TIMEOUT_SECONDS = 300
DOLPHIN_TIMEOUT_SECONDS = 180
ARCHIVE_LIST_TIMEOUT_SECONDS = 120
ARCHIVE_EXTRACT_TIMEOUT_SECONDS = 1800
FLATPAK_QUERY_TIMEOUT_SECONDS = 30
DOLPHIN_RECHECK_SECONDS = 10
HASHER_RECHECK_SECONDS = 60

FETCH_GAP_SECONDS = 1.0
FETCH_BACKOFF_SECONDS = 5.0
FETCH_MAX_RETRY_AFTER_SECONDS = 60.0

FETCH_NETWORK_BACKOFF_SECONDS = (5.0, 15.0, 30.0)
FETCH_ATTEMPTS = len(FETCH_NETWORK_BACKOFF_SECONDS) + 1

SCRATCH_HEADROOM = 1.10

HEAD_3DS_BYTES = 68 << 20

_HASH_RE = re.compile(r"^[0-9a-f]{32}$")

_CUE_EXTENSIONS = (".cue", ".gdi", ".m3u", ".ccd", ".toc")
_TRACK_EXTENSIONS = (".bin", ".img")

# A .toc sends its whole directory back to the old rule instead of getting a
# reader. MAME's own parse_toc has no CDRDAO branch and there is no sample to
# test against, so a parser here would be guesswork, and guessing wrong drops
# somebody's disc silently. Do not add one without a real file to check it.
_UNREADABLE_SHEET_EXTENSIONS = (".toc",)

_MAX_SHEET_BYTES = 256 * 1024

_CUE_FILE_LINE = re.compile(r'^\s*FILE\s+(?:"([^"]*)"|(\S+))', re.IGNORECASE | re.MULTILINE)

FAILED_UNREADABLE = "unreadable"
FAILED_AMBIGUOUS = "ambiguous"
FAILED_NO_SPACE = "no_space"
FAILED_ARCHIVE = "archive"
FAILED_ENCRYPTED = "encrypted"
FAILED_NO_TITLE_ID = "no_title_id"
FAILED_COMPRESSED = "compressed"
FAILED_NOT_XBOX = "not_xbox"
FAILED_MARKERS = (
    FAILED_UNREADABLE, FAILED_AMBIGUOUS, FAILED_NO_SPACE, FAILED_ARCHIVE, FAILED_ENCRYPTED, FAILED_NO_TITLE_ID,
    FAILED_COMPRESSED, FAILED_NOT_XBOX,
)

PASS_THROUGH = "passthrough"

PEEK_BYTES = 4096

SKIPPED_DOLPHIN = "skip_dolphin"
SKIPPED_ADDON = "skip_addon"

VERIFY_BUCKETS = (
    "verified",
    "raFull",
    "raPartial",
    "mismatch",
    "unrecognised",
    "unverifiable",
)

VERIFY_READ_FAILED = "read_failed"
VERIFY_CHD_EXTRACT_FAILED = "chd_extract_failed"
VERIFY_CHD_NO_MATCH = "chd_no_match"
VERIFY_TRIMMED = "trimmed"
VERIFY_NO_REFERENCE = "no_reference"
VERIFY_NO_SINGLE_ROM = "no_single_rom"
VERIFY_NO_SPACE = "no_space"
VERIFY_NO_TOOL = "no_tool"
VERIFY_SIGNATURE = "signature"
VERIFY_DISCS_OFF = "discs_off"
VERIFY_CARTS_OFF = "carts_off"
VERIFY_REBUILT = "rebuilt"
VERIFY_CUT_SHORT = "cut_short"

DISC_EXTENSIONS = frozenset((
    ".chd", ".rvz", ".wbfs", ".gcz", ".ciso", ".wia", ".nkit", ".iso", ".xiso", ".gcm", ".cdi", ".gdi",
))

CART_IMAGE_EXTENSIONS = frozenset((".3ds", ".cci", ".cxi", ".xci", ".nsp", ".xcz", ".nsz"))

_ARCADE_SET_DISC_EXTENSIONS = frozenset((".chd", ".gdi", ".cue", ".iso"))

_CHD_MAGIC = b"MComprHD"

VERIFY_URGENT_REASONS = (VERIFY_READ_FAILED, VERIFY_CHD_EXTRACT_FAILED, VERIFY_CUT_SHORT)

VERIFY_SPEED_FACTORS = {"full": 0.0, "balanced": 1.0, "gentle": 3.0}

VERIFY_CHUNK_BYTES = 4 * 1024 * 1024
NCZ_CHECK_SCRIPT = Path(__file__).resolve().parent.parent / "ncz_check.py"

VERIFY_TIMEOUT_SECONDS = 600
VERIFY_TIMEOUT_PER_GB = 240

_LOGICAL_SIZE_RE = re.compile(r"^Logical size:\s+([0-9,]+)", re.MULTILINE)

_SIGNATURE_WORDS = ("signed", "signature", "common key", "certificate")

_ZIP_ENTRY_ERRORS = (zipfile.BadZipFile, zlib.error, EOFError, KeyError)
_ZIP_UNOPENABLE = (RuntimeError, NotImplementedError)
_ZIP_METHODS = frozenset((zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED, zipfile.ZIP_BZIP2, zipfile.ZIP_LZMA))

_ARCHIVE_VERIFY_REASONS = {
    FAILED_AMBIGUOUS: VERIFY_NO_SINGLE_ROM,
    FAILED_NO_SPACE: VERIFY_NO_SPACE,
    FAILED_ARCHIVE: VERIFY_READ_FAILED,
}


class Unscannable(Exception):
    """This file sits under a console RA has no sets for.

    Not an error. The walk drops it, the same as a file with an extension
    nothing recognises.
    """


ABORT_ROOT_GONE = "root_gone"
ABORT_NO_DATA = "no_data"
ABORT_FETCH_FAILED = "fetch_failed"
ABORT_NO_HASHER = "no_hasher"
ABORT_HASHER_BROKEN = "hasher_broken"
ABORT_FAILED = "failed"
ABORT_CANCELLED = "cancelled"
DOWNLOAD_FAILED = "download_failed"

_ABORT_BODIES = {
    ABORT_ROOT_GONE: "The scan stopped: that folder went away. Check the drive or share is still connected.",
    ABORT_FETCH_FAILED: "The scan stopped: we couldn't reach RetroAchievements. Your previous results are unchanged.",
    ABORT_NO_DATA: "There's no saved RetroAchievements data to check against yet. Run a Scan first.",
    ABORT_NO_HASHER: "The hashing tool is missing from this install. Reinstalling CheevoDeck should fix it.",
    ABORT_HASHER_BROKEN: "Cheevo Check can't run its hashing tool on this device, so scanning is off. Your previous results are unchanged, and the rest of CheevoDeck works as normal.",
    None: "The scan stopped before it finished. Your previous results are unchanged.",
}


class HasherBroken(Exception):
    pass


def _holds_something(folder: str) -> bool:
    try:
        return bool(os.listdir(folder))
    except OSError:
        return False


def _scannable(path: str) -> bool:
    suffix = os.path.splitext(path)[1].lower()
    return suffix in systems.ROM_EXTENSIONS or suffix in systems.EXTRACT_EXTENSIONS or suffix == systems.ZIP_EXTENSION


class CheevoCheckService:
    def __init__(
        self,
        *,
        ra,
        store,
        settings_store,
        notifications_store,
        bin_dir: Path,
        dats_dir: Path,
        data_dats_dir: Path,
        scratch_dir: Path,
        ram_scratch_dir: Path,
        user_home: Path,
        debug_logging=None,
        non_ra_index=None,
    ):
        self._ra = ra
        self._store = store
        self._settings_store = settings_store
        self._notifications = notifications_store
        self._milestone_event = None
        self._on_finished = None
        self._bin_dir = bin_dir
        self._hasher_path = bin_dir / cheevo_check_tools.HASHER
        self._chdman_path = bin_dir / cheevo_check_tools.CHDMAN
        self._hasher_fault = None
        self._chdman_fault = None
        self._hasher_checked_at = 0.0
        self._hasher_probe_lock = threading.Lock()
        self._dats_dir = dats_dir
        self._data_dats_dir = data_dats_dir
        self._scratch_dir = scratch_dir
        self._ram_scratch_dir = ram_scratch_dir
        self._user_home = user_home
        self._debug_logging = debug_logging or (lambda: False)
        self._non_ra_index = non_ra_index

        self._event_loop = None
        self._lock = threading.Lock()
        self._running = False
        self._last_error = None
        self._progress = None
        self._cancel = threading.Event()
        self._folder_systems = {}
        self._preview_cancel = threading.Event()
        self._preview_progress = None
        self._queued_adds = []
        self._dolphin_ready = None
        self._dolphin_checked = 0.0
        self._room_cache_lock = threading.Lock()
        self._indexes = {}

        self._identity_cache = None

    def set_event_loop(self, loop) -> None:
        self._event_loop = loop

    def _debug(self, message, *args):
        if self._debug_logging():
            decky.logger.info("cheevocheck: " + message, *args)

    def prepare(self) -> None:
        """Make the binary runnable and clear anything a killed scan left behind.

        The execute bit does not reliably survive packaging (the local deploy
        rsync flattens modes to 0644 outright), so it gets set every load rather
        than assumed.

        Wiping scan-temp here is the backstop for a reboot or a forced reload
        landing mid-extraction, which is the one case that can strand gigabytes.
        The per-archive delete in the scan itself is the primary mechanism.
        """
        for tool in (self._hasher_path, self._chdman_path):
            try:
                if tool.exists():
                    os.chmod(tool, 0o755)
                else:
                    decky.logger.warning("cheevocheck: no %s at %s", tool.name, tool)
            except OSError as exc:
                decky.logger.warning(
                    "cheevocheck: couldn't make %s executable (%s)", tool.name, exc
                )

        tool_dir = cheevo_check_tools.choose_dir(self._bin_dir)
        self._hasher_path = tool_dir / cheevo_check_tools.HASHER
        self._chdman_path = tool_dir / cheevo_check_tools.CHDMAN
        for tool in (self._hasher_path, self._chdman_path):
            if not tool.exists():
                continue
            fault = cheevo_check_tools.probe(tool)
            if tool == self._hasher_path:
                self._hasher_fault = fault
            else:
                self._chdman_fault = fault
            if fault is not None:
                decky.logger.warning("cheevocheck: %s won't run (%s)", tool, fault)

        for scratch in (self._scratch_dir, self._ram_scratch_dir):
            try:
                if scratch.exists():
                    shutil.rmtree(scratch)
            except OSError as exc:
                decky.logger.warning(
                    "cheevocheck: couldn't clear the scratch directory %s (%s)", scratch, exc
                )

    def status(self) -> dict:
        with self._lock:
            progress = dict(self._progress) if self._progress else None
        return {"running": self._running, "error": self._last_error, "progress": progress}

    def dolphin_installed(self) -> bool:
        return self._dolphin_available()

    def hasher_problem(self):
        if not self._hasher_path.exists():
            return ABORT_NO_HASHER
        if self._hasher_fault is None:
            return None
        if self._hasher_probe_lock.acquire(blocking=False):
            try:
                due = not 0 <= time.time() - self._hasher_checked_at < HASHER_RECHECK_SECONDS
                if self._hasher_fault is not None and due:
                    self._probe_hasher()
            finally:
                self._hasher_probe_lock.release()
        return ABORT_HASHER_BROKEN if self._hasher_fault is not None else None

    def _probe_hasher(self) -> None:
        self._hasher_fault = cheevo_check_tools.probe(self._hasher_path)
        self._hasher_checked_at = time.time()
        if self._hasher_fault is None:
            decky.logger.info("cheevocheck: %s runs again", self._hasher_path)

    def _set_progress(self, phase: str, done: int, total: int) -> None:
        """Where the scan has got to.

        A total of 0 means there is no denominator yet: the walk is still
        discovering how much there is, and the bar goes indeterminate rather
        than guessing.
        """
        with self._lock:
            self._progress = {"phase": phase, "done": done, "total": total}

    def _advance_progress(self, count: int) -> None:
        with self._lock:
            if self._progress is not None:
                self._progress["done"] += count

    def start(self, *, root: str, offline: bool, web_api_key: str) -> dict:
        target = Path(str(root or "").strip())
        if not target.is_dir():
            return {"ok": False, "error": "bad_root"}
        if not self._hasher_path.exists():
            with self._lock:
                self._last_error = ABORT_NO_HASHER
            return {"ok": False, "error": ABORT_NO_HASHER}
        if self._hasher_fault is not None:
            with self._hasher_probe_lock:
                if self._hasher_fault is not None:
                    self._probe_hasher()
        if self._hasher_fault is not None:
            with self._lock:
                self._last_error = ABORT_HASHER_BROKEN
            return {"ok": False, "error": ABORT_HASHER_BROKEN}
        if self._chdman_fault is not None and self._chdman_path.exists():
            self._chdman_fault = cheevo_check_tools.probe(self._chdman_path)
        if not offline and not web_api_key:
            return {"ok": False, "error": "no_credentials"}

        with self._lock:
            if self._running:
                return {"ok": False, "error": "already_running"}
            self._running = True
            self._last_error = None
            self._dolphin_ready = None
            self._cancel.clear()

        thread = threading.Thread(
            target=self._run,
            args=(target, bool(offline), str(web_api_key or "")),
            name="cheevo-check",
            daemon=True,
        )
        thread.start()
        return {"ok": True}

    def cancel(self) -> dict:
        """Ask a running scan to stop.

        Returns immediately. The thread notices at its next check point, which
        is somewhere between instant and one archive extraction away.
        """
        with self._lock:
            running = self._running
            if running:
                self._cancel.set()
        decky.logger.info("cheevocheck: cancel requested (running=%s)", running)
        return {"ok": True, "running": running}

    def start_download(self, *, web_api_key: str) -> dict:
        if not web_api_key:
            return {"ok": False, "error": "no_credentials"}
        with self._lock:
            if self._running:
                return {"ok": False, "error": "already_running"}
            self._running = True
            self._last_error = None
            self._cancel.clear()
            self._progress = {"phase": "download", "done": 0, "total": 0}
        thread = threading.Thread(
            target=self._run_download,
            args=(str(web_api_key),),
            name="cheevo-check-download",
            daemon=True,
        )
        thread.start()
        return {"ok": True}

    def downloading(self) -> bool:
        with self._lock:
            return self._running and (self._progress or {}).get("phase") == "download"

    def _run_download(self, web_api_key: str) -> None:
        started = time.monotonic()
        fetched = {}
        error = None
        try:
            consoles = self._game_systems(web_api_key)
            if consoles is None and not self._cancel.is_set():
                error = DOWNLOAD_FAILED
            for index, (console_id, name) in enumerate(consoles or []):
                if self._cancel.is_set():
                    break
                self._set_progress("download", index, len(consoles))
                rows = self._fetch_console(console_id, web_api_key)
                if rows is None:
                    if not self._cancel.is_set():
                        error = DOWNLOAD_FAILED
                    break
                if rows:
                    fetched[str(console_id)] = self._console_entry(console_id, rows, name)
                if index < len(consoles) - 1:
                    self._cancel.wait(FETCH_GAP_SECONDS)
            if fetched:
                every = error is None and not self._cancel.is_set() and consoles is not None
                self._store.save_ra_data(fetched, complete=every)
        except Exception as exc:
            decky.logger.exception("cheevocheck: the RA data download failed (%s)", type(exc).__name__)
            error = DOWNLOAD_FAILED
        finally:
            with self._lock:
                self._running = False
                self._last_error = error
                self._progress = None
                queued, self._queued_adds = self._queued_adds, []
            self._add_queued(queued)
        decky.logger.info(
            "cheevocheck: RA data download %s in %.1fs (%d console(s), error=%s)",
            "cancelled" if self._cancel.is_set() else "finished",
            time.monotonic() - started, len(fetched), error,
        )

    def _game_systems(self, web_api_key: str):
        rows = None
        for attempt in range(FETCH_ATTEMPTS):
            try:
                rows = self._ra.get_console_ids(web_api_key)
                break
            except Exception as exc:
                if attempt == FETCH_ATTEMPTS - 1:
                    decky.logger.error(
                        "cheevocheck: couldn't get RA's system list (%s: %s)", type(exc).__name__, exc
                    )
                    return None
                wait = FETCH_NETWORK_BACKOFF_SECONDS[attempt]
                decky.logger.warning(
                    "cheevocheck: RA's system list failed (%s), trying again in %.0fs",
                    type(exc).__name__, wait,
                )
                if self._cancel.wait(wait):
                    return None
        consoles = []
        for row in rows if isinstance(rows, list) else []:
            if not isinstance(row, dict) or not row.get("IsGameSystem", True):
                continue
            console_id = to_int(row.get("ID"), 0)
            if console_id > 0:
                consoles.append((console_id, str(row.get("Name") or "")))
        return sorted(consoles) or None

    def quiesce(self, timeout_seconds: float = 30.0) -> bool:
        self.cancel()
        self.cancel_preview()
        deadline = time.monotonic() + timeout_seconds
        while time.monotonic() < deadline:
            with self._lock:
                if not self._running:
                    return True
            time.sleep(0.05)
        decky.logger.warning("cheevocheck: scan still running %.1fs after a cancel", timeout_seconds)
        return False

    def _run(self, root: Path, offline: bool, web_api_key: str) -> None:
        started = time.monotonic()
        results = None
        verify_results = None
        error = None
        cancelled = False
        try:
            outcome = self._scan(root, offline, web_api_key)
            if isinstance(outcome, str):
                error = outcome
            else:
                results, verify_results = outcome
        except HasherBroken:
            error = ABORT_HASHER_BROKEN
        except Exception as exc:
            decky.logger.exception("cheevocheck: the scan failed (%s)", type(exc).__name__)
            error = ABORT_FAILED
        finally:
            cancelled = error == ABORT_CANCELLED
            if cancelled:
                error = None
            with self._lock:
                self._running = False
                self._last_error = error
                self._progress = None
                queued, self._queued_adds = self._queued_adds, []
        decky.logger.info(
            "cheevocheck: scan %s in %.1fs (offline=%s, error=%s)",
            "cancelled" if cancelled else "finished", time.monotonic() - started, offline, error,
        )
        try:
            if not cancelled:
                self._notify(results, verify_results, error)
            if not cancelled and error is None and self._milestone_event is not None:
                self._milestone_event("cheevo_check_done")
            if not cancelled and error is None and self._on_finished is not None:
                self._on_finished()
        finally:
            self._add_queued(queued)

    def set_milestone_event(self, record):
        self._milestone_event = record

    def set_on_finished(self, callback):
        self._on_finished = callback

    def _scan(self, root: Path, offline: bool, web_api_key: str):
        verifying, indexing = self._scan_switches()
        generation = self._non_ra_index.generation if indexing else 0
        self._indexes = {}
        self._folder_systems = self._store.load_folder_systems()
        walk_started = time.monotonic()
        candidates, verify_only = self._collect(root, verifying)
        walked = {str(candidate["path"]) for candidate in candidates} if indexing else None
        self._debug("phase walk: %.1fs for %d candidate(s)", time.monotonic() - walk_started, len(candidates))
        if self._cancel.is_set():
            return ABORT_CANCELLED
        if not candidates:
            results = self._empty_results(root, offline)
            if indexing:
                self._check_lost_games(results, [], set())
            self._store.save_results(results)
            if indexing:
                self._absorb_non_ra(results, [], set(), generation)
            return results, None

        wanted = set()
        for candidate in candidates:
            for system in candidate["systems"]:
                wanted.add(system.console_id)
        asked_for = set(wanted)
        for console_id in list(wanted):
            wanted.update(systems.related_console_ids(console_id))
        extra = set()
        if indexing and not offline:
            try:
                for console_id in self._non_ra_index.console_ids():
                    extra.add(console_id)
                    extra.update(systems.related_console_ids(console_id))
            except Exception as exc:
                decky.logger.warning("cheevocheck: non-RA consoles unavailable: %s", type(exc).__name__)
                extra = set()
            extra -= wanted

        if offline:
            data = self._store.load_ra_data()
            if data is None or data.get("partial"):
                return ABORT_NO_DATA
            stored = {key: entry for key, entry in data["consoles"].items() if to_int(key, 0) in wanted}
            stored.update({str(console_id): {} for console_id in systems.OWN_NAMES})
            missing = sorted(cid for cid in asked_for if str(cid) not in stored)
            candidates = self._drop_unknown_consoles(candidates, stored)
            if not candidates:
                return ABORT_NO_DATA
            used = {str(system.console_id) for candidate in candidates for system in candidate["systems"]}
            built_at = to_int(data.get("builtAt", 0), 0)
            data_built_at = min(
                (to_int(stored[key].get("fetchedAt", built_at), built_at) for key in used if key in stored),
                default=built_at,
            )
        else:
            fetch_started = time.monotonic()
            wanted -= systems.OWN_NAMES
            extra -= systems.OWN_NAMES
            fetched = self._fetch(sorted(wanted) + sorted(extra), web_api_key, optional=extra)
            self._debug(
                "phase fetch: %.1fs for %d console(s)",
                time.monotonic() - fetch_started, len(wanted) + len(extra),
            )
            if self._cancel.is_set():
                return ABORT_CANCELLED
            if fetched is None:
                return ABORT_FETCH_FAILED
            if fetched:
                self._store.save_ra_data(fetched, complete=True)
            data_built_at = int(time.time())
            stored = {key: entry for key, entry in fetched.items() if int(key) in wanted}
            stored.update({str(console_id): {} for console_id in systems.OWN_NAMES})
            missing = []

        candidates = self._add_console_fallbacks(candidates, stored)

        hash_started = time.monotonic()
        hashed = self._hash_all(root, candidates, verifying)
        self._debug("phase hash: %.1fs", time.monotonic() - hash_started)
        if self._cancel.is_set():
            return ABORT_CANCELLED
        if hashed is None:
            return ABORT_ROOT_GONE

        verify_results = None
        if verifying:
            verify_started = time.monotonic()
            rows = self._verify_all(root, hashed, verify_only, stored)
            self._debug("phase verify: %.1fs", time.monotonic() - verify_started)
            if self._cancel.is_set():
                return ABORT_CANCELLED
            if rows is None:
                return ABORT_ROOT_GONE
            verify_results = self._collect_verify(rows, int(time.time()), root)
        self._indexes = {}

        copies = [] if indexing else None
        results = self._classify(hashed, stored, copies)
        results.update({
            "root": str(root),
            "offline": bool(offline),
            "completedAt": int(time.time()),
            "dataBuiltAt": data_built_at,
            "missingConsoles": [
                system.name
                for system in (systems.by_console_id(cid) for cid in missing)
                if system is not None
            ],
        })
        if indexing:
            self._check_lost_games(results, copies, walked)
        self._store.save_results(results)
        if verify_results is not None:
            self._store.save_verify_results(verify_results)
        if indexing:
            self._absorb_non_ra(results, copies, walked, generation)
        return results, verify_results

    def _empty_results(self, root: Path, offline: bool) -> dict:
        summary = self._store.ra_data_summary()
        results = {
            "root": str(root),
            "offline": bool(offline),
            "completedAt": int(time.time()),
            "dataBuiltAt": summary["builtAt"],
            "missingConsoles": [],
            "scanned": 0,
            "supported": 0,
            "supportedGames": [],
            "skippedDolphin": 0,
            "unsupported": [],
            "noAchievements": [],
            "failed": [],
        }
        return results

    def _check_lost_games(self, results: dict, copies: list, walked: set) -> None:
        try:
            self._lost_game_evidence(results, copies, walked)
        except Exception as exc:
            decky.logger.warning("cheevocheck: checking lost games failed: %s", type(exc).__name__)

    def _lost_game_evidence(self, results: dict, copies: list, walked: set) -> None:
        root = results["root"]
        held = held_ids(results)
        state = self._non_ra_index.demotion_state()
        if state is None:
            return
        unlinked = state["unlinked"]
        by_hash = {}
        for key, row in unlinked.items():
            by_hash.setdefault(key.partition(":")[2], set()).add(row["from"])
        lost = {}
        for row in copies:
            digest = row.get("raHash")
            if not isinstance(digest, str):
                continue
            seed = f"{row['systemId']}:{digest}"
            hit = unlinked.get(seed)
            for game_id in sorted({hit["from"]} if hit is not None else by_hash.get(digest, ())):
                lost.setdefault(game_id, []).append({"seed": seed, "path": row["path"]})
        pending = {int(key): paths for key, paths in state["pending"].items()}
        placed = {row["path"] for row in copies}
        for section in ("supportedGames", "noAchievements"):
            for row in results[section]:
                placed.update(row.get("paths") or [row["path"]])
        before = {key: {int(game_id): set(paths) for game_id, paths in rows.items()}
                  for key, rows in state["holders"].items()}
        old = self._store.load_results()
        if old and isinstance(old.get("root"), str):
            before[old["root"]] = held_paths(old)
        known = before.pop(root, None)
        kept = {key: {str(game_id): sorted(paths) for game_id, paths in sorted(rows.items())}
                for key, rows in before.items()}

        holders = {}
        folders = {}
        for source in (pending, known or {}):
            for game_id, paths in source.items():
                holders.setdefault(game_id, set()).update(
                    path for path in paths if self._holder_unknown(path, root, walked, placed, folders)
                )
        at_risk = set(lost) | set(pending) | {game_id for game_id, paths in holders.items() if paths}
        if not at_risk:
            self._non_ra_index.save_scan_evidence(root, held, None, kept)
            return
        rows = before.get((old or {}).get("root"), {})
        for game_id in at_risk & set(rows):
            holders.setdefault(game_id, set()).update(
                path for path in rows[game_id] if self._holder_unknown(path, root, walked, placed, folders)
            )

        clear = []
        matched = []
        still = {}
        for game_id in sorted(at_risk):
            unknown = sorted(holders.get(game_id, ()))
            if unknown:
                still[str(game_id)] = unknown
            if game_id in held:
                matched.append(game_id)
            elif not unknown:
                clear.append(game_id)
        dead = self._dead_links(root) if clear else []
        if dead:
            still.update({str(game_id): dead[:1] for game_id in clear})
            clear = []
        self._non_ra_index.save_scan_evidence(root, held, {
            "completedAt": results["completedAt"],
            "clear": clear,
            "matched": matched,
            "lost": {str(game_id): lost[game_id] for game_id in sorted(lost)},
            "pending": still,
        }, kept)

    def _dead_links(self, root: str) -> list:
        found = []
        seen = set()
        for folder, folders, names in os.walk(root, followlinks=True):
            real = os.path.realpath(folder)
            if real in seen:
                folders[:] = []
                continue
            seen.add(real)
            for name in names:
                path = os.path.join(folder, name)
                if os.path.islink(path) and not os.path.exists(path):
                    found.append(path)
        return sorted(found)

    def _holder_unknown(self, path: str, root: str, walked: set, placed: set, folders: dict) -> bool:
        if path in walked:
            return path not in placed
        inside = path.startswith(root.rstrip("/") + "/")
        if os.path.lexists(path):
            if not inside:
                return True
            return not os.path.isdir(path) and not (os.path.isfile(path) and not _scannable(path))
        folder = os.path.dirname(path)
        if os.path.isdir(folder):
            return False
        while inside and folder != root and not os.path.lexists(folder):
            folder = os.path.dirname(folder)
        if folder not in folders:
            folders[folder] = _holds_something(folder)
        return not folders[folder]

    def _absorb_non_ra(self, results: dict, copies: list, walked: set, generation: int) -> None:
        try:
            self._non_ra_index.absorb_scan(results, copies, walked, self._store.results_fingerprint(), generation)
        except Exception as exc:
            decky.logger.warning(
                "cheevocheck: non-RA index update failed: %s",
                type(exc).__name__,
            )

    def _collect(self, root: Path, verifying: bool = False) -> tuple:
        """Every file worth hashing, with the consoles it might belong to.

        Symlinks are followed, because roughly half a real EmuDeck ROM
        directory is symlinks out to other drives. os.walk(followlinks=True)
        will happily spin forever on a circular link, so this keeps its own
        visited set of (device, inode) pairs instead.

        Returns two lists. The second is empty unless ``verifying``, and holds
        the files under a console the scan has no RA number for and
        verification does. They ride this walk rather than getting one of their
        own, and they never reach the hashing pass.
        """
        found = []
        verify_only = []
        files_seen = 0
        seen_dirs = set()
        try:
            root_stat = root.stat()
        except OSError:
            return found, verify_only
        seen_dirs.add((root_stat.st_dev, root_stat.st_ino))

        pending = [root]
        while pending:
            if self._cancel.is_set():
                break
            current = pending.pop()
            try:
                entries = list(os.scandir(current))
            except OSError:
                continue

            if systems.is_container_dump(entry.name for entry in entries):
                continue

            files = []
            for entry in entries:
                try:
                    if entry.is_dir(follow_symlinks=True):
                        stat = entry.stat()
                        key = (stat.st_dev, stat.st_ino)
                        if key in seen_dirs:
                            continue
                        seen_dirs.add(key)
                        pending.append(Path(entry.path))
                    elif entry.is_file(follow_symlinks=True):
                        files.append(Path(entry.path))
                except OSError:
                    continue

            files_seen += len(files)
            found.extend(self._candidates_in(root, files))
            if verifying:
                verify_only.extend(self._verify_only_in(root, files))
            self._set_progress("walk", files_seen, 0)

        self._debug(
            "collected %d candidate(s) from %d file(s) under %s (%d ignored: junk, "
            "cover art, a console we don't scan, or disc tracks a cue sheet speaks for)",
            len(found), files_seen, root, files_seen - len(found),
        )
        return found, verify_only

    def _verify_only_in(self, root: Path, files: list) -> list:
        """The files under a console only verification has an answer for."""
        out = []
        for path in files:
            system = self._verify_only_system(root, path)
            if system is not None and path.suffix.lower() in system.extensions:
                out.append({"path": path, "systems": (system,), "kind": "plain",
                            "system": system, "hash": None})
        return out

    def _verify_only_system(self, root: Path, path: Path):
        current = path.parent
        while True:
            match = systems.verify_only_by_folder_name(current.name)
            if match is not None:
                return match
            if current == root or current.parent == current:
                return None
            current = current.parent

    def _read_sheet(self, path: Path):
        """A sheet's text, or None when it cannot be read.

        None is not the same as an empty sheet, and the caller has to keep them
        apart: an empty sheet claims nothing, while an unreadable one means the
        directory's associations are unknown and the track-count test has to
        take over.
        """
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as handle:
                return handle.read(_MAX_SHEET_BYTES)
        except OSError:
            return None

    def _claimed_by_cue(self, path: Path):
        """The track filenames a .cue names on its FILE lines."""
        text = self._read_sheet(path)
        if text is None:
            return None
        return {
            Path(quoted or bare).name.lower()
            for quoted, bare in _CUE_FILE_LINE.findall(text)
            if (quoted or bare)
        }

    def _claimed_by_gdi(self, path: Path):
        """The track filenames a Sega .gdi names.

        A track line is six whitespace-separated fields and the filename is the
        fifth, optionally quoted. MAME's parse_gdi rejects any line that is not
        exactly six, so a line that is not is the track count or a stray, and
        skipping it here matches. Reference: cdrom.cpp parse_gdi.
        """
        text = self._read_sheet(path)
        if text is None:
            return None
        out = set()
        for line in text.splitlines():
            try:
                fields = shlex.split(line)
            except ValueError:
                fields = line.split()
            if len(fields) != 6:
                continue
            out.add(Path(fields[4]).name.lower())
        return out

    def _claimed_by_ccd(self, path: Path):
        """The track a CloneCD .ccd speaks for, which it never names.

        The format carries no filename anywhere, so the stem is the only thing
        tying the sheet to its image. Reading the file would say nothing, which
        is why this one does not open it.
        """
        stem = path.stem.lower()
        return {stem + extension for extension in _TRACK_EXTENSIONS}

    def _claimed_tracks(self, files: list, suffixes: dict):
        """Every track filename the sheets in this directory speak for.

        Returns None when the answer is unknowable, meaning an unreadable sheet
        or a format with no reader. That tells the caller to fall back rather
        than act on a partial picture, which is the dangerous one: it looks
        like an answer and quietly unskips somebody else's tracks.
        """
        readers = {".cue": self._claimed_by_cue, ".gdi": self._claimed_by_gdi,
                   ".ccd": self._claimed_by_ccd}
        claimed = set()
        for path in files:
            suffix = suffixes[path]
            if suffix in _UNREADABLE_SHEET_EXTENSIONS:
                return None
            reader = readers.get(suffix)
            if reader is None:
                continue
            found = reader(path)
            if found is None:
                return None
            claimed |= found
        return claimed

    def _candidates_in(self, root: Path, files: list, overrides=None) -> list:
        """Turn one directory's files into scan candidates.

        The track handling is the interesting part. A disc laid out loose is a
        cue sheet plus its .bin tracks, and only track one hashes to anything,
        so a directory holding a sheet and more than one track file leaves the
        tracks the sheets name to them. A single .bin beside its .cue is left
        alone: both hash identically, and the duplicate fold turns those into
        one row.

        Which tracks get skipped is read out of the sheets rather than assumed
        from the directory. A bare .bin nobody named is a game in its own
        right, and on a flat console folder that is the common case.
        """
        suffixes = {path: path.suffix.lower() for path in files}
        tracks = [path for path in files if suffixes[path] in _TRACK_EXTENSIONS]
        has_sheet = any(suffixes[path] in _CUE_EXTENSIONS for path in files)

        skip = set()
        if has_sheet and len(tracks) > 1:
            claimed = self._claimed_tracks(files, suffixes)
            if claimed is None:
                skip = set(tracks)
            else:
                skip = {path for path in tracks if path.name.lower() in claimed}

        out = []
        for path in files:
            if path in skip:
                continue
            suffix = suffixes[path]
            if suffix in systems.EXTRACT_EXTENSIONS:
                kind = "archive"
            elif suffix == systems.ZIP_EXTENSION:
                kind = "zip"
            elif suffix in systems.ROM_EXTENSIONS:
                kind = "plain"
            else:
                continue
            matches = self._systems_for(root, path, kind, overrides)
            if matches:
                out.append({"path": path, "systems": matches, "kind": kind})
        return out

    def _systems_for(self, root: Path, path: Path, kind: str, overrides=None) -> tuple:
        """Which console(s) this file could be for, best guess first.

        Folder name wins when there is one, because on a Deck it is nearly
        always right and it is free. Falling back to the extension gives a list
        rather than an answer, since a bare .chd could be any of several
        consoles, and the hashing pass tries each in turn. That costs
        milliseconds and removes a whole class of wrong "unsupported" verdicts.
        """
        try:
            folder = self._system_from_folders(root, path, overrides)
        except Unscannable:
            return ()
        suffix = path.suffix.lower()
        if folder is not None:
            if not systems.takes_file(folder, suffix):
                return ()
            if kind == "plain" and systems.hashes_the_name(folder):
                if _arcade_set_directory(path):
                    return (folder,)
                return systems.by_extension(suffix)
            return (folder,)

        if kind == "plain":
            return systems.by_extension(suffix)

        inner = self._archive_rom_suffix(path, kind)
        return tuple(system for system in systems.by_extension(inner) if systems.takes_file(system, suffix))

    def _system_from_folders(self, root: Path, path: Path, overrides=None):
        """The console this file's folders name, or None to fall back to the
        extension.

        Raises Unscannable when a folder names a console RA does not support.
        That is a different answer from "don't know", and guessing by extension
        there is what produces bad-dump verdicts on perfectly good CD-i and
        Commodore discs.
        """
        if overrides is None:
            overrides = self._folder_systems
        _folder, source, system = self._deciding_folder(root, path.parent, overrides)
        if source in ("unsupported", "skip"):
            raise Unscannable
        return system

    def _deciding_folder(self, root: Path, directory: Path, overrides: dict):
        current = directory
        while True:
            source, system = _folder_decides(current, overrides)
            if source is not None:
                return current, source, system
            if current == root or current.parent == current:
                return None, None, None
            current = current.parent

    def _archive_rom_suffix(self, path: Path, kind: str):
        try:
            names = self._archive_entries(path, kind)
        except Exception:
            return None
        picked = self._pick_rom_entry(
            [name for name, _ in names], peek=self._archive_peek(path, kind)
        )
        return Path(picked).suffix.lower() if picked else None

    def preview_folders(self, root_text: str, offline: bool) -> dict:
        root = Path(str(root_text or "").strip())
        if not root.is_dir():
            return {"ok": False, "error": "bad_root"}
        cancel = threading.Event()
        with self._lock:
            self._preview_cancel.set()
            self._preview_cancel = cancel
            self._preview_progress = {"done": 0, "total": 0, "files": 0, "folders": 0, "running": True}
        started = time.monotonic()
        try:
            found = self._preview_walk(root, cancel)
        finally:
            with self._lock:
                if self._preview_cancel is cancel:
                    self._preview_progress["running"] = False
        if found is None:
            decky.logger.info("cheevocheck: prescan of %s cancelled", root)
            return {"ok": True, "cancelled": True}
        stored = None
        if offline:
            stored = self._store.ra_data_consoles() | {str(console_id) for console_id in systems.OWN_NAMES}
        rows = self._preview_rows(root, found, stored)
        decky.logger.info(
            "cheevocheck: prescan of %s: %d row(s) from %d folder(s) in %.2fs",
            root, len(rows), len(found), time.monotonic() - started,
        )
        if not self._front_end_on():
            rows = [
                {**row, "guess": [item for item in row["guess"] if not systems.outside_ra(item["consoleId"])]}
                for row in rows
                if not systems.outside_ra(row["consoleId"]) and not systems.outside_ra((row["auto"] or row)["consoleId"])
            ]
        result = {"ok": True, "root": str(root), "rows": rows}
        if stored is not None:
            result["dataConsoles"] = sorted(to_int(key, 0) for key in stored)
        return result

    def preview_progress(self):
        with self._lock:
            return dict(self._preview_progress) if self._preview_progress else None

    def cancel_preview(self) -> dict:
        with self._lock:
            running = bool(self._preview_progress and self._preview_progress["running"])
            self._preview_cancel.set()
        decky.logger.info("cheevocheck: prescan cancel requested (running=%s)", running)
        return {"ok": True, "running": running}

    def _preview_walk(self, root: Path, cancel: threading.Event):
        found = {}
        seen = set()
        counts = {"files": 0, "folders": 0}
        try:
            stat = root.stat()
        except OSError:
            return found
        seen.add((stat.st_dev, stat.st_ino))

        level = root
        while True:
            subdirs = self._preview_dir(level, seen, found, counts)
            if len(subdirs) != 1:
                break
            level = subdirs[0]
        self._set_preview_progress(cancel, 0, len(subdirs), counts)

        for done, unit in enumerate(subdirs, 1):
            pending = [unit]
            walked = 0
            while pending:
                if cancel.is_set():
                    return None
                pending.extend(self._preview_dir(pending.pop(), seen, found, counts))
                walked += 1
                if walked % 200 == 0:
                    self._set_preview_progress(cancel, done - 1, len(subdirs), counts)
            self._set_preview_progress(cancel, done, len(subdirs), counts)
        if cancel.is_set():
            return None
        return found

    def _preview_dir(self, current: Path, seen: set, found: dict, counts: dict) -> list:
        try:
            entries = list(os.scandir(current))
        except OSError:
            return []
        if systems.is_container_dump(entry.name for entry in entries):
            return []
        counts["folders"] += 1
        subdirs = []
        suffixes = []
        for entry in entries:
            try:
                if entry.is_dir(follow_symlinks=True):
                    stat = entry.stat()
                    key = (stat.st_dev, stat.st_ino)
                    if key not in seen:
                        seen.add(key)
                        subdirs.append(Path(entry.path))
                elif entry.is_file(follow_symlinks=True):
                    suffix = os.path.splitext(entry.name)[1].lower()
                    if suffix in systems.ROM_EXTENSIONS or suffix in systems.CONTAINER_EXTENSIONS:
                        suffixes.append(suffix)
            except OSError:
                continue
        if suffixes:
            found[current] = suffixes
            counts["files"] += len(suffixes)
        return subdirs

    def _set_preview_progress(self, cancel, done: int, total: int, counts: dict) -> None:
        with self._lock:
            if self._preview_cancel is cancel:
                self._preview_progress = {"done": done, "total": total, "running": True, **counts}

    def _preview_rows(self, root: Path, found: dict, stored) -> list:
        overrides = self._store.load_folder_systems()

        rows = {}
        undecided = {}
        held = self._preview_held(root, found, overrides)
        for directory, suffixes in found.items():
            folder, source, system = self._preview_decides(root, directory, overrides, suffixes, held)
            if folder is None:
                undecided[directory] = suffixes
                continue
            everything = suffixes
            if system is not None:
                suffixes = [suffix for suffix in suffixes if systems.takes_file(system, suffix)]
            if not suffixes and source != "override" and not system.own_files:
                continue
            row = rows.setdefault(folder, _preview_row(source, system))
            _preview_add(row, suffixes, everything)

        own = {directory: _extension_keys(suffixes) for directory, suffixes in undecided.items()}
        below = {}
        for directory, keys in own.items():
            current = directory
            while True:
                below.setdefault(current, set()).update(keys)
                if current == root or current.parent == current:
                    break
                current = current.parent
        for directory, suffixes in undecided.items():
            folder = directory
            if len(own[directory]) == 1:
                key = next(iter(own[directory]))
                while folder != root and folder.parent != root and below.get(folder.parent) == {key}:
                    folder = folder.parent
            _preview_add(rows.setdefault(folder, _preview_row(None, None)), suffixes, suffixes)

        def answer(source, system):
            return {
                "source": source,
                "consoleId": system.console_id if system else 0,
                "name": system.name if system else "",
                "noData": bool(stored is not None and system and str(system.console_id) not in stored),
            }

        out = []
        for folder, row in rows.items():
            source, system = row["source"], row["system"]
            if source is None:
                source, system = _types_answer(row["keys"])
            auto = None
            if source in ("override", "skip"):
                others = {path: chosen for path, chosen in overrides.items() if path != str(folder)}
                _decider, auto_source, auto_system = self._preview_decides(root, folder, others, row["held"], held)
                if auto_source is None:
                    auto_source, auto_system = _types_answer(row["keys"])
                auto = answer(auto_source, auto_system)
            likely = [item for item in systems.SYSTEMS if item.console_id in row["likely"]]
            out.append({
                **answer(source, system),
                "path": str(folder),
                "label": "" if folder == root else str(folder.relative_to(root)),
                "auto": auto,
                "guess": [{"consoleId": item.console_id, "name": item.name} for item in likely],
                "files": row["files"],
                "extensions": sorted(row["extensions"]),
            })
        out.sort(key=lambda item: item["label"].casefold())
        return out

    def _preview_held(self, root: Path, found: dict, overrides: dict) -> dict:
        held = {}
        for directory, suffixes in found.items():
            decider, source, _system = self._deciding_folder(root, directory, overrides)
            if source not in (None, "override", "skip"):
                continue
            current = directory
            while True:
                held.setdefault(current, set()).update(suffixes)
                if current in (root, decider) or current.parent == current:
                    break
                current = current.parent
        return held

    def _preview_decides(self, root: Path, directory: Path, overrides: dict, suffixes, held: dict):
        folder, source, system = self._deciding_folder(root, directory, overrides)
        if source is not None:
            return folder, source, system
        current = directory
        while True:
            guessed = _word_guess(current.name)
            if guessed is not None and any(
                (suffix in guessed.extensions or suffix in systems.CONTAINER_EXTENSIONS)
                and systems.takes_file(guessed, suffix) for suffix in suffixes
            ) and (not guessed.own_files or all(
                systems.takes_file(guessed, suffix) for suffix in held.get(current, set()).union(suffixes)
            )):
                return current, "guess", guessed
            if current == root or current.parent == current:
                return None, None, None
            current = current.parent

    def _fetch(self, console_ids: list, web_api_key: str, optional=frozenset()):
        consoles = {}
        for index, console_id in enumerate(console_ids):
            if self._cancel.is_set():
                return None
            self._set_progress("fetch", index, len(console_ids))
            rows = self._fetch_console(console_id, web_api_key)
            if rows is None:
                if console_id not in optional or self._cancel.is_set():
                    return None
            else:
                consoles[str(console_id)] = self._console_entry(console_id, rows)
            if index < len(console_ids) - 1:
                self._cancel.wait(FETCH_GAP_SECONDS)
        return consoles

    def learn_console(self, console_id: int, web_api_key: str) -> bool:
        rows = self._ra.get_game_list_with_hashes(console_id, web_api_key)
        if not isinstance(rows, list) or not rows:
            return False
        entry = self._console_entry(console_id, rows)
        self._store.save_ra_data({str(console_id): entry})
        return True

    def _console_entry(self, console_id: int, rows: list, name: str = "") -> dict:
        system = systems.by_console_id(console_id)
        games = {}
        hashes = {}
        for row in rows:
            if not isinstance(row, dict):
                continue
            game_id = to_int(row.get("ID"), 0)
            if game_id <= 0:
                continue
            games[str(game_id)] = {
                "title": str(row.get("Title") or ""),
                "achievements": to_int(row.get("NumAchievements"), 0),
                "imageIcon": str(row.get("ImageIcon") or ""),
            }
            for raw in row.get("Hashes") or []:
                digest = str(raw or "").strip().lower()
                if digest:
                    hashes[digest] = game_id
        label = system.name if system else (name or str(console_id))
        decky.logger.info("cheevocheck: %s — %d games, %d hashes", label, len(games), len(hashes))
        return {"name": label, "games": games, "hashes": hashes}

    def _fetch_console(self, console_id: int, web_api_key: str):
        """One console's game list, with the rate limit handled here.

        This is the only RA caller in the plugin with nothing underneath it: no
        slot, no shared backoff. A 429 and a dropped connection are both its
        own problem to solve.
        """
        for attempt in range(FETCH_ATTEMPTS):
            last_attempt = attempt == FETCH_ATTEMPTS - 1
            try:
                rows = self._ra.get_game_list_with_hashes(console_id, web_api_key)
            except urllib.error.HTTPError as exc:
                if exc.code != 429 or last_attempt:
                    decky.logger.error(
                        "cheevocheck: console %s fetch failed with HTTP %s", console_id, exc.code
                    )
                    return None
                wait = min(
                    FETCH_MAX_RETRY_AFTER_SECONDS,
                    max(FETCH_BACKOFF_SECONDS, to_int(exc.headers.get("Retry-After"), 0)),
                )
                decky.logger.warning(
                    "cheevocheck: RA asked us to wait %.0fs before console %s", wait, console_id
                )
                if self._cancel.wait(wait):
                    return None
            except OSError as exc:
                if last_attempt:
                    decky.logger.error(
                        "cheevocheck: console %s fetch failed (%s: %s)",
                        console_id, type(exc).__name__, exc,
                    )
                    return None
                wait = FETCH_NETWORK_BACKOFF_SECONDS[attempt]
                decky.logger.warning(
                    "cheevocheck: console %s lost the connection (%s), trying again in %.0fs",
                    console_id, type(exc).__name__, wait,
                )
                if self._cancel.wait(wait):
                    return None
            except Exception as exc:
                decky.logger.error(
                    "cheevocheck: console %s fetch failed (%s: %s)", console_id, type(exc).__name__, exc
                )
                return None
            else:
                if isinstance(rows, list):
                    return rows
                decky.logger.error("cheevocheck: console %s answered without a game list", console_id)
                return None
        return None

    def _drop_unknown_consoles(self, candidates: list, stored: dict) -> list:
        kept = []
        for candidate in candidates:
            usable = tuple(s for s in candidate["systems"] if str(s.console_id) in stored)
            only_xbox = [s.console_id for s in usable] == [systems.XBOX] and usable != candidate["systems"]
            if usable and not (only_xbox and xbox_titles.read_disc(candidate["path"]) is None):
                kept.append({**candidate, "systems": usable})
        return kept

    def _add_console_fallbacks(self, candidates: list, stored: dict) -> list:
        """Give every disc a queue of other consoles to try when the confident one
        doesn't recognise it.

        RAHasher is handed one console and gives up the moment the disc isn't
        that console. rcheevos, which is what actually awards the achievements,
        walks every CD format until one identifies the file, so a Neo Geo CD
        game sitting in a saturn folder is unreadable to the first and
        perfectly ordinary to the second.

        Limited to consoles this scan already fetched. The retry reuses hash
        lists that are on disk either way, so it costs no API calls and the
        fetch set stays as small as the folder names made it. The trade is a
        misfiled disc whose console appears nowhere else in the library, which
        stays unreadable.

        Only plain files get this. A retry happens solely when a hash fails,
        and cartridge hashing is an MD5 of the file that doesn't fail, so in
        practice it reaches nothing but discs.
        """
        out = []
        for candidate in candidates:
            if candidate["kind"] != "plain":
                out.append(candidate)
                continue
            taken = {system.console_id for system in candidate["systems"]}
            extra = tuple(
                system
                for system in systems.by_extension(candidate["path"].suffix.lower())
                if system.console_id not in taken and str(system.console_id) in stored
            )
            out.append({**candidate, "systems": candidate["systems"] + extra} if extra else candidate)
        return out

    def _hash_all(self, root: Path, candidates: list, verifying: bool = False):
        """Hash every candidate, or None if the scan root went away mid-run.

        Aborting on a lost root is not tidiness. If an SD card is ejected or an
        SMB share drops while a scan is running, every remaining file fails to
        open, and the honest report of that is "the scan stopped" rather than
        several hundred rows telling the user their library is corrupt.
        """
        cache_on = self._cache_hashes_enabled()
        cache = self._store.load_hash_cache() if cache_on else {}
        scanned = []
        pending = []
        cache_hits = 0
        aborted = False
        self._set_progress("hash", 0, len(candidates))

        try:
            for candidate in candidates:
                if self._cancel.is_set() or not root.is_dir():
                    aborted = True
                    return None
                if (candidate["kind"] == "zip"
                        and not systems.hashes_the_name(candidate["systems"][0])
                        and self._zip_needs_7z(candidate["path"])):
                    candidate = {**candidate, "kind": "archive"}
                cached = cache_on and not (verifying and candidate["kind"] == "archive")
                hit = self._cached_hash_any(cache, candidate) if cached else None
                if hit is not None:
                    cache_hits += 1
                    system, digest = hit
                    scanned.append({**candidate, "system": system, "hash": digest})
                    self._advance_progress(1)
                    continue
                if systems.hashes_the_name(candidate["systems"][0]):
                    scanned.append(self._arcade_scan(candidate))
                    self._advance_progress(1)
                    continue
                if candidate["kind"] == "archive":
                    scanned.append(self._hash_archive(candidate, cache if cache_on else None))
                    self._advance_progress(1)
                else:
                    pending.append(candidate)

            batched = self._hash_batched(root, pending, cache if cache_on else None)
            if batched is None:
                aborted = True
                return None
            scanned.extend(batched)

            self._debug(
                "cache %s: %d hit(s), %d miss(es) of %d file(s), %d entries stored",
                "on" if cache_on else "off",
                cache_hits, len(candidates) - cache_hits, len(candidates), len(cache),
            )
            return scanned
        finally:
            if cache_on:
                with self._room_cache_lock:
                    for key, entry in self._store.load_hash_cache().items():
                        cache.setdefault(key, entry)
                    self._store.save_hash_cache(cache if aborted else self._prune_cache(cache))

    def _arcade_scan(self, candidate):
        """An arcade set's row, without ever hashing its contents.

        RA's arcade hash is md5 of the filename with the extension taken off,
        so identification here is free and says nothing whatsoever about the
        bytes. Left alone that would put a green Supported row, and a badge on
        Steam's own library page, against a zip that is empty, truncated, or
        not a zip at all.

        So the name has to be backed by the container opening: a central
        directory read on a zip, a `7z l` on the two extractable formats. That
        says nothing about the chips inside, which is verification's job, but
        it does mean a file has to be an archive before it may claim to be a
        game.

        A GD-ROM board is the same idea with the name a level up. The directory
        is the machine and the disc inside it is unnamed, so the gate becomes
        the CHD header rather than a central directory. Same contract either
        way: prove the container is what it claims before crediting the name.

        Deliberately not cached. The whole thing is a fraction of a millisecond
        a file.
        """
        path = candidate["path"]
        system = candidate["systems"][0]
        is_disc = _arcade_set_directory(path) is not None
        if not self._arcade_container_opens(path, candidate["kind"], is_disc):
            return {**candidate, "system": system, "hash": None}
        return {**candidate, "system": system, "hash": arcade_hash(path)}

    def _arcade_container_opens(self, path: Path, kind: str, is_disc: bool) -> bool:
        """The gate that stops a name being credited to a file that isn't one.

        Cheap by design and it has to stay that way, since it runs on every
        arcade file in the library. A zip is a central directory read, a 7z is
        a listing, and a disc image is eight bytes off the front.

        The CHD check is the magic and nothing more. chdman would say far more,
        but that is verification's job and it costs a minute a disc; here the
        question is only whether this is a disc image at all.
        """
        if is_disc:
            if path.suffix.lower() != ".chd":
                return True
            try:
                with open(path, "rb") as handle:
                    return handle.read(len(_CHD_MAGIC)) == _CHD_MAGIC
            except OSError as error:
                self._debug("arcade: %s wouldn't open (%s)", path.name, error)
                return False

        try:
            entries = self._archive_entries(path, kind)
        except Exception as error:
            self._debug("arcade: %s wouldn't open (%s)", path.name, error)
            return False
        return bool(entries)

    def _hash_batched(self, root: Path, candidates: list, cache):
        """Everything that RAHasher (or dolphin-tool) can take a path to.

        Two passes. The first groups files under their best-guess console and
        hashes them in batches; the second only exists for files whose console
        was a guess in the first place, and re-hashes those under their next
        candidate. Since a hash is milliseconds, trying three consoles for an
        ambiguous .chd is cheaper than being wrong about it once.
        """
        done = []
        remaining = list(candidates)
        depth = 0
        exhausted = []

        while remaining:
            groups = {}
            for candidate in remaining:
                if depth >= len(candidate["systems"]):
                    exhausted.append(candidate)
                    continue
                groups.setdefault(candidate["systems"][depth].console_id, []).append(candidate)

            retry = []
            for console_id, group in groups.items():
                for start in range(0, len(group), HASHER_BATCH_SIZE):
                    batch = group[start:start + HASHER_BATCH_SIZE]
                    if self._cancel.is_set() or not root.is_dir():
                        return None
                    for candidate, digest in self._hash_group(console_id, batch, cache):
                        system = systems.by_console_id(console_id)
                        if digest is None and depth + 1 < len(candidate["systems"]):
                            retry.append(candidate)
                            continue
                        if digest is None:
                            exhausted.append(candidate)
                            continue
                        done.append({**candidate, "system": system, "hash": digest})
                        self._advance_progress(1)
            if retry:
                self._debug(
                    "hash pass depth %d left %d file(s) to try under their next console",
                    depth, len(retry),
                )
            remaining = retry
            depth += 1

        if exhausted:
            self._debug("%d file(s) no console would take; trying recovery", len(exhausted))
        for candidate in exhausted:
            if self._cancel.is_set() or not root.is_dir():
                return None
            done.append(self._recover_disc(candidate, cache))
            self._advance_progress(1)

        return done

    def _hash_group(self, console_id: int, group: list, cache):
        """Yields, rather than returning a list, so the caller can move the
        progress bar as answers arrive. Dolphin files are a subprocess apiece and
        a batch of them is minutes of work; the RAHasher pass at the bottom is
        one call and lands all at once regardless.
        """
        system = systems.by_console_id(console_id)
        if console_id == systems.NINTENDO_SWITCH:
            yield from self._switch_games(group)
            return
        if console_id == systems.XBOX:
            yield from self._xbox_games(group)
            return
        direct = []

        for candidate in group:
            if self._cancel.is_set():
                return
            path = candidate["path"]
            suffix = path.suffix.lower()
            if system is not None and system.needs_dolphin and suffix not in systems.RAW_DISC_EXTENSIONS:
                digest = self._dolphin_hash(path)
                if digest is None and not self._dolphin_available():
                    yield (candidate, SKIPPED_DOLPHIN)
                    continue
                self._remember(cache, console_id, path, digest)
                yield (candidate, digest)
                continue
            if candidate["kind"] == "zip":
                prepared = self._prepare_zip(candidate, console_id)
                if prepared != PASS_THROUGH:
                    self._remember(cache, console_id, path, prepared)
                    yield (candidate, prepared)
                    continue
            if suffix in systems.COMPRESSED_3DS_EXTENSIONS:
                digest = self._hash_compressed_3ds(path)
                self._remember(cache, console_id, path, digest)
                yield (candidate, digest)
                continue
            direct.append(candidate)

        digests = self._run_hasher(console_id, [item["path"] for item in direct])
        for index, candidate in enumerate(direct):
            digest = digests[index]
            if digest is None and console_id == systems.NINTENDO_3DS and rom_headers.ncch_encrypted(candidate["path"]):
                digest = FAILED_ENCRYPTED
            self._remember(cache, console_id, candidate["path"], digest)
            yield (candidate, digest)

    def _switch_games(self, group: list):
        cipher = switch_titles.header_cipher(self._user_home)
        answers = {switch_titles.ADDON: SKIPPED_ADDON, switch_titles.UNKNOWN: FAILED_NO_TITLE_ID,
                   switch_titles.SOLID: FAILED_COMPRESSED}
        for candidate in group:
            if self._cancel.is_set():
                return
            found = switch_titles.game_in(candidate["path"], cipher)
            yield candidate, answers.get(found, found)

    def _xbox_games(self, group: list):
        for candidate in group:
            if self._cancel.is_set():
                return
            game = xbox_titles.read_disc(candidate["path"])
            yield candidate, xbox_titles.seed_of(game) if game is not None else None

    def _hash_compressed_3ds(self, path: Path):
        start = rom_headers.z3ds_start(path)
        if start is None:
            return None
        base = self._scratch_base(HEAD_3DS_BYTES)
        if base is None:
            return FAILED_NO_SPACE
        scratch = base / f"3ds-{threading.get_ident()}"
        head = scratch / f"head{path.suffix.lower().replace('.z', '.', 1)}"
        try:
            self._reset_scratch(scratch)
            subprocess_util.run_command(
                ["sh", "-c", 'tail -c "+$1" -- "$2" | zstd -dqc | head -c "$3" > "$4"',
                 "sh", str(start + 1), str(path), str(HEAD_3DS_BYTES), str(head)],
                timeout=HASHER_TIMEOUT_SECONDS,
            )
            digest = self._run_hasher(systems.NINTENDO_3DS, [head])[0]
            if digest is None and rom_headers.ncch_encrypted(head):
                return FAILED_ENCRYPTED
            return digest
        except OSError:
            return None
        finally:
            self._remove_scratch(scratch)

    def _recover_disc(self, candidate, cache):
        """Last chance for a disc, once every console has turned it down.

        Two containers get one, for opposite reasons: a CHD RAHasher read the
        wrong sector out of, and a .cdi it declined to open at all. Both end
        the same way, with the tracks written out plainly for it to read, so
        both wait until here, where the file has no verdict left to lose.
        """
        path = candidate["path"]
        give_up = {**candidate, "system": candidate["systems"][0], "hash": None}
        suffix = path.suffix.lower()
        if suffix == ".chd":
            return self._recover_chd(candidate, cache, give_up)
        if suffix == ".cdi":
            return self._recover_cdi(candidate, cache, give_up)
        return give_up

    def _recover_chd(self, candidate, cache, give_up):
        """A CHD whose boot sector RAHasher looked for in the wrong place.

        Some CHDs declare a pregap their track doesn't actually contain: the
        gap is described in the metadata and simply isn't in the file. RAHasher
        believes the description, skips a couple of hundred sectors that were
        never written, lands past the boot signature and reports the disc as
        not being the console it plainly is.

        Handing it the same track as a plain cue+bin drops the declaration and
        the question with it. Only this shape of file gets here, and only after
        every console has already been tried, because writing the track out is
        seconds and tens of megabytes where a console retry is neither.
        """
        path = candidate["path"]
        try:
            with chd_reader.ChdFile(path) as chd:
                track = chd.first_data_track()
                if track is None or not track["pregap"] or track["pregap_in_file"]:
                    return give_up
                return self._hash_recovered_track(chd, track, candidate, cache) or give_up
        except (chd_reader.ChdError, OSError) as exc:
            self._debug("chd recovery declined %s (%s)", path.name, exc)
            return give_up

    def _hash_recovered_track(self, chd, track, candidate, cache):
        """Write the data track out as a cue+bin and hash that instead."""
        path = candidate["path"]
        needed = track["frames"] * chd_reader.USER_DATA_SIZE
        base = self._scratch_base(needed)
        if base is None:
            return {**candidate, "system": candidate["systems"][0], "hash": FAILED_NO_SPACE}

        scratch = base / "chd"
        try:
            self._reset_scratch(scratch)
            image = scratch / "track.bin"
            written = 0
            with exclusive_file(image) as out:
                for index in range(track["frames"]):
                    if self._cancel.is_set():
                        return None
                    try:
                        out.write(chd.user_data(track["start"] + index, track["type"]))
                    except chd_reader.ChdError:
                        break
                    written += 1
            if not written:
                return None

            cue = scratch / "track.cue"
            write_file_atomic(cue, 'FILE "track.bin" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n')
            complete = written == track["frames"]
            self._debug(
                "chd recovery wrote %d of %d sector(s) from %s", written, track["frames"], path.name
            )

            for system in candidate["systems"]:
                digest = self._run_hasher(system.console_id, [cue])
                digest = digest[0] if digest else None
                if digest is None:
                    continue
                self._remember(cache, system.console_id, path, digest)
                return {**candidate, "system": system, "hash": digest, "partial": not complete}
            return None
        except OSError as exc:
            self._debug("chd recovery couldn't write scratch for %s (%s)", path.name, exc)
            return None
        finally:
            self._remove_scratch(scratch)

    def _recover_cdi(self, candidate, cache, give_up):
        """A DiscJuggler image, which RAHasher will only read as cue+bin.

        Nothing is wrong with these. The container just isn't one the hasher
        opens, so it says "Could not open track" and the disc reads as a dump
        nobody has ever seen. The tracks are all in there uncompressed, so
        writing them back out under a cue answers it. Bare .cdi is one of the
        commoner Dreamcast formats and the whole of the Jaguar CD homebrew
        library ships this way.
        """
        path = candidate["path"]
        try:
            with cdi_reader.CdiFile(path) as cdi:
                return self._hash_recovered_cdi(cdi, candidate, cache) or give_up
        except (cdi_reader.CdiError, OSError) as exc:
            self._debug("cdi recovery declined %s (%s)", path.name, exc)
            return give_up

    def _hash_recovered_cdi(self, cdi, candidate, cache):
        """Lay the whole disc out as a cue and one bin per track, and hash that.

        Every track, not just the one carrying the game: a multisession hash
        reads the second session's first track and counts its way to it, so a
        disc missing its opening audio track is a disc with the wrong track
        numbers. That makes the scratch cost the size of the image.
        """
        path = candidate["path"]
        base = self._scratch_base(cdi.emit_size())
        if base is None:
            return {**candidate, "system": candidate["systems"][0], "hash": FAILED_NO_SPACE}

        scratch = base / "cdi"
        try:
            self._reset_scratch(scratch)
            cue = self._write_cdi_cue(cdi, scratch)
            if cue is None:
                return None
            for system in candidate["systems"]:
                digest = self._run_hasher(system.console_id, [cue])
                digest = digest[0] if digest else None
                if digest is None:
                    continue
                self._remember(cache, system.console_id, path, digest)
                return {**candidate, "system": system, "hash": digest}
            return None
        except (cdi_reader.CdiError, OSError) as exc:
            self._debug("cdi recovery couldn't write scratch for %s (%s)", path.name, exc)
            return None
        finally:
            self._remove_scratch(scratch)

    def _write_cdi_cue(self, cdi, scratch: Path):
        """One bin per track plus the cue over them, or None if the scan was
        stopped.

        Every track lands on the disc address the descriptor gives it, and the
        gaps between them are written out as silence. That padding is the whole
        reason this works on a Dreamcast disc: the filesystem inside the data
        track addresses itself in absolute sectors, so a track sitting where
        stacking the files put it sends the hasher looking for a boot
        executable thousands of sectors short of where it is. Jaguar CD reads
        the top of a track and doesn't care either way.

        Track files are numbered rather than named after the image, because the
        name would have to survive being quoted into a cue sheet.
        """
        lines = []
        session = 0
        for track in cdi.tracks():
            if self._cancel.is_set():
                return None
            first_of_session = track["session"] != session
            if first_of_session:
                session = track["session"]
                lines.append(f"REM SESSION {session:02d}")

            skip = track["pregap"]
            if first_of_session and session > 1:
                skip = cdi.content_start(track)

            name = f"track{track['number']:02d}.bin"
            with exclusive_file(scratch / name) as out:
                written = cdi.copy_track(track, out, skip_sectors=skip, cancel=self._cancel)
                if self._cancel.is_set():
                    return None
                silence = cdi.gap_after(track) - written
                if silence > 0:
                    out.write(bytes(silence * track["sector_size"]))

            kind = cdi_reader.TRACK_MODES[track["mode"]]
            if track["mode"]:
                kind = f"{kind}/{track['sector_size']}"
            lines.append(f'FILE "{name}" BINARY')
            lines.append(f"  TRACK {track['number']:02d} {kind}")
            lines.append("    INDEX 01 00:00:00")

        cue = scratch / "disc.cue"
        write_file_atomic(cue, "\n".join(lines) + "\n")
        return cue

    def _run_hasher(self, console_id: int, paths: list) -> list:
        """Hash a list of files, returning one entry per input in the same order.

        Two RAHasher behaviours drive the shape of this. Its output columns
        change with the argument count: one file prints a bare hash with no
        filename, two or more print "<hash> <filename>". And a file it can't
        open aborts everything after it in the same invocation, silently. So
        the batch is re-issued from just past the failure point until the list
        is exhausted, and the file at that point is recorded as unreadable.

        A naive implementation loses the tail of every batch holding one bad
        file, and reports those ROMs as never scanned.
        """
        digests = []
        remaining = list(paths)
        while remaining:
            if "\n" in remaining[0].name:
                chunk = remaining[:1]
            else:
                chunk = []
                for path in remaining[:HASHER_BATCH_SIZE]:
                    if "\n" in path.name:
                        break
                    chunk.append(path)

            lines = self._invoke_hasher(console_id, chunk)
            if not lines:
                digests.append(None)
                remaining = remaining[1:]
                continue

            consumed = min(len(lines), len(chunk))
            single = len(chunk) == 1
            for line in lines[:consumed]:
                digest = (line.strip() if single else line.split(" ", 1)[0]).lower()
                digests.append(digest if _HASH_RE.match(digest) else None)
            remaining = remaining[consumed:]

        return digests

    def _invoke_hasher(self, console_id: int, paths: list) -> list:
        if not paths:
            return []
        argv = [str(self._hasher_path), str(console_id), *[str(path) for path in paths]]
        started = time.monotonic()
        code, out, err = subprocess_util.run_command(argv, timeout=HASHER_TIMEOUT_SECONDS)
        elapsed = time.monotonic() - started
        fault = cheevo_check_tools.tool_fault(code, err)
        if fault is not None:
            decky.logger.warning("cheevocheck: %s won't run (%s)", self._hasher_path, fault)
            self._hasher_fault = fault
            raise HasherBroken(fault)
        if subprocess_util.TIMEOUT_MARKER in err:
            decky.logger.warning(
                "cheevocheck: hasher timed out after %ds on a batch of %d under console %s",
                HASHER_TIMEOUT_SECONDS, len(paths), console_id,
            )
        elif err.strip():
            self._debug("hasher stderr: %s", err.strip().splitlines()[0])
        self._debug("hasher batch: %d file(s) under console %s in %.1fs", len(paths), console_id, elapsed)
        return out.splitlines()

    def _prepare_zip(self, candidate, console_id: int):
        """Deal with a zip before RAHasher gets a chance to be confident about it.

        Handed a zip with more than one entry, RAHasher prints a note to stderr
        and then hashes the whole zip with rc=0: a plausible hash, no error,
        wrong answer. A ROM that ships with a stray .url beside it reports as
        unsupported because of that, which is the feature producing exactly the
        wrong verdict for exactly its purpose.

        A single-entry zip goes straight through. RAHasher reads it natively
        and hashes it identically to the raw ROM, which is faster than
        unpacking. A CHD is the exception: RAHasher can't read one out of a
        zip, so it is unpacked like a zip with several entries. Anything else
        answers here, including the failures: falling back to handing the zip
        over is precisely the mistake this exists to stop.
        """
        path = candidate["path"]
        try:
            with zipfile.ZipFile(path) as archive:
                entries = [
                    (item.filename, item.file_size)
                    for item in archive.infolist() if not item.is_dir()
                ]
        except Exception:
            return FAILED_UNREADABLE

        single_chd = len(entries) == 1 and Path(entries[0][0]).suffix.lower() == ".chd"
        if len(entries) <= 1 and not single_chd:
            return PASS_THROUGH

        picked = self._pick_rom_entry(
            [name for name, _ in entries], console_id, self._archive_peek(path, "zip")
        )
        if picked is None:
            return FAILED_AMBIGUOUS

        needed = next(size for name, size in entries if name == picked)
        base = self._scratch_base(needed)
        if base is None:
            return FAILED_NO_SPACE

        scratch = base / "zip"
        try:
            self._reset_scratch(scratch)
            extracted = scratch / (Path(picked.replace("\\", "/")).name or "rom")
            if not self._unzip_entry(path, picked, extracted):
                return FAILED_UNREADABLE
            digests = self._run_hasher(console_id, [extracted])
            return digests[0] if digests and digests[0] else FAILED_UNREADABLE
        except (OSError, *_ZIP_ENTRY_ERRORS, *_ZIP_UNOPENABLE):
            return FAILED_UNREADABLE
        finally:
            self._remove_scratch(scratch)

    def _hash_archive(self, candidate, cache):
        """Extract one .7z or .rar, hash what's inside it, and delete it again.

        One archive on disk at a time, always. A user with a nearly-full drive
        is exactly who this has to work for, so peak scratch usage is one
        archive's uncompressed size rather than the library's. That rules out
        expanding several and hashing them together.
        """
        path = candidate["path"]
        system = candidate["systems"][0]
        result = {**candidate, "system": system, "hash": None}

        as_user = self._user_can_read(path)
        try:
            entries = self._archive_entries(path, candidate["kind"], as_user)
        except Exception:
            result["hash"] = FAILED_ARCHIVE
            return result

        needed = sum(size for _, size in entries)
        base = self._scratch_base(needed)
        if base is None:
            result["hash"] = FAILED_NO_SPACE
            return result
        scratch = base / "archive"

        picked = self._pick_rom_entry([name for name, _ in entries], system.console_id)
        if picked is None:
            result["hash"] = FAILED_AMBIGUOUS
            return result

        try:
            self._reset_scratch(scratch, for_user=as_user)
            extract_started = time.monotonic()
            code, _, err = subprocess_util.run_command(
                ["7z", "x", "-y", "-p", f"-o{scratch}", str(path)],
                as_data_owner=as_user,
                timeout=ARCHIVE_EXTRACT_TIMEOUT_SECONDS,
                cancel=self._cancel,
            )
            self._debug(
                "archive %s: extracted in %.1fs", path.name, time.monotonic() - extract_started
            )
            if subprocess_util.TIMEOUT_MARKER in err:
                decky.logger.warning(
                    "cheevocheck: extracting %s timed out after %ds",
                    path.name, ARCHIVE_EXTRACT_TIMEOUT_SECONDS,
                )
            if code != 0:
                self._debug("7z x failed for %s: %s", path.name, err.strip()[:200])
                result["hash"] = FAILED_ARCHIVE
                return result
            digests = self._run_hasher(system.console_id, [scratch / picked])
            result["hash"] = digests[0] if digests else None
            self._remember(cache, system.console_id, path, result["hash"])
            try:
                self._verify_extracted(result, scratch / picked, picked)
            except Exception as exc:
                self._debug("verification of %s failed (%s)", path.name, exc)
                result["verifyReason"] = VERIFY_READ_FAILED
            return result
        except OSError:
            result["hash"] = FAILED_ARCHIVE
            return result
        finally:
            self._remove_scratch(scratch)

    def _zip_needs_7z(self, path: Path) -> bool:
        try:
            with zipfile.ZipFile(path) as archive:
                return any(
                    item.compress_type not in _ZIP_METHODS and not item.flag_bits & 0x1
                    for item in archive.infolist() if not item.is_dir()
                )
        except Exception:
            return False

    def _verify_extracted(self, result: dict, extracted: Path, entry_name: str) -> None:
        """Record the CRC of an archive's ROM while it is still unpacked.

        The verdict is about the inner ROM, exactly as it is for a zip, so an
        archive and a loose copy of the same game land in the same bucket for the
        same reason instead of one judging a container and the other its
        contents.
        """
        if not self._verify_hashes_enabled():
            return
        try:
            size = extracted.stat().st_size
        except OSError:
            result["verifyReason"] = VERIFY_READ_FAILED
            return
        if Path(entry_name).suffix.lower() == ".chd":
            outcome, stamped = self._verify_unpacked_chd(extracted, size)
            result["verifyStamped"] = stamped
            if isinstance(outcome, str):
                result["verifyReason"] = outcome
                return
            crc = outcome[0]
        else:
            crc = self._file_crc(extracted, self._verify_speed())
            if crc is None:
                result["verifyReason"] = VERIFY_READ_FAILED
                return
        result["verifyCrc"] = crc
        result["verifyName"] = Path(entry_name).name
        result["verifySize"] = size

    def _archive_entries(self, path: Path, kind: str, as_user=None) -> list:
        """(name, uncompressed size) for everything in an archive.

        Reads headers only, so the size check below costs nothing next to the
        extraction it's deciding about.
        """
        if kind == "zip":
            with zipfile.ZipFile(path) as archive:
                return [(item.filename, item.file_size) for item in archive.infolist() if not item.is_dir()]

        code, out, _ = subprocess_util.run_command(
            ["7z", "l", "-slt", "-p", str(path)], timeout=ARCHIVE_LIST_TIMEOUT_SECONDS,
            as_data_owner=self._user_can_read(path) if as_user is None else as_user,
        )
        if code != 0:
            raise OSError(f"7z couldn't list {path.name}")

        entries = []
        name = None
        size = 0
        directory = False
        for line in out.splitlines():
            if line.startswith("Path = "):
                if name is not None and not directory:
                    entries.append((name, size))
                name, size, directory = line[7:], 0, False
            elif line.startswith("Size = "):
                size = to_int(line[7:].strip(), 0)
            elif line.startswith("Attributes = ") and line[13:].lstrip().startswith("D"):
                directory = True
        if name is not None and not directory:
            entries.append((name, size))
        return entries[1:] if entries else []

    def _pick_rom_entry(self, names: list, console_id=None, peek=None):
        """Which entry in an archive is the game, or None if it's a coin toss.

        Archive-site junk (.url, .txt, .nfo) is ignored rather than treated as
        a reason to skip the archive. A cue sheet wins outright when there is
        one, since a multi-track disc is several ROM-shaped files that are all
        one game.

        console_id is the console being hashed under. It is absent on the one
        path that calls this to work out the console, which has nothing to
        tie-break with and so keeps the conservative answer.
        """
        roms = [name for name in names if Path(name).suffix.lower() in systems.ARCHIVED_ROM_EXTENSIONS]
        sheets = [name for name in roms if Path(name).suffix.lower() in _CUE_EXTENSIONS]
        if len(sheets) == 1:
            return sheets[0]
        if len(roms) == 1:
            return roms[0]
        if roms:
            listed = self._playlist_first_disk(names, roms, peek)
            if listed is not None:
                return listed
            system = systems.by_console_id(console_id) if console_id is not None else None
            if system is not None:
                mine = [name for name in roms if Path(name).suffix.lower() in system.extensions]
                if len(mine) == 1:
                    return mine[0]
                if len(mine) > 1 and peek is not None:
                    roms_by_content = [name for name in mine if _looks_like_a_rom(peek(name))]
                    if len(roms_by_content) == 1:
                        return roms_by_content[0]
            return None

        rest = [name for name in names if Path(name).suffix.lower() not in systems.JUNK_EXTENSIONS]
        return rest[0] if len(rest) == 1 else None

    def _playlist_first_disk(self, names: list, roms: list, peek):
        """The first disk a playlist inside an archive names, or None.

        A multi-disk game packed into one archive is several ROM-shaped files
        with nothing to choose between them, and the playlist sitting alongside
        is the only thing that says which one is disk 1.

        Only inside an archive. A folder of loose disks is better off with the
        playlist ignored, which is what happens there: each disk hashes on its
        own and the results dedupe to one game, so the set is still found when
        disk 1 is the one nobody kept.
        """
        playlists = [name for name in names if Path(name).suffix.lower() == ".m3u"]
        if len(playlists) != 1 or peek is None:
            return None
        try:
            text = peek(playlists[0]).decode("utf-8", "replace")
        except Exception:
            return None

        by_base = {_archive_basename(name): name for name in roms}
        for line in text.splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            match = by_base.get(_archive_basename(line))
            if match is not None:
                return match

        suffixes = {Path(name).suffix.lower() for name in roms}
        if len(suffixes) == 1:
            return sorted(roms)[0]
        return None

    def _archive_peek(self, path: Path, kind: str):
        """A reader for one entry, for the callers that have to look inside before
        deciding anything.

        Zip only. 7z has to spawn a process per entry, and the walk asks this
        of every archive in the library, which is a cost worth paying for a
        disc image and not one worth paying to find out which disk of a set
        comes first. Disc images are what .7z gets used for anyway; the
        multi-disk archives that need this are zips.
        """
        if kind != "zip":
            return None

        def peek(name):
            try:
                with zipfile.ZipFile(path) as archive:
                    with archive.open(name) as member:
                        return member.read(PEEK_BYTES)
            except Exception:
                return b""
        return peek

    def _scratch_base(self, needed: int, ram: bool = True):
        """Where an extraction of this size should go, or None if nowhere fits.

        RAM only when the user asked for it and the thing genuinely fits, and
        the fallback to disk is the entire reason this isn't a plain path swap.
        A disc image inside an archive is gigabytes, and tmpfs is system
        memory, so the toggle must never be able to turn a game that scans fine
        into a "not enough free space" row.
        """
        if ram and self._extract_to_ram_enabled() and self._has_room_in(self._ram_scratch_dir, needed):
            return self._ram_scratch_dir
        if self._has_room_in(self._scratch_dir, needed):
            return self._scratch_dir
        return None

    def _has_room_in(self, base: Path, needed: int) -> bool:
        try:
            base.mkdir(parents=True, exist_ok=True)
            return shutil.disk_usage(base).free > needed * SCRATCH_HEADROOM
        except OSError:
            return False

    def _reset_scratch(self, scratch: Path, for_user: bool = False) -> None:
        if scratch.parent.is_symlink():
            scratch.parent.unlink()
        self._remove_scratch(scratch)
        scratch.parent.mkdir(parents=True, exist_ok=True)
        dir_fd = open_dir(scratch.parent)
        try:
            try:
                os.mkdir(scratch.name, dir_fd=dir_fd)
            except FileExistsError:
                pass
            inner = os.open(scratch.name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=dir_fd)
            try:
                if for_user:
                    chown_to_data_owner(inner)
            finally:
                os.close(inner)
        finally:
            os.close(dir_fd)

    def _remove_scratch(self, scratch: Path) -> None:
        try:
            dir_fd = open_dir(scratch.parent)
        except OSError:
            return
        try:
            if stat.S_ISLNK(os.stat(scratch.name, dir_fd=dir_fd, follow_symlinks=False).st_mode):
                os.unlink(scratch.name, dir_fd=dir_fd)
            else:
                shutil.rmtree(scratch.name, dir_fd=dir_fd)
        except OSError:
            pass
        finally:
            os.close(dir_fd)

    def _dolphin_available(self) -> bool:
        for installed in (
            self._user_home / ".local" / "share" / "flatpak" / "app" / DOLPHIN_FLATPAK_APP_ID,
            Path("/var/lib/flatpak/app") / DOLPHIN_FLATPAK_APP_ID,
        ):
            if installed.is_dir():
                return True

        if self._dolphin_ready or (self._dolphin_ready is False
                                   and time.monotonic() - self._dolphin_checked < DOLPHIN_RECHECK_SECONDS):
            return self._dolphin_ready
        self._dolphin_checked = time.monotonic()
        code, out, _ = subprocess_util.run_command(
            ["flatpak", "info", "--show-location", DOLPHIN_FLATPAK_APP_ID],
            timeout=FLATPAK_QUERY_TIMEOUT_SECONDS,
            env=self._deck_env(),
            user="deck",
            group="deck",
        )
        self._dolphin_ready = code == 0 and bool(out.strip())
        return self._dolphin_ready

    def _deck_env(self) -> dict:
        """The environment flatpak needs to find a --user install as the deck user.

        A replacement rather than system_env() with additions, which is what keeps
        PyInstaller's LD_LIBRARY_PATH out by construction instead of by scrubbing.
        Every variable here is load-bearing: drop HOME or XDG_DATA_HOME and
        flatpak looks in root's installation, finds nothing, and the failure reads
        exactly like "Dolphin isn't installed".
        """
        return {
            "HOME": "/home/deck",
            "PATH": "/usr/bin:/bin:/usr/local/bin",
            "XDG_RUNTIME_DIR": "/run/user/1000",
            "XDG_DATA_HOME": "/home/deck/.local/share",
        }

    def _dolphin_hash(self, path: Path):
        """Hash a GameCube or Wii image through Dolphin's own tool.

        RAHasher handles raw discs and nothing else: no .rvz, .wbfs, .gcz, .wia
        or .nkit. Those are precisely how GC and Wii libraries are stored,
        because a raw ISO is 4.7 GB. dolphin-tool reads every format Dolphin
        reads, so one path covers the lot instead of a per-extension routing
        table.

        It has to go through `flatpak run`. The flatpak's own binary won't exec
        directly, and its path embeds a commit hash that changes on every
        Dolphin update, so it must never be hardcoded.
        """
        if not self._dolphin_available():
            return None
        code, out, _ = subprocess_util.run_command(
            [
                "flatpak", "run", "--command=dolphin-tool", DOLPHIN_FLATPAK_APP_ID,
                "verify", "-a", "rchash", "-i", str(path),
            ],
            timeout=DOLPHIN_TIMEOUT_SECONDS,
            env=self._deck_env(),
            user="deck",
            group="deck",
        )
        if code != 0:
            return None
        for line in out.splitlines():
            digest = line.strip().lower()
            if _HASH_RE.match(digest):
                return digest
        return None

    def _cache_hashes_enabled(self) -> bool:
        try:
            return self._settings_store.get_cheevo_check_cache_hashes(
                self._settings_store.load_config()
            )
        except Exception:
            return True

    def _extract_to_ram_enabled(self) -> bool:
        try:
            return self._settings_store.get_cheevo_check_extract_to_ram(
                self._settings_store.load_config()
            )
        except Exception:
            return False

    def hash_rom_for_room(self, path, console_id: int) -> str:
        system = systems.by_console_id(console_id)
        rom = Path(path)
        if system is None or not systems.takes_file(system, rom.suffix.lower()):
            return ""
        cached = self._cached_hash(self._store.hash_cache_view(), self._cache_key(console_id, rom), rom)
        if cached is not None:
            return cached
        with self._lock:
            if not self._running:
                self._cancel.clear()
        suffix = rom.suffix.lower()
        if suffix in systems.EXTRACT_EXTENSIONS:
            kind = "archive"
        elif suffix == systems.ZIP_EXTENSION:
            kind = "zip"
        else:
            kind = "plain"
        candidate = {"path": rom, "systems": (system,), "kind": kind}
        try:
            if systems.hashes_the_name(system):
                row = self._arcade_scan(candidate)
            else:
                if kind == "zip" and self._zip_needs_7z(rom):
                    candidate["kind"] = "archive"
                if candidate["kind"] == "archive":
                    row = self._hash_archive(candidate, None)
                else:
                    rows = self._hash_batched(rom.parent, [candidate], None) or []
                    row = rows[0] if rows else None
        except Exception as e:
            decky.logger.warning("cheevocheck: hashing %s for a room failed (%s)", rom.name, type(e).__name__)
            return ""
        digest = (row or {}).get("hash")
        if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{32}", digest):
            return ""
        if self._cache_hashes_enabled():
            with self._room_cache_lock:
                found = {}
                self._remember(found, console_id, rom, digest)
                try:
                    if found and not self._store.add_hashes(found):
                        decky.logger.info("cheevocheck: couldn't keep %s's hash (the hash cache didn't read)", rom.name)
                except OSError as e:
                    decky.logger.info("cheevocheck: couldn't keep %s's hash (%s)", rom.name, type(e).__name__)
        return digest

    def cached_room_hash(self, path, console_id: int) -> str:
        rom = Path(path)
        return self._cached_hash(self._store.hash_cache_view(), self._cache_key(console_id, rom), rom) or ""

    def add_result_file(self, paths, md5: str, console_id: int, hash_file) -> str:
        results = self._store.load_results()
        if results is None:
            return "no_scan"
        place = _scan_form(results, Path(paths[0]).parent)
        if place is None:
            return "outside"
        with self._lock:
            if self._running:
                self._queued_adds.append((paths, md5, console_id, hash_file))
                return "queued"
        return self._add_result_file(paths, md5, console_id, hash_file)

    def _add_queued(self, queued) -> None:
        for args in queued:
            try:
                self._add_result_file(*args)
            except Exception as exc:
                decky.logger.error(
                    "cheevocheck: couldn't add a queued copy to the results (%s: %s)",
                    type(exc).__name__, exc,
                )

    def _add_result_file(self, paths, md5, console_id, hash_file) -> str:
        results = self._store.load_results()
        if results is None:
            return "no_scan"
        folder = _scan_form(results, Path(paths[0]).parent)
        if folder is None:
            return "outside"
        new_paths = [folder / Path(p).name for p in paths]
        known = _result_paths(results)
        if any(str(p) in known for p in new_paths):
            return "present"
        root = Path(str(results.get("root") or ""))
        try:
            files = [Path(entry.path) for entry in os.scandir(folder) if entry.is_file(follow_symlinks=True)]
        except OSError:
            return "skipped"
        if systems.is_container_dump(path.name for path in files):
            return "skipped"
        overrides = self._store.load_folder_systems()
        added = [c for c in self._candidates_in(root, files, overrides) if c["path"] in new_paths]
        if not added:
            return "skipped"
        data = self._store.load_ra_data()
        stored = (data or {}).get("consoles") if isinstance(data, dict) else None
        if not isinstance(stored, dict):
            return "skipped"

        items = []
        for candidate in added:
            item = {**candidate, "system": None, "hash": md5}
            ordered = sorted(candidate["systems"], key=lambda system: system.console_id != console_id)
            for system in ordered:
                if md5 in ((stored.get(str(system.console_id)) or {}).get("hashes") or {}):
                    item["system"] = system
                    break
            if item["system"] is None:
                found = self._console_for_hash(md5, item, stored)
                if found is None:
                    return "skipped"
                item["system"] = found[0]
            items.append(item)
        system = items[0]["system"]
        game_id = ((stored.get(str(system.console_id)) or {}).get("hashes") or {}).get(md5)
        _section, entry = _find_result_entry(results, system.console_id, game_id)
        existing = []
        if entry is not None:
            existing = self._existing_items(entry, hash_file)
            if existing is None:
                return "skipped"
        classified = self._classify(existing + items, stored)
        new_section = "supportedGames" if classified["supportedGames"] else "noAchievements"
        new_entry = next((row for row in classified[new_section]
                          if row.get("gameId") == game_id and row.get("systemId") == system.console_id), None)
        if new_entry is None:
            return "skipped"
        root_text = results.get("root")
        completed_at = results.get("completedAt")
        before = copy.deepcopy(entry)

        def splice(raw):
            if raw.get("root") != root_text or raw.get("completedAt") != completed_at:
                return None
            current_paths = _result_paths(raw)
            if any(str(p) in current_paths for p in new_paths):
                return None
            current_section, current = _find_result_entry(raw, system.console_id, game_id)
            if current != before:
                return None
            if current is not None:
                raw[current_section].remove(current)
            rows = raw[new_section]
            keys = [(row.get("system", ""), str(row.get("title") or "").lower()) for row in rows]
            at = bisect.bisect_right(keys, (new_entry["system"], new_entry["title"].lower()))
            rows.insert(at, new_entry)
            raw["scanned"] = to_int(raw.get("scanned"), 0) + len(items)
            raw["supported"] = len(raw["supportedGames"])
            return raw

        if not self._store.add_result_file(splice):
            return "skipped"
        decky.logger.info("cheevocheck: added %s to the results as game %s", new_paths[0].name, game_id)
        return "added"

    def _existing_items(self, entry: dict, hash_file):
        rows = entry.get("files")
        if not isinstance(rows, list):
            paths = entry.get("paths") if isinstance(entry.get("paths"), list) else [entry.get("path")]
            rows = [{"systemId": entry.get("systemId"), "path": p, "raHash": entry.get("raHash")} for p in paths]
        items = []
        for row in rows:
            if not isinstance(row, dict) or not row.get("path"):
                return None
            system = systems.by_console_id(to_int(row.get("systemId"), 0))
            if system is None:
                return None
            path = Path(str(row["path"]))
            suffix = path.suffix.lower()
            if suffix in systems.EXTRACT_EXTENSIONS:
                kind = "archive"
            elif suffix == systems.ZIP_EXTENSION:
                kind = "zip"
            else:
                kind = "plain"
            digest = row.get("raHash")
            if not isinstance(digest, str) or not _HASH_RE.match(digest):
                digest = self.cached_room_hash(path, system.console_id)
            if not digest:
                if not os.path.lexists(path) and os.path.isdir(path.parent):
                    continue
                if kind != "plain" or (system.needs_dolphin and suffix not in systems.RAW_DISC_EXTENSIONS):
                    return None
                digest = hash_file(path, system.console_id)
                if not digest:
                    return None
            items.append({"path": path, "systems": (system,), "kind": kind, "system": system, "hash": digest})
        return items

    def extract_rom_member(self, path, console_id: int, into, cancel):
        path = Path(path)
        into = Path(into)
        if child_owner() is not None:
            code, _, _ = subprocess_util.run_command(
                ["/usr/bin/test", "-r", str(path)], timeout=FLATPAK_QUERY_TIMEOUT_SECONDS, as_data_owner=True
            )
            if code != 0:
                raise OSError(f"{path.name} isn't readable by its owner")
        try:
            entries = self._archive_entries(path, "7z", True)
        except (OSError, ValueError) as exc:
            raise OSError(f"couldn't list {path.name}: {exc}") from exc
        names = [name for name, _ in entries]
        if not names:
            raise OSError(f"{path.name} is empty")
        picked = names[0] if len(names) == 1 else self._pick_rom_entry(names, console_id)
        if picked is None:
            return None
        unpacked = into / "x"
        code, _, err = subprocess_util.run_command(
            ["7z", "x", "-y", "-p", f"-o{unpacked}", str(path)],
            as_data_owner=True,
            timeout=ARCHIVE_EXTRACT_TIMEOUT_SECONDS,
            cancel=cancel,
        )
        if cancel.is_set():
            raise InterruptedError("canceled")
        if code not in (0, 1):
            raise OSError(f"7z couldn't unpack {path.name}: {err.strip()[-200:]}")
        relative = PurePosixPath(picked.replace("\\", "/"))
        if relative.is_absolute() or ".." in relative.parts:
            raise OSError(f"{picked} points outside the archive")
        target = unpacked
        for part in relative.parts:
            target = target / part
            if os.path.islink(target):
                raise OSError(f"{picked} is a link inside the archive")
        if not os.path.realpath(target).startswith(os.path.realpath(unpacked) + "/"):
            raise OSError(f"{picked} points outside the archive")
        if not stat.S_ISREG(os.lstat(target).st_mode):
            raise OSError(f"{picked} isn't a regular file")
        return target

    def hasher_path(self):
        if self._hasher_fault is not None or not self._hasher_path.exists():
            return None
        return self._hasher_path

    def chdman_path(self):
        if self._chdman_fault is not None or not self._chdman_path.exists():
            return None
        return self._chdman_path

    def deck_env(self) -> dict:
        return self._deck_env()

    def user_can_read(self, path) -> bool:
        if child_owner() is None:
            return True
        code, _, _ = subprocess_util.run_command(
            ["/usr/bin/test", "-r", str(path)], timeout=FLATPAK_QUERY_TIMEOUT_SECONDS, as_data_owner=True
        )
        return code == 0

    def remember_hash(self, path, console_id: int, digest: str) -> None:
        if not self._cache_hashes_enabled() or not _HASH_RE.match(digest or ""):
            return
        cache = {}
        self._remember(cache, console_id, Path(path), digest)
        if cache:
            self._store.add_hashes(cache)

    def _cache_key(self, console_id: int, path: Path) -> str:
        return f"{console_id}|{os.path.realpath(path)}"

    def _cached_hash_any(self, cache: dict, candidate: dict):
        """The stored hash for this file, under whichever console produced it.

        A file whose folder didn't name its console carries several candidates,
        and the hashing pass keeps whichever one actually matched, which is
        often not the first. Looking up only systems[0] writes hashes under a
        key nothing ever reads back, so an ambiguous .chd pays full price on
        every scan for the life of the cache.

        Walked in candidate order, the same order the hashing pass tries, so
        the console this returns is the one that pass would have arrived at
        anyway.
        """
        path = candidate["path"]
        for system in candidate["systems"]:
            digest = self._cached_hash(cache, self._cache_key(system.console_id, path), path)
            if digest is not None:
                return system, digest
        return None

    def _cached_hash(self, cache: dict, key: str, path: Path):
        entry = cache.get(key)
        if not isinstance(entry, dict):
            return None
        try:
            stat = path.stat()
        except OSError:
            return None
        if entry.get("size") != stat.st_size or entry.get("mtime") != stat.st_mtime_ns:
            return None
        digest = entry.get("hash")
        return digest if isinstance(digest, str) and _HASH_RE.match(digest) else None

    def _remember(self, cache, console_id: int, path: Path, digest) -> None:
        if cache is None or not isinstance(digest, str) or not _HASH_RE.match(digest):
            return
        try:
            stat = path.stat()
        except OSError:
            return
        cache[self._cache_key(console_id, path)] = {
            "size": stat.st_size,
            "mtime": stat.st_mtime_ns,
            "hash": digest,
        }

    def _prune_cache(self, cache: dict) -> dict:
        return {
            key: entry
            for key, entry in cache.items()
            if os.path.exists(key.split("|", 1)[-1])
        }

    def _console_for_hash(self, digest: str, item, stored: dict):
        """Which other fetched console claims this hash, if exactly one does.

        Candidate consoles first, since those are the ones the file's extension
        or folder already suggested, then everything else the scan fetched. Two
        consoles claiming the same hash means a game RA lists under both, and
        picking one on a coin toss would put it under a system the user doesn't
        even have a folder for, so that case is left alone.
        """
        ordered = [s.console_id for s in item["systems"]]
        ordered += [int(key) for key in stored if key.isdigit() and int(key) not in ordered]

        hits = []
        for console_id in ordered:
            console = stored.get(str(console_id)) or {}
            game_id = (console.get("hashes") or {}).get(digest)
            if game_id is not None:
                hits.append((console_id, console, game_id))
        if len(hits) != 1:
            return None

        console_id, console, game_id = hits[0]
        system = systems.by_console_id(console_id)
        if system is None:
            return None
        self._debug(
            "%s hashed under the wrong console; %s claims it",
            item["path"].name, system.name,
        )
        return system, console, game_id

    def _inner_rom_name(self, item):
        """The ROM inside an archive, when it isn't called what the archive is.

        None when there is nothing to say, which is the ordinary case: a loose
        ROM, or an archive whose entry is named after it.

        Answered here rather than carried out of the hashing pass, because
        _prepare_zip only runs on a cache miss and a second scan would
        otherwise leave this blank on every file the first one had already
        hashed. Reading the archive again gives the same answer every run.

        .7z and .rar are included. Listing one costs a `7z l` subprocess where
        a zip costs a header read, so this is dearer than it looks on a cached
        re-scan where nothing else opens the archive at all.

        The comparison goes through the catalogue's own normaliser rather than
        matching the stems literally, because a great many archives differ from
        what they hold only in punctuation. "Arkistas Ring.zip" holding
        "Arkista's Ring.nes" is a filesystem being careful, not a finding.

        The entry is picked with the same console and the same peek the hashing
        pass used, so a tie that only those can break resolves here the way it
        resolved there.

        Arcade is out. A MAME set holds a dozen or more chip dumps and not one
        of them is "the ROM", so the answer would be an archive holding
        something other than what it is called, which for arcade is the normal
        and correct state of affairs.
        """
        kind = item.get("kind")
        if kind not in ("zip", "archive"):
            return None
        system = item.get("system") or item["systems"][0]
        if systems.hashes_the_name(system):
            return None
        path = item["path"]
        try:
            names = [name for name, _ in self._archive_entries(path, kind)]
        except Exception:
            return None
        if not names:
            return None
        picked = names[0] if len(names) == 1 else self._pick_rom_entry(
            names, system.console_id, self._archive_peek(path, kind)
        )
        if picked is None:
            return None
        inner = Path(picked).name
        if dat_index.norm_full(dat_index.file_stem(inner)) == dat_index.norm_full(path.stem):
            return None
        return inner

    def _classify(self, scanned: list, stored: dict, copies=None) -> dict:
        unsupported = []
        no_achievements = []
        failed = []
        supported = {}
        contributors = {}
        no_achievement_files = {}
        skipped_dolphin = 0
        seen = set()

        for item in scanned:
            system = item["system"] or item["systems"][0]
            digest = item["hash"]
            if digest == SKIPPED_ADDON:
                continue
            row = {
                "system": system.name,
                "systemId": system.console_id,
                "file": item["path"].name,
                "path": str(item["path"]),
            }
            inner = self._inner_rom_name(item)
            if inner:
                row["innerName"] = inner
            if isinstance(digest, str) and digest not in FAILED_MARKERS and digest != SKIPPED_DOLPHIN:
                row["raHash"] = digest

            if digest == SKIPPED_DOLPHIN:
                skipped_dolphin += 1
                continue
            if digest is None:
                other = system.console_id == systems.XBOX and xbox_titles.is_other_disc(item["path"])
                failed.append({**row, "reason": FAILED_NOT_XBOX if other else FAILED_UNREADABLE})
                continue
            if digest in FAILED_MARKERS:
                failed.append({**row, "reason": digest})
                continue

            console = stored.get(str(system.console_id)) or {}
            game_id = (console.get("hashes") or {}).get(digest)
            if game_id is None:
                found = self._console_for_hash(digest, item, stored)
                if found is not None:
                    system, console, game_id = found
                    row["system"] = system.name
                    row["systemId"] = system.console_id
            if game_id is None:
                if item.get("partial"):
                    failed.append({**row, "reason": FAILED_UNREADABLE})
                    continue
                if copies is not None:
                    copies.append(row)
                if (system.console_id, digest) in seen:
                    continue
                seen.add((system.console_id, digest))
                unsupported.append(row)
                continue

            game = (console.get("games") or {}).get(str(game_id)) or {}
            if to_int(game.get("achievements"), 0) > 0:
                supported[(system.console_id, game_id)] = {
                    "system": system.name,
                    "systemId": system.console_id,
                    "gameId": game_id,
                    "title": str(game.get("title") or ""),
                    "achievements": to_int(game.get("achievements"), 0),
                    "imageIcon": str(game.get("imageIcon") or ""),
                }
                contributors.setdefault((system.console_id, game_id), []).append(row)
                continue
            if (system.console_id, game_id) in seen:
                if (system.console_id, game_id) in no_achievement_files:
                    no_achievement_files[(system.console_id, game_id)][1].append(row)
                continue
            seen.add((system.console_id, game_id))
            entry = {
                **row,
                "gameId": game_id,
                "title": str(game.get("title") or ""),
                "imageIcon": str(game.get("imageIcon") or ""),
            }
            no_achievements.append(entry)
            no_achievement_files[(system.console_id, game_id)] = (entry, [row])

        for key, rows in contributors.items():
            supported[key]["paths"] = [r["path"] for r in rows]
            if len(rows) > 1 or any(r.get("innerName") for r in rows):
                supported[key]["files"] = rows
        for entry, rows in no_achievement_files.values():
            if len(rows) > 1:
                entry["paths"] = [r["path"] for r in rows]
                entry["files"] = rows

        return {
            "scanned": sum(item["hash"] != SKIPPED_ADDON for item in scanned),
            "supported": len(supported),
            "supportedGames": sorted(
                supported.values(), key=lambda r: (r["system"], r["title"].lower())
            ),
            "skippedDolphin": skipped_dolphin,
            "unsupported": sorted(unsupported, key=lambda r: (r["system"], r["file"].lower())),
            "noAchievements": sorted(no_achievements, key=lambda r: (r["system"], r["title"].lower())),
            "failed": sorted(failed, key=lambda r: (r["system"], r["file"].lower())),
        }

    def _scan_switches(self) -> tuple:
        indexing = self._non_ra_index is not None
        try:
            cfg = self._settings_store.load_config()
        except Exception:
            return False, indexing
        try:
            verifying = self._settings_store.get_cheevo_check_verify_hashes(cfg)
        except Exception:
            verifying = False
        return verifying, indexing

    def _verify_hashes_enabled(self) -> bool:
        try:
            return self._settings_store.get_cheevo_check_verify_hashes(
                self._settings_store.load_config()
            )
        except Exception:
            return False

    def _skip_disc_verify_enabled(self) -> bool:
        try:
            return self._settings_store.get_cheevo_check_skip_disc_verify(
                self._settings_store.load_config()
            )
        except Exception:
            return False

    def _skip_cart_verify_enabled(self) -> bool:
        try:
            return self._settings_store.get_cheevo_check_skip_cart_verify(
                self._settings_store.load_config()
            )
        except Exception:
            return False

    def _verify_speed(self) -> float:
        try:
            setting = self._settings_store.get_cheevo_check_verify_speed(
                self._settings_store.load_config()
            )
        except Exception:
            setting = "gentle"
        return VERIFY_SPEED_FACTORS.get(setting, VERIFY_SPEED_FACTORS["gentle"])

    def _indexes_for(self, system):
        """This system's catalogue first, then the ones its folder gets confused
        with.

        Same problem _console_for_hash solves for RetroAchievements, and it
        needs solving twice because the two lookups are separate: `dolphin` is
        a folder name for both GameCube and Wii, EmuDeck files DSi games under
        nds/, and people put Game Boy games in gbc/ on purpose.

        Limited to the pairs the systems table already names rather than
        searching every catalogue. A bare "does this CRC exist anywhere" lookup
        attributes files to whichever system happens to own an identical hash,
        and disc systems really do share content.
        """
        found = []
        for console_id in (system.console_id, *systems.related_console_ids(system.console_id)):
            related = systems.by_console_id(console_id) if console_id != system.console_id else system
            index = self._index_for(related) if related is not None else None
            if index is not None:
                found.append(index)
        return found

    def _index_for(self, system):
        """This system's catalogue, loaded once per scan and kept."""
        key = system.dat_key
        if not key:
            return None
        if key not in self._indexes:
            index = dat_index.load(
                key, bundled_dir=self._dats_dir, data_dir=self._data_dats_dir
            )
            self._indexes[key] = index
            if index is None:
                decky.logger.warning(
                    "cheevocheck: no usable reference catalogue for %s (%s)", system.name, key
                )
            else:
                self._debug("catalogue %s: %d entries", key, len(index))
        return self._indexes[key]

    def _verify_all(self, root: Path, scanned: list, verify_only: list, stored: dict):
        """Check every file against the published catalogues.

        Deduplicated on realpath before anything else. _collect follows
        symlinks deliberately, and a Deck library routinely has gamecube/
        pointing at gc/ pointing at another drive, so without this the GameCube
        library is verified twice.

        Sorted smallest-first, which is the cheap half of making the progress
        bar honest. Verification is not uniform per file the way hashing is: a
        zip's CRC comes out of the central directory in microseconds and a 2 GB
        CHD takes over a minute. Ordering by size makes the bar start fast and
        slow down, which reads as progress where the other order reads as a
        hang.
        """
        seen_paths = set()
        items = []
        for item in list(scanned) + list(verify_only):
            try:
                key = os.path.realpath(item["path"])
            except OSError:
                key = str(item["path"])
            if key in seen_paths:
                continue
            seen_paths.add(key)
            items.append(item)

        def size_of(item):
            try:
                return item["path"].stat().st_size
            except OSError:
                return 0

        items.sort(key=size_of)
        self._set_progress("verify", 0, len(items))

        rows = []
        for item in items:
            if self._cancel.is_set() or not root.is_dir():
                return None
            rows.append(self._verify_one(item, stored))
            self._advance_progress(1)
        return rows

    def _verify_one(self, item, stored: dict) -> dict:
        """One file's verdict, as a row the page can show.

        The order the questions are asked in is the whole feature. A catalogue
        CRC match comes first and is the only unqualified good news here.
        RetroAchievements recognition answers next: somebody registered this
        exact file, which on a system RA hashes whole leaves nothing for a
        catalogue to be right about. Only then comes the name-and-size
        mismatch, so a patch that keeps the original size is not called a bad
        dump while RA is vouching for every byte of it.

        Trimming answers after recognition for the same reason. A trimmed
        cartridge RA knows well, including the patched builds RA distributes
        itself, belongs in the RA bucket rather than in Can't Verify. The
        trimming still rides the row and the card leads with it.
        """
        path = item["path"]
        system = item.get("system") or item["systems"][0]
        try:
            size = path.stat().st_size
        except OSError:
            size = 0

        row = {
            "system": system.name,
            "systemId": system.console_id,
            "file": path.name,
            "path": str(path),
            "size": size,
        }

        recognised = self._ra_recognises(item, system, stored)
        row["raRecognised"] = recognised

        indexes = self._indexes_for(system)
        if not indexes:
            if system.self_check == "switch":
                return self._switch_row(item, row)
            if system.self_check == "arcade_zip":
                return self._arcade_row(item, row)
            if recognised:
                return self._ra_row(row, system)
            return self._unverifiable(row, VERIFY_NO_REFERENCE)

        computed = self._verify_read(item, system, row)
        if isinstance(computed, str):
            if recognised:
                return self._ra_row(row, system, reason=computed)
            return self._unverifiable(row, computed)

        crc, name, inner_size = computed
        row["crc"] = crc

        for index in indexes:
            entry = index.by_crc(crc)
            if entry is not None:
                row["matchedName"] = entry.name
                row["trackOnly"] = bool(entry.track_only)
                return {**row, "bucket": "verified"}

        if recognised:
            for index in indexes:
                claimed = index.claims(name, inner_size)
                if claimed is not None:
                    row["matchedName"] = claimed.name
                    row["datCrc"] = claimed.crc
                    break
            return self._ra_row(row, system, inner_size=inner_size)

        for index in indexes:
            claimed = index.claims(name, inner_size)
            if claimed is not None:
                row["matchedName"] = claimed.name
                row["datCrc"] = claimed.crc
                return {**row, "bucket": "mismatch"}

        if row.get("trimmed"):
            return self._unverifiable(row, VERIFY_TRIMMED)

        for index in indexes:
            shrunk = index.rebuilt(name, inner_size)
            if shrunk is not None:
                row["matchedName"] = shrunk.name
                row["datSize"] = shrunk.size
                return self._unverifiable(row, VERIFY_REBUILT)

        if row.get("signatureProblem"):
            return self._unverifiable(row, VERIFY_SIGNATURE)
        if Path(name).suffix.lower() == ".chd":
            return self._unverifiable(row, VERIFY_CHD_NO_MATCH)

        return {**row, "bucket": "unrecognised"}

    def _unverifiable(self, row: dict, reason: str) -> dict:
        return {**row, "bucket": "unverifiable", "reason": reason}

    def _switch_row(self, item, row: dict) -> dict:
        """A Switch dump's verdict, from its own checksums.

        Gated by the cart toggle like every other big cart image, and read here
        rather than in _verify_read because a system with no catalogue never
        reaches that function, so the toggle would have had no effect on the
        one library where it matters most.

        A pass is Verified. It is not a catalogue match and the row says so,
        but it is the strongest statement anyone can make about a Switch file:
        every content byte hashes to the name Nintendo's own packaging gave it.

        A failure is a mismatch in the most literal sense the feature has. The
        NCA's name is its hash, so content that hashes differently does not
        match its name.
        """
        path = item["path"]
        if path.suffix.lower() in CART_IMAGE_EXTENSIONS and self._skip_cart_verify_enabled():
            return self._unverifiable(row, VERIFY_CARTS_OFF)

        outcome = self._verify_switch(path, row, self._verify_speed())
        if isinstance(outcome, str):
            return self._unverifiable(row, outcome)
        if outcome:
            return {**row, "bucket": "verified", "selfCheck": "passed"}
        return {**row, "bucket": "mismatch", "selfCheck": "failed"}

    def _arcade_row(self, item, row: dict) -> dict:
        """An arcade set's verdict, from the CRCs the archive stores about itself.

        Same shape as _switch_row and for the same reason: no catalogue ships
        for arcade, but the file does not need one to be checked. A zip records
        the CRC32 of every entry in its own central directory, so decompressing
        each chip and comparing it against the number the archive already
        claims catches corruption, truncation and bit rot without a reference
        of any kind.

        What it cannot say is whether the set is right, meaning complete and
        holding the chips MAME expects for that machine. That needs MAME's own
        DAT with parent and clone inheritance on top, and none is bundled. So a
        pass is Verified with the row saying it was a self-check, exactly as
        Switch does: every byte in here is the byte this archive says it should
        be.

        A GD-ROM board is a disc, so it goes through chdman the way every other
        CHD does, and it is gated by the disc toggle, which the zip half is
        not. Getting that branch wrong is not a near miss: handing a .chd to
        the zip reader raises BadZipFile, which this function reads as a CRC
        mismatch, and every GD-ROM set in the library would be reported as
        damaged.

        A .7z or .rar set says nothing rather than something wrong. Both store
        their own checksums and 7z could be asked to test them, but that is a
        subprocess per file for a shape no real arcade collection uses. What
        matters is that they do not reach the zip reader.
        """
        path = item["path"]
        suffix = path.suffix.lower()
        if _arcade_set_directory(path):
            if self._skip_disc_verify_enabled():
                return self._unverifiable(row, VERIFY_DISCS_OFF)
            if suffix != ".chd":
                return self._unverifiable(row, VERIFY_NO_REFERENCE)
            reason = self._chd_self_check(path, row)
            if reason is not None:
                return self._unverifiable(row, reason)
            return {**row, "bucket": "verified"}

        if suffix != systems.ZIP_EXTENSION:
            return self._unverifiable(row, VERIFY_NO_REFERENCE)

        outcome = self._verify_zip_contents(path, row, self._verify_speed())
        if isinstance(outcome, str):
            return self._unverifiable(row, outcome)
        if outcome:
            return {**row, "bucket": "verified", "selfCheck": "passed"}
        return {**row, "bucket": "mismatch", "selfCheck": "failed"}

    def _ra_row(self, row: dict, system, inner_size=None, reason=None) -> dict:
        """The answer for a file RetroAchievements knows and no catalogue claims.

        Which of the two buckets it lands in is a question about the file
        rather than about its system. SNES is hashed whole unless a copier
        header is on the front, and a header is exactly the kind of thing one
        library has and the next does not.

        A reason arrives when the read itself failed or was skipped. It rides
        the row rather than deciding it: the bucket is still the better answer,
        and the card needs the reason to say why nothing could be added to
        RetroAchievements' own check.
        """
        whole = systems.ra_covers_whole_file(system, inner_size)
        out = {**row, "bucket": "raFull" if whole else "raPartial"}
        if not whole and out.get("datCrc") and system.ra_hash in ("ines_header", "copier_header"):
            out["headerDiff"] = True
        if reason:
            out["reason"] = reason
        return out

    def _ra_recognises(self, item, system, stored: dict) -> bool:
        """Whether RetroAchievements knows this file's hash.

        Same two steps _classify uses, and for the same reason: a file in the
        wrong folder hashed under the wrong console still answers to the right
        one, and the lookup is a dictionary hit rather than a second read.
        """
        digest = item.get("hash")
        if not isinstance(digest, str) or not _HASH_RE.match(digest):
            return False
        console = stored.get(str(system.console_id)) or {}
        if (console.get("hashes") or {}).get(digest) is not None:
            return True
        return self._console_for_hash(digest, item, stored) is not None

    def _verify_read(self, item, system, row):
        """(crc, name to match on, size to match on), or a reason string.

        The name and size are the *inner* ROM's for an archive and the file's own
        otherwise, so an archive and a loose copy of the same ROM produce
        identical verdicts. That was measured rather than assumed: a .7z built
        from a loose .nds gave byte-identical results either way.
        """
        path = item["path"]
        suffix = path.suffix.lower()

        if suffix in DISC_EXTENSIONS and self._skip_disc_verify_enabled():
            return VERIFY_DISCS_OFF
        if suffix in CART_IMAGE_EXTENSIONS and self._skip_cart_verify_enabled():
            return VERIFY_CARTS_OFF
        if suffix in systems.COMPRESSED_3DS_EXTENSIONS:
            return VERIFY_NO_TOOL

        speed = self._verify_speed()

        trimmed = rom_headers.is_trimmed(path, suffix, row["size"])
        if trimmed:
            row["trimmed"] = True

        if item["kind"] == "zip":
            return self._verify_zip(path, row, system.console_id)
        if item["kind"] == "archive":
            row.update(item.get("verifyStamped") or {})
            carried = item.get("verifyCrc")
            if isinstance(carried, str):
                return (carried, item.get("verifyName") or path.name,
                        to_int(item.get("verifySize"), 0))
            if item.get("verifyReason"):
                return item["verifyReason"]
            return _ARCHIVE_VERIFY_REASONS.get(item.get("hash"), VERIFY_READ_FAILED)

        if suffix == ".chd":
            return self._verify_chd(path, row)
        if system.needs_dolphin and suffix not in systems.RAW_DISC_EXTENSIONS:
            return self._verify_dolphin(path, row)
        if system.console_id == systems.XBOX and not self._index_for(system).has_size(row["size"]):
            return self._verify_repacked_xbox(path, row)

        crc = self._file_crc(path, speed)
        if crc is None:
            return VERIFY_READ_FAILED
        return (crc, path.name, row["size"])

    def _verify_repacked_xbox(self, path: Path, row: dict):
        try:
            cut = xbox_titles.cut_short(path)
        except OSError:
            return VERIFY_READ_FAILED
        return VERIFY_CUT_SHORT if cut else ("", path.name, row["size"])

    def _file_crc(self, path: Path, speed: float, limit=None):
        """CRC32 of a file, or of its first ``limit`` bytes.

        The limit is what lets a multi-track disc be checked: chdman writes one
        concatenated bin and the catalogue describes track one, so the comparison
        is against exactly that many bytes off the front.
        """
        crc = 0
        remaining = limit
        try:
            with open(path, "rb") as handle:
                while remaining is None or remaining > 0:
                    started = time.monotonic()
                    want = VERIFY_CHUNK_BYTES
                    if remaining is not None:
                        want = min(want, remaining)
                    block = handle.read(want)
                    if not block:
                        break
                    crc = zlib.crc32(block, crc)
                    if remaining is not None:
                        remaining -= len(block)
                    if self._cancel.is_set():
                        return None
                    if speed:
                        time.sleep((time.monotonic() - started) * speed)
        except OSError:
            return None
        if remaining:
            return None
        return format(crc & 0xFFFFFFFF, "08x")

    def _sha256_range(self, path: Path, offset: int, length: int, speed: float):
        """SHA-256 of one stretch of a file, or None if it wouldn't read.

        A range rather than a whole file because the thing being hashed lives
        inside a container: an NCA is a slice of an NSP, at an offset the
        partition table gives. Paced the same way _file_crc is, so Gentle means
        the same thing here as everywhere else.
        """
        digest = hashlib.sha256()
        remaining = length
        try:
            with path.open("rb") as handle:
                handle.seek(offset)
                while remaining > 0:
                    started = time.monotonic()
                    block = handle.read(min(VERIFY_CHUNK_BYTES, remaining))
                    if not block:
                        break
                    digest.update(block)
                    remaining -= len(block)
                    if self._cancel.is_set():
                        return None
                    if speed:
                        time.sleep((time.monotonic() - started) * speed)
        except (OSError, ValueError):
            return None
        if remaining:
            return None
        return digest.hexdigest()

    def _unpacked_sha256(self, path: Path, entry, speed: float):
        code, out, _err = subprocess_util.run_streamed(
            ["/usr/bin/python3", "-I", str(NCZ_CHECK_SCRIPT), str(path), str(entry.offset), str(entry.size), str(speed)],
            cancel=self._cancel, env={"PATH": "/usr/bin:/bin"}, as_data_owner=True,
        )
        if code == 0:
            return out.strip()
        self._debug("%s in %s couldn't be unpacked (%s)", entry.name, path.name, code)
        return None if code in (1, 124, 130) else VERIFY_NO_TOOL

    def _verify_switch(self, path: Path, row, speed: float):
        """Check a Switch dump against itself.

        The one system here that needs no reference data at all. Every NCA in
        an NSP or XCI is named after the first sixteen bytes of its own
        SHA-256, so hashing the content and comparing it to the name it is
        filed under is a complete answer: no catalogue, no keys, nothing to
        download.

        Returns True when every NCA agreed, False when one didn't, or a reason
        string when it could not get far enough to say.
        """
        entries = switch_container.content_entries(path)
        if entries is None:
            return VERIFY_READ_FAILED
        wanted = [(entry, switch_container.named_hash(entry.name)) for entry in entries]
        wanted = [(entry, claim) for entry, claim in wanted if claim]
        if not wanted:
            return VERIFY_NO_REFERENCE
        for entry, claim in wanted:
            if entry.name.lower().endswith(".ncz"):
                digest = self._unpacked_sha256(path, entry, speed)
                if digest == VERIFY_NO_TOOL:
                    return digest
            else:
                digest = self._sha256_range(path, entry.offset, entry.size, speed)
            if digest is None:
                if self._cancel.is_set():
                    return VERIFY_READ_FAILED
                return VERIFY_READ_FAILED
            if digest[:32] != claim:
                self._debug(
                    "switch self-check failed: %s in %s hashes to %s",
                    entry.name, path.name, digest[:32],
                )
                return False
        row["selfCheckCount"] = len(wanted)
        return True

    def _verify_zip(self, path: Path, row, console_id=None):
        """A zip needs no decompressing, unless the game in it is a CHD.

        The central directory already stores the CRC32 of every entry, so this
        is a header read whatever the archive weighs. A CHD is the exception:
        the CRC stored for it is the container's, so it is unpacked and checked
        the way a loose CHD is. _pick_rom_entry decides which entry is the game,
        the same one the hashing pass uses, so the two paths can't disagree
        about what they are talking about.
        """
        try:
            with zipfile.ZipFile(path) as archive:
                entries = [
                    (item.filename, item.file_size, item.CRC)
                    for item in archive.infolist() if not item.is_dir()
                ]
        except Exception:
            return VERIFY_READ_FAILED
        if not entries:
            return VERIFY_READ_FAILED

        if len(entries) == 1:
            picked = entries[0][0]
        else:
            picked = self._pick_rom_entry(
                [name for name, _size, _crc in entries], console_id, self._archive_peek(path, "zip")
            )
        if picked is None:
            return VERIFY_NO_SINGLE_ROM

        for name, size, crc in entries:
            if name == picked:
                if Path(name).suffix.lower() == ".chd":
                    return self._verify_zipped_chd(path, name, size, row)
                return (format(crc & 0xFFFFFFFF, "08x"), Path(name).name, size)
        return VERIFY_READ_FAILED

    def _verify_zip_contents(self, path: Path, row, speed: float):
        """True if every entry decompresses to the CRC32 the zip claims for it.

        The one verification in the feature that needs no reference at all. A
        zip stores each entry's CRC in its own central directory, so reading
        the entries back and checking them against those numbers is a complete
        answer to "are these bytes intact", and the only kind of check
        available for a format nobody publishes a dump list for.

        zipfile already does the comparison on read and raises BadZipFile on a
        mismatch, so this reads rather than hashes; the point of the loop is
        the throttle and the cancel check, not the arithmetic. Chunked for the
        same reason everything else here is, so that a set decompressing in one
        gulp cannot ignore the speed setting.

        A reason string when the archive can't be read at all, which is a
        different answer from its contents being wrong.
        """
        try:
            with zipfile.ZipFile(path) as archive:
                entries = [item for item in archive.infolist() if not item.is_dir()]
                if not entries:
                    return VERIFY_READ_FAILED
                for entry in entries:
                    with archive.open(entry) as handle:
                        while True:
                            started = time.monotonic()
                            block = handle.read(VERIFY_CHUNK_BYTES)
                            if not block:
                                break
                            if self._cancel.is_set():
                                return VERIFY_READ_FAILED
                            if speed:
                                time.sleep((time.monotonic() - started) * speed)
        except zipfile.BadZipFile as error:
            self._debug("zip self-check failed: %s (%s)", path.name, error)
            return False
        except Exception:
            return VERIFY_READ_FAILED
        row["selfCheckCount"] = len(entries)
        return True

    def _verify_dolphin(self, path: Path, row):
        """GameCube, Wii and WAD, through Dolphin's own tool.

        Plain `verify` rather than `-a sha1`, which buys two things at once. It
        prints CRC32 and SHA1 together, and CRC32 is what the catalogue indexes
        are keyed on. And it hands back the integrity problem list, which is
        the only way to say anything at all about a WAD.
        """
        if path.suffix.lower() == ".wad" and not _is_wii_wad(path):
            return VERIFY_NO_REFERENCE
        if not self._dolphin_available():
            return VERIFY_NO_TOOL
        code, out, _ = subprocess_util.run_command(
            [
                "flatpak", "run", "--command=dolphin-tool", DOLPHIN_FLATPAK_APP_ID,
                "verify", "-i", str(path),
            ],
            timeout=self._verify_timeout(row["size"]),
            env=self._deck_env(),
            user="deck",
            group="deck",
        )
        if code != 0:
            return VERIFY_READ_FAILED

        crc = None
        problems = []
        collecting = False
        for line in out.splitlines():
            text = line.strip()
            lowered = text.lower()
            if lowered.startswith("crc32:"):
                crc = text.split(":", 1)[1].strip().lower()
            elif lowered.startswith("problems found:"):
                collecting = text.split(":", 1)[1].strip().lower().startswith("y")
            elif collecting and lowered.startswith("summary:"):
                problems.append(text.split(":", 1)[1].strip())

        if problems:
            row["problems"] = problems[:4]
            if all(any(word in line.lower() for word in _SIGNATURE_WORDS) for line in problems):
                row["signatureProblem"] = True
            else:
                return VERIFY_READ_FAILED

        if crc is None or not re.match(r"^[0-9a-f]{8}$", crc):
            return VERIFY_READ_FAILED
        return (crc, path.name, row["size"])

    def _verify_timeout(self, size: int) -> int:
        return VERIFY_TIMEOUT_SECONDS + int(size / (1024 ** 3)) * VERIFY_TIMEOUT_PER_GB

    def _verify_chd(self, path: Path, row, ram: bool = True):
        """Unpack a CHD and compare what comes out against the catalogue.

        Two things about this tier are counter-intuitive and both are load
        bearing.

        **The extract command comes from the CHD's own metadata, never from the
        console.** chdman has three of them and picking the wrong one does not
            fail: it
        exits 0 and hands back a different number of bytes, which then fails
            the
        comparison and reports a perfectly good disc as not matching.
            "PlayStation 2
        means DVD" is wrong for a good many PS2 discs. There is no error to
            catch and
        trial-and-error cannot resolve it, so the tag is read up front and
            dispatched on.

        **A disc that does not match proves nothing.** CHDs do not always
            rebuild
        byte-for-byte, even with the correct command. So a miss here goes to
            Can't Verify
        and never to the review list, and only chdman actually failing is a
            fault.
        """
        if not self._chdman_path.exists() or self._chdman_fault is not None:
            return VERIFY_NO_TOOL

        tags = chd_reader.shape_tags(path)
        if not tags:
            return VERIFY_READ_FAILED

        as_user = self._user_can_read(path)
        damaged = self._chd_self_check(path, row, as_user)
        if damaged is not None:
            return damaged

        gdrom = b"CHGD" in tags
        tracks = []
        if b"DVD " not in tags:
            try:
                with chd_reader.ChdFile(path) as chd:
                    tracks = chd.tracks()
            except (chd_reader.ChdError, OSError) as exc:
                self._debug("chd verify couldn't read the track table of %s (%s)", path.name, exc)
        if b"DVD " in tags:
            command, produced = "extractdvd", "disc.iso"
        elif gdrom or tags & {b"CHT2", b"CHTR"}:
            command, produced = "extractcd", "disc.cue"
        else:
            return VERIFY_CHD_EXTRACT_FAILED

        needed = self._chd_logical_size(path, as_user)
        if needed <= 0:
            return VERIFY_NO_TOOL if self._chdman_fault is not None else VERIFY_CHD_EXTRACT_FAILED
        base = self._scratch_base(needed, ram=ram)
        if base is None:
            return VERIFY_NO_SPACE

        scratch = base / "verify"
        try:
            self._reset_scratch(scratch, for_user=as_user)
            target = scratch / produced
            argv = [str(self._chdman_path), command, "-i", str(path), "-o", str(target)]
            if command == "extractcd":
                argv += ["-ob", str(scratch / ("track%t.bin" if gdrom else "disc.bin"))]
            started = time.monotonic()
            code, _, err = subprocess_util.run_command(
                argv, timeout=self._verify_timeout(needed), cancel=self._cancel, as_data_owner=as_user
            )
            self._debug(
                "chd verify %s: %s in %.1fs", path.name, command, time.monotonic() - started
            )
            if self._cancel.is_set():
                return VERIFY_READ_FAILED
            if self._chdman_broke(code, err):
                return VERIFY_NO_TOOL
            if code != 0:
                self._debug("chdman %s failed for %s: %s", command, path.name, err.strip()[:200])
                return VERIFY_CHD_EXTRACT_FAILED

            image, limit = self._chd_extracted_image(scratch, command, tags, tracks)
            if image is None:
                return VERIFY_CHD_EXTRACT_FAILED
            crc = self._file_crc(image, self._verify_speed(), limit=limit)
            if crc is None:
                return VERIFY_CHD_EXTRACT_FAILED
            return (crc, path.name, row["size"])
        except OSError as exc:
            self._debug("chd verify couldn't write scratch for %s (%s)", path.name, exc)
            return VERIFY_CHD_EXTRACT_FAILED
        finally:
            self._remove_scratch(scratch)

    def _verify_unpacked_chd(self, chd: Path, size: int):
        if self._skip_disc_verify_enabled():
            return VERIFY_DISCS_OFF, {}
        stamped = {"size": size}
        outcome = self._verify_chd(chd, stamped, ram=self._ram_scratch_dir not in chd.parents)
        return outcome, {key: stamped[key] for key in ("selfCheck", "problems") if key in stamped}

    def _verify_zipped_chd(self, path: Path, name: str, size: int, row):
        if self._skip_disc_verify_enabled():
            return VERIFY_DISCS_OFF
        base = self._scratch_base(size)
        if base is None:
            return VERIFY_NO_SPACE
        scratch = base / "zip"
        try:
            self._reset_scratch(scratch)
            extracted = scratch / (Path(name.replace("\\", "/")).name or "disc.chd")
            if not self._unzip_entry(path, name, extracted):
                return VERIFY_READ_FAILED
            outcome, stamped = self._verify_unpacked_chd(extracted, size)
            row.update(stamped)
            return outcome
        except OSError as exc:
            return VERIFY_NO_SPACE if exc.errno == errno.ENOSPC else VERIFY_READ_FAILED
        except _ZIP_UNOPENABLE:
            return VERIFY_NO_TOOL
        except _ZIP_ENTRY_ERRORS:
            return VERIFY_READ_FAILED
        finally:
            self._remove_scratch(scratch)

    def _unzip_entry(self, path: Path, name: str, target: Path) -> bool:
        with zipfile.ZipFile(path) as archive, archive.open(name) as reader, exclusive_file(target) as out:
            while True:
                block = reader.read(VERIFY_CHUNK_BYTES)
                if not block:
                    return True
                if self._cancel.is_set():
                    return False
                out.write(block)

    def _chd_self_check(self, path: Path, row, as_user=None):
        """Re-derive the CHD's own whole-image SHA-1, or None if it holds up.

        Returns a reason when it does not, which is one of the two things this
        feature is allowed to state as fact: the container failed to read.
        Everything else it reports is a suspicion with a reason attached, and
        this deliberately is not that.

        The row carries the outcome either way, so a disc that came through
        this can say so rather than only saying whether one track matched.
        """
        if not self._chdman_path.exists() or self._chdman_fault is not None:
            return VERIFY_NO_TOOL
        try:
            size = path.stat().st_size
        except OSError:
            return VERIFY_READ_FAILED

        started = time.monotonic()
        code, _, err = subprocess_util.run_command(
            [str(self._chdman_path), "verify", "-i", str(path)],
            timeout=self._verify_timeout(size),
            cancel=self._cancel,
            as_data_owner=self._user_can_read(path) if as_user is None else as_user,
        )
        self._debug(
            "chd self-check %s: rc=%d in %.1fs", path.name, code, time.monotonic() - started
        )
        if self._cancel.is_set():
            return VERIFY_READ_FAILED
        if subprocess_util.TIMEOUT_MARKER in err:
            decky.logger.warning(
                "cheevocheck: the whole-disc check of %s timed out", path.name
            )
            return VERIFY_NO_TOOL
        if self._chdman_broke(code, err):
            return VERIFY_NO_TOOL
        if code != 0:
            row["problems"] = _tool_complaints(err)
            return VERIFY_READ_FAILED

        row["selfCheck"] = "passed"
        return None

    def _chdman_broke(self, code: int, err: str) -> bool:
        fault = cheevo_check_tools.tool_fault(code, err)
        if fault is None:
            return False
        if self._chdman_fault is None:
            decky.logger.warning("cheevocheck: %s won't run (%s)", self._chdman_path, fault)
        self._chdman_fault = fault
        return True

    def _chd_extracted_image(self, scratch: Path, command: str, tags, tracks):
        """Which file chdman produced, and how much of it the catalogue covers.

        A DVD comes out as one image and the catalogue describes the whole
        thing. A CD comes out as one concatenated bin holding every track, and
        the catalogue describes track one, so the comparison is against exactly
        the first track's worth of bytes. Track one's length comes off the
        CHD's own track table at 2352 bytes a frame rather than out of the
        catalogue, so it is right even for a disc the catalogue has never heard
        of.

        A GD-ROM needs no arithmetic: chdman writes it as separate per-track
        files rather than one concatenation, so the biggest of them is already
        the whole of the track the catalogue keeps.
        """
        if command == "extractdvd":
            image = scratch / "disc.iso"
            return (image, None) if image.exists() else (None, None)

        if b"CHGD" in tags:
            written = [
                child for child in scratch.iterdir()
                if child.is_file() and child.suffix.lower() in (".bin", ".raw")
            ]
            if not written:
                return (None, None)
            return (max(written, key=lambda child: child.stat().st_size), None)

        image = scratch / "disc.bin"
        if not image.exists():
            return (None, None)
        limit = None
        if tracks and len(tracks) > 1:
            frames = to_int(tracks[0].get("frames"), 0)
            if frames > 0:
                limit = frames * chd_reader.CD_SECTOR_DATA
        return (image, limit)

    def _user_can_read(self, path: Path) -> bool:
        if child_owner() is None:
            return True
        code, _, _ = subprocess_util.run_command(
            ["/usr/bin/test", "-r", str(path)], timeout=FLATPAK_QUERY_TIMEOUT_SECONDS, as_data_owner=True
        )
        return code != 1

    def _chd_logical_size(self, path: Path, as_user=None) -> int:
        """How much room unpacking this disc will want.

        Asked of chdman rather than worked out from the CHD's own size: the
        compression ratios across a real disc library run from about 1.05:1 to
        better than 4:1, and the free-space check is the thing standing between a
        user with a nearly-full drive and a scan that fills it.
        """
        code, out, err = subprocess_util.run_command(
            [str(self._chdman_path), "info", "-i", str(path)],
            timeout=FLATPAK_QUERY_TIMEOUT_SECONDS,
            as_data_owner=self._user_can_read(path) if as_user is None else as_user,
        )
        self._chdman_broke(code, err)
        if code != 0:
            return 0
        found = _LOGICAL_SIZE_RE.search(out)
        return to_int(found.group(1).replace(",", ""), 0) if found else 0

    def _collect_verify(self, rows: list, verified_at: int, root: Path) -> dict:
        """The six lists the page reads, plus the counts above them.

        Keyed on the path throughout, and never deduplicated by game the way
        _classify collapses its own buckets. Disc 3 of a four-disc set can fail
        while the other three pass, and naming that disc is exactly the finding
        this feature exists to surface; folding it into one row per game would
        delete it.
        """
        buckets = {name: [] for name in VERIFY_BUCKETS}
        for row in rows:
            buckets.setdefault(row.get("bucket") or "unrecognised", []).append(row)

        for name, entries in buckets.items():
            if name == "unverifiable":
                entries.sort(key=lambda r: (
                    r.get("reason") not in VERIFY_URGENT_REASONS,
                    r.get("system") or "",
                    (r.get("file") or "").lower(),
                ))
            else:
                entries.sort(key=lambda r: (r.get("system") or "", (r.get("file") or "").lower()))

        out = {"verifiedAt": verified_at, "scanned": len(rows), "root": str(root)}
        out.update(buckets)
        return out

    def _front_end_on(self) -> bool:
        return self._settings_store.front_end_on(self._settings_store.load_config())

    def shown_results(self, results):
        if results is None or self._front_end_on():
            return results
        kept = {name: [row for row in results.get(name) or [] if not systems.outside_ra(to_int(row.get("systemId"), 0))]
                for name in ("unsupported", "failed")}
        hidden = sum(len(results.get(name) or []) - len(rows) for name, rows in kept.items())
        return {**results, **kept, "scanned": to_int(results.get("scanned"), 0) - hidden}

    def _notify(self, results, verify_results, error) -> None:
        if results is None and error is None:
            return

        results = self.shown_results(results)
        title = "Cheevo Check"
        if error:
            row_body = _ABORT_BODIES.get(error, _ABORT_BODIES[None])
        elif verify_results is not None:
            row_body = "Cheevo Check finished checking your files against RA and the dump lists:"
        else:
            row_body = "Cheevo Check finished checking your files against RA:"
        toast_body = "Error: Check Notifications" if error else "Scan Completed"

        meta = {"scan": "stopped" if error else "done"}
        if error:
            meta["reason"] = error
        if results is not None:
            meta.update({
                "unsupported": len(results.get("unsupported") or []),
                "noAchievements": len(results.get("noAchievements") or []),
                "failed": len(results.get("failed") or []),
                "supported": to_int(results.get("supported"), 0),
            })
        if verify_results is not None:
            meta["verify"] = "done"
            for bucket in VERIFY_BUCKETS:
                meta[bucket] = len(verify_results.get(bucket) or [])

        if self._notifications is not None:
            self._notifications.append({
                "type": "system",
                "kind": "actionable",
                "iconSource": "none",
                "title": title,
                "body": row_body,
                "source": "notifications",
                "target": {"view": "cheevoCheck"},
                "meta": meta,
            })

        emit_notification(
            ntype="system",
            title_key=title,
            line_key=toast_body,
            settings_store=self._settings_store,
            event_loop=self._event_loop,
            force_toast=True,
        )

    def _identity_index(self):
        """path -> the four fields the library badge needs, built off the scan.

        Four fields and nothing else. load_results hands back the whole parsed
        file, which is megabytes on a real library, and holding that between
        page visits is the only thing here that could genuinely matter for
        memory, so the blob is projected and dropped in the same breath.

        Keyed on the results file's own stat, which moves whenever a scan
        replaces it. That makes a stale entry impossible rather than something
        to sweep up, so there is no cleanup pass and none should be written.

        The stat is load-bearing. Keying on completedAt instead means reading
        and parsing the entire file on every call just to look at one
        timestamp, so the cache saves the index build and none of the cost. Do
        not move the cheap check back below the load.

        Read through the store rather than the file: its accessors unwrap the
        envelope and check schemaVersion, and hand-parsing skips both and reads
        a stale schema as valid.
        """
        stamp = self._store.results_fingerprint()
        cached = self._identity_cache
        if cached is not None and cached[0] == stamp:
            return cached[1], cached[2]

        self._identity_cache = None
        results = self._store.load_results() or {}

        folders = {}

        def resolved(path):
            folder, name = os.path.split(path)
            real = folders.get(folder)
            if real is None:
                try:
                    real = os.path.realpath(folder)
                except OSError:
                    real = folder
                folders[folder] = real
            return os.path.join(real, name)

        by_path = {}
        by_name = {}
        for game in results.get("supportedGames") or []:
            if not isinstance(game, dict):
                continue
            entry = {
                "gameId": to_int(game.get("gameId"), 0),
                "title": str(game.get("title") or ""),
                "systemId": to_int(game.get("systemId"), 0),
                "achievements": to_int(game.get("achievements"), 0),
            }
            if not entry["gameId"]:
                continue
            for raw in game.get("paths") or []:
                path = str(raw or "")
                if not path:
                    continue
                by_path[path] = entry
                by_path[resolved(path)] = entry
                by_name.setdefault(os.path.basename(path), []).append(path)

        self._identity_cache = (stamp, by_path, by_name)
        return by_path, by_name

    def identify(self, candidates) -> dict:
        """Which RA game these candidate ROM paths are, or an empty answer.

        Exact path first, then the filename on its own, and only where that
        name belongs to one game across the whole scan. Two copies of a ROM in
        different folders is a real thing, and a badge naming the wrong game on
        Steam's own page is worse than no badge, because the user has no
        CheevoDeck context there to doubt it.
        """
        by_path, by_name = self._identity_index()
        if not by_path:
            return {}

        for candidate in candidates or []:
            path = str(candidate or "")
            if not path:
                continue
            found = by_path.get(path)
            if found is not None:
                return dict(found, matchedBy="path")
            owners = by_name.get(os.path.basename(path)) or []
            if len(owners) == 1:
                return dict(by_path[owners[0]], matchedBy="name")
            if owners:
                self._debug("badge: %s is ambiguous across %d paths", path, len(owners))
        return {}


def _folder_decides(folder: Path, overrides: dict):
    chosen = overrides.get(str(folder))
    if chosen is not None:
        if chosen.get("skip"):
            return "skip", None
        return "override", systems.by_console_id(chosen["consoleId"])
    if systems.folder_is_unsupported(folder.name):
        return "unsupported", None
    match = systems.by_folder_name(folder.name)
    if match is not None:
        return "folder", match
    return None, None


_WEAK_WORDS = frozenset(("cpc", "cps", "fba", "gen", "ngc", "ngp", "pce", "scd", "sfc", "sgb", "sgx", "sms", "wsc"))


def _word_guess(name: str):
    words = re.findall(r"[a-z0-9]+", str(name or "").lower())
    for length in range(len(words), 0, -1):
        found = set()
        for start in range(len(words) - length + 1):
            run = "".join(words[start:start + length])
            if len(run) <= 2 or (length == 1 and run in _WEAK_WORDS):
                continue
            if systems.folder_is_unsupported(run):
                found.add(None)
                continue
            system = systems.by_folder_name(run)
            if system is not None:
                found.add(system)
        if len(found) == 1:
            return found.pop()
        if found:
            return None
    return None


def _extension_keys(suffixes: list) -> set:
    sheet = any(suffix in _CUE_EXTENSIONS for suffix in suffixes)
    keys = set()
    for suffix in suffixes:
        if suffix in systems.CONTAINER_EXTENSIONS:
            keys.add(())
        elif not (sheet and suffix in _TRACK_EXTENSIONS):
            keys.add(tuple(system.console_id for system in systems.by_extension(suffix)))
    return keys


def _types_answer(keys: set):
    named = {key for key in keys if key}
    if len(named) == 1 and len(next(iter(named))) == 1:
        return "types", systems.by_console_id(next(iter(named))[0])
    return "unsure", None


def _preview_row(source, system) -> dict:
    return {"source": source, "system": system, "files": 0, "extensions": set(), "keys": set(), "likely": set(),
            "held": set()}


def _preview_add(row: dict, suffixes: list, everything: list) -> None:
    row["files"] += len(suffixes)
    row["extensions"].update(suffixes)
    row["held"].update(everything)
    for key in _extension_keys(everything):
        row["keys"].add(key)
        row["likely"].update(key)


def _arcade_set_directory(path: Path):
    """The directory this arcade set is named after, or None when the file is.

    GD-ROM arcade boards dump as a directory named after the machine holding
    one disc image, and RetroAchievements hashes the directory: md5("cvs2"),
    never md5("gdl-0008"). Everything else in arcade is a container named after
    itself.

    Called from both the discovery pass and the hashing pass, which have to
    agree about which name is the game.
    """
    if path.suffix.lower() not in _ARCADE_SET_DISC_EXTENSIONS:
        return None
    parent = path.parent.name
    return parent if systems.is_arcade_set_folder(parent) else None


def arcade_hash(path: Path) -> str:
    stem = _arcade_set_directory(path) or path.stem
    return hashlib.md5(stem.encode("utf-8", "surrogateescape")).hexdigest()


def _is_wii_wad(path: Path) -> bool:
    """Whether a .wad is a Wii title rather than something else's asset file.

    A Wii WAD opens with its header size as a big-endian word, and that size is
    always 0x20. Plenty of other formats share the extension and start with
    whatever they felt like.

    Unreadable answers False. Refusing to call something a Wii title is the
    safe direction; the alternative is telling somebody their file is damaged.
    """
    try:
        with open(path, "rb") as handle:
            return handle.read(4) == b"\x00\x00\x00\x20"
    except OSError:
        return False


def _tool_complaints(text) -> list:
    """The lines of a tool's stderr worth putting in front of a person.

    chdman writes its progress to stderr with carriage returns, so the useful
    line arrives glued to the end of "Verifying, 8.8% complete..." and a naive
    read of the first few lines shows the user a percentage instead of the fault.
    Split on both, then drop the progress and the bare exit-code line.
    """
    out = []
    for chunk in str(text or "").replace("\r", "\n").splitlines():
        line = chunk.strip()
        if not line or line.endswith("complete...") or line.startswith("Fatal error occurred"):
            continue
        out.append(line)
    return out[:4]


def _archive_basename(name: str) -> str:
    """The bare filename, however the thing that wrote it spelled the path.

    Archive entries and the playlists inside them disagree about separators and
    about how much of the path to keep, and the only part they reliably agree on
    is the last component.
    """
    return name.replace("\\", "/").rsplit("/", 1)[-1].strip().lower()


def _looks_like_a_rom(data) -> bool:
    """Whether these bytes came off a cartridge rather than out of an editor.

    Only asked when two entries in one archive share the console's extension,
    which in practice means a Mega Drive ROM sitting next to a README. A NUL in
    the first few kilobytes settles it, since a 68000 vector table is full of
    them and prose has none, and anything that isn't valid UTF-8 isn't prose
    either. Reading nothing at all is not evidence, so that answers no.
    """
    if not data:
        return False
    if b"\x00" in data:
        return True
    try:
        data.rstrip(b"\x80\x81\x82\x83\x84\x85\x86\x87\x88\x89\x8a\x8b\x8c\x8d\x8e\x8f").decode("utf-8")
    except UnicodeDecodeError:
        return True
    return False


def _result_paths(results: dict) -> set:
    found = set()
    for section in ("supportedGames", "noAchievements", "unsupported", "failed"):
        for entry in results.get(section) or []:
            if not isinstance(entry, dict):
                continue
            if entry.get("path"):
                found.add(str(entry["path"]))
            for path in entry.get("paths") or []:
                found.add(str(path))
            for row in entry.get("files") or []:
                if isinstance(row, dict) and row.get("path"):
                    found.add(str(row["path"]))
    return found


def _find_result_entry(results: dict, console_id: int, game_id):
    for section in ("supportedGames", "noAchievements"):
        for entry in results.get(section) or []:
            if isinstance(entry, dict) and entry.get("systemId") == console_id and entry.get("gameId") == game_id:
                return section, entry
    return None, None


def _scan_form(results: dict, folder: Path):
    root_text = str(results.get("root") or "")
    if not root_text:
        return None
    real = os.path.realpath(folder)
    best = None
    for parent in {os.path.dirname(path) for path in _result_paths(results)}:
        real_parent = os.path.realpath(parent)
        if real == real_parent or real.startswith(real_parent.rstrip("/") + "/"):
            if best is None or len(real_parent) > len(best[1]):
                best = (parent, real_parent)
    if best is not None:
        return Path(best[0]) / os.path.relpath(real, best[1]) if real != best[1] else Path(best[0])
    real_root = os.path.realpath(root_text)
    if real == real_root or real.startswith(real_root.rstrip("/") + "/"):
        return Path(root_text) / os.path.relpath(real, real_root) if real != real_root else Path(root_text)
    return None
