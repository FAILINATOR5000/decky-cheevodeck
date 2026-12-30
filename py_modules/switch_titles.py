import functools
import os
import re
import struct
from pathlib import Path

import switch_container

KEY_FILES = (
    ".local/share/eden/keys/prod.keys",
    ".var/app/dev.eden_emu.eden/data/eden/keys/prod.keys",
    "Applications/user/keys/prod.keys",
)

ADDON = "addon"
UNKNOWN = "unknown"
SOLID = "solid"

NCZ_TABLE = 0x4000
NCZ_SECTION = 0x40
NCZ_SECTIONS_MAX = 0x10000

SECTOR = 0x200
FIRST_GAME = 0x0100000000010000
UPDATE = 0x800
FAMILY = 0x1FFF

_HEADER_KEY = re.compile(rb"\s*header_key\s*=\s*([0-9a-fA-F]{64})\s*")
_TICKET = re.compile(r"([0-9a-f]{16})[0-9a-f]{16}\.tik")
_XML_ID = re.compile(rb"<Id>\s*0x([0-9a-fA-F]{16})\s*</Id>")
_NAMED = re.compile(r"[\[(]([0-9a-fA-F]{16})[\])]")
_MAX_XML = 1 << 16


def _double(value: int) -> int:
    value <<= 1
    return value ^ 0x11B if value & 0x100 else value


def _times(value: int, factor: int) -> int:
    total = 0
    while factor:
        if factor & 1:
            total ^= value
        value = _double(value)
        factor >>= 1
    return total


@functools.lru_cache(maxsize=1)
def _tables() -> tuple:
    box = [0] * 256
    left = right = 1
    while True:
        left ^= _double(left)
        for shift in (1, 2, 4):
            right ^= right << shift
        right &= 0xFF
        if right & 0x80:
            right ^= 0x09
        turned = right
        for shift in (1, 2, 3, 4):
            turned ^= ((right << shift) | (right >> (8 - shift))) & 0xFF
        box[left] = turned ^ 0x63
        if left == 1:
            break
    box[0] = 0x63
    back = [0] * 256
    for index, value in enumerate(box):
        back[value] = index
    return box, back, *([_times(value, factor) for value in range(256)] for factor in (9, 11, 13, 14))


def _round_keys(key: bytes) -> list:
    box = _tables()[0]
    words = [list(key[at:at + 4]) for at in range(0, 16, 4)]
    step = 1
    for at in range(4, 44):
        word = list(words[at - 1])
        if at % 4 == 0:
            word = [box[byte] for byte in word[1:] + word[:1]]
            word[0] ^= step
            step = _double(step)
        words.append([old ^ new for old, new in zip(words[at - 4], word, strict=True)])
    flat = [byte for word in words for byte in word]
    return [flat[at:at + 16] for at in range(0, 176, 16)]


def _encrypt(keys: list, block: bytes) -> bytes:
    box = _tables()[0]
    state = [byte ^ key for byte, key in zip(block, keys[0], strict=True)]
    for number in range(1, 11):
        state = [box[state[(at + 4 * (at % 4)) % 16]] for at in range(16)]
        if number < 10:
            mixed = []
            for at in range(0, 16, 4):
                a, b, c, d = state[at:at + 4]
                every = a ^ b ^ c ^ d
                mixed += [a ^ every ^ _double(a ^ b), b ^ every ^ _double(b ^ c),
                          c ^ every ^ _double(c ^ d), d ^ every ^ _double(d ^ a)]
            state = mixed
        state = [byte ^ key for byte, key in zip(state, keys[number], strict=True)]
    return bytes(state)


def _decrypt(keys: list, block: bytes) -> bytes:
    _box, back, by_9, by_11, by_13, by_14 = _tables()
    state = [byte ^ key for byte, key in zip(block, keys[10], strict=True)]
    for number in range(9, -1, -1):
        state = [back[state[(at - 4 * (at % 4)) % 16]] for at in range(16)]
        state = [byte ^ key for byte, key in zip(state, keys[number], strict=True)]
        if number:
            mixed = []
            for at in range(0, 16, 4):
                a, b, c, d = state[at:at + 4]
                mixed += [by_14[a] ^ by_11[b] ^ by_13[c] ^ by_9[d], by_9[a] ^ by_14[b] ^ by_11[c] ^ by_13[d],
                          by_13[a] ^ by_9[b] ^ by_14[c] ^ by_11[d], by_11[a] ^ by_13[b] ^ by_9[c] ^ by_14[d]]
            state = mixed
    return bytes(state)


