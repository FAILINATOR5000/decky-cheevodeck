import re
import shlex
import time
from itertools import pairwise
from pathlib import Path

_LAUNCH = "Expanded emulator launch command:"
_LAUNCHING = 'Launching game "'
_FILES = ("es_log.txt.bak", "es_log.txt")
_LINE = re.compile(r"([A-Z][a-z]{2}) {1,2}(\d{1,2}) (\d\d):(\d\d):(\d\d) Info: {3}(.*)")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_DAY = 24 * 60 * 60
_READ_LIMIT = 1024 * 1024


def is_there(home) -> bool:
    return (Path(home) / "ES-DE" / "logs" / _FILES[-1]).exists()


def launches_since(home, since: int) -> list:
    found = []
    now = time.time()
    for name in _FILES:
        path = Path(home) / "ES-DE" / "logs" / name
        try:
            written = int(path.stat().st_mtime)
            if written <= since:
                continue
            lines = _tail(path)
        except OSError:
            continue
        found.extend(launch for launch in _launches(lines, written) if since < launch[0] <= now)
    return sorted(found, key=lambda launch: launch[0])


def _tail(path: Path) -> list:
    with open(path, "rb") as handle:
        size = handle.seek(0, 2)
        handle.seek(max(0, size - _READ_LIMIT))
        return handle.read(_READ_LIMIT).decode("utf-8", "replace").split("\n")


def _launches(lines: list, written: int) -> list:
    found = []
    for line, after in pairwise([*lines, ""]):
        said = _LINE.fullmatch(line)
        when = _when(said, written) if said is not None else None
        if when is None:
            continue
        if said.group(6).startswith(_LAUNCHING):
            found.append((when, []))
        elif said.group(6) == _LAUNCH:
            if found and not found[-1][1]:
                found.pop()
            found.append((when, _arguments(after)))
    return found


def _arguments(line: str) -> list:
    command = _LINE.fullmatch(line)
    try:
        return shlex.split(command.group(6)) if command is not None else []
    except ValueError:
        return []


def _when(said, written: int):
    if said.group(1) not in _MONTHS:
        return None
    month, year = _MONTHS.index(said.group(1)) + 1, time.localtime(written).tm_year
    day, hour, minute, second = (int(said.group(at)) for at in (2, 3, 4, 5))
    for each in (year, year - 1):
        try:
            when = int(time.mktime((each, month, day, hour, minute, second, 0, 0, -1)))
        except (OverflowError, ValueError):
            return None
        if when <= written + 1:
            return when
        if when <= written + _DAY:
            return None
    return None
