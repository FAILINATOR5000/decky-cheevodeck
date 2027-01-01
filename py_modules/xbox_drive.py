import struct
import zlib

E_START, E_SIZE = 0xABE80000, 0x1312D6000
SECTOR = 512
OFFSET = 0x00FFFFFFFFFFFE00
ONLY_USE = 1 << 63
COMPRESSED = 1 << 62
READS_AS_ZERO = 1
NAME_MAX = 42
FOLDER = 0x10
DELETED = 0xE5
UNUSED = (0x00, 0xFF)
ENTRY = 64
DEPTH_MAX = 16
SAVE_MAX = 512 << 20
SNAPSHOTS_MAX = 65536


class BadDrive(Exception):
    pass


class BadSave(BadDrive):
    pass


class DriveFull(BadDrive):
    pass


class Image:
    def __init__(self, handle):
        self._file = handle
        self.cluster = SECTOR
        head = self._raw(0, 104)
        magic, version, backing, _length, self._bits, self.size, crypt, self._l1_count, self._l1_at, \
            self._refs_at, self._refs_clusters = struct.unpack_from(">4sIQIIQIIQQI", head)
        if magic != b"QFI\xfb" or version not in (2, 3) or not 12 <= self._bits <= 21:
            raise BadDrive("not a qcow2 image")
        features = struct.unpack_from(">Q", head, 72)[0] if version == 3 else 0
        self._ref_order = struct.unpack_from(">I", head, 96)[0] if version == 3 else 4
        if version == 3 and any(head[88:96]):
            raise BadDrive("bitmaps xemu doesn't make")
        if backing or crypt or features & ~1 or self._ref_order != 4:
            raise BadDrive("a kind of qcow2 image xemu doesn't make")
        self.unclean = bool(features & 1)
        self.cluster = 1 << self._bits
        self._per_table = self.cluster // 8
        if self._l1_count * self.cluster * self._per_table < self.size or self._l1_count > 1 << 22:
            raise BadDrive("the tables don't cover the disk")
        self._l1 = list(struct.unpack(f">{self._l1_count}Q", self._raw(self._l1_at, 8 * self._l1_count)))
        self._tables = {}
        self._next = None

    def _raw(self, at, count):
        if (count > self.cluster or at >> 62) and at + count > self._file.seek(0, 2):
            raise BadDrive("the image ends too early")
        self._file.seek(at)
        data = self._file.read(count)
        if len(data) != count:
            raise BadDrive("the image ends too early")
        return data

    def _put(self, at, data):
        self._file.seek(at)
        self._file.write(data)

    def _table(self, index):
        if index not in self._tables:
            at = self._l1[index] & OFFSET
            self._tables[index] = list(struct.unpack(f">{self._per_table}Q", self._raw(at, self.cluster))) if at else None
        return self._tables[index]

    def _cluster_data(self, number):
        table = self._table(number // self._per_table)
        entry = table[number % self._per_table] if table else 0
        if entry & COMPRESSED:
            at, count = self._packed(entry)
            self._file.seek(at)
            try:
                data = zlib.decompressobj(-15).decompress(self._file.read(count), self.cluster)
            except zlib.error:
                data = b""
            if len(data) != self.cluster:
                raise BadDrive("a compressed part is broken")
            return data
        if entry & READS_AS_ZERO or not entry & OFFSET:
            return bytes(self.cluster)
        return self._raw(entry & OFFSET, self.cluster)

    def _packed(self, entry):
        shift = 62 - (self._bits - 8)
        at = entry & ((1 << shift) - 1)
        sectors = ((entry & (COMPRESSED - 1)) >> shift) + 1
        return at, sectors * SECTOR - (at & (SECTOR - 1))

    def read(self, at, count):
        if at < 0 or count < 0 or at + count > self.size:
            raise BadDrive("outside the disk")
        parts = []
        while count:
            number, inside = divmod(at, self.cluster)
            part = min(count, self.cluster - inside)
            table = self._table(number // self._per_table)
            entry = table[number % self._per_table] if table else 0
            if entry & (COMPRESSED | READS_AS_ZERO) or not entry & OFFSET:
                parts.append(self._cluster_data(number)[inside:inside + part])
            else:
                parts.append(self._raw((entry & OFFSET) + inside, part))
            at += part
            count -= part
        return b"".join(parts)

    def write(self, at, data):
        if at < 0 or at + len(data) > self.size:
            raise BadDrive("outside the disk")
        if self.unclean:
            raise BadDrive("closed badly, xemu has to repair it first")
        done = 0
        while done < len(data):
            number, inside = divmod(at + done, self.cluster)
            part = min(len(data) - done, self.cluster - inside)
            self._put(self._own(number) + inside, data[done:done + part])
            done += part

    def _own(self, number):
        index, slot = divmod(number, self._per_table)
        self._own_table(index)
        table = self._tables[index]
        entry = table[slot]
        if entry & ONLY_USE and entry & OFFSET and not entry & (COMPRESSED | READS_AS_ZERO):
            return entry & OFFSET
        data = self._cluster_data(number)
        new = self._allocate()
        self._put(new, data)
        if entry & COMPRESSED:
            first, count = self._packed(entry)
            for used in range(first // self.cluster, (first + count - 1) // self.cluster + 1):
                self._count(used, -1)
        elif entry & OFFSET:
            self._count((entry & OFFSET) // self.cluster, -1)
        table[slot] = new | ONLY_USE
        self._put((self._l1[index] & OFFSET) + 8 * slot, struct.pack(">Q", table[slot]))
        return new

    def _own_table(self, index):
        entry = self._l1[index]
        if entry & ONLY_USE and entry & OFFSET:
            self._table(index)
            return
        table = self._table(index) or [0] * self._per_table
        new = self._allocate()
        self._put(new, struct.pack(f">{self._per_table}Q", *table))
        if entry & OFFSET:
            self._count((entry & OFFSET) // self.cluster, -1)
        self._tables[index] = table
        self._l1[index] = new | ONLY_USE
        self._put(self._l1_at + 8 * index, struct.pack(">Q", self._l1[index]))

    def _allocate(self):
        number = self._unused()
        self._put(number * self.cluster, bytes(self.cluster))
        self._count(number, 1)
        return number * self.cluster

    def _unused(self):
        if self._next is None:
            self._file.seek(0, 2)
            self._next = -(-self._file.tell() // self.cluster)
        while self._counted(self._next):
            self._next += 1
        self._next += 1
        return self._next - 1

    def _counted(self, number):
        index, slot = divmod(number, self.cluster // 2)
        if index >= self._refs_clusters * self._per_table:
            raise BadDrive("the image can't grow any further")
        block = struct.unpack(">Q", self._raw(self._refs_at + 8 * index, 8))[0] & OFFSET
        return struct.unpack(">H", self._raw(block + 2 * slot, 2))[0] if block else 0

    def _count(self, number, change):
        per_block = self.cluster // 2
        index, slot = divmod(number, per_block)
        if index >= self._refs_clusters * self._per_table:
            raise BadDrive("the image can't grow any further")
        entry_at = self._refs_at + 8 * index
        block = struct.unpack(">Q", self._raw(entry_at, 8))[0] & OFFSET
        if not block:
            block_number = self._next
            self._next += 1
            if self._counted(block_number):
                raise BadDrive("the image can't grow any further")
            block = block_number * self.cluster
            self._put(block, bytes(self.cluster))
            if block_number // per_block != index:
                raise BadDrive("the image can't grow any further")
            self._put(block + 2 * (block_number % per_block), struct.pack(">H", 1))
            self._put(entry_at, struct.pack(">Q", block))
        at = block + 2 * slot
        count = struct.unpack(">H", self._raw(at, 2))[0] + change
        if not 0 <= count <= 0xFFFF:
            raise BadDrive("a wrong count in the image")
        self._put(at, struct.pack(">H", count))

    def check(self):
        self._file.seek(0, 2)
        length = self._file.tell()
        used = {}

        def add(at, count, table=True):
            if table and at % self.cluster:
                raise BadDrive("a table in the wrong place")
            if at >= length or at + count > length + self.cluster:
                raise BadDrive("something past the end of the image")
            for number in range(at // self.cluster, (at + count - 1) // self.cluster + 1):
                used[number] = used.get(number, 0) + 1

        head = self._raw(0, 72)
        snapshots, snapshots_at = struct.unpack_from(">IQ", head, 60)
        if snapshots > SNAPSHOTS_MAX:
            raise BadDrive("more snapshots than there can be")
        add(0, 1)
        add(self._refs_at, self._refs_clusters * self.cluster)
        blocks = struct.unpack(f">{self._refs_clusters * self._per_table}Q",
                               self._raw(self._refs_at, self._refs_clusters * self.cluster))
        for block in blocks:
            if block & ~OFFSET:
                raise BadDrive("marks nobody makes")
            if block & OFFSET:
                add(block & OFFSET, 1)
        lists = [(self._l1_at, self._l1_count, True)]
        at = snapshots_at
        for _number in range(snapshots):
            entry = self._raw(at, 40)
            table_at, count, id_size, name_size = struct.unpack_from(">QIHH", entry)
            lists.append((table_at, count, False))
            at += -(-(40 + struct.unpack_from(">I", entry, 36)[0] + id_size + name_size) // 8) * 8
        if snapshots:
            add(snapshots_at, at - snapshots_at)
        only = []
        for table_at, count, active in lists:
            add(table_at, 8 * count)
            for entry in struct.unpack(f">{count}Q", self._raw(table_at, 8 * count)):
                if entry & ~(OFFSET | ONLY_USE):
                    raise BadDrive("marks nobody makes")
                if not entry & OFFSET:
                    continue
                add(entry & OFFSET, 1)
                if active and entry & ONLY_USE:
                    only.append(entry & OFFSET)
                for inner in struct.unpack(f">{self._per_table}Q", self._raw(entry & OFFSET, self.cluster)):
                    if inner & COMPRESSED:
                        first, size = self._packed(inner)
                        add(first, size, table=False)
                    elif inner & ~(OFFSET | ONLY_USE | READS_AS_ZERO):
                        raise BadDrive("marks nobody makes")
                    elif inner & OFFSET:
                        add(inner & OFFSET, 1)
                        if active and inner & ONLY_USE:
                            only.append(inner & OFFSET)
        counts = [struct.unpack(f">{self.cluster // 2}H", self._raw(block & OFFSET, self.cluster)) if block & OFFSET
                  else None for block in blocks]

        def counted(number):
            index, slot = divmod(number, self.cluster // 2)
            return counts[index][slot] if index < len(counts) and counts[index] else 0

        if any(counted(number) < times for number, times in used.items()) \
                or any(counted(at // self.cluster) != 1 for at in only):
            raise BadDrive("the image's own counts are wrong")


class Plain:
    unclean = False

    def __init__(self, handle):
        self._file = handle
        handle.seek(0, 2)
        self.size = handle.tell()

    def read(self, at, count):
        self._inside(at, count)
        self._file.seek(at)
        data = self._file.read(count)
        if len(data) != count:
            raise BadDrive("the image ends too early")
        return data

    def write(self, at, data):
        self._inside(at, len(data))
        self._file.seek(at)
        self._file.write(data)

    def _inside(self, at, count):
        if at < 0 or count < 0 or at + count > self.size:
            raise BadDrive("outside the disk")

    def check(self):
        pass


def drive(handle):
    handle.seek(0)
    return Image(handle) if handle.read(4) == b"QFI\xfb" else Plain(handle)


class Volume:
    def __init__(self, image, start=E_START, size=E_SIZE):
        self._image, self._start = image, start
        head = image.read(start, 16)
        magic, _volume, sectors, self.root = struct.unpack("<4sIII", head)
        if magic != b"FATX" or sectors not in (1, 2, 4, 8, 16, 32, 64, 128):
            raise BadDrive("no Xbox file system")
        self.unit = sectors * SECTOR
        count = size // self.unit
        self._wide = count >= 0xFFF0
        width = 4 if self._wide else 2
        self._table_at = start + 0x1000
        table_size = -(-count * width // 0x1000) * 0x1000
        self._data_at = self._table_at + table_size
        self._units = (start + size - self._data_at) // self.unit
        raw = image.read(self._table_at, table_size)
        self._next = list(struct.unpack(f"<{table_size // width}{'I' if self._wide else 'H'}", raw))
        self._end = 0xFFFFFFFF if self._wide else 0xFFFF
        self._free_from = 2
        self._touched = set()
        self._others = set()

    def _chain(self, first):
        chain, seen = [], set()
        while True:
            if not 1 <= first <= self._units or first in seen:
                raise BadDrive("a broken file table")
            chain.append(first)
            seen.add(first)
            first = self._next[first]
            if first >= self._end - 7:
                return chain
            if first == 0:
                raise BadDrive("a file that ends in free space")

    def _at(self, unit):
        return self._data_at + (unit - 1) * self.unit

    def _entries(self, first):
        for unit in self._chain(first):
            raw = self._image.read(self._at(unit), self.unit)
            for at in range(0, self.unit, ENTRY):
                length = raw[at]
                if length in UNUSED:
                    return
                if length == DELETED:
                    continue
                if length > NAME_MAX:
                    raise BadDrive("a broken folder")
                name = raw[at + 2:at + 2 + length].decode("latin-1")
                start, size = struct.unpack_from("<II", raw, at + 44)
                yield self._at(unit) + at, name, raw[at + 1], start, size, raw[at + 52:at + 64]

    def find(self, path):
        entry = (None, "", FOLDER, self.root, 0, b"")
        for part in path.split("/"):
            if not entry[2] & FOLDER:
                return None
            entry = next((row for row in self._entries(entry[3]) if row[1].lower() == part.lower()), None)
            if entry is None:
                return None
        return entry

    def tree(self, path, skip=None):
        entry = self.find(path)
        if entry is None or not entry[2] & FOLDER:
            return None
        found = {}
        try:
            self._collect(entry[3], "", found, 0, skip, [SAVE_MAX])
        except BadDrive as e:
            raise BadSave(str(e)) from e
        return found

    def _collect(self, first, under, found, depth, skip, left):
        if depth > DEPTH_MAX:
            raise BadDrive("folders too deep")
        for _place, name, attributes, start, size, times in self._entries(first):
            if skip and skip(name):
                continue
            if name in ("", ".", "..") or "/" in name or "\0" in name or under + name in found:
                raise BadDrive("a name that can't be kept")
            if attributes & FOLDER:
                found[under + name] = (attributes, times, None)
                self._collect(start, under + name + "/", found, depth + 1, None, left)
            else:
                left[0] -= size
                if left[0] < 0:
                    raise BadDrive("too large for a save")
                found[under + name] = (attributes, times, self._contents(start, size))

    def _contents(self, first, size):
        if not size:
            return b""
        chain = self._chain(first)
        if len(chain) * self.unit < size:
            raise BadDrive("a file shorter than it says")
        return b"".join(self._image.read(self._at(unit), self.unit) for unit in chain)[:size]

    def replace(self, path, tree, times, stay=None):
        parent, _sep, name = path.rpartition("/")
        home = self.find(parent) if parent else (None, "", FOLDER, self.root, 0, b"")
        if home is None:
            if tree is None:
                return
            self._add(self.root, parent, FOLDER, times, None)
            home = self.find(parent)
        old = self.find(path)
        if old is not None and not old[2] & FOLDER:
            raise BadSave("a file where the game's folder should be")
        if old is not None:
            inside, whole = self._readable(old[3])
            staying = [entry for entry in inside if stay and stay(entry[1])]
            if staying and not whole:
                raise BadSave("the game's folder can't be read to its end")
            for entry in inside:
                if entry not in staying:
                    self._drop(entry)
            if not whole or (tree is None and not staying):
                self._drop(old)
                old = None
        if tree is not None:
            folders = {"": old[3] if old is not None else self._add(home[3], name, FOLDER, times, None)}
            for relative in sorted(tree, key=lambda one: one.count("/")):
                above, _sep, last = relative.rpartition("/")
                attributes, stamp, data = tree[relative]
                folders[relative] = self._add(folders[above], last, attributes, stamp, data)
        self._save_table()

    def _readable(self, first):
        found = []
        try:
            for entry in self._entries(first):
                found.append(entry)
        except BadDrive:
            return found, False
        return found, True

    def _drop(self, entry, above=()):
        place, _name, attributes, start, _size, _times = entry
        if attributes & FOLDER and start not in above and len(above) < DEPTH_MAX:
            for inner in self._readable(start)[0]:
                self._drop(inner, (*above, start))
        try:
            chain = self._chain(start) if start and start not in above else []
        except BadDrive:
            chain = []
        for unit in chain:
            if unit not in self._others:
                self._set(unit, 0)
                self._free_from = min(self._free_from, unit)
        self._image.write(place, bytes([DELETED]))

    def survey(self, paths, stay=None):
        ours = {path.lower() for path in paths}
        found, walked = {}, set()
        self._others = set()

        def walk(first, under, saves, mine):
            inside, whole = self._readable(first)
            walked.add(first)
            if not mine:
                self._others.update(self._chain(first) if whole else [first])
                if not whole:
                    found[under] = "broken"
            for place, name, attributes, start, size, times in inside:
                at = f"{under}/{name}" if under else name
                if mine and not (stay and stay(name)):
                    continue
                own = at.lower() in ours
                row = (place, attributes, start, size, times)
                try:
                    chain = self._chain(start) if start else []
                    if not own:
                        self._others.update(chain)
                    if attributes & FOLDER:
                        if not own:
                            found[at] = row
                        if start not in walked:
                            walk(start, at, name.upper() in ("UDATA", "TDATA") if not under
                                 else saves and not name.startswith("$"), own)
                        continue
                    total = zlib.crc32(struct.pack(f"<{len(chain)}I", *chain))
                    for unit in chain if saves else ():
                        total = zlib.crc32(self._image.read(self._at(unit), self.unit), total)
                    found[at] = (*row, total)
                except BadDrive:
                    if not own:
                        self._others.add(start)
                        found[at] = (*row, "broken")

        walk(self.root, "", False, False)
        return found

    def _set(self, unit, value):
        self._next[unit] = value
        self._touched.add(unit)

    def _take(self, count):
        units = []
        unit = self._free_from
        while len(units) < count:
            if unit > self._units:
                raise DriveFull("the Xbox drive is full")
            if self._next[unit] == 0 and unit not in self._others:
                units.append(unit)
            unit += 1
        self._free_from = unit
        for this, after in zip(units, [*units[1:], self._end], strict=False):
            self._set(this, after)
        return units

    def _add(self, folder, name, attributes, times, data):
        encoded = name.encode("latin-1")
        if not 1 <= len(encoded) <= NAME_MAX or len(times) != 12:
            raise BadDrive("a name the Xbox can't hold")
        if attributes & FOLDER:
            data, size = b"\xff" * self.unit, 0
        else:
            size = len(data)
        units = self._take(-(-len(data) // self.unit)) if data else []
        for number, unit in enumerate(units):
            part = data[number * self.unit:(number + 1) * self.unit]
            self._image.write(self._at(unit), part.ljust(self.unit, b"\0"))
        entry = struct.pack("<BB42sII", len(encoded), attributes, encoded.ljust(NAME_MAX, b"\xff"),
                            units[0] if units else 0, size) + times
        self._image.write(self._slot(folder), entry)
        return units[0] if units else 0

    def _slot(self, folder):
        chain = self._chain(folder)
        for unit in chain:
            raw = self._image.read(self._at(unit), self.unit)
            for at in range(0, self.unit, ENTRY):
                if raw[at] == DELETED:
                    return self._at(unit) + at
                if raw[at] in UNUSED:
                    if at + ENTRY < self.unit:
                        self._image.write(self._at(unit) + at + ENTRY, b"\xff")
                    elif unit != chain[-1]:
                        self._image.write(self._at(chain[chain.index(unit) + 1]), b"\xff")
                    return self._at(unit) + at
        more = self._take(1)[0]
        self._image.write(self._at(more), b"\xff" * self.unit)
        self._set(chain[-1], more)
        return self._at(more)

    def _save_table(self):
        kind, width = ("<I", 4) if self._wide else ("<H", 2)
        for unit in sorted(self._touched):
            self._image.write(self._table_at + unit * width, struct.pack(kind, self._next[unit]))
        self._touched.clear()
