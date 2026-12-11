import hashlib
import os
import re

OPTICAL_SYSTEMS = frozenset((9, 12, 16, 19, 21, 39, 40, 41, 43, 49, 76, 77))
DISK_SYSTEMS = frozenset((29, 37, 38, 47, 81))
SYSTEMS = OPTICAL_SYSTEMS | DISK_SYSTEMS

_DISC = re.compile(r"\s*\((?:Disc|Disk)\s+([0-9]{1,2}|[A-Z])(?:\s+of\s+([0-9]{1,2}))?\)", re.IGNORECASE)
_SIDE = re.compile(r"\s*\(Side\s+([A-Z])\)", re.IGNORECASE)
_DUMP_FLAG = re.compile(r"\s*\[(?:!|[abou][0-9]*|(?:cr|f|h|m|p|t)[0-9]*(?:\s[^\]]*)?)\]")
_EXTENSION = re.compile(r"(?<=[)\]}])\.[A-Za-z0-9]{2,4}$")


def _number(text: str) -> int:
    return int(text) if text.isdigit() else ord(text.upper()) - ord("A") + 1


def _clean(text: str) -> str:
    return " ".join(_DUMP_FLAG.sub("", _SIDE.sub("", text)).split())


def parse(name: str):
    name = _EXTENSION.sub("", name.strip())
    disc = _DISC.search(name)
    side = _SIDE.search(name)
    found = disc or side
    if found is None:
        return None
    position = (_number(disc.group(1)) if disc else 1, _number(side.group(1)) if side else 0)
    lettered = disc is not None and not disc.group(1).isdigit()
    count = int(disc.group(2)) if disc and disc.group(2) else 0
    return _clean(name[:found.start()]), _clean(name[found.end():]), position, lettered, count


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
    for stem, tail, position, letters, count, entry in rows:
        exact.setdefault((stem, tail), {}).setdefault(position, []).append(entry)
        lettered[stem] = lettered.get(stem, False) or letters
        counts[(stem, tail)] = max(counts.get((stem, tail), 0), count)
    merged = []
    for (stem, tail), discs in exact.items():
        home = next((release for release in merged
                     if release["stem"] == stem and not release["discs"].keys() & discs.keys()), None)
        if home is None:
            merged.append({"stem": stem, "tails": [tail], "discs": dict(discs), "lettered": lettered[stem],
                           "count": counts[(stem, tail)]})
        else:
            home["tails"].append(tail)
            home["discs"].update(discs)
            home["count"] = max(home["count"], counts[(stem, tail)])
    return merged


def releases(entries: list) -> list:
    tagged, single = [], {}
    for entry in entries:
        found = parse(os.path.basename(entry["path"]))
        if found is None:
            single.setdefault(file_key(entry), []).append(entry)
        else:
            tagged.append((*found, entry))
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
        by_name.append((release["stem"], sorted(release["tails"]), len(by_name)))
    taken = set()
    for _stem, _tails, at in sorted(by_name):
        release = grouped[at]
        keys = [file_key(entry) for entry in release["entries"]]
        release["key"] = next((key for key in keys if key not in taken), "")
        if not release["key"]:
            release["key"] = hashlib.md5(f"{release['name']}\0{keys[0]}".encode("utf-8", "surrogateescape")).hexdigest()
        taken.add(release["key"])
    for key, files in single.items():
        grouped.append({"key": key, "name": "", "entries": files, "discs": [], "lettered": False})
    return grouped
