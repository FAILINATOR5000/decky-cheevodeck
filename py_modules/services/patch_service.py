from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlparse

import asyncio
import errno
import io
import json
import os
import pwd
import re
import secrets
import shutil
import signal
import stat
import struct
import threading
import time
import zipfile

import decky

import cheevo_check_systems as systems
import chd_reader
import disc_sets
import rom_patcher
import subprocess_util
from dolphin_ini import DOLPHIN_FLATPAK_APP_ID
from notifications import emit_notification
from services.game_hashes_service import PATCH_CANCELED, PatchDownloadError
from utils import child_owner, chown_to_data_owner, ensure_dir, is_newer_schema, open_dir, to_int

PATCH_EVENT = "cheevodeck_patch"
TEMP_DIR = "patch-temp"
JOURNAL_FILE = "patch_jobs.json"
JOURNAL_VERSION = 1
PARTIAL_SUFFIX = ".cheevodeck-partial"
STAGING_DIR = ".cheevodeck-patch-temp"
_PARTIAL_NAME = re.compile(r"\.(?!\.)[^/\x00]{1,240}" + re.escape(PARTIAL_SUFFIX))

FETCH_TTL_SECONDS = 600
PROGRESS_SECONDS = 1.0
HASH_TIMEOUT_SECONDS = 180
LIST_TIMEOUT_SECONDS = 120

MAX_ENTRIES = 4096
MAX_DIRECTORY_BYTES = 4 * 1024 * 1024
MAX_MEMBER_BYTES = 1 << 30
MAX_MEMBERS_TOTAL = 2 << 30
RATIO_CHECK_ABOVE = 16 * 1024 * 1024
MAX_RATIO = 100
MAX_NESTED_BYTES = 100 * 1024 * 1024
_ZIP_METHODS = frozenset((zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED, zipfile.ZIP_BZIP2, zipfile.ZIP_LZMA))
_SEVEN_ZIP_MAGIC = b"7z\xbc\xaf\x27\x1c"

PROBE_SOURCE_BYTES = 64 * 1024 * 1024
MAX_PROBES = 16
SPACE_HEADROOM = 1.10
KEEP_FREE_BYTES = 1 << 30
LOW_SPACE_BYTES = 64 << 20
_NO_SPACE_WORDS = ("No space left", "check disk space", "Write error")
FAT32_MAX_FILE = 0xFFFFFFFF
_FAT32_TYPES = ("vfat", "msdos", "fat")
FAT_MTIME_SLACK_NS = 2_000_000_000
_NO_HARD_LINKS = (errno.EPERM, errno.EOPNOTSUPP, errno.ENOTSUP)
_NO_SPACE = (errno.ENOSPC, errno.EDQUOT, errno.EFBIG)
SNES_CONSOLE_ID = 3
SNES_HEADER = 512

MOUNT_ROOT = "/run/media/cheevodeck"
MEDIA_ROOTS = ("/run/media", "/media")
ARCHIVE_SUFFIXES = (".zip", ".7z", ".rar")
DISC_SUFFIXES = (".cue", ".bin", ".img", ".gdi", ".chd", ".iso", ".gcm", ".rvz", ".gcz", ".wia",
                 ".cso", ".zso", ".m3u", ".ccd", ".toc", ".cdi", ".pbp", ".ciso", ".wbfs")
DISC_SOURCES = (".cue", ".gdi", ".chd", ".iso", ".gcm", ".bin", ".img", ".rvz", ".gcz", ".wia")
DOLPHIN_SOURCES = (".rvz", ".gcz", ".wia")
DOLPHIN_SYSTEMS = (16, 19)
RVZ_OPTIONS = ("-f", "rvz", "-b", "131072", "-c", "zstd", "-l", "5")
WII_DUAL_LAYER = 8_511_160_320
CHD_SYSTEMS = (12, 21, 41, 39, 9, 76, 40, 56, 49, 43)
M3U_SYSTEMS = (9, 12, 16, 19, 21, 29, 37, 39, 40, 43, 47, 49, 76)
M3U_ASKED_ONLY = (21,)
M3U_ENTRIES = (".cue", ".chd", ".gdi", ".rvz", ".iso", ".gcz", ".wia", ".cdi", ".pbp", ".cso", ".ccd", ".dsk", ".d88")
ZIP_SYSTEMS = (1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 13, 14, 15, 17, 25, 28, 44, 51, 69, 81)
DVD_SYSTEMS = (21, 41)
MAX_SHEET_BYTES = 64 * 1024
MAX_TRACKS = 99
MAX_CUES_READ = 500
_COUNT_LINE = re.compile(r"[0-9]+")
_WINDOWS_PATH = re.compile(r"^(?:[A-Za-z]:)?\\")
_TRACK_SUFFIX = re.compile(r"\s*\(Track \d+\)$", re.IGNORECASE)
_CHDMAN_PROGRESS = re.compile(r"^(Extracting|Compressing|Verifying), (\d{1,3}\.\d)% complete")
_CUE_FILE = re.compile(r'^(\s*)FILE\s+(?:"([^"]*)"|(\S+))\s+(\S+)\s*$', re.IGNORECASE)
_CUE_TRACK = re.compile(r"^\s*TRACK\s+(\d+)\s", re.IGNORECASE)
_GDI_LINE = re.compile(r'^(\s*)(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+("[^"]*"|\S+)\s+(-?\d+)\s*$')
_APP_TRACK = re.compile(rb"(?<![A-Za-z])track\s*0*(\d{1,2})", re.IGNORECASE)

_MD5 = re.compile(r"[0-9a-f]{32}")
_NAME_ENDINGS = frozenset(systems.ROM_EXTENSIONS) | frozenset(ARCHIVE_SUFFIXES) | frozenset(DISC_SUFFIXES)
_TRACK_PAREN = re.compile(r"\s*\(\s*track\s*0*(\d{1,2})\s*\)", re.IGNORECASE)
_TRACK_BARE = re.compile(r"[\s_.-]*(?<![A-Za-z])track\s*0*(\d{1,2})$", re.IGNORECASE)
_UNSAFE_CHARS = re.compile(r'[/\\:*?"<>|\x00-\x1f\x7f]')
_TAG = re.compile(r"[(\[]([^)\]]+)[)\]]")

REASONS = {
    "mismatch": "Game doesn't match RA Hash",
    "check_failed": "Couldn't check the copy against RA's hash.",
    "no_patch": "There's no patch in this download that CheevoDeck can use. Download (A) still saves it.",
    "unopenable": "This patch can't be opened here.",
    "several_roms": "This archive holds more than one game file. Extract the one you want and choose it.",
    "wbfs": "WBFS files are not supported for this operation.",
    "cant_patch": "This file can't be patched.",
    "save_failed": "Couldn't save the copy to that folder.",
    "crashed": "Something went wrong making the copy.",
    "bad_dest": "Can't save to that folder.",
    "read_only": "That folder is read-only.",
    "share": "That share isn't connected.",
    "fat32": "This drive can't hold files over 4 GB (FAT32).",
    "space": "Not enough space: needs {{n}} GB free.",
    "changed": "The game file changed while the copy was being made.",
    "busy": "Another patch is still running.",
    "failed": "Couldn't download that patch.",
}


class PatchJobError(Exception):
    def __init__(self, code, detail="", **extra):
        super().__init__(detail or code)
        self.code = code
        self.extra = extra


class _Stopped(Exception):
    pass


class _Fetch:
    def __init__(self, *, key, folder, game_id, console_id, title, target_md5, target_name, url):
        self.key = key
        self.folder = folder
        self.game_id = game_id
        self.console_id = console_id
        self.title = title
        self.target_md5 = target_md5
        self.target_name = target_name
        self.url = url
        self.state = "downloading"
        self.step = "download"
        self.pct = None
        self.detail = {}
        self.error = ""
        self.options = []
        self.members = {}
        self.cancel = threading.Event()
        self.expires = time.monotonic() + FETCH_TTL_SECONDS
        self.committed = False
        self.outcome = None
        self.outcome_job = ""
        self.sources = {}
        self.fits = {}
        self.thread = None
        self.unpacked = 0
        self.n = 0
        self.dir_fd = None
        self.pinned = None
        self.fds = []
        self.users = 1
        self.dropped = False
        self.src_count = 0


class _Job:
    def __init__(self, *, job_id, fetch, option, file_path, dest_dir, save_as, m3u=None):
        self.id = job_id
        self.m3u = m3u
        self.fetch = fetch
        self.option = option
        self.file_path = file_path
        self.dest_dir = dest_dir
        self.save_as = save_as
        self.cancel = threading.Event()
        self.folder = fetch.folder / f"job-{job_id}"
        self.dir_fd = None
        self.pinned = None
        self.member_fd = None
        self.fds = []
        self.dolphin_fd = None
        self.step = "apply"
        self.pct = None
        self.detail = {}
        self.steps = []
        self.thread = None
        self.dest_fd = None
        self.source_fd = None
        self.partial = None
        self.need_gb = 0
        self.dest_real = ""


