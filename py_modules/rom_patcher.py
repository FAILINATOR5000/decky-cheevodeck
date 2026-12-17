import lzma
import os
import struct
import zlib

CHUNK = 4 * 1024 * 1024
IN_MEMORY_PATCH = 64 * 1024 * 1024
MAX_WINDOW = 64 * 1024 * 1024
MAX_SECTION = 2 * MAX_WINDOW
LZMA_MEMLIMIT = 256 * 1024 * 1024
RECORD_TICK = 4096

IPS = "ips"
UPS = "ups"
BPS = "bps"
PPF = "ppf"
VCDIFF = "vcdiff"
APPLICABLE = (IPS, UPS, BPS, PPF, VCDIFF)


class PatchError(Exception):
    def __init__(self, code, detail=""):
        super().__init__(detail or code)
        self.code = code


def sniff(head):
    if head.startswith(b"PATCH"):
        return IPS
    if head.startswith(b"UPS1"):
        return UPS
    if head.startswith(b"BPS1"):
        return BPS
    if head.startswith(b"\xd6\xc3\xc4\x00"):
        return VCDIFF
    if head.startswith((b"PPF10", b"PPF20", b"PPF30")):
        return PPF
    if head.startswith(b"APS1"):
        return "aps"
    if head.startswith(b"BSDIFF40"):
        return "bsdiff"
    if head.startswith(b"NINJA2"):
        return "rup"
    return None


def output_limit(source_size):
    return max(4 * source_size, source_size + (1 << 30))


def apply(kind, patch_path, source_fd, out, progress=None, cancel=None):
    if kind not in APPLICABLE:
        raise PatchError("unsupported", kind)
    source = _Source(source_fd)
    with _open_patch(patch_path) as patch:
        _APPLY[kind](patch, source, out, _Job(progress, cancel))


def fits(kind, patch_path, source_fd):
    source = _Source(source_fd)
    with _open_patch(patch_path) as patch:
        if kind in (UPS, BPS):
            size, crc = _source_check(patch, kind)
            return source.size == size and _crc_of(source, size) == crc
        if kind == PPF:
            data = _read_whole(patch)
            try:
                _ppf_layout(data, source)
            except PatchError as e:
                if e.code == "wrong_source":
                    return False
                raise
            return True if _ppf_has_check(data) else None
        if kind == VCDIFF:
            return _vcdiff_first_window(patch, source)
    return None


def target_size(kind, patch_path, source_size):
    with _open_patch(patch_path) as patch:
        if kind in (UPS, BPS):
            reader = _Reader(patch)
            reader.take(4)
            reader.varint()
            return reader.varint()
        if kind == IPS:
            return _ips_extent(_read_whole(patch), source_size)
        if kind == VCDIFF:
            return _vcdiff_extent(patch)
        if kind == PPF:
            return _ppf_extent(_read_whole(patch), source_size)
    return source_size


def vcdiff_app_header(patch_path):
    with _open_patch(patch_path) as patch:
        _, info = _vcdiff_header(patch)
    return info["appheader"] or b""


def _open_patch(path):
    return os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC), "rb")


class _Job:
    def __init__(self, progress, cancel):
        self.progress = progress
        self.cancel = cancel

    def tick(self, done):
        self.check()
        if self.progress is not None:
            self.progress(done)

    def check(self):
        if self.cancel is not None and self.cancel():
            raise PatchError("stopped")


class _Source:
    def __init__(self, fd):
        self.fd = fd
        self.size = os.fstat(fd).st_size

    def read_at(self, pos, length):
        if pos < 0 or pos >= self.size:
            return b""
        length = min(length, self.size - pos)
        parts = []
        while length > 0:
            block = os.pread(self.fd, min(length, CHUNK), pos)
            if not block:
                break
            parts.append(block)
            pos += len(block)
            length -= len(block)
        return b"".join(parts)


def _copy_source(source, out, job, crc=False):
    value = 0
    pos = 0
    while pos < source.size:
        block = source.read_at(pos, min(CHUNK, source.size - pos))
        if not block:
            raise OSError(5, "source ended early")
        out.write(block)
        if crc:
            value = zlib.crc32(block, value)
        pos += len(block)
        job.tick(pos)
    return value


def _crc_of(source, size, job=None):
    value = 0
    pos = 0
    while pos < size:
        if job is not None:
            job.check()
        block = source.read_at(pos, min(CHUNK, size - pos))
        if not block:
            break
        value = zlib.crc32(block, value)
        pos += len(block)
    return value


