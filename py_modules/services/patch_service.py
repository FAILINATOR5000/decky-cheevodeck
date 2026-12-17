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
import disc_sets
import rom_patcher
import subprocess_util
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
    "bad_dest": "Can't save to that folder.",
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
    def __init__(self, *, job_id, fetch, option, file_path, dest_dir, save_as):
        self.id = job_id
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
            if not digest and _is_small_cart(path):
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

    def create(self, key, option_id, file_path, dest_dir, save_as) -> dict:
        if not isinstance(save_as, bool):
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
                       dest_dir=str(dest_dir or ""), save_as=save_as)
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
        if suffix in DISC_SUFFIXES:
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
                else:
                    outcome = {"ok": False, "code": "bad_dest"}
        except Exception as exc:
            if job.cancel.is_set():
                outcome = None
            else:
                decky.logger.exception("patch: job crashed (%s)", type(exc).__name__)
                outcome = {"ok": False, "code": "cant_patch"}
        finally:
            self._finish_job(job, outcome)

    def _finish_job(self, job, outcome) -> None:
        try:
            if job.pinned is not None:
                with self._pins_lock:
                    self._pins.pop(str(job.pinned), None)
            for fd in (job.source_fd, job.dest_fd, job.member_fd, job.dir_fd):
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
        if suffix in DISC_SUFFIXES:
            raise PatchJobError("cant_patch", f"{suffix} isn't handled yet")
        if len(job.option["members"]) != 1:
            raise PatchJobError("cant_patch", "a track set needs a disc")
        member = fetch.members[job.option["members"][0]]

        job.dir_fd = _subdir(fetch.dir_fd, f"job-{job.id}")
        job.pinned = self._pin(job.dir_fd, job.folder)
        steps = ["apply", "check", "save"]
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
        self._check_space(job, total, mount)

        name = _output_name(fetch.target_name, member["name"], extension)
        name, already = self._free_name(job, name, identity, console_id)
        if already:
            return {"ok": True, "already": True, "name": name, "folder": job.dest_dir}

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

        self._step(job, "save", total=os.stat(built).st_size)
        final = self._place(job, built, name, mount)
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
        note = self._register(job, final_path, console_id)
        return {"ok": True, "name": final, "folder": job.dest_dir, "note": note}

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

    def _register(self, job, final_path: str, console_id: int) -> str:
        try:
            status = self._cheevo_check.add_result_file([final_path], job.fetch.target_md5, console_id,
                                                        self._hash_in_place)
        except Exception as exc:
            decky.logger.warning("patch: couldn't add the copy to the results (%s: %s)", type(exc).__name__, exc)
            return "skipped"
        decky.logger.info("patch: results quick-add %s", status)
        return status

    def _check_destination(self, folder: str):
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
        code, _out, _err = subprocess_util.run_command(["/usr/bin/test", "-w", real], timeout=30, as_data_owner=True)
        if code != 0:
            raise PatchJobError("bad_dest", f"{real} isn't writable")
        return real, mount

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

    def _check_space(self, job, total: int, mount) -> None:
        need = int(total * SPACE_HEADROOM)
        temp_fs = os.fstat(job.dir_fd).st_dev
        dest_st = os.fstatvfs(job.dest_fd)
        dest_free = dest_st.f_bavail * dest_st.f_frsize
        temp_st = os.fstatvfs(job.dir_fd)
        temp_free = temp_st.f_bavail * temp_st.f_frsize
        if mount["fstype"] in _FAT32_TYPES and total > FAT32_MAX_FILE:
            raise PatchJobError("fat32")
        same = os.fstat(job.dest_fd).st_dev == temp_fs
        temp_need = need + KEEP_FREE_BYTES
        job.need_gb = _gigabytes(temp_need)
        if temp_free < temp_need:
            raise PatchJobError("space", n=_gigabytes(temp_need))
        if not same and dest_free < need:
            raise PatchJobError("space", n=_gigabytes(need))

    def _check_unchanged(self, job, path: str, identity) -> None:
        try:
            st = os.stat(path)
        except OSError as exc:
            raise PatchJobError("changed", str(exc)) from exc
        if (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns) != identity:
            raise PatchJobError("changed")
        if job.cancel.is_set():
            raise _Stopped()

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

    def _place(self, job, built: Path, name: str, mount) -> str:
        if os.fstat(job.dest_fd).st_dev == os.fstat(job.dir_fd).st_dev:
            try:
                return _link_in(job.dir_fd, built.name, job.dest_fd, name)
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
            with os.fdopen(os.open(built.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=job.dir_fd),
                           "rb") as reader, os.fdopen(fd, "wb") as out:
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
            final = _link_in(staging, partial_name, job.dest_fd, name)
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
            ensure_dir(folder, trusted=root)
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
            title, line, values = "Already Patched", "{{name}} is already in that folder", {"name": outcome["name"]}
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
        emit_notification(
            ntype="system",
            title_key=title,
            line_key=line,
            template_vars=values,
            settings_store=self._settings_store,
            event_loop=self._event_loop,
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


def _link_in(src_dir: int, src_name: str, dest_dir: int, name: str) -> str:
    stem, extension = _split_name(name)
    for number in range(1, 100):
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


def _is_small_cart(path: str) -> bool:
    if Path(path).suffix.lower() in DISC_SUFFIXES + ARCHIVE_SUFFIXES:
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