class PatchService:
    def __init__(self, *, runtime_dir, settings_dir, plugin_dir, user_home, settings_store, notifications_store,
                 game_hashes, cheevo_check, multiplayer, share_mounted):
        self._runtime_dir = Path(runtime_dir)
        self._temp_root = self._runtime_dir / TEMP_DIR
        self._own_dirs = tuple(os.path.realpath(p) for p in (runtime_dir, settings_dir, plugin_dir))
        self._user_home = Path(user_home)
        self._settings_store = settings_store
        self._notifications = notifications_store
        self._game_hashes = game_hashes
        self._cheevo_check = cheevo_check
        self._multiplayer = multiplayer
        self._share_mounted = share_mounted
        self._event_loop = None
        self._lock = threading.Lock()
        self._journal_lock = threading.Lock()
        self._fetches = {}
        self._job = None
        self._last_emit = {}
        self._temp_fd = None
        self._runtime_fd = None
        self._fd_lock = threading.RLock()
        self._pins = {}
        self._pins_lock = threading.Lock()

    def set_event_loop(self, loop) -> None:
        self._event_loop = loop

    def prepare(self) -> None:
        with self._fd_lock:
            self._temp_unlocked()
        threading.Thread(target=self._sweep_partials, name="patch-sweep", daemon=True).start()

    def _runtime(self) -> int:
        with self._fd_lock:
            return self._runtime_unlocked()

    def _runtime_unlocked(self) -> int:
        if self._runtime_fd is None or os.fstat(self._runtime_fd).st_nlink == 0:
            ensure_dir(self._runtime_dir)
            fd = open_dir(os.path.realpath(self._runtime_dir), trusted=Path("/"))
            if self._runtime_fd is not None:
                os.close(self._runtime_fd)
            self._runtime_fd = fd
        return self._runtime_fd

    def _open_temp_root(self) -> None:
        self._kill_orphans()
        parent = self._runtime()
        try:
            shutil.rmtree(TEMP_DIR, dir_fd=parent)
        except FileNotFoundError:
            pass
        except OSError:
            os.unlink(TEMP_DIR, dir_fd=parent)
        os.mkdir(TEMP_DIR, 0o755, dir_fd=parent)
        fd = os.open(TEMP_DIR, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=parent)
        if os.geteuid() == 0 and os.fstat(fd).st_uid != 0:
            os.close(fd)
            raise OSError(errno.EPERM, "the temp folder isn't root's")
        if self._temp_fd is not None:
            os.close(self._temp_fd)
        self._temp_fd = fd

    def _temp(self) -> int:
        with self._fd_lock:
            return self._temp_unlocked()

    def _temp_unlocked(self) -> int:
        if self._temp_fd is None or os.fstat(self._temp_fd).st_nlink == 0:
            self._open_temp_root()
        return self._temp_fd

    def _pin(self, fd: int, real: Path) -> Path:
        pinned = Path(f"/proc/self/fd/{fd}")
        with self._pins_lock:
            self._pins[str(pinned)] = str(real)
        return pinned

    def _tool_path(self, path: Path) -> str:
        text = str(path)
        with self._pins_lock:
            pins = list(self._pins.items())
        for pinned, real in pins:
            if text == pinned or text.startswith(pinned + "/"):
                return real + text[len(pinned):]
        return text

    def stop(self) -> None:
        with self._lock:
            job = self._job
            fetches = list(self._fetches.values())
        if job is not None:
            job.cancel.set()
        for fetch in fetches:
            fetch.cancel.set()

    def quiesce(self, timeout_seconds: float = 30.0) -> bool:
        self.stop()
        with self._lock:
            job = self._job
            fetches = list(self._fetches.values())
        deadline = time.monotonic() + timeout_seconds
        done = True
        if job is not None and job.thread is not None:
            job.thread.join(max(0.0, deadline - time.monotonic()))
            done = not job.thread.is_alive()
        for fetch in fetches:
            if fetch.thread is not None:
                fetch.thread.join(max(0.0, deadline - time.monotonic()))
                done = done and not fetch.thread.is_alive()
        self._sweep_partials()
        return done

    def copy_defaults(self, console_id, target_name, bases) -> dict:
        console_id = to_int(console_id, 0)
        wanted = {}
        names = {}
        for row in bases if isinstance(bases, list) else []:
            if not isinstance(row, dict):
                continue
            md5 = str(row.get("md5") or "").lower()
            if _MD5.fullmatch(md5):
                wanted[md5] = str(row.get("name") or "")
                names[_name_key(str(row.get("name") or ""))] = md5
        found = []
        rows = _mountinfo()
        usable = {}
        for entry in self._multiplayer.library_files(console_id) if console_id > 0 else []:
            path = entry["path"]
            parent = os.path.dirname(path)
            if parent not in usable:
                try:
                    resolved, hits_autofs = _resolve_without_automount(parent, rows)
                except PatchJobError:
                    usable[parent] = False
                    continue
                usable[parent] = not hits_autofs and _mount_verdict(resolved, rows, self._share_mounted)[0] == "ok"
            if not usable[parent] or not os.path.isfile(path):
                continue
            digest = entry["hash"] or self._cheevo_check.cached_room_hash(path, console_id)
            if not digest and _is_small_cart(path, console_id):
                digest = self._ra_hash(Path(path), console_id, threading.Event())
            if digest in wanted:
                found.append({"path": path, "proven": True, "name": wanted[digest]})
            elif not digest and _name_key(Path(path).stem) in names:
                found.append({"path": path, "proven": False, "name": Path(path).stem})
        chosen = _same_disc(found, str(target_name or ""))
        start = self._multiplayer.pick_start_folder()
        return {
            "file": chosen["path"] if chosen else "",
            "proven": bool(chosen and chosen["proven"]),
            "dest": os.path.dirname(chosen["path"]) if chosen else "",
            "start": start,
            "dolphinInstalled": self._cheevo_check.dolphin_installed(),
        }

    def fetch(self, game_id, console_id, title, target_md5, target_name, url) -> dict:
        game_id = to_int(game_id, 0)
        console_id = to_int(console_id, 0)
        target_md5 = str(target_md5 or "").lower()
        checked = self._game_hashes.checked_url(url)
        if game_id <= 0 or console_id <= 0 or not _MD5.fullmatch(target_md5):
            return {"error": "bad_request"}
        if checked is None:
            return {"error": "bad_link"}
        self._prune()
        key = secrets.token_hex(8)
        try:
            temp = self._temp()
            os.mkdir(key, 0o755, dir_fd=temp)
            dir_fd = os.open(key, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=temp)
        except OSError as exc:
            decky.logger.error("patch: couldn't make a temp folder (%s)", exc)
            return {"error": "failed"}
        fetch = _Fetch(key=key, folder=self._temp_root / key, game_id=game_id, console_id=console_id,
                       title=str(title or "")[:300], target_md5=target_md5,
                       target_name=str(target_name or "")[:300], url=checked)
        fetch.dir_fd = dir_fd
        fetch.pinned = self._pin(dir_fd, fetch.folder)
        with self._lock:
            if self._job is not None and self._job.fetch.target_md5 != target_md5:
                self._remove_fetch_folder(fetch)
                return {"error": "busy"}
            for other in list(self._fetches.values()):
                if not other.committed:
                    self._drop_locked(other)
            self._fetches[key] = fetch
            fetch.thread = threading.Thread(target=self._fetch_run, args=(fetch,), name="patch-fetch", daemon=True)
            fetch.thread.start()
        return {"key": key}

    def probe(self, key, file_path) -> dict:
        fetch = self._live_fetch(key)
        if fetch is None or fetch.state != "ready" or not self._use(fetch):
            return {"error": "expired"}
        try:
            return self._probe_answer(fetch, str(file_path or ""))
        finally:
            self._release_use(fetch)

    def _probe_answer(self, fetch, path: str) -> dict:
        options = [{"id": option["id"], "fits": None} for option in fetch.options]
        try:
            real = self._check_source(path)
        except PatchJobError:
            return {"options": options, "default": self._default(fetch, {}, "")}
        try:
            fits = self._probe(fetch, real)
        except Exception as exc:
            decky.logger.warning("patch: probing %s failed (%s: %s)", Path(path).name, type(exc).__name__, exc)
            fits = {}
        return {
            "options": [{"id": option["id"], "fits": fits.get(option["id"])} for option in fetch.options],
            "default": self._default(fetch, fits, real),
        }

    def create(self, key, option_id, file_path, dest_dir, save_as, m3u=None) -> dict:
        if not isinstance(save_as, bool):
            return {"error": "bad_request"}
        if m3u is not None and not (isinstance(m3u, dict) and isinstance(m3u.get("discs"), list)
                                    and all(isinstance(name, str) for name in m3u["discs"])
                                    and isinstance(m3u.get("up"), bool)):
            return {"error": "bad_request"}
        fetch = self._live_fetch(key)
        if fetch is None or fetch.state != "ready":
            return {"error": "expired"}
        option = next((row for row in fetch.options if row["id"] == str(option_id)), None)
        if option is None:
            return {"error": "bad_request"}
        with self._lock:
            if self._job is not None:
                return {"error": "busy"}
            if self._fetches.get(fetch.key) is not fetch or fetch.cancel.is_set():
                return {"error": "expired"}
            job = _Job(job_id=secrets.token_hex(6), fetch=fetch, option=option, file_path=str(file_path or ""),
                       dest_dir=str(dest_dir or ""), save_as=save_as, m3u=m3u)
            fetch.committed = True
            fetch.outcome = None
            fetch.outcome_job = ""
            fetch.users += 1
            self._job = job
        job.thread = threading.Thread(target=self._job_run, args=(job,), name="patch-job", daemon=True)
        job.thread.start()
        return {"job": job.id}

    def stop_job(self, job_id) -> dict:
        with self._lock:
            job = self._job
        if job is None or job.id != str(job_id or ""):
            return {"ok": False}
        job.cancel.set()
        return {"ok": True}

    def release(self, key) -> dict:
        with self._lock:
            fetch = self._fetches.get(str(key or ""))
            if fetch is not None and not fetch.committed:
                self._drop_locked(fetch)
        return {"ok": True}

    def status(self) -> dict:
        self._prune()
        with self._lock:
            job = self._job
            return {
                "fetches": [_fetch_view(fetch) for fetch in self._fetches.values()],
                "job": _job_view(job) if job is not None else None,
            }

    def _fetch_run(self, fetch) -> None:
        try:
            self._fetch_work(fetch)
        finally:
            self._release_use(fetch)

    def _fetch_work(self, fetch) -> None:
        try:
            download = fetch.folder / "download"
            fd = os.open("download", os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o644,
                         dir_fd=_held(fetch.dir_fd))
            with os.fdopen(fd, "w+b") as out:
                self._game_hashes.fetch_patch(
                    fetch.url, out, space_in=fetch.folder,
                    progress=lambda got, total: self._fetch_progress(fetch, "download", got, total),
                    cancel=fetch.cancel,
                )
                out.flush()
                fetch.step = "unpack"
                fetch.pct = None
                fetch.detail = {}
                self._emit_fetch(fetch)
                self._unpack(fetch, download, out)
            if not fetch.options:
                raise PatchJobError("no_patch")
            fetch.state = "ready"
            fetch.step = "ready"
        except PatchDownloadError as exc:
            if exc.code == PATCH_CANCELED:
                return
            decky.logger.warning("patch: download failed (%s: %s)", exc.code, exc)
            fetch.state = "failed"
            fetch.error = exc.code
        except PatchJobError as exc:
            if fetch.cancel.is_set():
                return
            decky.logger.warning("patch: %s (%s)", exc.code, exc)
            fetch.state = "failed"
            fetch.error = exc.code
            fetch.n = exc.extra.get("n", 0)
        except Exception as exc:
            if fetch.cancel.is_set():
                return
            decky.logger.exception("patch: reading the download failed (%s)", type(exc).__name__)
            fetch.state = "failed"
            fetch.error = "unopenable"
        fetch.expires = time.monotonic() + FETCH_TTL_SECONDS
        self._emit_fetch(fetch)

    def _fetch_progress(self, fetch, step, done, total) -> None:
        fetch.step = step
        fetch.pct = (done * 100 // total) if total > 0 else None
        fetch.detail = {"done": done, "total": total}
        self._emit_fetch(fetch, throttle=True)

    def _unpack(self, fetch, download: Path, handle) -> None:
        handle.seek(0)
        head = handle.read(16)
        name = unquote(urlparse(fetch.url).path).rsplit("/", 1)[-1]
        lowered = name.lower()
        if lowered.endswith(".exe") or re.search(r"\.\d{3}$", lowered):
            raise PatchJobError("no_patch", name)
        members = []
        if head.startswith((b"PK\x03\x04", b"PK\x05\x06")):
            members = self._zip_members(fetch, handle)
        elif head.startswith(_SEVEN_ZIP_MAGIC):
            members = self._seven_zip_members(fetch, download)
        elif rom_patcher.sniff(head) in rom_patcher.APPLICABLE:
            members = [{"id": "0", "name": name or "patch", "folder": "", "kind": rom_patcher.sniff(head),
                        "path": fetch.pinned / "download"}]
        else:
            raise PatchJobError("no_patch", f"{name} is neither an archive nor a patch")
        for member in members:
            fetch.members[member["id"]] = member
        fetch.options = _group(members)

    def _zip_members(self, fetch, handle) -> list:
        _check_zip_directory(handle)
        try:
            handle.seek(0)
            archive = zipfile.ZipFile(handle)
        except (zipfile.BadZipFile, OSError) as exc:
            raise PatchJobError("unopenable", str(exc)) from exc
        with archive:
            return self._zip_walk(fetch, archive, "", "")

    def _zip_walk(self, fetch, archive, prefix: str, parent_folder: str) -> list:
        infos = archive.infolist()
        if len(infos) > MAX_ENTRIES:
            raise PatchJobError("unopenable", f"{len(infos)} entries")
        found = []
        seen = set()
        usable = [(index, info) for index, info in enumerate(infos) if _zip_member_usable(info)]
        for count, (index, info) in enumerate(usable, start=1):
            if fetch.cancel.is_set():
                raise PatchJobError("canceled")
            if info.filename in seen:
                continue
            seen.add(info.filename)
            fetch.unpacked += info.file_size
            if fetch.unpacked > MAX_MEMBERS_TOTAL:
                raise PatchJobError("unopenable", "archive unpacks too large")
            member_id = f"{prefix}{index}"
            folder = _join_folder(parent_folder, str(PurePosixPath(info.filename).parent).strip("."))
            try:
                with archive.open(info) as reader:
                    head = reader.read(16)
            except (zipfile.BadZipFile, OSError, RuntimeError, NotImplementedError, EOFError):
                continue
            kind = rom_patcher.sniff(head)
            if kind in rom_patcher.APPLICABLE:
                if shutil.disk_usage(fetch.folder).free < info.file_size + KEEP_FREE_BYTES:
                    raise PatchJobError("space", n=_gigabytes(info.file_size + KEEP_FREE_BYTES))
                name = f"patch-{member_id}"
                self._unzip_member(fetch, archive, info, name)
                found.append({"id": member_id, "name": PurePosixPath(info.filename).name, "folder": folder,
                              "kind": kind, "path": fetch.pinned / name})
            elif head.startswith(b"PK\x03\x04") and not prefix and info.file_size <= MAX_NESTED_BYTES:
                try:
                    inner = zipfile.ZipFile(io.BytesIO(archive.read(info)))
                except (zipfile.BadZipFile, OSError, RuntimeError, NotImplementedError, EOFError):
                    continue
                with inner:
                    found.extend(self._zip_walk(fetch, inner, f"{member_id}.", _join_folder(folder, PurePosixPath(info.filename).stem)))
            fetch.step = "unpack"
            fetch.detail = {"n": count, "m": len(usable)}
            fetch.pct = count * 100 // max(1, len(usable))
            self._emit_fetch(fetch, throttle=True)
        return found

    def _unzip_member(self, fetch, archive, info, name: str) -> None:
        fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o644,
                     dir_fd=_held(fetch.dir_fd))
        with os.fdopen(fd, "wb") as out, archive.open(info) as reader:
            while True:
                if fetch.cancel.is_set():
                    raise PatchJobError("canceled")
                block = reader.read(rom_patcher.CHUNK)
                if not block:
                    return
                out.write(block)

    def _seven_zip_members(self, fetch, path: Path) -> list:
        try:
            code, out, _err = subprocess_util.run_command(
                ["7z", "l", "-slt", "-p", str(path)], timeout=LIST_TIMEOUT_SECONDS, as_data_owner=True,
            )
        except ValueError as exc:
            raise PatchJobError("unopenable", "7z listed a name that isn't UTF-8") from exc
        if code != 0:
            raise PatchJobError("unopenable", "7z couldn't list it")
        listed = _parse_7z_listing(out)
        if len(listed) > MAX_ENTRIES:
            raise PatchJobError("unopenable", f"{len(listed)} entries")
        files = [row for row in listed if not row["dir"]]
        if any(row["size"] > MAX_MEMBER_BYTES for row in files) or sum(row["size"] for row in files) > MAX_MEMBERS_TOTAL:
            raise PatchJobError("unopenable", "archive unpacks too large")
        needed = sum(row["size"] for row in files)
        if shutil.disk_usage(fetch.folder).free < needed + KEEP_FREE_BYTES:
            raise PatchJobError("space", n=_gigabytes(needed + KEEP_FREE_BYTES))
        unpacked = fetch.folder / "x"
        x_fd = _subdir(fetch.dir_fd, "x", for_user=True)
        fetch.fds.append(x_fd)
        code, _out, err = subprocess_util.run_streamed(
            ["7z", "x", "-y", "-p", "-bsp1", f"-o{unpacked}", str(path)],
            cancel=fetch.cancel, as_data_owner=True,
            on_line=lambda line: self._seven_zip_progress(fetch, line, len(files)),
        )
        if fetch.cancel.is_set():
            raise PatchJobError("canceled")
        if code not in (0, 1):
            raise PatchJobError("unopenable", err.strip()[-200:])
        found = []
        for row in files:
            relative = PurePosixPath(row["name"].replace("\\", "/"))
            try:
                member_fd = _walk_open(x_fd, relative)
            except OSError:
                continue
            with os.fdopen(member_fd, "rb") as reader:
                kind = rom_patcher.sniff(reader.read(16))
                if kind not in rom_patcher.APPLICABLE:
                    continue
                name = f"patch-{row['index']}"
                reader.seek(0)
                fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o644,
                             dir_fd=_held(fetch.dir_fd))
                left = min(row["size"], MAX_MEMBER_BYTES)
                with os.fdopen(fd, "wb") as out:
                    while left > 0:
                        if fetch.cancel.is_set():
                            raise PatchJobError("canceled")
                        block = reader.read(min(rom_patcher.CHUNK, left))
                        if not block:
                            break
                        out.write(block)
                        left -= len(block)
            found.append({"id": str(row["index"]), "name": relative.name,
                          "folder": str(relative.parent).strip("."), "kind": kind, "path": fetch.pinned / name})
        return found

    def _seven_zip_progress(self, fetch, line: str, members: int) -> None:
        match = re.match(r"\s*(\d{1,3})%", line)
        if match is None:
            return
        pct = min(100, int(match.group(1)))
        fetch.step = "unpack"
        fetch.pct = pct
        fetch.detail = {"n": members * pct // 100, "m": members}
        self._emit_fetch(fetch, throttle=True)

    def _probe(self, fetch, path: str) -> dict:
        try:
            st = os.stat(path)
        except OSError:
            return {}
        identity = (path, st.st_size, st.st_mtime_ns)
        if identity in fetch.fits:
            return fetch.fits[identity]
        fits = {}
        source = self._probe_source(fetch, path, st)
        if source is not None:
            fits = self._probe_options(fetch, source)
        fetch.fits[identity] = fits
        return fits

    def _probe_source(self, fetch, path: str, st):
        suffix = Path(path).suffix.lower()
        if suffix in DISC_SUFFIXES and not _cart_image(suffix, fetch.console_id):
            return None
        if suffix not in ARCHIVE_SUFFIXES:
            return path if stat.S_ISREG(st.st_mode) else None
        cached = fetch.sources.get((path, st.st_size, st.st_mtime_ns))
        if cached is not None:
            return cached
        fetch.src_count += 1
        name = f"src-{fetch.src_count}"
        try:
            into_fd = _subdir(fetch.dir_fd, name)
        except OSError:
            return None
        fetch.fds.append(into_fd)
        try:
            member = self._unpack_member(path, fetch.console_id, fetch.folder / name, into_fd, fetch.cancel)
        except (OSError, InterruptedError, PatchJobError) as exc:
            decky.logger.info("patch: couldn't unpack %s to probe it (%s)", Path(path).name, exc)
            return None
        if member is not None:
            fetch.sources[(path, st.st_size, st.st_mtime_ns)] = member
        return member

    def _unpack_member(self, path, console_id, into: Path, into_fd: int, cancel):
        x_fd = _subdir(into_fd, "x", for_user=True)
        os.close(x_fd)
        extracted = self._cheevo_check.extract_rom_member(path, console_id, into, cancel)
        if extracted is None:
            return None
        relative = PurePosixPath(os.path.relpath(extracted, into))
        return _walk_open(into_fd, relative), relative.name

    def _probe_options(self, fetch, source) -> dict:
        fits = {}
        applies = 0
        try:
            os.close(_subdir(fetch.dir_fd, "probe"))
        except FileExistsError:
            pass
        folder = fetch.pinned / "probe"
        if isinstance(source, str):
            fd = _open_checked(source)
            suffix = Path(source).suffix.lower()
        else:
            fd = os.dup(source[0])
            suffix = Path(source[1]).suffix.lower()
        try:
            size = os.fstat(fd).st_size
            for option in fetch.options:
                if fetch.cancel.is_set():
                    break
                if len(option["members"]) != 1:
                    continue
                member = fetch.members[option["members"][0]]
                kind = member["kind"]
                try:
                    cheap = rom_patcher.fits(kind, member["path"], fd) if kind in (rom_patcher.UPS, rom_patcher.BPS) else None
                except rom_patcher.PatchError:
                    fits[option["id"]] = False
                    continue
                if cheap is False:
                    fits[option["id"]] = False
                    continue
                if size > PROBE_SOURCE_BYTES or applies >= MAX_PROBES:
                    continue
                applies += 1
                out = folder / f"probe-{secrets.token_hex(4)}{suffix}"
                try:
                    digest = self._apply_variants(fetch.console_id, kind, member["path"], out,
                                                  fetch.target_md5, fetch.cancel, None, fd)
                except rom_patcher.PatchError:
                    digest = ""
                finally:
                    _unlink_quietly(out)
                fits[option["id"]] = digest == fetch.target_md5
        finally:
            os.close(fd)
        return fits

    def _default(self, fetch, fits: dict, path: str) -> str:
        if not fetch.options:
            return ""
        proven = [option for option in fetch.options if fits.get(option["id"]) is True]
        if proven:
            return proven[0]["id"]
        candidates = [option for option in fetch.options if fits.get(option["id"]) is not False] or fetch.options
        tracked_source = Path(path).suffix.lower() in (".gdi", ".chd") or _tracked_cue(path)
        best = max(candidates, key=lambda option: (
            _option_score(option, fetch.target_name, tracked_source),
            -fetch.options.index(option),
        ))
        return best["id"]

    def _job_run(self, job) -> None:
        outcome = None
        try:
            outcome = self._make(job)
        except _Stopped:
            outcome = None
        except PatchJobError as exc:
            if job.cancel.is_set():
                outcome = None
            else:
                decky.logger.warning("patch: job failed (%s: %s)", exc.code, exc)
                outcome = {"ok": False, "code": exc.code, **exc.extra}
        except rom_patcher.PatchError as exc:
            if exc.code == "stopped" or job.cancel.is_set():
                outcome = None
            else:
                decky.logger.warning("patch: the patch didn't apply (%s: %s)", exc.code, exc)
                outcome = {"ok": False, "code": _patch_error_code(exc)}
        except OSError as exc:
            if job.cancel.is_set():
                outcome = None
            else:
                decky.logger.warning("patch: job failed (%s: %s)", type(exc).__name__, exc)
                if exc.errno in _NO_SPACE:
                    outcome = {"ok": False, "code": "space", "n": job.need_gb}
                elif exc.errno == errno.EIO:
                    outcome = {"ok": False, "code": "changed"}
                elif exc.errno == errno.EROFS:
                    outcome = {"ok": False, "code": "read_only"}
                else:
                    outcome = {"ok": False, "code": "bad_dest"}
        except Exception as exc:
            if job.cancel.is_set():
                outcome = None
            else:
                decky.logger.exception("patch: job crashed (%s)", type(exc).__name__)
                outcome = {"ok": False, "code": "save_failed" if job.step == "save" else "crashed"}
        finally:
            self._finish_job(job, outcome)

    def _finish_job(self, job, outcome) -> None:
        try:
            if job.pinned is not None:
                with self._pins_lock:
                    self._pins.pop(str(job.pinned), None)
            for fd in (*job.fds, job.source_fd, job.dest_fd, job.member_fd, job.dir_fd):
                if fd is not None:
                    try:
                        os.close(fd)
                    except OSError:
                        pass
            if job.partial is not None:
                try:
                    self._drop_partial(job.partial)
                except Exception as exc:
                    decky.logger.error("patch: removing a partial copy failed (%s: %s)", type(exc).__name__, exc)
            try:
                shutil.rmtree(f"job-{job.id}", dir_fd=job.fetch.dir_fd)
            except OSError:
                pass
        except Exception as exc:
            decky.logger.error("patch: cleaning up after the job failed (%s: %s)", type(exc).__name__, exc)
        finally:
            fetch = job.fetch
            self._last_emit.pop(job.id, None)
            with self._lock:
                self._job = None
                fetch.committed = False
                fetch.outcome = outcome or {"stopped": True}
                fetch.outcome_job = job.id
                fetch.expires = time.monotonic() + FETCH_TTL_SECONDS
            try:
                if outcome is not None:
                    try:
                        self._notify(fetch, outcome)
                    except Exception as exc:
                        decky.logger.error("patch: the finished card failed (%s: %s)", type(exc).__name__, exc)
                self._emit({"key": fetch.key, "job": job.id, "step": "done", "outcome": fetch.outcome,
                            "gameId": fetch.game_id, "targetMd5": fetch.target_md5})
            finally:
                self._release_use(fetch)

    def _make(self, job) -> dict:
        fetch = job.fetch
        console_id = fetch.console_id
        dest_real, mount = self._check_destination(job.dest_dir)
        source_path = self._check_source(job.file_path)
        job.dest_real = dest_real
        job.dest_fd = open_dir(dest_real, trusted=Path("/"))
        if _mount_id(job.dest_fd) != mount["id"]:
            raise PatchJobError("bad_dest", "the folder isn't on the mount the mount table names")
        job.source_fd = _open_checked(source_path)
        st = os.fstat(job.source_fd)
        identity = (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns)
        suffix = Path(source_path).suffix.lower()
        if suffix == ".wbfs":
            raise PatchJobError("wbfs")
        job.dir_fd = _subdir(fetch.dir_fd, f"job-{job.id}")
        job.pinned = self._pin(job.dir_fd, job.folder)
        cart_image = _cart_image(suffix, console_id)
        if suffix in DISC_SOURCES and not cart_image:
            return self._make_disc(job, source_path, identity, mount, dest_real)
        if suffix in DISC_SUFFIXES and not cart_image:
            raise PatchJobError("cant_patch", f"{suffix} can't be patched")
        if len(job.option["members"]) != 1:
            raise PatchJobError("cant_patch", "a track set needs a disc")
        member = fetch.members[job.option["members"][0]]
        save_zip = job.save_as and console_id in ZIP_SYSTEMS
        steps = ["apply", "check", "zip", "save"] if save_zip else ["apply", "check", "save"]
        if suffix in ARCHIVE_SUFFIXES:
            steps.insert(0, "extract")
        job.steps = steps

        work_fd = job.source_fd
        extension = suffix
        if suffix in ARCHIVE_SUFFIXES:
            self._step(job, "extract")
            into_fd = _subdir(job.dir_fd, "src")
            try:
                unpacked = self._unpack_member(source_path, console_id, job.folder / "src", into_fd, job.cancel)
            except InterruptedError as exc:
                raise _Stopped() from exc
            except OSError as exc:
                if job.cancel.is_set():
                    raise _Stopped() from exc
                raise PatchJobError("cant_patch", str(exc)) from exc
            finally:
                os.close(into_fd)
            if unpacked is None:
                raise PatchJobError("several_roms")
            work_fd, member_name = unpacked
            job.member_fd = work_fd
            self._check_unchanged(job, source_path, identity)
            extension = Path(member_name).suffix.lower()

        source_size = os.fstat(work_fd).st_size
        total = rom_patcher.target_size(member["kind"], member["path"], source_size)
        total = min(total, rom_patcher.output_limit(source_size))
        self._check_space(job, mount, temp=total * 2 if save_zip else total, dest=total, largest=total)

        rom_name = _output_name(fetch.target_name, member["name"], extension)
        stem, _extension = _split_name(rom_name)
        name = stem + ".zip" if save_zip else rom_name
        found = _already_here(job, [rom_name, *(stem + ending for ending in ARCHIVE_SUFFIXES)], identity, source_path)
        if found:
            return self._already(job, found)
        name, already = self._free_name(job, name, identity, console_id)
        if already:
            return self._already(job, name)

        self._step(job, "apply", total=total)
        built = job.pinned / f"built{extension}"
        digest = self._apply_variants(
            console_id, member["kind"], member["path"], built, fetch.target_md5, job.cancel,
            lambda done: self._progress(job, done, total), work_fd,
        )
        self._step(job, "check")
        if digest == "":
            raise PatchJobError("check_failed")
        if digest != fetch.target_md5:
            raise PatchJobError("mismatch")
        self._check_unchanged(job, source_path, identity)
        if save_zip:
            built = self._zip_copy(job, built, rom_name, console_id)

        self._step(job, "save", total=os.stat(built).st_size)
        final = self._place(job, job.dir_fd, built.name, name, mount)
        st = os.stat(final, dir_fd=job.dest_fd, follow_symlinks=False)
        try:
            self._check_unchanged(job, source_path, identity)
        except BaseException:
            try:
                _unlink_matching(job.dest_fd, {"name": final, "dev": st.st_dev, "ino": st.st_ino})
            except OSError as exc:
                decky.logger.warning("patch: couldn't remove %s (%s)", final, exc)
            raise
        final_path = str(Path(dest_real) / final)
        self._remember_hash(final_path, console_id, fetch.target_md5)
        note = self._register(job, [final_path], console_id)
        outcome = {"ok": True, "name": final, "folder": job.dest_dir, "note": note}
        if job.m3u:
            outcome.update(self._write_m3u(job, final))
        return outcome

    def _make_disc(self, job, source_path: str, identity, mount, dest_real: str) -> dict:
        fetch = job.fetch
        console_id = fetch.console_id
        suffix = Path(source_path).suffix.lower()
        members = [fetch.members[member_id] for member_id in job.option["members"]]
        chdman = self._cheevo_check.chdman_path()
        save_chd = job.save_as and chdman is not None and console_id not in DOLPHIN_SYSTEMS and (
            suffix == ".chd" or console_id in CHD_SYSTEMS)
        save_rvz = job.save_as and console_id in DOLPHIN_SYSTEMS
        if suffix in DOLPHIN_SOURCES and console_id not in DOLPHIN_SYSTEMS:
            raise PatchJobError("cant_patch", "a GameCube or Wii file for another system")
        if (suffix in DOLPHIN_SOURCES or save_rvz) and not self._cheevo_check.dolphin_installed():
            raise PatchJobError("cant_patch", "Dolphin isn't installed")
        steps = (["extract"] if suffix == ".chd" or suffix in DOLPHIN_SOURCES else []) + ["apply", "check"]
        if save_chd:
            steps += ["convert_chd", "check_chd"]
        if save_rvz:
            steps += ["convert_rvz", "check_rvz"]
        job.steps = steps + ["save"]
        self._step(job, job.steps[0], total=None)

        stem = _output_name(fetch.target_name, members[0]["name"], "")
        found = _already_here(job, [stem + ending for ending in DISC_SUFFIXES + ARCHIVE_SUFFIXES if ending != ".m3u"],
                              identity, source_path)
        if found:
            return self._already(job, found)
        early = None
        if suffix in DOLPHIN_SOURCES:
            shape = {"kind": "image", "tracks": [{"ext": ".iso", "number": 1}]}

            def early_names(base):
                return _disc_names(shape, base, "rvz" if save_rvz else None)

            early, already = self._free_base(job, stem, early_names, identity, console_id)
            if already:
                return self._already(job, early_names(early)["row"])

        disc = self._disc_layout(job, source_path, suffix, chdman)
        self._check_unchanged(job, source_path, identity)
        assigned = self._assign_patches(disc, members)
        if save_chd and disc["kind"] == "image" and (disc["image_ext"] != ".iso" or console_id not in DVD_SYSTEMS):
            save_chd = False
            job.steps = [step for step in job.steps if step not in ("convert_chd", "check_chd")]

        container = "chd" if save_chd else "rvz" if save_rvz else None

        def names(base):
            return _disc_names(disc, base, container)

        base, already = (early, False) if early is not None else self._free_base(job, stem, names, identity, console_id)
        if already:
            return self._already(job, names(base)["row"])
        plan = names(base)

        sizes = []
        for index, track in enumerate(disc["tracks"]):
            member = assigned.get(index)
            size = track["size"]
            sizes.append(min(rom_patcher.target_size(member["kind"], member["path"], size),
                             rom_patcher.output_limit(size)) if member else size)
        total = sum(sizes)
        packed_source = suffix == ".chd"
        packed = os.fstat(job.source_fd).st_size if packed_source else total
        held = sum(track["size"] for track in disc["tracks"]) if "scratch" in disc else 0
        if save_chd or save_rvz:
            self._check_space(job, mount, temp=max(total, total + packed - held), dest=packed,
                              largest=packed if packed_source else 0, held=held)
        else:
            self._check_space(job, mount, temp=total, dest=total, largest=max(sizes), held=held)

        out_fd = _subdir(job.dir_fd, "out")
        job.fds.append(out_fd)
        self._step(job, "apply", total=total)
        done = 0
        for index, track in enumerate(disc["tracks"]):
            member = assigned.get(index)
            name = plan["tracks"][index]
            fd = os.open(name, os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o644, dir_fd=out_fd)
            chown_to_data_owner(fd)
            with os.fdopen(fd, "w+b") as out:
                start = done
                if member:
                    rom_patcher.apply(member["kind"], member["path"], track["fd"], out,
                                      lambda written, at=start: self._progress(job, at + written, total), job.cancel.is_set)
                    out.flush()
                    done = start + os.fstat(out.fileno()).st_size
                else:
                    done = _copy_fd(track["fd"], out, job, start, total, self._progress)
        if disc["kind"] != "image":
            sheet = _rewrite_sheet(disc, plan["tracks"]).encode("utf-8")
            fd = os.open(plan["sheet"], os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o644,
                         dir_fd=out_fd)
            chown_to_data_owner(fd)
            with os.fdopen(fd, "wb") as out:
                out.write(sheet)
        self._check_unchanged(job, source_path, identity)
        _drop_scratch(job, disc)

        self._step(job, "check")
        hashed = job.folder / "out" / (plan["sheet"] if disc["kind"] != "image" else plan["tracks"][0])
        digest = self._ra_hash(hashed, console_id, job.cancel)
        if digest == "":
            raise PatchJobError("check_failed")
        if digest != fetch.target_md5:
            raise PatchJobError("mismatch")

        if save_chd:
            self._step(job, "convert_chd", total=None)
            chd_fd = _subdir(job.dir_fd, "chd", for_user=True)
            job.fds.append(chd_fd)
            made = job.folder / "chd" / plan["chd"]
            command = "createdvd" if disc["kind"] == "image" or disc.get("tag") == "dvd" else "createcd"
            argv = [str(chdman), command, "-i", str(hashed), "-o", str(made)]
            if command == "createdvd" and disc.get("hunk") and disc["hunk"] != 4096:
                argv += ["-hs", str(disc["hunk"])]
            self._chdman(job, argv, "Compressing")
            self._step(job, "check_chd")
            digest = self._ra_hash(made, console_id, job.cancel)
            if digest == "":
                raise PatchJobError("check_failed")
            if digest != fetch.target_md5:
                raise PatchJobError("mismatch")
            placing = [(chd_fd, plan["chd"])]
        elif save_rvz:
            self._step(job, "convert_rvz", total=None)
            dolphin_fd = self._dolphin_folder(job)
            made = job.folder / "dolphin" / plan["chd"]
            self._dolphin(job, ["convert", "-u", str(job.folder / "dolphin" / "udir"), "-i", str(hashed), "-o", str(made),
                                *RVZ_OPTIONS], watch=_read_progress(job, str(hashed), total, self._emit_job))
            self._step(job, "check_rvz")
            digest = self._rchash(job, made)
            if digest == "":
                raise PatchJobError("check_failed")
            if digest != fetch.target_md5:
                raise PatchJobError("mismatch")
            placing = [(dolphin_fd, plan["chd"])]
        else:
            placing = [(out_fd, name) for name in plan["tracks"]]
            if disc["kind"] != "image":
                placing.append((out_fd, plan["sheet"]))
        self._check_unchanged(job, source_path, identity)

        self._step(job, "save")
        exact = len(placing) > 1
        placed = []
        try:
            for src_fd, name in placing:
                final = self._place(job, src_fd, name, name, mount, exact)
                st = os.stat(final, dir_fd=job.dest_fd, follow_symlinks=False)
                placed.append({"name": final, "dev": st.st_dev, "ino": st.st_ino})
            self._check_unchanged(job, source_path, identity)
        except BaseException:
            for row in placed:
                try:
                    _unlink_matching(job.dest_fd, row)
                except OSError as exc:
                    decky.logger.warning("patch: couldn't remove %s (%s)", row["name"], exc)
            raise
        final = placed[-1]["name"]
        final_path = str(Path(dest_real) / final)
        self._remember_hash(final_path, console_id, fetch.target_md5)
        note = self._register(job, [str(Path(dest_real) / row["name"]) for row in reversed(placed)], console_id)
        outcome = {"ok": True, "name": final, "folder": job.dest_dir, "note": note}
        if job.m3u:
            outcome.update(self._write_m3u(job, final))
        return outcome

    def _disc_layout(self, job, source_path: str, suffix: str, chdman) -> dict:
        if suffix == ".chd":
            return self._unpack_chd(job, source_path, chdman)
        if suffix in DOLPHIN_SOURCES:
            return self._unpack_dolphin(job, source_path)
        if suffix in (".cue", ".gdi"):
            text = _read_sheet(job.source_fd)
            return _sheet_layout(text, suffix, os.path.dirname(source_path), job, extracted=0)
        if suffix in (".bin", ".img"):
            claimed = _claiming_cue(source_path)
            if claimed is not None:
                fd = _open_checked(claimed)
                try:
                    text = _read_sheet(fd)
                finally:
                    os.close(fd)
                return _sheet_layout(text, ".cue", os.path.dirname(claimed), job, extracted=0)
        size = os.fstat(job.source_fd).st_size
        return {"kind": "image", "image_ext": suffix, "extracted": 0,
                "tracks": [{"fd": job.source_fd, "size": size, "number": 1, "ext": suffix}]}

    def _unpack_chd(self, job, source_path: str, chdman) -> dict:
        if chdman is None:
            raise PatchJobError("cant_patch", "chdman isn't there")
        tags = chd_reader.shape_tags(f"/proc/self/fd/{job.source_fd}")
        header = os.pread(job.source_fd, 124, 0)
        if b"DVD " in tags:
            tag = "dvd"
        elif tags & {b"CHT2", b"CHTR"}:
            tag = "cd"
        elif b"CHGD" in tags:
            tag = "gd"
        else:
            raise PatchJobError("cant_patch", "a CHD this can't read")
        hunk = struct.unpack(">I", header[56:60])[0] if len(header) >= 60 else 0
        logical = struct.unpack(">Q", header[32:40])[0] if len(header) >= 40 else 0
        extracted = logical if tag == "dvd" else logical * 2352 // 2448
        self._check_temp_space(job, extracted)
        disc_fd = _subdir(job.dir_fd, "disc", for_user=True)
        job.fds.append(disc_fd)
        self._step(job, "extract", total=None)
        folder = job.folder / "disc"
        if tag == "dvd":
            self._chdman(job, [str(chdman), "extractdvd", "-i", source_path, "-o", str(folder / "disc.iso")], "Extracting")
            fd = _tool_output(disc_fd, PurePosixPath("disc.iso"))
            job.fds.append(fd)
            return {"kind": "image", "image_ext": ".iso", "tag": tag, "hunk": hunk, "extracted": extracted,
                    "tracks": [{"fd": fd, "size": os.fstat(fd).st_size, "number": 1, "ext": ".iso"}],
                    "scratch": (disc_fd, ["disc.iso"])}
        sheet = "disc.cue" if tag == "cd" else "disc.gdi"
        argv = [str(chdman), "extractcd", "-i", source_path, "-o", str(folder / sheet)]
        if tag == "cd":
            argv.append("-sb")
        self._chdman(job, argv, "Extracting")
        fd = _tool_output(disc_fd, PurePosixPath(sheet))
        try:
            text = _read_sheet(fd)
        finally:
            os.close(fd)
        layout = _sheet_layout(text, Path(sheet).suffix, None, job, extracted=extracted, held=disc_fd)
        layout.update({"tag": tag, "hunk": hunk, "scratch": (disc_fd, [sheet] + [track["name"] for track in layout["tracks"]])})
        return layout

    def _dolphin_folder(self, job) -> int:
        if job.dolphin_fd is None:
            job.dolphin_fd = _subdir(job.dir_fd, "dolphin", for_user=True)
            job.fds.append(job.dolphin_fd)
        return job.dolphin_fd

    def _unpack_dolphin(self, job, source_path: str) -> dict:
        header = os.pread(job.source_fd, 0x2C, 0)
        iso_size = 0
        if len(header) == 0x2C and header[:4] in (b"RVZ\x01", b"WIA\x01"):
            iso_size = struct.unpack(">Q", header[0x24:0x2C])[0]
        elif len(header) == 0x2C and header[:4] == b"\x01\xc0\x0b\xb1":
            iso_size = struct.unpack("<Q", header[0x10:0x18])[0]
        if iso_size > WII_DUAL_LAYER:
            iso_size = 0
        self._check_temp_space(job, iso_size or WII_DUAL_LAYER)
        dolphin_fd = self._dolphin_folder(job)
        self._step(job, "extract", total=None)
        iso = job.folder / "dolphin" / "disc.iso"
        self._dolphin(job, ["convert", "-u", str(job.folder / "dolphin" / "udir"), "-i", source_path, "-o", str(iso),
                            "-f", "iso"], watch=_size_progress(job, dolphin_fd, "disc.iso", iso_size, self._emit_job))
        fd = _tool_output(dolphin_fd, PurePosixPath("disc.iso"))
        job.fds.append(fd)
        size = os.fstat(fd).st_size
        return {"kind": "image", "image_ext": ".iso", "extracted": size,
                "tracks": [{"fd": fd, "size": size, "number": 1, "ext": ".iso"}],
                "scratch": (dolphin_fd, ["disc.iso"])}

    def _dolphin(self, job, args, watch=None, read=None) -> str:
        grants = [f"--filesystem={_flatpak_path(job.folder)}"] + ([f"--filesystem={_flatpak_path(read)}:ro"] if read else [])
        argv = ["flatpak", "run", "--die-with-parent", *grants, "--command=dolphin-tool", DOLPHIN_FLATPAK_APP_ID, *args]
        code, out, err = subprocess_util.run_streamed(
            argv, cancel=job.cancel, watch=watch, env=self._cheevo_check.deck_env(), as_data_owner=True,
            die_with_parent=False,
        )
        if job.cancel.is_set():
            raise _Stopped()
        if code != 0:
            raise self._tool_failed(job, f"dolphin-tool {args[0]}", code, err)
        job.pct = 100
        self._emit_job(job)
        return out

    def _rchash(self, job, path: Path) -> str:
        try:
            out = self._dolphin(job, ["verify", "-u", str(job.folder / "dolphin" / "udir"), "-a", "rchash", "-i", str(path)],
                                watch=_read_progress(job, str(path), 0, self._emit_job),
                                read=None if path.is_relative_to(job.folder) else path.parent)
        except PatchJobError:
            return ""
        for line in out.splitlines():
            digest = line.strip().lower()
            if _MD5.fullmatch(digest):
                return digest
        return ""

    def _chdman(self, job, argv, word: str) -> None:
        def line(text):
            match = _CHDMAN_PROGRESS.match(text)
            if match and match.group(1) == word:
                job.pct = min(99, int(float(match.group(2))))
                self._emit_job(job, throttle=True)
        code, _out, err = subprocess_util.run_streamed(argv, cancel=job.cancel, on_line=line, as_data_owner=True)
        if job.cancel.is_set():
            raise _Stopped()
        if code != 0:
            raise self._tool_failed(job, f"chdman {argv[1]}", code, err)
        job.pct = 100
        self._emit_job(job)

    def _assign_patches(self, disc, members) -> dict:
        tracks = disc["tracks"]
        by_number = {track["number"]: index for index, track in enumerate(tracks)}
        if len(members) > 1:
            assigned = {}
            for member in members:
                number, _rest = _track_of(member["name"])
                if number not in by_number:
                    raise PatchJobError("mismatch", f"no track {number}")
                index = by_number[number]
                if rom_patcher.fits(member["kind"], member["path"], tracks[index]["fd"]) is False:
                    raise PatchJobError("mismatch", f"track {number} isn't the one the patch was made for")
                assigned[index] = member
            return assigned
        member = members[0]
        number, _rest = _track_of(member["name"])
        if number is None and member["kind"] == rom_patcher.VCDIFF:
            found = _APP_TRACK.search(rom_patcher.vcdiff_app_header(member["path"]))
            number = int(found.group(1)) if found else None
        first = by_number.get(number if number is not None else 1, 0)
        order = [first] + [index for index in range(len(tracks)) if index != first]
        for index in order:
            if rom_patcher.fits(member["kind"], member["path"], tracks[index]["fd"]) is not False:
                return {index: member}
        raise PatchJobError("mismatch", "no track fits")

    def _free_base(self, job, stem: str, names, identity, console_id: int):
        for number in range(1, 100):
            base = stem if number == 1 else f"{stem} ({number})"
            plan = names(base)
            taken = []
            for name in plan["all"]:
                try:
                    taken.append((name, os.stat(name, dir_fd=job.dest_fd, follow_symlinks=False)))
                except FileNotFoundError:
                    pass
            if not taken:
                return base, False
            row = dict(taken).get(plan["row"])
            if row is not None and stat.S_ISREG(row.st_mode) and (row.st_dev, row.st_ino) != identity[:2]:
                if self._hash_existing(job, Path(job.dest_real) / plan["row"], console_id) == job.fetch.target_md5:
                    return base, True
        raise PatchJobError("bad_dest", "no free name")

    def _hash_existing(self, job, path: Path, console_id: int) -> str:
        if path.suffix.lower() not in DOLPHIN_SOURCES:
            return self._ra_hash(path, console_id, job.cancel)
        cached = self._cheevo_check.cached_room_hash(str(path), console_id)
        if cached:
            return cached
        self._dolphin_folder(job)
        self._step(job, "check")
        return self._rchash(job, path)

    def _apply_variants(self, console_id, kind, patch_path, out: Path, target_md5, cancel, progress, fd) -> str:
        digest = self._apply_and_hash(console_id, kind, patch_path, out, cancel, progress, fd)
        if digest == target_md5 or console_id != SNES_CONSOLE_ID or kind != rom_patcher.IPS:
            return digest
        size = os.fstat(fd).st_size
        if size > PROBE_SOURCE_BYTES:
            return digest
        data = os.pread(fd, size, 0)
        variant = out.with_name(f"{out.stem}-variant{out.suffix}")
        try:
            data = data[SNES_HEADER:] if size % 1024 == SNES_HEADER else bytes(SNES_HEADER) + data
            _write_new(variant, data)
            _unlink_quietly(out)
            variant_fd = os.open(variant, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC)
            try:
                other = self._apply_and_hash(console_id, kind, patch_path, out, cancel, progress, variant_fd)
            finally:
                os.close(variant_fd)
        finally:
            _unlink_quietly(variant)
        return other if other == target_md5 else digest

    def _apply_and_hash(self, console_id, kind, patch_path, out: Path, cancel, progress, fd) -> str:
        with _new_file(out) as handle:
            rom_patcher.apply(kind, patch_path, fd, handle, progress, cancel.is_set)
        if cancel.is_set():
            raise _Stopped()
        return self._ra_hash(out, console_id, cancel)

    def _ra_hash(self, path: Path, console_id: int, cancel) -> str:
        hasher = self._cheevo_check.hasher_path()
        if hasher is None:
            return ""
        code, out, err = subprocess_util.run_streamed(
            [str(hasher), str(console_id), self._tool_path(path)], cancel=cancel, as_data_owner=True,
            timeout=HASH_TIMEOUT_SECONDS,
        )
        if cancel.is_set():
            raise _Stopped()
        digest = out.strip().split()[0].lower() if out.strip() else ""
        if code != 0 or not _MD5.fullmatch(digest):
            decky.logger.warning("patch: RAHasher gave nothing for %s (%s)", path.name, err.strip()[-200:])
            return ""
        return digest

    def _hash_in_place(self, path, console_id) -> str:
        return self._ra_hash(Path(path), console_id, threading.Event())

    def _register(self, job, paths: list, console_id: int) -> str:
        try:
            status = self._cheevo_check.add_result_file(paths, job.fetch.target_md5, console_id,
                                                        self._hash_in_place)
        except Exception as exc:
            decky.logger.warning("patch: couldn't add the copy to the results (%s: %s)", type(exc).__name__, exc)
            return "skipped"
        decky.logger.info("patch: results quick-add %s", status)
        return status

    def _check_destination(self, folder: str, writable: bool = True):
        if not folder or not os.path.isabs(folder):
            raise PatchJobError("bad_dest", "not an absolute path")
        rows = _mountinfo()
        resolved, hits_autofs = _resolve_without_automount(folder, rows)
        verdict, mount = _mount_verdict(resolved, rows, self._share_mounted)
        if verdict == "share" or hits_autofs:
            raise PatchJobError("share", resolved)
        if verdict != "ok":
            raise PatchJobError("bad_dest", f"{resolved}: {verdict}")
        real = os.path.realpath(resolved)
        if not os.path.isdir(real) or not self._allowed(real):
            raise PatchJobError("bad_dest", real)
        mount = _mount_for(real, rows) or mount
        if writable and not _user_can_write(real):
            raise PatchJobError("read_only", f"{real} isn't writable")
        return real, mount

    def m3u_plan(self, folder, console_id, target_name, disc_set) -> dict:
        try:
            real, _mount = self._check_destination(str(folder or ""), writable=False)
        except PatchJobError:
            return {"m3u": None}
        plan = _m3u_plan(real, to_int(console_id, 0), str(target_name or ""), disc_set)
        if plan is None:
            return {"m3u": None}
        parent = os.path.dirname(real)
        usable = parent != real and self._allowed(parent) and _user_can_write(parent)
        return {"m3u": {
            "name": plan["name"],
            "suggest": not plan["single"] and to_int(console_id, 0) not in M3U_ASKED_ONLY,
            "here": os.path.lexists(os.path.join(real, plan["name"])),
            "parent": parent if usable else "",
            "parentHas": usable and os.path.lexists(os.path.join(parent, plan["name"])),
        }}

    def _already(self, job, name: str) -> dict:
        outcome = {"ok": True, "already": True, "name": name, "folder": job.dest_dir}
        if job.m3u:
            stem = Path(name).stem
            entry = name if Path(name).suffix.lower() in M3U_ENTRIES else next(
                (stem + ending for ending in M3U_ENTRIES if os.path.isfile(os.path.join(job.dest_real, stem + ending))), name)
            outcome.update(self._write_m3u(job, entry))
        return outcome

    def _write_m3u(self, job, own_name: str) -> dict:
        plan = _m3u_plan(job.dest_real, job.fetch.console_id, job.fetch.target_name, job.m3u["discs"])
        if plan is None:
            return {"m3uFailed": True}
        files = {**plan["files"], plan["own"]: own_name}
        up = job.m3u["up"]
        where = os.path.dirname(job.dest_real) if up else job.dest_real
        prefix = os.path.basename(job.dest_real) + "/" if up else ""
        lines = [prefix + files[position] for position in sorted(files)]
        try:
            if not self._allowed(where) or not _user_can_write(where):
                raise OSError(f"{where} isn't writable")
            folder_fd = open_dir(where, trusted=Path("/"))
            try:
                fd = os.open(plan["name"], os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o644,
                             dir_fd=folder_fd)
                try:
                    chown_to_data_owner(fd)
                    with os.fdopen(fd, "w", encoding="utf-8") as out:
                        out.write("\n".join(lines) + "\n")
                except OSError:
                    os.unlink(plan["name"], dir_fd=folder_fd)
                    raise
            finally:
                os.close(folder_fd)
        except FileExistsError:
            return {"m3uExists": True}
        except OSError as exc:
            decky.logger.warning("patch: couldn't write %s (%s)", plan["name"], exc)
            return {"m3uFailed": True}
        decky.logger.info("patch: wrote %s with %d discs", os.path.join(where, plan["name"]), len(lines))
        return {"m3u": plan["name"]}

    def dest_state(self, folder) -> dict:
        try:
            real, _mount = self._check_destination(str(folder or ""), writable=False)
        except PatchJobError:
            return {"writable": None}
        return {"writable": _user_can_write(real)}

    def make_writable(self, folder) -> dict:
        if child_owner() is None:
            return {"ok": False}
        try:
            real, _mount = self._check_destination(str(folder or ""), writable=False)
        except PatchJobError as exc:
            return {"ok": False, "error": exc.code}
        code, _out, err = subprocess_util.run_command(["/usr/bin/chmod", "u+w", real], timeout=30, as_data_owner=True)
        if code != 0 or not _user_can_write(real):
            decky.logger.warning("patch: couldn't make %s writable (%s)", real, err.strip()[-200:])
            return {"ok": False}
        decky.logger.info("patch: made %s writable", real)
        return {"ok": True}

    def _check_source(self, path: str) -> str:
        if not path or not os.path.isabs(path):
            raise PatchJobError("cant_patch", "not an absolute path")
        rows = _mountinfo()
        resolved, hits_autofs = _resolve_without_automount(path, rows)
        verdict, _mount = _mount_verdict(resolved, rows, self._share_mounted)
        if verdict == "share" or hits_autofs:
            raise PatchJobError("share", resolved)
        real = os.path.realpath(resolved)
        if not os.path.isfile(real) or any(_within(real, own) for own in self._own_dirs):
            raise PatchJobError("cant_patch", real)
        if real.endswith((PARTIAL_SUFFIX, ".cheevodeck-tmp", ".cheevodeck-download")):
            raise PatchJobError("cant_patch", real)
        if not self._cheevo_check.user_can_read(Path(real)):
            raise PatchJobError("cant_patch", f"{real} isn't readable")
        return real

    def _allowed(self, real: str) -> bool:
        if any(_within(real, own) for own in self._own_dirs):
            return False
        home = os.path.realpath(self._user_home)
        if real == home or _inside(real, home):
            return True
        return any(_inside(real, root) for root in MEDIA_ROOTS)

    def _check_space(self, job, mount, *, temp: int, dest: int, largest: int, held: int = 0) -> None:
        if mount["fstype"] in _FAT32_TYPES and largest > FAT32_MAX_FILE:
            raise PatchJobError("fat32")
        temp_st = os.fstatvfs(job.dir_fd)
        temp_free = temp_st.f_bavail * temp_st.f_frsize
        temp_need = int(temp * SPACE_HEADROOM) + KEEP_FREE_BYTES
        job.need_gb = _gigabytes(temp_need + held)
        if temp_free < temp_need:
            raise PatchJobError("space", n=job.need_gb)
        if os.fstat(job.dest_fd).st_dev != os.fstat(job.dir_fd).st_dev:
            dest_st = os.fstatvfs(job.dest_fd)
            dest_need = int(dest * SPACE_HEADROOM)
            job.need_gb = max(job.need_gb, _gigabytes(dest_need))
            if dest_st.f_bavail * dest_st.f_frsize < dest_need:
                raise PatchJobError("space", n=_gigabytes(dest_need))

    def _check_temp_space(self, job, needed: int) -> None:
        temp_st = os.fstatvfs(job.dir_fd)
        want = int(needed * SPACE_HEADROOM) + KEEP_FREE_BYTES
        job.need_gb = _gigabytes(want)
        if temp_st.f_bavail * temp_st.f_frsize < want:
            raise PatchJobError("space", n=_gigabytes(want))

    def _tool_failed(self, job, what: str, code, err: str):
        temp_st = os.fstatvfs(job.dir_fd)
        if any(words in err for words in _NO_SPACE_WORDS) or temp_st.f_bavail * temp_st.f_frsize < LOW_SPACE_BYTES:
            return PatchJobError("space", f"{what} ran out of space: {err.strip()[-200:]}", n=job.need_gb)
        return PatchJobError("cant_patch", f"{what} failed ({code}): {err.strip()[-200:]}")

    def _check_unchanged(self, job, path: str, identity) -> None:
        try:
            st = os.stat(path)
        except OSError as exc:
            raise PatchJobError("changed", str(exc)) from exc
        if (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns) != identity:
            raise PatchJobError("changed")
        if job.cancel.is_set():
            raise _Stopped()

    def _zip_copy(self, job, built: Path, member: str, console_id: int) -> Path:
        size = os.stat(built).st_size
        self._step(job, "zip", total=size)
        zipped = job.pinned / "built.zip"
        info = zipfile.ZipInfo(member, date_time=time.localtime()[:6])
        info.compress_type = zipfile.ZIP_DEFLATED
        with _new_file(zipped) as handle, zipfile.ZipFile(handle, "w") as archive:
            with open(built, "rb") as reader, archive.open(info, "w") as out:
                done = 0
                while True:
                    if job.cancel.is_set():
                        raise _Stopped()
                    block = reader.read(rom_patcher.CHUNK)
                    if not block:
                        break
                    out.write(block)
                    done += len(block)
                    self._progress(job, done, size)
        if self._ra_hash(zipped, console_id, job.cancel) != job.fetch.target_md5:
            raise PatchJobError("check_failed", "the zipped copy doesn't match")
        _unlink_quietly(built)
        return zipped

    def _free_name(self, job, name: str, identity, console_id: int):
        stem, extension = _split_name(name)
        for number in range(1, 100):
            candidate = name if number == 1 else f"{stem} ({number}){extension}"
            try:
                st = os.stat(candidate, dir_fd=job.dest_fd, follow_symlinks=False)
            except FileNotFoundError:
                return candidate, False
            if (st.st_dev, st.st_ino) == identity[:2] or not stat.S_ISREG(st.st_mode):
                continue
            existing = Path(job.dest_real) / candidate
            if self._ra_hash(existing, console_id, job.cancel) == job.fetch.target_md5:
                return candidate, True
        raise PatchJobError("bad_dest", "no free name")

    def _remember_hash(self, path: str, console_id: int, digest: str) -> None:
        try:
            self._cheevo_check.remember_hash(path, console_id, digest)
        except Exception as exc:
            decky.logger.warning("patch: couldn't cache the copy's hash (%s: %s)", type(exc).__name__, exc)

    def _place(self, job, src_fd: int, src_name: str, name: str, mount, exact: bool = False) -> str:
        src = _tool_output(src_fd, PurePosixPath(src_name))
        try:
            return self._place_from(job, src, src_fd, src_name, name, mount, exact)
        finally:
            os.close(src)

    def _place_from(self, job, src: int, src_fd: int, src_name: str, name: str, mount, exact: bool) -> str:
        if mount["fstype"] in _FAT32_TYPES and os.fstat(src).st_size > FAT32_MAX_FILE:
            raise PatchJobError("fat32")
        if os.fstat(job.dest_fd).st_dev == os.fstat(src_fd).st_dev:
            try:
                final = _link_in(src_fd, src_name, job.dest_fd, name, exact)
                _same_file(job.dest_fd, final, src)
                return final
            except OSError as exc:
                if exc.errno != errno.EXDEV:
                    raise
        staging, staging_dir = self._staging(job, mount)
        partial_name = f".{name}{PARTIAL_SUFFIX}"
        try:
            fd = os.open(partial_name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o644,
                         dir_fd=staging)
            try:
                chown_to_data_owner(fd)
                st = os.fstat(fd)
                job.partial = {"dir": staging_dir, "name": partial_name, "dev": st.st_dev, "ino": st.st_ino,
                               "size": 0, "mtimeNs": st.st_mtime_ns, "fat": mount["fstype"] in _FAT_TYPES}
                self._journal_add(job.partial)
            except BaseException:
                os.close(fd)
                raise
            os.fsync(staging)
            done = 0
            with os.fdopen(os.dup(src), "rb") as reader, os.fdopen(fd, "wb") as out:
                total = os.fstat(reader.fileno()).st_size
                while True:
                    if job.cancel.is_set():
                        raise _Stopped()
                    block = reader.read(rom_patcher.CHUNK)
                    if not block:
                        break
                    out.write(block)
                    done += len(block)
                    self._progress(job, done, total)
                out.flush()
                os.fsync(out.fileno())
            final = _link_in(staging, partial_name, job.dest_fd, name, exact)
            job.partial, row = None, job.partial
            try:
                os.fsync(job.dest_fd)
                self._journal_drop(row)
            except Exception as exc:
                decky.logger.warning("patch: tidying up after placing %s (%s: %s)", final, type(exc).__name__, exc)
            return final
        finally:
            if staging != job.dest_fd:
                os.close(staging)
                for folder in (staging_dir, os.path.dirname(staging_dir)):
                    try:
                        os.rmdir(folder)
                    except OSError:
                        break

    def _staging(self, job, mount):
        root = mount["point"]
        folder = os.path.join(root, STAGING_DIR, job.id)
        try:
            ensure_dir(folder, trusted=Path(root))
            fd = open_dir(folder, trusted=Path(root))
        except OSError:
            return job.dest_fd, os.path.realpath(f"/proc/self/fd/{job.dest_fd}")
        if os.fstat(fd).st_dev != os.fstat(job.dest_fd).st_dev:
            os.close(fd)
            return job.dest_fd, os.path.realpath(f"/proc/self/fd/{job.dest_fd}")
        return fd, os.path.realpath(folder)

    def _drop_partial(self, row) -> None:
        try:
            dir_fd = open_dir(row["dir"], trusted=row["dir"])
        except OSError:
            return
        try:
            _unlink_matching(dir_fd, row)
        finally:
            os.close(dir_fd)
        self._journal_drop(row)
        _remove_staging(row["dir"])

    def _journal_raw(self):
        try:
            fd = os.open(JOURNAL_FILE, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC,
                         dir_fd=self._runtime())
        except OSError:
            return None
        try:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                return None
            with os.fdopen(os.dup(fd), "rb") as handle:
                return json.loads(handle.read(4 * 1024 * 1024).decode("utf-8"))
        except (OSError, ValueError):
            return None
        finally:
            os.close(fd)

    def _journal_read(self) -> list:
        raw = self._journal_raw()
        if not isinstance(raw, dict) or raw.get("v") != JOURNAL_VERSION or not isinstance(raw.get("partials"), list):
            return []
        return [row for row in raw["partials"] if isinstance(row, dict)]

    def _journal_write(self, rows: list) -> None:
        if is_newer_schema(self._journal_raw(), JOURNAL_VERSION, "v"):
            return
        parent = self._runtime()
        temp = JOURNAL_FILE + ".tmp"
        data = json.dumps({"v": JOURNAL_VERSION, "partials": rows}, separators=(",", ":")).encode("utf-8")
        try:
            os.unlink(temp, dir_fd=parent)
        except FileNotFoundError:
            pass
        fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o644, dir_fd=parent)
        try:
            chown_to_data_owner(fd)
            os.write(fd, data)
            os.fsync(fd)
        finally:
            os.close(fd)
        os.replace(temp, JOURNAL_FILE, src_dir_fd=parent, dst_dir_fd=parent)
        os.fsync(parent)

    def _journal_add(self, row) -> None:
        with self._journal_lock:
            rows = self._journal_read()
            rows.append(row)
            self._journal_write(rows)

    def _journal_drop(self, row) -> None:
        with self._journal_lock:
            rows = [other for other in self._journal_read()
                    if (other.get("dir"), other.get("name")) != (row.get("dir"), row.get("name"))]
            self._journal_write(rows)

    def _sweep_partials(self) -> None:
        try:
            with self._journal_lock:
                rows = self._journal_read()
                keep = []
                for row in rows:
                    if self._sweep_one(row):
                        keep.append(row)
                if keep != rows:
                    self._journal_write(keep)
        except Exception as exc:
            decky.logger.warning("patch: partial sweep failed (%s: %s)", type(exc).__name__, exc)

    def _sweep_one(self, row) -> bool:
        name = str(row.get("name") or "")
        folder = str(row.get("dir") or "")
        if not _PARTIAL_NAME.fullmatch(name) or not os.path.isabs(folder):
            return False
        rows = _mountinfo()
        verdict, _mount = _mount_verdict(folder, rows, self._share_mounted)
        if verdict in ("share", "not mounted", "no mount"):
            return True
        if verdict != "ok" or os.path.realpath(folder) != folder or not self._allowed(folder):
            return False
        try:
            dir_fd = open_dir(folder, trusted=folder)
        except FileNotFoundError:
            return False
        except OSError:
            return True
        try:
            _unlink_matching(dir_fd, row)
        finally:
            os.close(dir_fd)
        _remove_staging(folder)
        return False

    def _kill_orphans(self) -> None:
        marker = (str(self._temp_root) + "/").encode()
        own = os.getpid()
        try:
            entries = os.listdir("/proc")
        except OSError:
            return
        for entry in entries:
            if not entry.isdigit() or int(entry) == own:
                continue
            try:
                with open(f"/proc/{entry}/cmdline", "rb") as handle:
                    cmdline = handle.read()
            except OSError:
                continue
            argv = cmdline.split(b"\0")
            if marker in cmdline and os.path.basename(argv[0]).decode("utf-8", "replace") in _TOOLS:
                try:
                    os.kill(int(entry), signal.SIGKILL)
                    decky.logger.info("patch: stopped a tool an earlier run left behind (pid %s)", entry)
                except OSError:
                    pass

    def _live_fetch(self, key):
        self._prune()
        with self._lock:
            fetch = self._fetches.get(str(key or ""))
            if fetch is not None:
                fetch.expires = time.monotonic() + FETCH_TTL_SECONDS
            return fetch

    def _prune(self) -> None:
        now = time.monotonic()
        with self._lock:
            for fetch in list(self._fetches.values()):
                if not fetch.committed and fetch.expires < now:
                    self._drop_locked(fetch)

    def _drop_locked(self, fetch) -> None:
        fetch.cancel.set()
        fetch.dropped = True
        self._last_emit.pop(fetch.key, None)
        self._fetches.pop(fetch.key, None)
        if fetch.users == 0:
            threading.Thread(target=self._remove_fetch_folder, args=(fetch,), name="patch-drop", daemon=True).start()

    def _use(self, fetch) -> bool:
        with self._lock:
            if fetch.dropped:
                return False
            fetch.users += 1
            return True

    def _release_use(self, fetch) -> None:
        with self._lock:
            fetch.users -= 1
            last = fetch.dropped and fetch.users == 0
        if last:
            self._remove_fetch_folder(fetch)

    def _remove_fetch_folder(self, fetch) -> None:
        for fd in [*fetch.fds, *(member[0] for member in fetch.sources.values())]:
            try:
                os.close(fd)
            except OSError:
                pass
        fetch.fds = []
        if fetch.dir_fd is not None:
            with self._pins_lock:
                self._pins.pop(str(fetch.pinned), None)
            os.close(fetch.dir_fd)
            fetch.dir_fd = None
        try:
            shutil.rmtree(fetch.key, dir_fd=self._temp())
        except OSError:
            pass

    def _step(self, job, step: str, total=None) -> None:
        if job.cancel.is_set():
            raise _Stopped()
        job.step = step
        job.pct = 0 if total else None
        job.detail = {"done": 0, "total": total} if total else {}
        self._emit_job(job)

    def _progress(self, job, done: int, total: int) -> None:
        job.pct = done * 100 // total if total > 0 else None
        job.detail = {"done": done, "total": total}
        self._emit_job(job, throttle=True)

    def _emit_job(self, job, throttle=False) -> None:
        self._emit(_job_view(job), throttle_key=job.id if throttle else None)

    def _emit_fetch(self, fetch, throttle=False) -> None:
        self._emit(_fetch_view(fetch), throttle_key=fetch.key if throttle else None)

    def _emit(self, payload, throttle_key=None) -> None:
        if throttle_key is not None:
            now = time.monotonic()
            if now - self._last_emit.get(throttle_key, 0.0) < PROGRESS_SECONDS:
                return
            self._last_emit[throttle_key] = now
        loop = self._event_loop
        if loop is None:
            return
        try:
            asyncio.run_coroutine_threadsafe(decky.emit(PATCH_EVENT, payload), loop)
        except Exception as exc:
            decky.logger.warning("patch: event emit failed (%s)", type(exc).__name__)

    def _notify(self, fetch, outcome) -> None:
        if outcome.get("ok") and outcome.get("already"):
            title, line, values = "Patching Failed", "{{name}} is already in that folder", {"name": outcome["name"]}
            kind = "already"
        elif outcome.get("ok"):
            title, line, values = "Game Patched", "{{game}} complete", {"game": fetch.title}
            kind = "done"
        else:
            code = outcome.get("code") or "cant_patch"
            title, line, values = "Patching Failed", REASONS.get(code, REASONS["cant_patch"]), {"n": outcome.get("n", 0)}
            kind = "failed"
        meta = {"patch": kind, "game": fetch.title, "gameId": fetch.game_id}
        for field in ("name", "folder", "note", "code", "n"):
            if field in outcome:
                meta[field] = outcome[field]
        if self._notifications is not None:
            try:
                self._notifications.append({
                    "type": "system",
                    "kind": "actionable",
                    "iconSource": "none",
                    "title": title,
                    "body": line.replace("{{game}}", fetch.title).replace("{{name}}", str(outcome.get("name", "")))
                                .replace("{{n}}", str(outcome.get("n", 0))),
                    "source": "notifications",
                    "target": {"view": "patch", "gameId": fetch.game_id},
                    "meta": meta,
                })
            except Exception as exc:
                decky.logger.warning("patch: the notification could not be filed (%s)", type(exc).__name__)
        if kind in ("failed", "already"):
            line, values = "See Notifications.", {}
        emit_notification(
            ntype="system",
            title_key=title,
            line_key=line,
            template_vars=values,
            settings_store=self._settings_store,
            event_loop=self._event_loop,
            after_press=True,
        )