def _out_crc(out, size, job):
    out.flush()
    out.seek(0)
    value = 0
    left = size
    while left > 0:
        job.check()
        block = out.read(min(CHUNK, left))
        if not block:
            break
        value = zlib.crc32(block, value)
        left -= len(block)
    return value


def _read_whole(patch):
    patch.seek(0, os.SEEK_END)
    size = patch.tell()
    if size > IN_MEMORY_PATCH:
        raise PatchError("unsupported", f"patch file of {size} bytes")
    patch.seek(0)
    return patch.read()


class _Reader:
    def __init__(self, f):
        self.f = f
        self.buf = b""
        self.pos = 0
        start = f.tell()
        f.seek(0, os.SEEK_END)
        self.size = f.tell()
        f.seek(start)

    def need(self, n):
        if len(self.buf) - self.pos < n:
            if n - (len(self.buf) - self.pos) > self.size - self.f.tell():
                raise PatchError("bad_patch", "patch ends early")
            self.buf = self.buf[self.pos:] + self.f.read(max(n, CHUNK))
            self.pos = 0
            if len(self.buf) < n:
                raise PatchError("bad_patch", "patch ends early")

    def byte(self):
        self.need(1)
        b = self.buf[self.pos]
        self.pos += 1
        return b

    def take(self, n):
        self.need(n)
        b = self.buf[self.pos:self.pos + n]
        self.pos += n
        return b

    def skip(self, n):
        while n > 0:
            step = min(n, CHUNK)
            self.take(step)
            n -= step

    def varint(self):
        value = 0
        shift = 1
        while True:
            x = self.byte()
            value += (x & 0x7F) * shift
            if x & 0x80:
                return value
            shift <<= 7
            value += shift
            if shift > 1 << 63:
                raise PatchError("bad_patch", "number too long")

    def vint(self):
        value = 0
        for _ in range(10):
            x = self.byte()
            value = (value << 7) | (x & 0x7F)
            if not x & 0x80:
                return value
        raise PatchError("bad_patch", "number too long")

    def at_end(self):
        if self.pos < len(self.buf):
            return False
        self.buf = self.f.read(CHUNK)
        self.pos = 0
        return not self.buf

    def offset(self):
        return self.f.tell() - (len(self.buf) - self.pos)


def _ips_records(data, job=None):
    if not data.startswith(b"PATCH"):
        raise PatchError("bad_patch")
    pos = 5
    count = 0
    while True:
        count += 1
        if job is not None and count % RECORD_TICK == 0:
            job.check()
        if pos + 3 > len(data):
            raise PatchError("bad_patch", "IPS ends without EOF")
        if data[pos:pos + 3] == b"EOF":
            pos += 3
            break
        if pos + 5 > len(data):
            raise PatchError("bad_patch", "IPS record cut short")
        offset = int.from_bytes(data[pos:pos + 3], "big")
        size = int.from_bytes(data[pos + 3:pos + 5], "big")
        pos += 5
        if size:
            if pos + size > len(data):
                raise PatchError("bad_patch", "IPS record cut short")
            yield offset, size, data[pos:pos + size]
            pos += size
        else:
            if pos + 3 > len(data):
                raise PatchError("bad_patch", "IPS record cut short")
            yield offset, int.from_bytes(data[pos:pos + 2], "big"), data[pos + 2]
            pos += 3
    if len(data) - pos == 3:
        yield None, int.from_bytes(data[pos:pos + 3], "big"), None


def _ips_extent(data, source_size):
    end = source_size
    for offset, length, _payload in _ips_records(data):
        if offset is None:
            return length
        end = max(end, offset + length)
    return end


def _apply_ips(patch, source, out, job):
    data = _read_whole(patch)
    for _record in _ips_records(data, job):
        pass
    _copy_source(source, out, job)
    end = source.size
    for offset, length, payload in _ips_records(data, job):
        if offset is None:
            out.truncate(length)
            break
        if offset > end:
            out.truncate(offset)
        out.seek(offset)
        out.write(payload if isinstance(payload, bytes) else bytes((payload,)) * length)
        end = max(end, offset + length)


