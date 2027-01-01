"""Turning one of Steam's screenshots into a memory: classify, name, copy.

Everything here is local and synchronous. The caller resolves the path and the
appid from Steam's screenshot event and hands them over; nothing in this module
touches the network, which is what keeps a bad connection from costing somebody
a picture.
"""

import os
import re
import shutil
import threading
from pathlib import Path

import cheevo_check_systems as systems
import decky
import steam_shortcuts
import xemu_files

from utils import atomic_file


SHORTCUT_APPID_FLOOR = 1 << 31

_PNG_END = b"IEND\xaeB`\x82"
_JPEG_END = b"\xff\xd9"

_TAIL_BYTES = 32

COPY_AS_IS_SUFFIXES = {".jpg", ".jpeg", ".avif"}
TRANSCODE_SUFFIXES = {".png"}

_MAX_PROC_ROM_SCAN = 4096

_UNCOMPRESSED_PATH_PATTERN = re.compile(
    r'"InGameOverlayScreenshotSaveUncompressedPath"\s+"([^"]*)"'
)

_uncompressed_lock = threading.Lock()
_uncompressed_cache = {}

_ROM_SUFFIXES = (
    frozenset(systems.ROM_EXTENSIONS)
    | {systems.ZIP_EXTENSION}
    | frozenset(systems.EXTRACT_EXTENSIONS)
)


def is_non_steam_shortcut(app_id, home=None) -> bool:
    """Whether this appid belongs to a shortcut the user added.

    A native Steam game is never a RetroAchievements game, so this is the whole
    of the attribution check. Returns False for anything unreadable, which
    declines to file rather than filing wrongly.
    """
    try:
        wanted = int(app_id)
    except (TypeError, ValueError):
        return False
    if wanted <= 0:
        return False
    if wanted < SHORTCUT_APPID_FLOOR:
        return False
    try:
        return steam_shortcuts.find_shortcut(wanted, home) is not None
    except Exception:
        return False


def looks_complete(path: Path) -> bool:
    """Whether a picture file has its end-of-image marker.

    A non-zero size is not the same as a finished write, and a destination that
    fails this check must never let the source be deleted. Formats with no cheap
    marker pass on a non-zero size.
    """
    try:
        size = path.stat().st_size
    except OSError:
        return False
    if size <= 0:
        return False

    suffix = path.suffix.lower()
    if suffix not in (".png", ".jpg", ".jpeg"):
        return True

    try:
        with path.open("rb") as handle:
            handle.seek(max(0, size - _TAIL_BYTES))
            tail = handle.read(_TAIL_BYTES)
    except OSError:
        return False

    if suffix == ".png":
        return _PNG_END in tail
    return tail.endswith(_JPEG_END)


def rom_path_for_app(app_id, home=None):
    """The ROM a shortcut launches, from the shortcut's own command line.

    Covers the per-ROM shortcuts Steam ROM Manager and EmuDeck create, which is
    most installs. Returns None for a launcher entry like ES-DE, which picks its
    game later and carries no ROM.
    """
    try:
        candidates = steam_shortcuts.rom_candidates_for_app(app_id, home)
    except Exception:
        return None
    for candidate in candidates or []:
        try:
            if os.path.isfile(candidate):
                return candidate
        except OSError:
            continue
    return None


def running_roms(pids) -> list:
    arguments = []
    for pid in pids:
        try:
            raw = Path(f"/proc/{pid}/cmdline").read_bytes()[:_MAX_PROC_ROM_SCAN]
        except OSError:
            continue
        arguments.extend(token.decode("utf-8", "ignore") for token in raw.split(b"\x00"))
    return roms_in(arguments)


def roms_in(arguments) -> list:
    found = {}
    for argument in arguments:
        if argument.startswith("json:"):
            argument = xemu_files.disc_file(argument)
        suffix = Path(argument).suffix.lower()
        if suffix not in _ROM_SUFFIXES and suffix != ".m3u":
            continue
        for path in steam_shortcuts.expand_playlist(argument) if suffix == ".m3u" else [argument]:
            try:
                if os.path.isfile(path):
                    found.setdefault(os.path.realpath(path), path)
            except OSError:
                continue
    return list(found.values())


