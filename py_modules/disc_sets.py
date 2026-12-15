import hashlib
import os
import re

OPTICAL_SYSTEMS = frozenset((9, 12, 16, 19, 21, 39, 40, 41, 43, 49, 76, 77))
DISK_SYSTEMS = frozenset((29, 37, 38, 47, 81))
SYSTEMS = OPTICAL_SYSTEMS | DISK_SYSTEMS

_DISC = re.compile(r"\s*\((?:Disc|Disk)\s+([0-9]{1,2}|[A-Z])(?:\s+of\s+([0-9]{1,2}))?\)", re.IGNORECASE)
_SIDE = re.compile(r"\s*\(Side\s+([A-Z])\)", re.IGNORECASE)
_TAG = re.compile(
    r"\s*(?:(\()|\[)\s*(?:"
    r"(?:(?:Disc|Disk)(?:\s*(?P<number>[0-9]{1,2})(?P<sub>[A-Z])?|\s+(?P<letter>[A-Z]))|CD\s*(?P<cd>[0-9]{1,2}))"
    r"(?:\s*of\s*(?P<count>[0-9]{1,2}))?(?:\s*,?\s+Side\s+(?P<side>[A-Z]))?"
    r"|(?P<bare>[0-9]{1,2})\s+of\s+(?P<total>[0-9]{1,2})"
    r")\s*(?(1)\)|\])",
    re.IGNORECASE)
CD_MAX = 20
_DUMP_FLAG = re.compile(r"\s*\[(?:!|[abou][0-9]*|(?:cr|f|h|m|p|t)[0-9]*(?:\s[^\]]*)?)\]")
_EXTENSION = re.compile(r"(?<=[)\]}])\.[A-Za-z0-9]{2,4}$")


def _number(text: str) -> int:
    return int(text) if text.isdigit() else ord(text.upper()) - ord("A") + 1


def _clean(text: str) -> str:
    return " ".join(_DUMP_FLAG.sub("", _SIDE.sub("", text)).split())


def _today(name: str):
    disc = _DISC.search(name)
    side = _SIDE.search(name)
    found = disc or side
    if found is None:
        return None
    position = (_number(disc.group(1)) if disc else 1, _number(side.group(1)) if side else 0)
    lettered = disc is not None and not disc.group(1).isdigit()
    count = int(disc.group(2)) if disc and disc.group(2) else 0
    return _clean(name[:found.start()]), _clean(name[found.end():]), position, lettered, count


def _tagged(name: str):
    for found in _TAG.finditer(name):
        if found.group("bare"):
            disc, count = int(found.group("bare")), int(found.group("total"))
            if count < 2 or not 1 <= disc <= count:
                continue
            side, lettered = None, False
        else:
            raw = found.group("number") or found.group("letter") or found.group("cd")
            disc, count = _number(raw), int(found.group("count") or 0)
            if found.group("cd") and not 1 <= disc <= CD_MAX:
                continue
            if count and disc > count:
                continue
            side, lettered = found.group("side") or found.group("sub"), found.group("letter") is not None
        if side is None:
            fallback = _SIDE.search(name)
            side = fallback.group(1) if fallback else None
        position = (disc, _number(side) if side else 0)
        return _clean(name[:found.start()]), _clean(name[found.end():]), position, lettered, count
    return None


def _parse(name: str):
    name = _EXTENSION.sub("", name.strip())
    if _DISC.search(name) is not None:
        return _today(name), False
    found = _tagged(name)
    if found is not None:
        return found, True
    return _today(name), False


def parse(name: str):
    return _parse(name)[0]


def position_label(position: tuple, lettered: bool = False) -> str:
    disk, side = position
    label = chr(ord("A") + disk - 1) if lettered and 0 < disk <= 26 else str(disk)
    return f"{label}{chr(ord('A') + side - 1)}" if side else label


def file_key(entry: dict) -> str:
    return entry["hash"] or hashlib.md5(entry["path"].encode("utf-8", "surrogateescape")).hexdigest()


def _merge(rows: list) -> list:
    exact = {}
    lettered = {}
    counts = {}
    for stem, tail, position, letters, count, newer, entry in rows:
        exact.setdefault((stem, tail, newer), {}).setdefault(position, []).append(entry)
        lettered[stem] = lettered.get(stem, False) or letters
        counts[(stem, tail, newer)] = max(counts.get((stem, tail, newer), 0), count)
    merged = []
    for (stem, tail, newer), discs in exact.items():
        home = next((release for release in merged
                     if release["stem"] == stem and not release["discs"].keys() & discs.keys()), None)
        if home is None:
            merged.append({"stem": stem, "tails": [tail], "discs": dict(discs), "lettered": lettered[stem],
                           "count": counts[(stem, tail, newer)], "newer": newer})
        else:
            home["tails"].append(tail)
            home["discs"].update(discs)
            home["count"] = max(home["count"], counts[(stem, tail, newer)])
            home["newer"] = home["newer"] and newer
    return merged


def releases(entries: list) -> list:
    tagged, newer, single = [], [], {}
    for entry in entries:
        found, spelled = _parse(os.path.basename(entry["path"]))
        if found is None:
            single.setdefault(file_key(entry), []).append(entry)
        else:
            (newer if spelled else tagged).append((*found, spelled, entry))
    known = {file_key(row[-1]) for row in tagged}
    for row in newer:
        if file_key(row[-1]) in known:
            single.setdefault(file_key(row[-1]), []).append(row[-1])
        else:
            tagged.append(row)
    grouped = []
    by_name = []
    for release in _merge(tagged):
        present = sorted(release["discs"])
        disks = {disk for disk, _side in present}
        missing = [(disk, 0) for disk in range(1, release["count"] + 1) if disk not in disks]
        files = [entry for position in present for entry in release["discs"][position]]
        for key in [file_key(entry) for entry in files]:
            files += single.pop(key, [])
        tails = [tail for tail in release["tails"] if tail]
        name = release["stem"] if len(release["tails"]) > 1 or not tails else f"{release['stem']} {tails[0]}"
        grouped.append({
            "key": "",
            "name": name,
            "entries": files,
            "discs": [(position, release["discs"][position][0] if position in release["discs"] else None)
                      for position in sorted(present + missing)],
            "lettered": release["lettered"],
        })
        by_name.append((release["newer"], release["stem"], sorted(release["tails"]), len(by_name)))
    taken = set()
    for _newer, _stem, _tails, at in sorted(by_name):
        release = grouped[at]
        keys = [file_key(entry) for entry in release["entries"]]
        release["key"] = next((key for key in keys if key not in taken), "")
        if not release["key"]:
            release["key"] = hashlib.md5(f"{release['name']}\0{keys[0]}".encode("utf-8", "surrogateescape")).hexdigest()
        taken.add(release["key"])
    for key, files in single.items():
        grouped.append({"key": key, "name": "", "entries": files, "discs": [], "lettered": False})
    return grouped
