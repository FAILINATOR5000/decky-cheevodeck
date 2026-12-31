import os
import re
from pathlib import Path

import switch_titles

SAVES = Path("user/save")
PROFILES = Path("system/save/8000000000000010/su/avators/profiles.dat")
PROFILES_BYTES = 0x650
FIRST_PROFILE = 0x10
PROFILE_BYTES = 0xC8
NAME_AT = 0x28
NAME_BYTES = 0x20
NOBODY = "0" * 32
OLDER = "0" * 16
PROGRAMS = 16

_USER = re.compile(r"[0-9A-F]{32}")
_ACCOUNT = re.compile(r"[0-9a-f]{32}")


def title_in(rom, user_home) -> str:
    found = switch_titles.game_in(rom, switch_titles.header_cipher(user_home))
    return found[16:].upper() if found is not None and len(found) == 32 else ""


def storage(values: dict, data):
    nand = _chosen(values, "nand_directory")
    saves = _chosen(values, "save_directory") or nand or data / "nand"
    nand = nand or data / "nand"
    if any(not os.path.isdir(folder) for folder in (nand, saves) if folder != data / "nand"):
        return None
    return nand, saves


def _chosen(values: dict, key: str):
    value = values.get(key, "").replace('"', "")
    return Path(value) if value else None


def each_save(target: dict) -> list:
    nand, saves = target["paths"]
    root = saves / SAVES
    names = dict(profiles(nand))
    older = {name for name in _listed(root / OLDER) if _USER.fullmatch(name)}
    newer = {_turned(name).upper() for name in _listed(root / "account") if _ACCOUNT.fullmatch(name)}
    return [{**target, "core": user.lower(), "coreName": names.get(user, ""),
             "paths": _folders(root, user, target["title"])} for user in sorted(older | newer | {NOBODY})]


def moved(target: dict) -> bool:
    zeros, user, _title = target["paths"][0].parts[-3:]
    return zeros == OLDER and os.path.isdir(_newer(target["paths"][0].parents[2], user, target["title"]))


def _newer(root: Path, user: str, title: str) -> Path:
    owner = Path("device") if user == NOBODY else Path("account", _turned(user))
    return root / owner / title / "0"


def _folders(root: Path, user: str, title: str) -> list:
    newer = _newer(root, user, title)
    if os.path.isdir(newer):
        return [newer]
    first = int(title, 16)
    return [root / OLDER / user / f"{program:016X}" for program in range(first, first + PROGRAMS)]


def _turned(user: str) -> str:
    return bytes.fromhex(user)[::-1].hex()


def _listed(folder: Path) -> list:
    try:
        return os.listdir(folder)
    except OSError:
        return []


def profiles(nand: Path) -> list:
    try:
        with open(nand / PROFILES, "rb") as handle:
            data = handle.read(PROFILES_BYTES)
    except OSError:
        return []
    found = []
    for at in range(FIRST_PROFILE, len(data) - PROFILE_BYTES + 1, PROFILE_BYTES):
        user = data[at:at + 16][::-1].hex().upper()
        name = data[at + NAME_AT:at + NAME_AT + NAME_BYTES].split(b"\0")[0].decode("utf-8", "ignore").strip()
        if user != NOBODY:
            found.append((user, name))
    return found