def _check_zip_directory(handle) -> None:
    size = os.fstat(handle.fileno()).st_size
    handle.seek(max(0, size - 66 * 1024))
    tail = handle.read()
    at = tail.rfind(b"PK\x05\x06")
    if at < 0 or at + 22 > len(tail):
        raise PatchJobError("unopenable", "no zip directory")
    _sig, _disk, _cd_disk, _here, entries, cd_size, cd_offset, _comment = struct.unpack("<IHHHHIIH", tail[at:at + 22])
    if at >= 20 and tail[at - 20:at - 16] == b"PK\x06\x07":
        raise PatchJobError("unopenable", "ZIP64")
    if entries == 0xFFFF or cd_size == 0xFFFFFFFF or cd_offset == 0xFFFFFFFF:
        raise PatchJobError("unopenable", "ZIP64")
    if entries > MAX_ENTRIES or cd_size > MAX_DIRECTORY_BYTES:
        raise PatchJobError("unopenable", f"{entries} entries, {cd_size} bytes of directory")


def _zip_member_usable(info) -> bool:
    name = info.filename
    if info.is_dir() or name.startswith("__MACOSX/") or PurePosixPath(name).name.startswith("._"):
        return False
    if stat.S_ISLNK(info.external_attr >> 16) or info.flag_bits & 0x1:
        return False
    if info.compress_type not in _ZIP_METHODS:
        return False
    if info.file_size > MAX_MEMBER_BYTES:
        return False
    if info.file_size > RATIO_CHECK_ABOVE and info.file_size > MAX_RATIO * max(1, info.compress_size):
        return False
    return True


