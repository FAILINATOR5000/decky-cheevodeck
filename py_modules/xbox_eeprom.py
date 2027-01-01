import struct

SIZE = 256
VIDEO = 0x94
WIDESCREEN = 0x00010000
USER = slice(0x64, 0xC0)
USER_SUM = 0x60
FACTORY = slice(0x34, 0x60)
FACTORY_SUM = 0x30
ADDRESS = slice(0x40, 0x46)


def sound(data: bytes) -> bool:
    return len(data) == SIZE and _word(data, USER_SUM) == _checksum(data[USER]) \
        and _word(data, FACTORY_SUM) == _checksum(data[FACTORY])


def widescreen(data: bytes) -> bool:
    return bool(_word(data, VIDEO) & WIDESCREEN)


def with_widescreen(data: bytes, on: bool) -> bytes:
    out = bytearray(data)
    flags = _word(out, VIDEO) & ~WIDESCREEN
    struct.pack_into("<I", out, VIDEO, flags | WIDESCREEN if on else flags)
    struct.pack_into("<I", out, USER_SUM, _checksum(out[USER]))
    return bytes(out)


def with_address(data: bytes, address: bytes) -> bytes:
    out = bytearray(data)
    out[ADDRESS] = address
    struct.pack_into("<I", out, FACTORY_SUM, _checksum(out[FACTORY]))
    return bytes(out)


def _word(data: bytes, at: int) -> int:
    return struct.unpack_from("<I", data, at)[0]


def _checksum(part: bytes) -> int:
    high = low = 0
    for (word,) in struct.iter_unpack("<I", part):
        total = (high << 32 | low) + word
        high = total >> 32 & 0xFFFFFFFF
        low = total & 0xFFFFFFFF
    return ~(high + low) & 0xFFFFFFFF