class HeaderCipher:
    def __init__(self, key: bytes):
        self._data = _round_keys(key[:16])
        self._tweak = _round_keys(key[16:])

    def decrypt(self, data: bytes, sector: int) -> bytes:
        out = bytearray()
        for start in range(0, len(data), SECTOR):
            tweak = int.from_bytes(_encrypt(self._tweak, sector.to_bytes(16, "big")), "little")
            for at in range(start, min(start + SECTOR, len(data)), 16):
                mask = tweak.to_bytes(16, "little")
                block = bytes(byte ^ key for byte, key in zip(data[at:at + 16], mask, strict=True))
                out += bytes(byte ^ key for byte, key in zip(_decrypt(self._data, block), mask, strict=True))
                tweak <<= 1
                if tweak >> 128:
                    tweak ^= (1 << 128) | 0x87
            sector += 1
        return bytes(out)

    def title_id(self, head: bytes):
        if len(head) < 32:
            return None
        plain = self.decrypt(head[:32], 1)
        if plain[:3] != b"NCA":
            return None
        return struct.unpack_from("<Q", plain, 16)[0]


def header_cipher(user_home):
    for name in KEY_FILES:
        try:
            with open(os.path.join(user_home, name), "rb") as handle:
                for line in handle:
                    found = _HEADER_KEY.fullmatch(line)
                    if found is not None:
                        return HeaderCipher(bytes.fromhex(found.group(1).decode("ascii")))
        except OSError:
            continue
    return None


def _is_game(title_id: int) -> bool:
    return title_id & FAMILY < UPDATE


def _named_id(name: str):
    for found in _NAMED.finditer(name):
        title_id = int(found.group(1), 16)
        if title_id >= FIRST_GAME:
            return title_id
    return None


def _ids_inside(path: Path, entries: list, metas: list, cipher) -> tuple:
    found = set()
    for entry in entries:
        ticket = _TICKET.fullmatch(entry.name.lower())
        if ticket is not None:
            found.add(int(ticket.group(1), 16))
    read = []
    with path.open("rb") as handle:
        for entry in entries:
            if entry.name.lower().endswith(".cnmt.xml"):
                handle.seek(entry.offset)
                match = _XML_ID.search(handle.read(min(entry.size, _MAX_XML)))
                if match is not None:
                    found.add(int(match.group(1), 16))
        for entry in metas if cipher is not None else ():
            handle.seek(entry.offset + SECTOR)
            title_id = cipher.title_id(handle.read(32))
            if title_id is not None:
                read.append(title_id)
    found = {title_id for title_id in found.union(read) if title_id >= FIRST_GAME}
    return found, len(read) < len(metas) and len(found) < len(metas)


def _in_blocks(handle, entry) -> bool:
    handle.seek(entry.offset + NCZ_TABLE)
    head = handle.read(16)
    count = int.from_bytes(head[8:], "little")
    at = NCZ_TABLE + 16 + count * NCZ_SECTION
    if head[:8] != b"NCZSECTN" or not 0 < count <= NCZ_SECTIONS_MAX or at + 8 > entry.size:
        return False
    handle.seek(entry.offset + at)
    return handle.read(8) == b"NCZBLOCK"


def _any_solid(path: Path, entries: list) -> bool:
    with path.open("rb") as handle:
        return not all(_in_blocks(handle, entry) for entry in entries if entry.name.lower().endswith(".ncz"))


def game_in(path, cipher):
    path = Path(path)
    entries = switch_container.content_entries(path, "secure")
    try:
        if not entries or max(entry.offset + entry.size for entry in entries) > path.stat().st_size:
            return None
        metas = [entry for entry in entries if entry.name.lower().endswith(".cnmt.nca")]
        found, unnamed = _ids_inside(path, entries, metas, cipher)
        solid = _any_solid(path, entries)
    except OSError:
        return None
    named = _named_id(path.name)
    games = [title_id for title_id in found if _is_game(title_id)]
    if not games and unnamed and found and (named is None or _is_game(named)):
        games = found
    if not found and named is not None:
        if not _is_game(named):
            return ADDON
        games = [named]
    if solid and (games or not found):
        return SOLID
    if games:
        return f"{min(games) & ~FAMILY:032x}"
    return ADDON if found else UNKNOWN