def _parse_7z_listing(text: str) -> list:
    rows = []
    started = False
    current = None
    for line in text.splitlines():
        if not started:
            started = line.startswith("----------")
            continue
        if line.startswith("Path = "):
            if current is not None:
                rows.append(current)
            current = {"index": len(rows), "name": line[7:], "size": 0, "dir": False}
        elif current is not None and line.startswith("Size = "):
            current["size"] = to_int(line[7:].strip(), 0)
        elif current is not None and line.startswith("Attributes = ") and line[13:].lstrip().startswith("D"):
            current["dir"] = True
        elif current is not None and line.startswith("Folder = +"):
            current["dir"] = True
    if current is not None:
        rows.append(current)
    return rows



def _join_folder(parent: str, child: str) -> str:
    return "/".join(part for part in (parent, child) if part)


def _track_of(name: str):
    stem = os.path.splitext(name)[0]
    match = _TRACK_PAREN.search(stem)
    if match is None:
        match = _TRACK_BARE.search(stem)
    if match is None:
        return None, stem
    rest = (stem[:match.start()] + stem[match.end():]).strip()
    return int(match.group(1)), re.sub(r"\s{2,}", " ", rest)


def _group(members: list) -> list:
    sets = {}
    for member in members:
        number, rest = _track_of(member["name"])
        if number is not None:
            sets.setdefault((member["folder"], rest.lower()), []).append((number, member))
    options = []
    used = set()
    for member in members:
        if member["id"] in used:
            continue
        number, rest = _track_of(member["name"])
        group = sets.get((member["folder"], rest.lower())) if number is not None else None
        if group and len(group) > 1 and len({n for n, _ in group}) == len(group):
            group = sorted(group, key=lambda pair: pair[0])
            used.update(m["id"] for _, m in group)
            options.append({
                "id": "+".join(m["id"] for _, m in group),
                "name": rest,
                "folder": member["folder"],
                "format": member["kind"],
                "tracks": [n for n, _ in group],
                "members": [m["id"] for _, m in group],
            })
            continue
        used.add(member["id"])
        options.append({
            "id": member["id"],
            "name": member["name"],
            "folder": member["folder"],
            "format": member["kind"],
            "tracks": [number] if number is not None else None,
            "members": [member["id"]],
        })
    return options


