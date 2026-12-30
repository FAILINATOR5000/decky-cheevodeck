import ctypes
import hashlib
import struct
import subprocess
import sys
import threading
import time

HEADER = 0x4000
CHUNK = 1 << 20
SECTIONS_MAX = 0x10000
TELL_BYTES = 64 << 20
BLOCKS_MAX = 1 << 22
PIECE = 1 << 17


def _counter(base: bytes, offset: int) -> bytes:
    return base[:8] + struct.pack(">Q", offset >> 4)


class Cipher:
    def __init__(self):
        self._lib = ctypes.CDLL("libcrypto.so.3")
        for name in ("EVP_CIPHER_CTX_new", "EVP_aes_128_ctr"):
            getattr(self._lib, name).restype = ctypes.c_void_p
        self._lib.EVP_EncryptInit_ex.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
                                                 ctypes.c_char_p, ctypes.c_char_p]
        self._lib.EVP_EncryptUpdate.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(ctypes.c_int),
                                                ctypes.c_char_p, ctypes.c_int]
        self._context = self._lib.EVP_CIPHER_CTX_new()
        self._out = ctypes.create_string_buffer(CHUNK + 32)
        self._size = ctypes.c_int()

    def start(self, key: bytes, counter: bytes) -> None:
        if self._lib.EVP_EncryptInit_ex(self._context, self._lib.EVP_aes_128_ctr(), None, key, counter) != 1:
            raise ValueError("cipher")

    def update(self, data: bytes) -> bytes:
        if self._lib.EVP_EncryptUpdate(self._context, self._out, ctypes.byref(self._size), data, len(data)) != 1:
            raise ValueError("cipher")
        return ctypes.string_at(self._out, self._size.value)


def _exactly(handle, size: int) -> bytes:
    data = handle.read(size)
    if len(data) != size:
        raise ValueError("short")
    return data


def _layout(handle, start: int):
    handle.seek(start + HEADER)
    magic, count = struct.unpack("<8sQ", _exactly(handle, 16))
    if magic != b"NCZSECTN" or not 0 < count <= SECTIONS_MAX:
        raise ValueError("not an ncz")
    sections = []
    for _ in range(count):
        offset, size, kind, _pad, key, counter = struct.unpack("<QQQQ16s16s", _exactly(handle, 64))
        sections.append((offset, size, kind in (3, 4), key, counter))
    if sections[0][0] > HEADER:
        sections.insert(0, (HEADER, sections[0][0] - HEADER, False, b"", b""))
    body = handle.tell()
    fixed = handle.read(24)
    if fixed[:8] != b"NCZBLOCK":
        return sections, body, None
    exponent, blocks, total = fixed[11], *struct.unpack_from("<IQ", fixed, 12)
    if not 14 <= exponent <= 32 or not 0 < blocks <= BLOCKS_MAX:
        raise ValueError("blocks")
    sizes = struct.unpack(f"<{blocks}I", _exactly(handle, 4 * blocks))
    return sections, handle.tell(), (1 << exponent, sizes, total)


def _pieces(handle, left: int, size: int):
    while left > 0:
        data = _exactly(handle, min(size, left))
        left -= len(data)
        yield data, not left


def _stored(pieces):
    yield struct.pack("<IBB", 0xFD2FB528, 0, 0x58)
    for data, last in pieces:
        yield struct.pack("<I", int(last) | len(data) << 3)[:3] + data


def _feed(path, body: int, end: int, blocks, out) -> None:
    try:
        with open(path, "rb") as handle, out:
            handle.seek(body)
            if blocks is None:
                out.writelines(data for data, _last in _pieces(handle, end - body, CHUNK))
                return
            full, sizes, total = blocks
            for index, size in enumerate(sizes):
                if size < min(full, total - index * full):
                    out.writelines(data for data, _last in _pieces(handle, size, CHUNK))
                else:
                    out.writelines(_stored(_pieces(handle, size, PIECE)))
    except (OSError, ValueError):
        return


def digest(path, start: int, size: int, speed: float) -> str:
    try:
        with open(path, "rb") as handle:
            handle.seek(start)
            found = hashlib.sha256(_exactly(handle, HEADER))
            sections, body, blocks = _layout(handle, start)
    except OSError as error:
        raise ValueError("unreadable") from error
    unpack = subprocess.Popen(["zstd", "-dqc", "--long=31"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL)
    threading.Thread(target=_feed, args=(path, body, start + size, blocks, unpack.stdin), daemon=True).start()
    cipher = Cipher()
    try:
        at = told = HEADER
        for offset, length, encrypted, key, counter in sections:
            end = offset + length
            if end <= at:
                continue
            if offset > at:
                raise ValueError("gap")
            if encrypted:
                cipher.start(key, _counter(counter, at))
                if at & 15:
                    cipher.update(bytes(at & 15))
            while at < end:
                started = time.monotonic()
                data = _exactly(unpack.stdout, min(CHUNK, end - at))
                found.update(cipher.update(data) if encrypted else data)
                at += len(data)
                if at - told >= TELL_BYTES:
                    told = at
                    print(".", file=sys.stderr, flush=True)
                if speed:
                    time.sleep((time.monotonic() - started) * speed)
        if unpack.stdout.read(1):
            raise ValueError("longer")
    finally:
        unpack.kill()
        unpack.wait()
    return found.hexdigest()


def main() -> int:
    try:
        print(digest(sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), float(sys.argv[4])))
    except (ValueError, struct.error):
        return 1
    except (OSError, AttributeError):
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