def _footer(patch, kind):
    patch.seek(0, os.SEEK_END)
    size = patch.tell()
    if size < 19:
        raise PatchError("bad_patch", f"{kind} too short")
    patch.seek(size - 12)
    source_crc, target_crc, patch_crc = struct.unpack("<III", patch.read(12))
    patch.seek(0)
    value = 0
    left = size - 4
    while left > 0:
        block = patch.read(min(CHUNK, left))
        value = zlib.crc32(block, value)
        left -= len(block)
    if value != patch_crc:
        raise PatchError("bad_patch", f"{kind} patch checksum")
    patch.seek(0)
    return size, source_crc, target_crc


def _source_check(patch, kind):
    patch.seek(0, os.SEEK_END)
    size = patch.tell()
    if size < 19:
        raise PatchError("bad_patch", f"{kind} too short")
    patch.seek(size - 12)
    source_crc = struct.unpack("<I", patch.read(4))[0]
    patch.seek(0)
    reader = _Reader(patch)
    reader.take(4)
    return reader.varint(), source_crc


def _apply_ups(patch, source, out, job):
    data = _read_whole(patch)
    if not data.startswith(b"UPS1") or len(data) < 18:
        raise PatchError("bad_patch")
    source_crc, target_crc, patch_crc = struct.unpack("<III", data[-12:])
    if zlib.crc32(data[:-4]) != patch_crc:
        raise PatchError("bad_patch", "UPS patch checksum")
    body_end = len(data) - 12
    source_size, pos = _varint_at(data, 4, body_end)
    target_size, pos = _varint_at(data, pos, body_end)
    if source.size != source_size:
        raise PatchError("wrong_source", "UPS source size")
    if target_size > output_limit(source_size):
        raise PatchError("too_big", f"UPS target of {target_size} bytes")
    if _copy_source(source, out, job, crc=True) != source_crc:
        raise PatchError("wrong_source", "UPS source checksum")
    out.truncate(target_size)
    at = 0
    count = 0
    while pos < body_end:
        count += 1
        if count % RECORD_TICK == 0:
            job.check()
        skip, pos = _varint_at(data, pos, body_end)
        at += skip
        run = data.find(b"\x00", pos, body_end)
        if run < 0:
            raise PatchError("bad_patch", "UPS record without an end")
        xor = data[pos:run][:max(0, target_size - at)]
        if xor:
            out.seek(at)
            here = out.read(len(xor)).ljust(len(xor), b"\x00")
            out.seek(at)
            out.write(bytes(a ^ b for a, b in zip(here, xor, strict=True)))
        at += run - pos + 1
        pos = run + 1
    out.truncate(target_size)
    if _out_crc(out, target_size, job) != target_crc:
        raise PatchError("wrong_result", "UPS target checksum")


def _apply_bps(patch, source, out, job):
    size, source_crc, target_crc = _footer(patch, "BPS")
    reader = _Reader(patch)
    if reader.take(4) != b"BPS1":
        raise PatchError("bad_patch")
    source_size = reader.varint()
    target_size = reader.varint()
    meta_size = reader.varint()
    if meta_size > size:
        raise PatchError("bad_patch", "BPS metadata past the end")
    reader.skip(meta_size)
    if source.size != source_size or _crc_of(source, source_size, job) != source_crc:
        raise PatchError("wrong_source", "BPS source checksum")
    if target_size > output_limit(source_size):
        raise PatchError("too_big", f"BPS target of {target_size} bytes")
    out_at = 0
    source_rel = 0
    target_rel = 0
    body_end = size - 12
    while reader.offset() < body_end:
        word = reader.varint()
        action = word & 3
        length = (word >> 2) + 1
        if out_at + length > target_size:
            raise PatchError("bad_patch", "BPS action past the end")
        if action == 0:
            if out_at + length > source.size:
                raise PatchError("bad_patch", "BPS read past the source")
            _bps_from_source(source, out_at, out, out_at, length, job)
        elif action == 1:
            if reader.offset() + length > body_end:
                raise PatchError("bad_patch", "BPS data runs into the footer")
            done = 0
            while done < length:
                piece = reader.take(min(CHUNK, length - done))
                out.seek(out_at + done)
                out.write(piece)
                done += len(piece)
                job.tick(out_at + done)
        elif action == 2:
            d = reader.varint()
            source_rel += -(d >> 1) if d & 1 else d >> 1
            if source_rel < 0 or source_rel + length > source.size:
                raise PatchError("bad_patch", "BPS source copy outside the source")
            _bps_from_source(source, source_rel, out, out_at, length, job)
            source_rel += length
        else:
            d = reader.varint()
            target_rel += -(d >> 1) if d & 1 else d >> 1
            if not 0 <= target_rel < out_at:
                raise PatchError("bad_patch", "BPS target copy outside what is written")
            _bps_from_target(out, target_rel, out_at, length, job)
            target_rel += length
        out_at += length
        job.tick(out_at)
    if out_at != target_size or _out_crc(out, target_size, job) != target_crc:
        raise PatchError("wrong_result", "BPS target checksum")