def _option_score(option, target_name: str, tracked_source: bool) -> int:
    score = 0
    wanted = disc_sets.parse(target_name)
    have = disc_sets.parse(option["name"])
    if wanted is not None and have is not None:
        score += 4 if wanted[2] == have[2] else -4
    if tracked_source == bool(option["tracks"]):
        score += 2
    name = option["name"].lower()
    for tag in _TAG.findall(target_name):
        words = [word for word in re.split(r"[\s,\-]+", tag.lower()) if len(word) > 2 and word != "subset"]
        if words and all(word in name for word in words):
            score += 2 if "subset" in tag.lower() else 1
    return score


def _tracked_cue(path: str) -> bool:
    if not path.lower().endswith(".cue"):
        return False
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    except OSError:
        return False
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            return False
        text = os.read(fd, 64 * 1024).decode("utf-8", "replace")
    except OSError:
        return False
    finally:
        os.close(fd)
    return text.upper().count("FILE ") > 1


def _same_disc(found: list, target_name: str):
    if not found:
        return None
    wanted = disc_sets.parse(target_name)
    if wanted is not None:
        for entry in found:
            have = disc_sets.parse(Path(entry["path"]).name)
            if have is not None and have[2] == wanted[2]:
                return entry
    proven = [entry for entry in found if entry["proven"]]
    return (proven or found)[0]


