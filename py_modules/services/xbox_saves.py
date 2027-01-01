import contextlib
import errno
import hashlib
import os
import stat
import time
from pathlib import Path

import xbox_lock
from services import emulator_service, wii_saves
from utils import child_owner, open_dir, user_file_target
from xbox_drive import BadDrive, BadSave, DriveFull, Volume, drive

PARTS = ("UDATA", "TDATA")
ABOUT = {"UDATA/TitleMeta.xbx", "UDATA/TitleImage.xbx", "UDATA/SaveImage.xbx"}
CLOSE_SECONDS = 10
LIVE_SECONDS = 5
LIVE_TRIES = 3
ROOM_MARGIN = 256 << 20
FOLDER = 0x10
NO_TIME = bytes(12)
ERRORS = (OSError, BadDrive, wii_saves.Refused)


class Busy(Exception):
    pass


def _stays(name: str) -> bool:
    return name.startswith("$")


def _open(path) -> tuple:
    real = user_file_target(path, child_owner())
    fd = os.open(real, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise wii_saves.Refused("the drive image isn't a plain file")
    return real, os.fdopen(fd, "rb")


def _used(handle) -> bool:
    used = xbox_lock.in_use(handle.fileno())
    return emulator_service.running("xemu") if used is None else used


def _saves(handle, title: str) -> dict:
    volume = Volume(drive(handle))
    found = {}
    for part in PARTS:
        folder = volume.find(f"{part}/{title}")
        tree = volume.tree(f"{part}/{title}", _stays if part == "TDATA" else None)
        if tree:
            found[part] = (FOLDER, folder[5], None)
            found.update({f"{part}/{name}": row for name, row in tree.items()})
    return found


def is_save(tree: dict) -> bool:
    return any(data for name, (_attributes, _times, data) in tree.items() if name not in ABOUT)


def sums(tree: dict) -> dict:
    return {name: hashlib.sha1(data).hexdigest() for name, (_attributes, _times, data) in sorted(tree.items())
            if data is not None}


def checksum(files: dict) -> str:
    summary = "".join(f"{name}\0{digest}\n" for name, digest in sorted(files.items()))
    return hashlib.sha256(summary.encode("utf-8")).hexdigest()


def marks_of(tree: dict) -> dict:
    return {name: [attributes, times.hex()] for name, (attributes, times, _data) in tree.items()}


def source(path, title: str, tree: dict) -> list:
    if not is_save(tree):
        return []
    return [{"path": str(path), "file": title, "kind": "folder",
             "files": {name: row[2] for name, row in sorted(tree.items()) if row[2] is not None},
             "dirs": [name for name, row in tree.items() if row[2] is None],
             "sha256": checksum(sums(tree)),
             "marks": marks_of(tree)}]


def snapshot(target: dict, wait: bool = False, held: bool = False) -> list:
    path = target["paths"][0]
    return source(path, target["title"], look(path, target["title"], wait, held) or {})


def look(path, title: str, wait: bool = False, held: bool = False):
    try:
        real, handle = _open(path)
    except FileNotFoundError:
        return {}
    with handle:
        deadline = time.monotonic() + (CLOSE_SECONDS if wait else 0)
        while not held and _used(handle):
            if time.monotonic() >= deadline:
                return None
            time.sleep(0.25)
        if not held:
            _try(os.unlink, _copy_of(real))
        return _saves(handle, title)


def live(target: dict, flush):
    path, before = target["paths"][0], None
    for attempt in range(LIVE_TRIES + 1):
        if attempt:
            time.sleep(LIVE_SECONDS)
        if not flush(str(path)):
            return None
        try:
            with _open(path)[1] as handle:
                found = _saves(handle, target["title"])
        except BadDrive:
            found = None
        if found is not None and found == before:
            return source(path, target["title"], found)
        before = found
    return None


def stored(root: Path, marks) -> dict:
    names = {name: wii_saves.read_plain(root / name) for name in wii_saves.contents(root)}
    for top, dirs, _files in os.walk(root):
        names.update({os.path.relpath(os.path.join(top, name), root): None for name in dirs})
    return marked(names, marks)


def marked(names: dict, marks) -> dict:
    marks = marks if isinstance(marks, dict) else {}
    tree = {}
    for name in sorted(names, key=list(marks).index if set(names) <= set(marks) else None):
        if name.split("/")[0] not in PARTS:
            raise wii_saves.Refused("a file that isn't part of an Xbox save")
        try:
            attributes, times = int(marks[name][0]) & 0x27, bytes.fromhex(marks[name][1])
        except (KeyError, IndexError, TypeError, ValueError):
            attributes, times = 0, NO_TIME
        if len(times) != len(NO_TIME):
            times = NO_TIME
        data = names[name]
        tree[name] = (attributes | (FOLDER if data is None else 0), times, data)
    return tree


@contextlib.contextmanager
def held(path):
    real, handle = _open(path)
    with handle:
        if _used(handle):
            raise Busy()
        try:
            xbox_lock.hold(handle.fileno())
        except OSError:
            pass
        if xbox_lock.in_use(handle.fileno()):
            raise Busy()
        yield real, handle


def known(handle) -> None:
    Volume(drive(handle))


def room(path, save_bytes: int = 0) -> dict:
    real = os.path.realpath(path)
    found = os.stat(real)
    needed = min(found.st_size, found.st_blocks * 512) + save_bytes + ROOM_MARGIN
    return {"needed": needed, "free": emulator_service.free_bytes(os.path.dirname(real))}


def size_of(tree: dict) -> int:
    return sum(len(data) for _attributes, _times, data in tree.values() if data)


def put(real: Path, handle, title: str, tree: dict) -> None:
    was = os.fstat(handle.fileno())
    fd = open_dir(real.parent, real.parent)
    name = _copy_of(real).name
    try:
        _forget(name, fd)
        out = os.open(name, os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600, dir_fd=fd)
        try:
            with os.fdopen(out, "r+b") as copy:
                if os.geteuid() == 0:
                    _try(os.fchown, copy.fileno(), was.st_uid, was.st_gid)
                _copy(handle.fileno(), copy.fileno(), was.st_size)
                _write_save(copy, title, tree)
                _try(os.fchmod, copy.fileno(), stat.S_IMODE(was.st_mode))
                copy.flush()
                os.fsync(copy.fileno())
            now = os.stat(real.name, dir_fd=fd, follow_symlinks=False)
            if (now.st_ino, now.st_size, now.st_mtime_ns) != (was.st_ino, was.st_size, was.st_mtime_ns):
                raise wii_saves.Refused("the drive image changed meanwhile")
            os.replace(name, real.name, src_dir_fd=fd, dst_dir_fd=fd)
            os.fsync(fd)
        except BaseException:
            _forget(name, fd)
            raise
    finally:
        os.close(fd)


def _write_save(copy, title: str, tree: dict) -> None:
    paths = {part: f"{part}/{title}" for part in PARTS}
    parts = {part: {name.partition("/")[2]: row for name, row in tree.items() if name.startswith(f"{part}/")}
             for part in PARTS}
    volume = Volume(drive(copy))
    before = volume.survey(paths.values(), _stays)
    for part, path in paths.items():
        volume.replace(path, parts[part] or None, tree[part][1] if part in tree else NO_TIME,
                       _stays if part == "TDATA" else None)
    copy.flush()
    image = drive(copy)
    image.check()
    volume = Volume(image)
    after = volume.survey(paths.values(), _stays)
    if not before.items() <= after.items():
        raise BadDrive("another game's save changed in the copy")
    for part, path in paths.items():
        if (volume.tree(path, _stays if part == "TDATA" else None) or {}) != parts[part]:
            raise BadDrive("the save reads back different")


def _copy_of(real: Path) -> Path:
    return real.with_name(f".syncthing.cheevodeck-{real.name}.tmp")


def _forget(name: str, fd: int) -> None:
    try:
        os.unlink(name, dir_fd=fd)
    except FileNotFoundError:
        pass


def _try(change, *args) -> None:
    try:
        change(*args)
    except OSError:
        pass


def _copy(source: int, target: int, size: int) -> None:
    os.ftruncate(target, size)
    at = 0
    while at < size:
        try:
            at = os.lseek(source, at, os.SEEK_DATA)
        except OSError as e:
            if e.errno == errno.ENXIO:
                break
            raise
        end = os.lseek(source, at, os.SEEK_HOLE)
        while at < end:
            done = _copy_part(source, target, at, end - at)
            if not done:
                raise wii_saves.Refused("the drive image got shorter")
            at += done


def _copy_part(source: int, target: int, at: int, count: int) -> int:
    try:
        return os.copy_file_range(source, target, min(count, 64 << 20), at, at)
    except OSError as e:
        if e.errno not in (errno.EXDEV, errno.EINVAL, errno.ENOSYS, errno.EOPNOTSUPP):
            raise
    return os.pwrite(target, os.pread(source, min(count, 8 << 20), at), at)


def error_of(e: Exception) -> str:
    if isinstance(e, Busy):
        return "running"
    if isinstance(e, DriveFull):
        return "drive_full"
    if isinstance(e, OSError) and e.errno == errno.ENOSPC:
        return "no_space"
    if isinstance(e, BadDrive) and not isinstance(e, BadSave):
        return "bad_drive"
    return "failed"
