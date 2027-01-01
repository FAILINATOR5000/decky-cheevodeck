import hashlib
import struct
from itertools import islice

MAGIC = b"MICROSOFT*XBOX*MEDIA"
SECTOR = 2048
STARTS = (0, 0x18300000)
FOLDER_MAX = (1 << 18) + SECTOR
FOLDER_ROWS_MAX = 1 << 16
DISC_ROWS_MAX = 100000
PATH_MAX = 1000
PROGRAM = "default.xbe"
PROGRAM_MAX = 64 << 20
HEADER = 0x1000
CERTIFICATE = 0x1D0
FOLDER = 0x10
CONSOLE_UPDATE = "$systemupdate"
MEDIA_CHECK = b"\xe8\xca\xfd\xff\xff\x85\xc0\x7d"
MEDIA_CHECK_OFF = b"\xe8\xca\xfd\xff\xff\x85\xc0\xeb"


def read_disc(path):
    try:
        with open(path, "rb") as handle:
            start, root, _whole = _root(handle)
            program = _program(root)
            return _game(handle, start, program) if program is not None else None
    except (OSError, struct.error):
        return None


def seed_of(game: dict) -> str:
    return game.get("program") or game["titleId"].rjust(32, "0")


def is_other_disc(path) -> bool:
    try:
        with open(path, "rb") as handle:
            start, root, whole = _root(handle)
    except OSError:
        return False
    return start is None or (whole and _program(root) is None)


def version_key(path) -> str:
    try:
        with open(path, "rb") as handle:
            start, root, whole = _root(handle)
            program = _program(root)
            if program is None:
                return ""
            text = [_program_hash(handle, start, program), str(_is_cut(handle, start, root, whole))]
            text += sorted(f"{name}\0{size}" for name, _sector, size in _walk(handle, start, root) if not name.endswith("/"))
    except OSError:
        return ""
    return hashlib.md5("\n".join(text).encode("utf-8")).hexdigest()


def cut_short(path) -> bool:
    with open(path, "rb") as handle:
        start, root, whole = _root(handle)
        return start is not None and _is_cut(handle, start, root, whole)


def _is_cut(handle, start: int, root: bytes, whole: bool) -> bool:
    length = handle.seek(0, 2)
    ends = [start + sector * SECTOR + size for _path, sector, size in _walk(handle, start, root) if size]
    return not whole or any(end > length for end in ends)


def _root(handle) -> tuple:
    for start in STARTS:
        handle.seek(start + 32 * SECTOR)
        head = handle.read(28)
        if len(head) == 28 and head.startswith(MAGIC):
            sector, size = struct.unpack_from("<II", head, 20)
            root = _table(handle, start, sector, size)
            return start, root, len(root) >= min(size, FOLDER_MAX)
    return None, b"", True


def _table(handle, start: int, sector: int, size: int) -> bytes:
    handle.seek(start + sector * SECTOR)
    return handle.read(min(size, FOLDER_MAX))


def _program(root: bytes):
    return next((entry for entry in _entries(root) if entry[0].lower() == PROGRAM), None)


def _game(handle, start: int, program: tuple):
    _name, sector, size, _attributes = program
    at = start + sector * SECTOR
    handle.seek(at)
    head = handle.read(min(size, HEADER))
    if not head.startswith(b"XBEH"):
        return None
    base, = struct.unpack_from("<I", head, 0x104)
    certificate_at, = struct.unpack_from("<I", head, 0x118)
    if not 0 <= certificate_at - base <= size - CERTIFICATE:
        return None
    handle.seek(at + certificate_at - base)
    title, = struct.unpack_from("<I", handle.read(CERTIFICATE), 8)
    game = {"titleId": f"{title:08x}"}
    if not _has_publisher(title):
        game["program"] = _program_hash(handle, start, program)
        if not game["program"]:
            return None
    return game


def _has_publisher(title: int) -> bool:
    return title.to_bytes(4, "big")[:2].isalnum()


def _program_hash(handle, start: int, program: tuple) -> str:
    _name, sector, size, _attributes = program
    handle.seek(start + sector * SECTOR)
    wanted = min(size, PROGRAM_MAX)
    data = handle.read(wanted)
    if len(data) < wanted:
        return ""
    return hashlib.md5(data.replace(MEDIA_CHECK_OFF, MEDIA_CHECK)).hexdigest()


def _walk(handle, start: int, root: bytes):
    return islice(_all_rows(handle, start, root), DISC_ROWS_MAX)


def _all_rows(handle, start: int, root: bytes):
    above, table, waiting = "", root, []
    while True:
        for name, sector, size, attributes in _entries(table):
            path = above + name.lower()
            if not attributes & FOLDER:
                yield path, sector, size
            elif path != CONSOLE_UPDATE:
                yield path + "/", sector, size
                if size and len(path) < PATH_MAX:
                    waiting.append((path + "/", sector, size))
        if not waiting:
            return
        above, sector, size = waiting.pop()
        table = _table(handle, start, sector, size)


def _entries(table: bytes):
    return islice(_tree(table), FOLDER_ROWS_MAX)


def _tree(table: bytes):
    waiting = [0]
    while waiting:
        at = waiting.pop()
        if at + 14 > len(table):
            continue
        left, right, sector, size, attributes, length = struct.unpack_from("<HHIIBB", table, at)
        if left == 0xFFFF:
            continue
        yield table[at + 14:at + 14 + length].decode("latin-1"), sector, size, attributes
        waiting += [4 * step for step in (left, right) if step]