def _output_name(target_name: str, patch_name: str, extension: str) -> str:
    stem, ending = os.path.splitext(target_name)
    if ending.lower() not in _NAME_ENDINGS:
        stem = target_name
    stem = _sanitize(stem) or _sanitize(os.path.splitext(patch_name)[0]) or "patched"
    return stem + extension


def _sanitize(text: str) -> str:
    cleaned = _UNSAFE_CHARS.sub("", text).strip().lstrip(".- ").rstrip(". ")
    encoded = cleaned.encode("utf-8")
    if len(encoded) > 200:
        cleaned = encoded[:200].decode("utf-8", "ignore").rstrip(". ")
    return cleaned


def _split_name(name: str):
    stem, extension = os.path.splitext(name)
    return stem, extension


def _name_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", name.lower()).strip()


def _read_sheet(fd: int) -> str:
    size = os.fstat(fd).st_size
    if size > MAX_SHEET_BYTES:
        raise PatchJobError("cant_patch", "a sheet too big to be one")
    return os.pread(fd, size, 0).decode("utf-8-sig", "replace")


def _sheet_layout(text: str, suffix: str, folder, job, extracted: int, held=None) -> dict:
    lines = text.splitlines()
    tracks = []
    if suffix == ".cue":
        for index, line in enumerate(lines):
            match = _CUE_FILE.match(line)
            if not match and line.strip().upper().startswith("FILE"):
                raise PatchJobError("cant_patch", f"a cue line this can't read: {line.strip()[:80]!r}")
            if match:
                tracks.append({"line": index, "name": match.group(2) if match.group(2) is not None else match.group(3),
                               "number": None})
            elif tracks and tracks[-1]["number"] is None:
                found = _CUE_TRACK.match(line)
                if found:
                    tracks[-1]["number"] = int(found.group(1))
        for position, track in enumerate(tracks, start=1):
            if track["number"] is None:
                track["number"] = position
    else:
        counted = None
        for index, line in enumerate(lines):
            match = _GDI_LINE.match(line)
            if match:
                tracks.append({"line": index, "name": match.group(6).strip('"'), "number": int(match.group(2))})
            elif counted is None and _COUNT_LINE.fullmatch(line.strip()):
                counted = int(line.strip())
        if counted != len(tracks):
            raise PatchJobError("cant_patch", "a gdi whose tracks don't add up")
    if not tracks or len(tracks) > MAX_TRACKS:
        raise PatchJobError("cant_patch", "a sheet with no tracks this can read")
    if len({track["number"] for track in tracks}) != len(tracks):
        raise PatchJobError("cant_patch", "a sheet with two tracks of the same number")
    for track in tracks:
        name = _sheet_name(track["name"])
        if not name or "/" in name or "\\" in name or name in (".", ".."):
            raise PatchJobError("cant_patch", f"a sheet naming {track['name']!r}")
        track["name"] = name
        if held is not None:
            fd = _tool_output(held, PurePosixPath(name))
        else:
            fd = _open_checked(os.path.join(folder, name))
        job.fds.append(fd)
        track["fd"] = fd
        track["size"] = os.fstat(fd).st_size
        track["ext"] = os.path.splitext(name)[1].lower() or ".bin"
    return {"kind": suffix[1:], "lines": lines, "tracks": tracks, "extracted": extracted}