def _bps_from_source(source, at, out, out_at, length, job):
    done = 0
    while done < length:
        piece = source.read_at(at + done, min(CHUNK, length - done))
        if not piece:
            raise PatchError("bad_patch", "BPS read past the source")
        out.seek(out_at + done)
        out.write(piece)
        done += len(piece)
        job.tick(out_at + done)


def _bps_from_target(out, start, out_at, length, job):
    period = out_at - start
    pattern = None
    done = 0
    while done < length:
        n = min(CHUNK, length - done)
        if n <= period:
            out.flush()
            out.seek(start + done)
            piece = out.read(n)
        else:
            if pattern is None:
                out.flush()
                out.seek(start)
                pattern = out.read(period)
            offset = done % period
            piece = (pattern * (n // period + 2))[offset:offset + n]
        out.seek(out_at + done)
        out.write(piece)
        done += n
        job.tick(out_at + done)


def _varint_at(data, pos, end):
    value = 0
    shift = 1
    while True:
        if pos >= end:
            raise PatchError("bad_patch", "number cut short")
        x = data[pos]
        pos += 1
        value += (x & 0x7F) * shift
        if x & 0x80:
            return value, pos
        shift <<= 7
        value += shift
        if shift > 1 << 63:
            raise PatchError("bad_patch", "number too long")


PPF_DIZ_BEGIN = b"@BEGIN_FILE_ID.DIZ"


def _ppf_has_check(data):
    if data[3:5] == b"20":
        return True
    return data[3:5] == b"30" and bool(data[57])


def _ppf_layout(data, source):
    version = data[3:5]
    undo = False
    if version == b"10":
        body = 56
        offset_size = 4
    elif version == b"20":
        if len(data) < 1084:
            raise PatchError("bad_patch", "PPF2 too short")
        body = 1084
        offset_size = 4
        if source.size != struct.unpack_from("<I", data, 56)[0]:
            raise PatchError("wrong_source", "PPF2 input size")
        _ppf_blockcheck(source, data[60:1084], 0x9320)
    elif version == b"30":
        if len(data) < 60:
            raise PatchError("bad_patch", "PPF3 too short")
        image_type = data[56]
        undo = bool(data[58])
        offset_size = 8
        if data[57]:
            if len(data) < 1084:
                raise PatchError("bad_patch", "PPF3 too short")
            _ppf_blockcheck(source, data[60:1084], 0x80A0 if image_type == 1 else 0x9320)
            body = 1084
        else:
            body = 60
    else:
        raise PatchError("bad_patch")
    end = len(data)
    if version != b"10" and data[-8:].find(b".DIZ") >= 0:
        cut = data.rfind(PPF_DIZ_BEGIN)
        if cut > body:
            end = cut
    return body, end, offset_size, undo


def _ppf_blockcheck(source, expected, at):
    if source.read_at(at, 1024) != expected:
        raise PatchError("wrong_source", "PPF block check")


def _ppf_records(data, body, end, offset_size, undo, job=None):
    pos = body
    fmt = "<Q" if offset_size == 8 else "<I"
    count = 0
    while pos < end:
        count += 1
        if job is not None and count % RECORD_TICK == 0:
            job.check()
        if pos + offset_size + 1 > end:
            raise PatchError("bad_patch", "PPF record cut short")
        offset = struct.unpack_from(fmt, data, pos)[0]
        size = data[pos + offset_size]
        pos += offset_size + 1
        if pos + size > end:
            raise PatchError("bad_patch", "PPF record cut short")
        yield offset, data[pos:pos + size]
        pos += size * (2 if undo else 1)


def _ppf_extent(data, source_size):
    version = data[3:5]
    if version == b"10":
        body, offset_size, undo = 56, 4, False
    elif version == b"20":
        body, offset_size, undo = 1084, 4, False
    elif version == b"30" and len(data) >= 60:
        body, offset_size, undo = (1084 if data[57] else 60), 8, bool(data[58])
    else:
        raise PatchError("bad_patch")
    end = len(data)
    if version != b"10" and data[-8:].find(b".DIZ") >= 0:
        cut = data.rfind(PPF_DIZ_BEGIN)
        if cut > body:
            end = cut
    furthest = source_size
    for offset, chunk in _ppf_records(data, body, end, offset_size, undo):
        furthest = max(furthest, offset + len(chunk))
    return furthest


def _apply_ppf(patch, source, out, job):
    data = _read_whole(patch)
    body, end, offset_size, undo = _ppf_layout(data, source)
    limit = output_limit(source.size)
    for offset, chunk in _ppf_records(data, body, end, offset_size, undo, job):
        if offset + len(chunk) > limit:
            raise PatchError("too_big", f"PPF record at {offset}")
    _copy_source(source, out, job)
    for offset, chunk in _ppf_records(data, body, end, offset_size, undo, job):
        out.seek(offset)
        out.write(chunk)


VCD_DECOMPRESS = 0x01
VCD_CODETABLE = 0x02
VCD_APPHEADER = 0x04
VCD_SOURCE = 0x01
VCD_TARGET = 0x02
VCD_ADLER32 = 0x04
SECONDARY = {1: "djw", 2: "lzma", 16: "fgk"}

NOOP, ADD, RUN, COPY = 0, 1, 2, 3


def _default_code_table():
    table = [((RUN, 0, 0), (NOOP, 0, 0))]
    for size in range(0, 18):
        table.append(((ADD, size, 0), (NOOP, 0, 0)))
    for mode in range(9):
        table.append(((COPY, 0, mode), (NOOP, 0, 0)))
        for size in range(4, 19):
            table.append(((COPY, size, mode), (NOOP, 0, 0)))
    for mode in range(6):
        for add in range(1, 5):
            for copy in range(4, 7):
                table.append(((ADD, add, 0), (COPY, copy, mode)))
    for mode in range(6, 9):
        for add in range(1, 5):
            table.append(((ADD, add, 0), (COPY, 4, mode)))
    for mode in range(9):
        table.append(((COPY, 4, mode), (ADD, 1, 0)))
    return table


CODE_TABLE = _default_code_table()


def _vint(data, pos):
    value = 0
    for _ in range(10):
        if pos >= len(data):
            raise PatchError("bad_patch", "number cut short")
        x = data[pos]
        pos += 1
        value = (value << 7) | (x & 0x7F)
        if not x & 0x80:
            return value, pos
    raise PatchError("bad_patch", "number too long")


def _vcdiff_header(patch):
    r = _Reader(patch)
    if r.take(4) != b"\xd6\xc3\xc4\x00":
        raise PatchError("bad_patch")
    indicator = r.byte()
    info = {"secondary": None, "codetable": False, "appheader": None}
    if indicator & VCD_DECOMPRESS:
        sid = r.byte()
        info["secondary"] = SECONDARY.get(sid, f"id{sid}")
    if indicator & VCD_CODETABLE:
        info["codetable"] = True
        r.take(r.vint())
    if indicator & VCD_APPHEADER:
        info["appheader"] = r.take(r.vint())
    return r, info


class _Window:
    def __init__(self, r):
        self.indicator = r.byte()
        if self.indicator & VCD_TARGET:
            raise PatchError("unsupported", "VCD_TARGET window")
        self.seg_len = self.seg_pos = 0
        if self.indicator & VCD_SOURCE:
            self.seg_len = r.vint()
            self.seg_pos = r.vint()
        r.vint()
        self.target_len = r.vint()
        if self.target_len > MAX_WINDOW:
            raise PatchError("bad_patch", f"window of {self.target_len} bytes")
        self.delta = r.byte()
        lengths = (r.vint(), r.vint(), r.vint())
        if any(n > MAX_SECTION for n in lengths):
            raise PatchError("bad_patch", "section too large")
        self.checksum = None
        if self.indicator & VCD_ADLER32:
            self.checksum = int.from_bytes(r.take(4), "big")
        self.sections = [r.take(n) for n in lengths]


class _Secondary:
    def __init__(self, kind):
        if kind not in ("lzma", "djw"):
            raise PatchError("unsupported", f"VCDIFF secondary {kind}")
        self.kind = kind
        if kind == "lzma":
            self.streams = [lzma.LZMADecompressor(lzma.FORMAT_XZ, memlimit=LZMA_MEMLIMIT) for _ in range(3)]

    def section(self, which, raw):
        size, pos = _vint(raw, 0)
        if size > MAX_SECTION:
            raise PatchError("bad_patch", "secondary section too large")
        if self.kind == "djw":
            try:
                return _djw_section(raw, pos, size)
            except (_DjwError, IndexError) as e:
                raise PatchError("bad_patch", f"DJW section: {e}") from None
        try:
            out = self.streams[which].decompress(raw[pos:], max_length=size)
        except lzma.LZMAError as e:
            raise PatchError("bad_patch", f"LZMA section: {e}") from None
        if len(out) != size:
            raise PatchError("bad_patch", f"LZMA section size {len(out)} != {size}")
        return out


def _window_target(window, secondary, source):
    data, inst, addr = window.sections
    if window.delta:
        if secondary is None:
            raise PatchError("bad_patch", "compressed section with no compressor named")
        if window.delta & 1:
            data = secondary.section(0, data)
        if window.delta & 2:
            inst = secondary.section(1, inst)
        if window.delta & 4:
            addr = secondary.section(2, addr)
    if window.indicator & VCD_SOURCE:
        if window.seg_pos + window.seg_len > source.size:
            raise PatchError("wrong_source", "window source past the end of the source")
        segment = _Segment(source, window.seg_pos, window.seg_len)
    else:
        segment = _Segment(None, 0, 0)
    try:
        return _decode_window(segment, window.target_len, data, inst, addr)
    except IndexError:
        raise PatchError("bad_patch", "window instructions run past their data") from None


def _vcdiff_start(patch):
    r, info = _vcdiff_header(patch)
    if info["codetable"]:
        raise PatchError("unsupported", "custom code table")
    secondary = _Secondary(info["secondary"]) if info["secondary"] else None
    return r, secondary


def _apply_vcdiff(patch, source, out, job):
    r, secondary = _vcdiff_start(patch)
    limit = output_limit(source.size)
    written = 0
    while not r.at_end():
        window = _Window(r)
        if written + window.target_len > limit:
            raise PatchError("too_big", f"VCDIFF output past {limit} bytes")
        target = _window_target(window, secondary, source)
        if window.checksum is not None and zlib.adler32(target) != window.checksum:
            raise PatchError("wrong_source", "window checksum")
        out.write(target)
        written += len(target)
        job.tick(written)


def _vcdiff_first_window(patch, source):
    r, secondary = _vcdiff_start(patch)
    if r.at_end():
        return None
    window = _Window(r)
    if window.checksum is None or not window.indicator & VCD_SOURCE:
        return None
    try:
        target = _window_target(window, secondary, source)
    except PatchError as e:
        if e.code == "wrong_source":
            return False
        raise
    return zlib.adler32(target) == window.checksum


def _vcdiff_extent(patch):
    r, _ = _vcdiff_header(patch)
    total = 0
    while not r.at_end():
        total += _Window(r).target_len
    return total


class _Segment:
    BLOCK = 1 << 20

    def __init__(self, source, pos, length):
        self.source = source
        self.pos = pos
        self.length = length
        self.cache = {}

    def __len__(self):
        return self.length

    def read(self, a, n):
        out = bytearray()
        while n > 0:
            block = a // self.BLOCK
            data = self.cache.get(block)
            if data is None:
                if len(self.cache) >= 8:
                    self.cache.pop(next(iter(self.cache)))
                start = block * self.BLOCK
                data = self.source.read_at(self.pos + start, min(self.BLOCK, self.length - start))
                if not data:
                    raise PatchError("wrong_source", "source too short")
                self.cache[block] = data
            off = a - block * self.BLOCK
            piece = data[off:off + n]
            if not piece:
                raise PatchError("wrong_source", "source too short")
            out += piece
            a += len(piece)
            n -= len(piece)
        return out


def _decode_window(segment, target_len, data, inst, addr):
    target = bytearray()
    seg_len = len(segment)
    near = [0, 0, 0, 0]
    next_slot = 0
    same = [0] * (3 * 256)
    dpos = ipos = apos = 0
    inst_len = len(inst)
    while ipos < inst_len:
        code = inst[ipos]
        ipos += 1
        for kind, size, mode in CODE_TABLE[code]:
            if kind == NOOP:
                continue
            if size == 0:
                size, ipos = _vint(inst, ipos)
            if len(target) + size > target_len:
                raise PatchError("bad_patch", "window writes past its length")
            if kind == ADD:
                piece = data[dpos:dpos + size]
                if len(piece) != size:
                    raise IndexError
                target += piece
                dpos += size
            elif kind == RUN:
                target += data[dpos:dpos + 1] * size
                if dpos >= len(data):
                    raise IndexError
                dpos += 1
            else:
                here = seg_len + len(target)
                if mode == 0:
                    a, apos = _vint(addr, apos)
                elif mode == 1:
                    a, apos = _vint(addr, apos)
                    a = here - a
                elif mode < 6:
                    a, apos = _vint(addr, apos)
                    a += near[mode - 2]
                else:
                    a = same[(mode - 6) * 256 + addr[apos]]
                    apos += 1
                if not 0 <= a < here:
                    raise PatchError("bad_patch", "COPY outside its window")
                near[next_slot] = a
                next_slot = (next_slot + 1) % 4
                same[a % 768] = a
                if a + size <= seg_len:
                    target += segment.read(a, size)
                else:
                    if a < seg_len:
                        target += segment.read(a, seg_len - a)
                        size -= seg_len - a
                        a = seg_len
                    t = a - seg_len
                    period = len(target) - t
                    if size <= period:
                        target += target[t:t + size]
                    else:
                        target += (target[t:] * (size // period + 1))[:size]
    if len(target) != target_len:
        raise PatchError("bad_patch", f"window length {len(target)} != {target_len}")
    return bytes(target)


DJW_MAX_CODELEN = 20
DJW_TOTAL_CODES = DJW_MAX_CODELEN + 2
DJW_RUN_1 = 1
DJW_EXTRA_12OFFSET = 7
DJW_MAX_CLCLEN = 15
DJW_MAX_GBCLEN = 7
DJW_SECTORSZ_MULT = 5
DJW_TABLE_BITS = 10
DJW_CLEN_MTF_START = [0, 4, 5, 6, 7, 8, 9, 10, 3, 11, 2, 12, 13, 1, 14, 15, 16, 17, 18, 19, 20]


class _DjwError(Exception):
    pass


class _Bits:
    def __init__(self, buf, pos):
        self.buf = buf
        self.pos = pos
        self.byte = 0
        self.mask = 0x100

    def bit(self):
        if self.mask == 0x100:
            if self.pos >= len(self.buf):
                raise _DjwError("end of input")
            self.byte = self.buf[self.pos]
            self.pos += 1
            self.mask = 1
        b = self.byte & self.mask
        self.mask <<= 1
        return 1 if b else 0

    def value(self, nbits):
        v = 0
        for _ in range(nbits):
            v = (v << 1) | self.bit()
        return v


class _Code:
    def __init__(self, clen, abs_max):
        count = [0] * (abs_max + 2)
        for n in clen:
            if n > abs_max:
                raise _DjwError(f"code length {n}")
            count[n] += 1
        min_len = 1
        while min_len <= abs_max and not count[min_len]:
            min_len += 1
        max_len = abs_max
        while max_len and not count[max_len]:
            max_len -= 1
        self.min_len = min_len
        self.max_len = max_len
        self.base = [0] * (abs_max + 2)
        self.limit = [-1] * (abs_max + 2)
        first = [0] * (abs_max + 2)
        if min_len <= max_len:
            self.limit[min_len] = count[min_len] - 1
            for n in range(min_len + 1, max_len + 1):
                last = (self.limit[n - 1] + 1) << 1
                first[n] = first[n - 1] + count[n - 1]
                self.limit[n] = last + count[n] - 1
                self.base[n] = last - first[n]
        self.count = count
        self.first = list(first)
        self.inorder = [0] * sum(count[1:])
        for sym, n in enumerate(clen):
            if n:
                self.inorder[first[n]] = sym
                first[n] += 1
        self.table = None
        self.width = 0

    def build_table(self):
        if self.max_len and self.limit[self.max_len] >= 1 << self.max_len:
            raise _DjwError("invalid code lengths")
        width = min(self.max_len, DJW_TABLE_BITS)
        table = [0] * (1 << width)
        for n in range(self.min_len, width + 1):
            for i in range(self.first[n], self.first[n] + self.count[n]):
                rev = int(format(self.base[n] + i, f"0{n}b")[::-1], 2)
                table[rev::1 << n] = [self.inorder[i] << 5 | n] * (1 << (width - n))
        self.width = width
        self.table = table

    def decode_long(self, acc):
        code = 0
        for n in range(1, self.max_len + 1):
            code = (code << 1) | ((acc >> (n - 1)) & 1)
            if n >= self.min_len and code <= self.limit[n]:
                offset = code - self.base[n]
                if 0 <= offset < len(self.inorder):
                    return self.inorder[offset], n
                break
        raise _DjwError("invalid code")

    def decode(self, bits):
        code = 0
        n = 0
        while True:
            if n == self.max_len:
                raise _DjwError("invalid code")
            n += 1
            code = (code << 1) | bits.bit()
            if n >= self.min_len and code <= self.limit[n]:
                break
        offset = code - self.base[n]
        if offset < 0 or offset >= len(self.inorder):
            raise _DjwError("invalid code")
        return self.inorder[offset]


def _djw_decode_1_2(bits, code, mtf, count, skip=0):
    values = bytearray(count)
    n = rep = pending = shift = 0
    while n < count:
        if skip and n >= skip and values[n - skip] == 0:
            n += 1
            continue
        if rep:
            values[n] = mtf[0]
            n += 1
            rep -= 1
            continue
        if pending:
            if pending >= len(mtf):
                raise _DjwError("invalid move-to-front index")
            sym = mtf.pop(pending)
            mtf.insert(0, sym)
            values[n] = sym
            n += 1
            pending = 0
            continue
        sym = code.decode(bits)
        if sym <= DJW_RUN_1:
            rep = (sym + 1) << shift
            shift += 1
            if shift > 32:
                raise _DjwError("run too long")
        else:
            pending = sym - 1
            shift = 0
    if rep:
        raise _DjwError("invalid repeat code")
    return values


def _djw_section(raw, pos, size):
    if size == 0 or size > 8 * (len(raw) - pos):
        raise _DjwError("invalid output size")
    bits = _Bits(raw, pos)
    groups = bits.value(3) + 1
    if groups > 1:
        sector_size = (bits.value(5) + 1) * DJW_SECTORSZ_MULT
    else:
        sector_size = size
    sectors = 1 + (size - 1) // sector_size

    num = bits.value(4) + DJW_EXTRA_12OFFSET
    cl_clen = [bits.value(4) for _ in range(num)] + [0] * (DJW_TOTAL_CODES - num)
    cl_code = _Code(cl_clen, DJW_MAX_CLCLEN)
    clen = _djw_decode_1_2(bits, cl_code, list(DJW_CLEN_MTF_START), 256 * groups, 256)
    codes = [_Code(clen[g * 256:(g + 1) * 256], DJW_MAX_CODELEN) for g in range(groups)]

    if groups > 1:
        sel_clen = [bits.value(3) for _ in range(groups + 1)]
        sel_code = _Code(sel_clen, DJW_MAX_GBCLEN)
        selectors = _djw_decode_1_2(bits, sel_code, list(range(groups + 1)), sectors)
    else:
        selectors = bytes(sectors)

    for g in selectors:
        if g >= groups:
            raise _DjwError("invalid group")
    return _djw_symbols(bits, codes, selectors, sector_size, size)


def _djw_symbols(bits, codes, selectors, sector_size, size):
    raw = bits.buf
    pos = bits.pos
    acc = nacc = 0
    if bits.mask != 0x100:
        shift = bits.mask.bit_length() - 1
        acc = bits.byte >> shift
        nacc = 8 - shift
    out = bytearray(size)
    o = 0
    for g in selectors:
        code = codes[g]
        if code.table is None:
            code.build_table()
        table = code.table
        mask = (1 << code.width) - 1
        end = min(o + sector_size, size)
        while o < end:
            while nacc < 24 and pos < len(raw):
                acc |= raw[pos] << nacc
                pos += 1
                nacc += 8
            e = table[acc & mask]
            if e:
                sym = e >> 5
                n = e & 31
            else:
                sym, n = code.decode_long(acc)
            if n > nacc:
                raise _DjwError("end of input")
            acc >>= n
            nacc -= n
            out[o] = sym
            o += 1
    if pos - nacc // 8 != len(raw):
        raise _DjwError("unused input")
    return bytes(out)


_APPLY = {
    IPS: _apply_ips,
    UPS: _apply_ups,
    BPS: _apply_bps,
    PPF: _apply_ppf,
    VCDIFF: _apply_vcdiff,
}
