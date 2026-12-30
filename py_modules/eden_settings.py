import re
from pathlib import Path

STABLE_MOST = {(b"UI", b"UIGameList\\game_list_mode"): 1, (b"Renderer", b"scaling_filter"): 12}
MARK = b"\\default"

_NUMBER = re.compile(rb"\s*(\d+)")


def files(home, image) -> list:
    folders = (Path(home) / ".config/eden", Path(image).parent / "user/config")
    return [path for folder in folders for path in (folder / "qt-config.ini", *sorted(folder.glob("custom/*.ini")))
            if path.is_file()]


def for_stable(data: bytes) -> bytes:
    lines = data.split(b"\n")
    section, marks, too_new = b"", {}, set()
    for at, line in enumerate(lines):
        text = line.strip()
        if text.startswith(b"[") and text.endswith(b"]"):
            section = text[1:-1]
            continue
        key, _sep, value = text.partition(b"=")
        if key.endswith(MARK):
            marks[at] = section, key[:-len(MARK)]
            continue
        most, number = STABLE_MOST.get((section, key)), _NUMBER.match(value)
        if most is not None and number is not None and int(number.group(1)) > most:
            too_new.add((section, key))
    for at, setting in marks.items():
        if setting in too_new:
            before, sep, value = lines[at].partition(b"=")
            lines[at] = before + sep + b"true" + (b"\r" if value.endswith(b"\r") else b"")
    return b"\n".join(lines)