def _sheet_name(name: str) -> str:
    if _WINDOWS_PATH.match(name) or re.match(r"^[A-Za-z]:/", name):
        return re.split(r"[\\/]", name)[-1]
    return name


def _claiming_cue(bin_path: str):
    folder, name = os.path.split(bin_path)
    try:
        bin_st = os.stat(bin_path)
        entries = [entry for entry in os.scandir(folder)
                   if entry.name.lower().endswith(".cue") and entry.is_file(follow_symlinks=False)]
    except OSError:
        return None
    stem = _TRACK_SUFFIX.sub("", os.path.splitext(name)[0]).casefold()
    entries.sort(key=lambda entry: os.path.splitext(entry.name)[0].casefold() != stem)
    for entry in entries[:MAX_CUES_READ]:
        try:
            fd = _open_checked(entry.path)
        except PatchJobError:
            continue
        try:
            text = _read_sheet(fd)
        except PatchJobError:
            continue
        finally:
            os.close(fd)
        for line in text.splitlines():
            match = _CUE_FILE.match(line)
            if not match:
                continue
            named = _sheet_name(match.group(2) if match.group(2) is not None else match.group(3))
            if named.casefold() != name.casefold() or "/" in named or "\\" in named:
                continue
            try:
                st = os.stat(os.path.join(folder, named), follow_symlinks=False)
            except OSError:
                continue
            if (st.st_dev, st.st_ino) == (bin_st.st_dev, bin_st.st_ino):
                return entry.path
    return None


def _disc_names(disc, base: str, container) -> dict:
    tracks = disc["tracks"]
    if disc["kind"] == "image":
        names = [f"{base}{tracks[0]['ext']}"]
    elif disc["kind"] == "cue" and len(tracks) == 1:
        names = [f"{base}{tracks[0]['ext']}"]
    else:
        width = 2 if len(tracks) >= 10 else 1
        names = [f"{base} (Track {track['number']:0{width}d}){track['ext']}" for track in tracks]
    sheet = f"{base}.{disc['kind']}" if disc["kind"] != "image" else None
    chd = f"{base}.{container}" if container else None
    row = chd or sheet or names[0]
    placed = [chd] if chd else names + ([sheet] if sheet else [])
    return {"tracks": names, "sheet": sheet, "chd": chd, "row": row, "all": placed}


def _rewrite_sheet(disc, names: list) -> str:
    lines = list(disc["lines"])
    for track, name in zip(disc["tracks"], names, strict=True):
        line = lines[track["line"]]
        if disc["kind"] == "cue":
            match = _CUE_FILE.match(line)
            lines[track["line"]] = f'{match.group(1)}FILE "{name}" {match.group(4)}'
        else:
            match = _GDI_LINE.match(line)
            shown = f'"{name}"' if " " in name else name
            lines[track["line"]] = (f"{match.group(1)}{match.group(2)} {match.group(3)} {match.group(4)} "
                                    f"{match.group(5)} {shown} {match.group(7)}")
    return "\r\n".join(lines) + "\r\n"