def _localconfig_for(source: Path):
    """The localconfig.vdf belonging to whoever took this screenshot.

    Walked up from the screenshot's own path rather than guessed, because a
    device can hold several ``userdata/<steamid>`` directories and only one of
    them took this picture.
    """
    for parent in source.parents:
        if parent.parent.name == "userdata":
            return parent / "config" / "localconfig.vdf"
    return None


def uncompressed_dir(source: Path):
    """Where Steam writes its optional uncompressed copies, or None."""
    config = _localconfig_for(source)
    if config is None:
        return None
    try:
        stamp = config.stat()
    except OSError:
        return None

    key = str(config)
    signature = (stamp.st_mtime_ns, stamp.st_size)
    with _uncompressed_lock:
        cached = _uncompressed_cache.get(key)
        if cached is not None and cached[0] == signature:
            return cached[1]

    try:
        text = config.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return None
    match = _UNCOMPRESSED_PATH_PATTERN.search(text)
    folder = Path(match.group(1)) if match and match.group(1).strip() else None

    with _uncompressed_lock:
        _uncompressed_cache[key] = (signature, folder)
    return folder


def uncompressed_twin(source: Path, game_id: str):
    """The PNG Steam wrote alongside this JPEG, or None.

    Steam names the pair from one stamp: the indexed JPEG is
    ``20260916141949_1.jpg`` and the uncompressed copy is
    ``682700_20260916141949_1.png``, where the prefix is the id on the
    screenshot event. So the twin is addressed directly and no directory is ever
    listed.
    """
    if source.suffix.lower() not in (".jpg", ".jpeg"):
        return None
    folder = uncompressed_dir(source)
    if folder is None:
        return None
    prefix = str(game_id or "").strip()
    if not prefix.isdigit():
        return None
    twin = folder / f"{prefix}_{source.stem}.png"
    return twin if twin.is_file() else None


def resolve_title(app_id, payload_title, find_running, home=None) -> str:
    """The name to file a memory under.

    RetroAchievements' own answer first, because that is the game the plugin is
    tracking. Falling back to the ROM's filename covers an account with no RA
    history at all. A launcher shortcut's name is never used: "ES-DE
    (Program)" under a photograph looks deliberate and is worse than nothing.
    """
    title = str(payload_title or "").strip()
    if title:
        return title

    rom = rom_path_for_app(app_id, home)
    roms = [rom] if rom else find_running(app_id)
    return Path(roms[0]).stem if len(roms) == 1 else ""


def _stem_is_free(folder: Path, stem: str) -> bool:
    for suffix in (".png", ".jpg", ".jpeg", ".avif", ".webp"):
        if (folder / (stem + suffix)).exists():
            return False
    return True


def unique_destination(folder: Path, name: str) -> Path:
    """A path in ``folder`` that no picture of any format is already using."""
    stem = Path(name).stem
    suffix = Path(name).suffix
    if _name_is_free(folder, stem, suffix):
        return folder / name
    for index in range(1, 1000):
        if _name_is_free(folder, f"{stem}-{index}", suffix):
            return folder / f"{stem}-{index}{suffix}"
    return folder / f"{stem}-{os.getpid()}{suffix}"


def _name_is_free(folder: Path, stem: str, suffix: str) -> bool:
    return _stem_is_free(folder, stem) and not os.path.lexists(folder / (stem + suffix))


def copy_into(source: Path, folder: Path):
    """Copy a screenshot into its game folder and return the new path.

    Goes through a .tmp sibling renamed into place, so a full disk leaves no
    half-written picture for the metadata row to point at. Steam's own file is
    never moved: it stays exactly where Steam put it.
    """
    if not looks_complete(source):
        decky.logger.warning("memories: source %s is not a finished image, skipping", source.name)
        return None

    destination = unique_destination(folder, source.name)
    try:
        with source.open("rb") as reader, atomic_file(destination) as writer:
            shutil.copyfileobj(reader, writer, 1024 * 1024)
    except OSError as e:
        decky.logger.error("memories: couldn't copy %s (%s)", source.name, type(e).__name__)
        return None

    return destination
