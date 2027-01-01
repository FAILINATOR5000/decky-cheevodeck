import hashlib
import json
import os
from collections import namedtuple
from pathlib import Path

import emulator_catalog as catalog
import xemu_toml

CONFIG_NAME = "xemu.toml"
CONFIG_MAX = 1 << 20
BOOTROM_SIZE = 512
BAD_BOOTROM_MD5 = "196a5f59a13382c185636e691d6c323d"
DISC_MAGIC = b"MICROSOFT*XBOX*MEDIA"
DISC_MAGIC_AT = 0x10000
FULL_DISC_START = 405798912
SECTOR = 2048
DRIVE_SETTING = ("sys", "files", "hdd_path")

Place = namedtuple("Place", "key path named")


def own_folder(home, install: str):
    home = Path(home)
    if install == "flatpak":
        return home / ".var/app" / catalog.BY_KIND["xemu"]["flatpak"] / "data/xemu/xemu"
    if install == "appimage":
        return home / ".local/share/xemu/xemu"
    return None


def setting(place: Place) -> tuple:
    return "sys", "files", place.key


def places(home, install: str, text: str) -> dict:
    own = own_folder(home, install)
    bios = catalog.emudeck_paths(home)["emulationPath"] / "bios"
    values = xemu_toml.values(text)
    found = {}
    for name, key, file_name, folders in (
        ("drive", "hdd_path", "xbox_hdd.qcow2", (own,)),
        ("bootrom", "bootrom_path", "mcpx_1.0.bin", (bios, own)),
        ("bios", "flashrom_path", "Complex_4627v1.03.bin", (bios, own)),
    ):
        raw = values.get(("sys", "files", key))
        named = xemu_toml.string(raw) if raw is not None else ""
        if not named:
            found[name] = Place(key, _default(folders, file_name), False)
        elif os.path.isabs(named):
            found[name] = Place(key, named, True)
    return found


def _default(folders: tuple, file_name: str) -> str:
    paths = [str(folder / file_name) for folder in folders]
    there = next((path for path in paths if os.path.isfile(path)), "")
    return there or next((path for path in paths if os.path.isdir(os.path.dirname(path))), paths[-1])


def read_places(home, install: str) -> dict:
    own = own_folder(home, install)
    if own is None:
        return {}
    try:
        with open(own / CONFIG_NAME, encoding="utf-8", errors="surrogateescape", newline="") as handle:
            text = handle.read(CONFIG_MAX)
    except FileNotFoundError:
        if os.path.lexists(own / CONFIG_NAME):
            return {}
        text = ""
    except OSError:
        return {}
    try:
        return places(home, install, text)
    except ValueError:
        return {}


def lacks(home, install: str, planned_drive: bool = False) -> tuple:
    found = read_places(home, install)
    drive = found.get("drive")
    if drive is not None and not planned_drive and not os.path.isfile(drive.path):
        gate = "xemu_no_drive" if can_have_drive(home, install, drive) else "xemu_drive_gone"
        return gate, {"path": drive.path, "via": install}
    bootrom, bios = found.get("bootrom"), found.get("bios")
    no_bootrom = bootrom is not None and not os.path.isfile(bootrom.path)
    no_bios = bios is not None and not os.path.isfile(bios.path)
    if no_bootrom and no_bios:
        return "xemu_no_files", {"path": bootrom.path, "bios": bios.path}
    if no_bootrom:
        return "xemu_no_bootrom", {"path": bootrom.path}
    if bootrom is not None and _bad_bootrom(bootrom.path):
        return "xemu_bad_bootrom", {"path": bootrom.path}
    if no_bios:
        return "xemu_no_bios", {"path": bios.path}
    return "", {}


def is_there(folder) -> bool:
    real = Path(os.path.realpath(folder))
    if not real.is_dir():
        return False
    media = catalog.MEDIA_ROOT
    if not real.is_relative_to(media):
        return True
    return any(os.path.ismount(each) for each in (real, *real.parents) if each != media and each.is_relative_to(media))


def can_have_drive(home, install: str, drive: Place) -> bool:
    if os.path.lexists(drive.path):
        return False
    folder = Path(drive.path).parent
    if is_there(folder):
        return True
    if folder != own_folder(home, install):
        return False
    while not os.path.lexists(folder):
        folder = folder.parent
    return is_there(folder)


def _bad_bootrom(path: str) -> bool:
    try:
        with open(path, "rb") as handle:
            data = handle.read(BOOTROM_SIZE + 1)
    except OSError:
        return False
    return len(data) != BOOTROM_SIZE or hashlib.md5(data).hexdigest() == BAD_BOOTROM_MD5


def disc_argument(rom: str) -> str:
    try:
        with open(rom, "rb") as handle:
            if _game_starts_at(handle, 0) or not _game_starts_at(handle, FULL_DISC_START):
                return rom
            size = os.fstat(handle.fileno()).st_size - FULL_DISC_START
    except OSError:
        return rom
    disc = {"driver": "raw", "offset": FULL_DISC_START, "size": size - size % SECTOR,
            "file": {"driver": "file", "filename": rom}}
    return "json:" + json.dumps(disc, ensure_ascii=False, separators=(",", ":"))


def _game_starts_at(handle, start: int) -> bool:
    handle.seek(start + DISC_MAGIC_AT)
    return handle.read(len(DISC_MAGIC)) == DISC_MAGIC


def disc_file(argument: str) -> str:
    try:
        path = json.loads(argument.removeprefix("json:"))["file"]["filename"]
    except (ValueError, KeyError, TypeError):
        return ""
    return path if isinstance(path, str) else ""