def _size_progress(job, folder_fd: int, name: str, expected: int, emit):
    def watch(_pid):
        try:
            size = os.stat(name, dir_fd=folder_fd, follow_symlinks=False).st_size
        except OSError:
            size = 0
        if expected > 0:
            job.pct = min(99, size * 100 // expected)
            emit(job, throttle=True)
        return size
    return watch


def _read_progress(job, source: str, expected: int, emit):
    found = {}

    def watch(_pid):
        pid = found.get("pid") or _dolphin_tool_pid(source)
        if pid is None:
            return None
        found["pid"] = pid
        try:
            with open(f"/proc/{pid}/io", encoding="utf-8") as handle:
                rchar = next((to_int(line.split(":")[1].strip(), 0) for line in handle if line.startswith("rchar:")), 0)
        except OSError:
            found.pop("pid", None)
            return None
        if expected > 0:
            job.pct = min(99, rchar * 100 // expected)
            emit(job, throttle=True)
        return rchar
    return watch


def _flatpak_path(path) -> str:
    return str(path).replace("\\", "\\\\").replace(":", "\\:")


def _dolphin_tool_pid(argument: str):
    marker = b"\0" + os.fsencode(argument) + b"\0"
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        try:
            with open(f"/proc/{entry}/comm", "rb") as handle:
                if handle.read().strip() != b"dolphin-tool":
                    continue
            with open(f"/proc/{entry}/cmdline", "rb") as handle:
                if marker in handle.read():
                    return int(entry)
        except OSError:
            continue
    return None


def _copy_fd(src_fd: int, out, job, start: int, total: int, progress) -> int:
    out.flush()
    dest = out.fileno()
    offset = 0
    size = os.fstat(src_fd).st_size
    while offset < size:
        if job.cancel.is_set():
            raise _Stopped()
        try:
            copied = os.copy_file_range(src_fd, dest, min(rom_patcher.CHUNK, size - offset), offset, offset)
        except OSError:
            block = os.pread(src_fd, min(rom_patcher.CHUNK, size - offset), offset)
            copied = os.pwrite(dest, block, offset) if block else 0
        if copied <= 0:
            raise PatchJobError("changed", "a track ended early")
        offset += copied
        progress(job, start + offset, total)
    return start + offset


def _mountinfo() -> list:
    rows = []
    try:
        with open("/proc/self/mountinfo", encoding="utf-8", errors="replace") as handle:
            lines = handle.read().splitlines()
    except OSError:
        return rows
    for order, line in enumerate(lines):
        left, sep, right = line.partition(" - ")
        if not sep:
            continue
        fields = left.split(" ")
        rest = right.split(" ")
        if len(fields) < 5 or not rest:
            continue
        try:
            major, minor = (int(x) for x in fields[2].split(":"))
        except ValueError:
            continue
        rows.append({"order": order, "id": to_int(fields[0], -1), "dev": os.makedev(major, minor), "point": _unescape(fields[4]),
                     "fstype": rest[0], "source": _unescape(rest[1]) if len(rest) > 1 else ""})
    return rows


def _mount_id(fd: int) -> int:
    try:
        with open(f"/proc/self/fdinfo/{fd}", encoding="utf-8") as handle:
            for line in handle:
                if line.startswith("mnt_id:"):
                    return to_int(line.split(":", 1)[1].strip(), -2)
    except OSError:
        pass
    return -2


def _unescape(field: str) -> str:
    return re.sub(r"\\([0-7]{3})", lambda m: chr(int(m.group(1), 8)), field)


def _mount_for(path: str, rows: list):
    best = None
    for row in rows:
        point = row["point"]
        if path == point or point == "/" or path.startswith(point.rstrip("/") + "/"):
            if best is None or len(point) > len(best["point"]) or \
                    (len(point) == len(best["point"]) and row["order"] > best["order"]):
                best = row
    return best


def _mount_verdict(path: str, rows: list, share_mounted):
    row = _mount_for(path, rows)
    if row is None:
        return "no mount", None
    if row["fstype"] == "autofs":
        return "share", row
    if path.startswith(MOUNT_ROOT + "/"):
        slug = path[len(MOUNT_ROOT) + 1:].split("/")[0]
        try:
            mounted = bool(share_mounted(slug))
        except Exception:
            mounted = False
        if not mounted:
            return "share", row
    if row["fstype"] == "tmpfs" and path.startswith("/run/media/"):
        return "not mounted", row
    return "ok", row


def _resolve_without_automount(path: str, rows: list, depth: int = 0):
    autofs = {row["point"]: row["fstype"] for row in sorted(rows, key=lambda row: row["order"])}
    if depth > 40:
        raise PatchJobError("bad_dest", "too many links")
    parts = Path(os.path.normpath(path)).parts[1:]
    current = "/"
    for index, part in enumerate(parts):
        following = os.path.join(current, part)
        if autofs.get(following) == "autofs" or following.startswith(MOUNT_ROOT + "/"):
            return os.path.join(current, *parts[index:]), autofs.get(following) == "autofs"
        try:
            st = os.lstat(following)
        except FileNotFoundError:
            return os.path.join(current, *parts[index:]), False
        if stat.S_ISLNK(st.st_mode):
            target = os.readlink(following)
            target = target if target.startswith("/") else os.path.join(current, target)
            return _resolve_without_automount(os.path.join(target, *parts[index + 1:]), rows, depth + 1)
        current = following
    return current, autofs.get(current) == "autofs"


def _inside(path: str, root: str) -> bool:
    return path != root and path.startswith(root.rstrip("/") + "/")


def _within(path: str, root: str) -> bool:
    return path == root or _inside(path, root)


_FAT_TYPES = ("vfat", "exfat", "msdos", "fat")
_TOOLS = ("setpriv", "7z", "7za", "RAHasher", "chdman", "flatpak", "bwrap", "dolphin-tool")


def _open_checked(real: str) -> int:
    try:
        parent = open_dir(os.path.dirname(real), trusted=Path("/"))
    except OSError as exc:
        raise PatchJobError("cant_patch", str(exc)) from exc
    try:
        fd = os.open(os.path.basename(real), os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK,
                     dir_fd=parent)
    except OSError as exc:
        raise PatchJobError("cant_patch", str(exc)) from exc
    finally:
        os.close(parent)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise PatchJobError("cant_patch", "not a regular file")
        if not _user_may_read(st):
            raise PatchJobError("cant_patch", f"{real} isn't readable by its owner")
    except BaseException:
        os.close(fd)
        raise
    return fd


def _held(fd) -> int:
    if fd is None:
        raise OSError(errno.EBADF, "the folder is gone")
    return fd


def _subdir(parent_fd: int, name: str, for_user: bool = False) -> int:
    os.mkdir(name, 0o755, dir_fd=_held(parent_fd))
    fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=parent_fd)
    if for_user:
        chown_to_data_owner(fd)
    return fd


def _walk_open(root_fd: int, relative: PurePosixPath) -> int:
    if relative.is_absolute() or not relative.parts or ".." in relative.parts:
        raise OSError(f"{relative} points outside the folder")
    fd = os.dup(_held(root_fd))
    try:
        for part in relative.parts[:-1]:
            inner = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=fd)
            os.close(fd)
            fd = inner
        leaf = os.open(relative.parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK, dir_fd=fd)
    finally:
        os.close(fd)
    if not stat.S_ISREG(os.fstat(leaf).st_mode):
        os.close(leaf)
        raise OSError(f"{relative} isn't a regular file")
    return leaf


def _same_file(dir_fd: int, name: str, fd: int) -> None:
    st = os.stat(name, dir_fd=dir_fd, follow_symlinks=False)
    held = os.fstat(fd)
    if (st.st_dev, st.st_ino) != (held.st_dev, held.st_ino):
        try:
            if stat.S_ISDIR(st.st_mode):
                os.rmdir(name, dir_fd=dir_fd)
            elif stat.S_ISLNK(st.st_mode):
                os.unlink(name, dir_fd=dir_fd)
            else:
                _unlink_matching(dir_fd, {"name": name, "dev": st.st_dev, "ino": st.st_ino})
        except OSError as exc:
            decky.logger.warning("patch: couldn't remove %s (%s)", name, exc)
        raise PatchJobError("cant_patch", f"{name} changed while it was placed")


def _drop_scratch(job, disc) -> None:
    scratch = disc.get("scratch")
    if scratch is None:
        return
    for track in disc["tracks"]:
        job.fds.remove(track["fd"])
        os.close(track["fd"])
    folder_fd, names = scratch
    for name in names:
        try:
            os.unlink(name, dir_fd=folder_fd)
        except FileNotFoundError:
            pass
        except OSError as exc:
            decky.logger.warning("patch: couldn't remove %s (%s)", name, exc)


def _tool_output(root_fd: int, relative: PurePosixPath) -> int:
    try:
        fd = _walk_open(root_fd, relative)
    except OSError as exc:
        raise PatchJobError("cant_patch", f"no {relative} from the tool: {exc}") from exc
    owner = child_owner()
    if owner is not None and os.fstat(fd).st_uid != owner[0]:
        os.close(fd)
        raise PatchJobError("cant_patch", f"{relative} isn't the tool's own")
    return fd


def _user_may_read(st) -> bool:
    owner = child_owner()
    if owner is None:
        return True
    uid, gid = owner
    if st.st_uid == uid:
        return bool(st.st_mode & stat.S_IRUSR)
    try:
        groups = os.getgrouplist(pwd.getpwuid(uid).pw_name, gid)
    except (KeyError, OSError):
        groups = [gid]
    if st.st_gid in groups:
        return bool(st.st_mode & stat.S_IRGRP)
    return bool(st.st_mode & stat.S_IROTH)


def _new_file(path: Path):
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o644)
    chown_to_data_owner(fd)
    return os.fdopen(fd, "w+b")


def _write_new(path: Path, data: bytes) -> None:
    with _new_file(path) as handle:
        handle.write(data)


def _unlink_quietly(path: Path) -> None:
    try:
        os.unlink(path)
    except FileNotFoundError:
        pass


def _link_in(src_dir: int, src_name: str, dest_dir: int, name: str, exact: bool = False) -> str:
    stem, extension = _split_name(name)
    for number in range(1, 2 if exact else 100):
        candidate = name if number == 1 else f"{stem} ({number}){extension}"
        try:
            os.link(src_name, candidate, src_dir_fd=src_dir, dst_dir_fd=dest_dir, follow_symlinks=False)
        except FileExistsError:
            continue
        except OSError as exc:
            if exc.errno not in _NO_HARD_LINKS:
                raise
            try:
                os.stat(candidate, dir_fd=dest_dir, follow_symlinks=False)
                continue
            except FileNotFoundError:
                os.rename(src_name, candidate, src_dir_fd=src_dir, dst_dir_fd=dest_dir)
                return candidate
        try:
            os.unlink(src_name, dir_fd=src_dir)
        except OSError:
            pass
        return candidate
    raise PatchJobError("bad_dest", "no free name")


def _unlink_matching(dir_fd: int, row) -> None:
    name = str(row.get("name") or "")
    try:
        st = os.stat(name, dir_fd=dir_fd, follow_symlinks=False)
    except FileNotFoundError:
        return
    if not stat.S_ISREG(st.st_mode):
        return
    if row.get("fat"):
        owner = child_owner()
        if owner is not None and st.st_uid != owner[0]:
            return
        if st.st_mtime_ns < to_int(row.get("mtimeNs"), 0) - FAT_MTIME_SLACK_NS:
            return
    elif (st.st_dev, st.st_ino) != (row.get("dev"), row.get("ino")):
        return
    os.unlink(name, dir_fd=dir_fd)


def _remove_staging(folder: str) -> None:
    if os.path.basename(os.path.dirname(folder)) != STAGING_DIR:
        return
    for each in (folder, os.path.dirname(folder)):
        try:
            os.rmdir(each)
        except OSError:
            return


def _patch_error_code(exc) -> str:
    if exc.code in ("bad_patch", "unsupported"):
        return "unopenable"
    return "mismatch"


def _already_here(job, names: list, identity, source: str) -> str:
    if os.path.dirname(source) == job.dest_real and _family(source) == _family(names[0]):
        return ""
    for candidate in names:
        try:
            st = os.stat(candidate, dir_fd=job.dest_fd, follow_symlinks=False)
        except FileNotFoundError:
            continue
        if (st.st_dev, st.st_ino) != identity[:2] and stat.S_ISREG(st.st_mode):
            return candidate
    return ""


def _m3u_plan(folder: str, console_id: int, target_name: str, disc_set):
    if console_id not in M3U_SYSTEMS or not isinstance(disc_set, list):
        return None
    if len(disc_set) < 2:
        title = _sanitize(_output_name(target_name, target_name, ""))
        return {"name": title + ".m3u", "files": {}, "own": (1, 0), "single": True} if title else None
    own = disc_sets.parse(_output_name(target_name, target_name, ""))
    if own is None:
        return None
    discs = {}
    for entry in disc_set:
        stem = _output_name(str(entry), str(entry), "")
        found = disc_sets.parse(stem)
        if found is None or found[:2] != own[:2]:
            return None
        discs[found[2]] = stem
    if len(discs) != len(disc_set) or own[2] not in discs:
        return None
    files = {}
    for position, stem in discs.items():
        if position == own[2]:
            continue
        name = next((stem + ending for ending in M3U_ENTRIES if os.path.isfile(os.path.join(folder, stem + ending))), None)
        if name is None:
            return None
        files[position] = name
    title = _sanitize(" ".join(part for part in own[:2] if part))
    if not title:
        return None
    return {"name": title + ".m3u", "files": files, "own": own[2], "single": False}


def _user_can_write(path: str) -> bool:
    code, _out, _err = subprocess_util.run_command(["/usr/bin/test", "-w", path], timeout=30, as_data_owner=True)
    return code == 0


def _family(name: str) -> str:
    return _TRACK_SUFFIX.sub("", Path(name).stem).casefold()


def _cart_image(suffix: str, console_id: int) -> bool:
    return suffix in (".bin", ".img") and console_id in ZIP_SYSTEMS


def _is_small_cart(path: str, console_id: int) -> bool:
    suffix = Path(path).suffix.lower()
    if suffix in ARCHIVE_SUFFIXES or (suffix in DISC_SUFFIXES and not _cart_image(suffix, console_id)):
        return False
    try:
        return os.path.getsize(path) <= PROBE_SOURCE_BYTES
    except OSError:
        return False


def _gigabytes(size: int) -> int:
    return max(1, -(-size // (1 << 30)))


def _fetch_view(fetch) -> dict:
    return {
        "key": fetch.key,
        "state": fetch.state,
        "step": fetch.step,
        "pct": fetch.pct,
        "detail": fetch.detail,
        "error": fetch.error,
        "n": fetch.n,
        "gameId": fetch.game_id,
        "targetMd5": fetch.target_md5,
        "options": [
            {key: option[key] for key in ("id", "name", "folder", "format", "tracks")}
            for option in fetch.options
        ],
        "committed": fetch.committed,
        "outcome": fetch.outcome,
        "outcomeJob": fetch.outcome_job,
    }


def _job_view(job) -> dict:
    steps = job.steps or [job.step]
    n = steps.index(job.step) + 1 if job.step in steps else 1
    return {
        "job": job.id,
        "key": job.fetch.key,
        "gameId": job.fetch.game_id,
        "targetMd5": job.fetch.target_md5,
        "step": job.step,
        "pct": job.pct,
        "detail": job.detail,
        "n": n,
        "m": len(steps),
    }
