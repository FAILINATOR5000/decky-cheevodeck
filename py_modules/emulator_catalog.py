import functools
import os
import re
import shlex
import struct
from pathlib import Path, PurePosixPath

import multiplayer_session as session


RETROARCH = "retroarch"
EDEN = "eden"
EDEN_REPOS = {"stable": "eden-emu/eden", "nightly": "eden-ci/nightly"}
OWN_SERVERS = {"eden-emu/eden": "https://stable.eden-emu.dev/", "eden-ci/nightly": "https://nightly.eden-emu.dev/"}

CATALOG = (
    {"kind": RETROARCH, "name": "RetroArch", "flatpak": session.RETROARCH_FLATPAK, "repo": "", "tag": "",
     "asset": "", "fileName": "", "systems": (), "achievements": True, "via": "flatpak"},
    {"kind": "dolphin", "name": "Dolphin", "flatpak": session.DOLPHIN_FLATPAK,
     "repo": "pkgforge-dev/Dolphin-emu-AppImage", "tag": "", "asset": "Dolphin_Emulator-*-anylinux-x86_64.AppImage",
     "fileName": "Dolphin_Emulator.AppImage", "systems": (16, 19), "achievements": True, "via": "flatpak"},
    {"kind": "pcsx2", "name": "PCSX2", "flatpak": "net.pcsx2.PCSX2", "repo": "PCSX2/pcsx2", "tag": "",
     "asset": "pcsx2-v*-linux-appimage-x64-Qt.AppImage", "fileName": "pcsx2-Qt.AppImage", "systems": (21,),
     "achievements": True, "via": "appimage"},
    {"kind": "duckstation", "name": "DuckStation", "flatpak": "org.duckstation.DuckStation",
     "repo": "stenzek/duckstation", "tag": "latest", "asset": "DuckStation-x64.AppImage",
     "fileName": "DuckStation.AppImage", "systems": (12,), "achievements": True, "via": "appimage"},
    {"kind": "ppsspp", "name": "PPSSPP", "flatpak": session.PPSSPP_FLATPAK, "repo": "hrydgard/ppsspp", "tag": "",
     "asset": "PPSSPP-v*-anylinux-x86_64.AppImage", "fileName": "PPSSPP.AppImage", "systems": (41,),
     "achievements": True, "via": "flatpak"},
    {"kind": "rmg", "name": "RMG", "flatpak": session.RMG_FLATPAK, "repo": "Rosalie241/RMG", "tag": "",
     "asset": "RMG-Portable-Linux64-v*.AppImage", "fileName": "RMG.AppImage", "systems": (2,),
     "achievements": False, "via": "flatpak"},
    {"kind": "melonds", "name": "melonDS", "flatpak": "net.kuribo64.melonDS", "repo": "melonDS-emu/melonDS",
     "tag": "", "asset": "melonDS-*-appimage-x86_64.zip", "fileName": "melonDS.AppImage", "systems": (18, 78),
     "achievements": False, "via": "flatpak"},
    {"kind": "azahar", "name": "Azahar", "flatpak": session.AZAHAR_FLATPAK, "repo": "azahar-emu/azahar", "tag": "",
     "asset": "azahar.AppImage", "fileName": "azahar.AppImage", "systems": (62,), "achievements": False,
     "via": "appimage"},
    {"kind": EDEN, "name": "Eden", "flatpak": session.EDEN_FLATPAK, "repo": EDEN_REPOS["nightly"], "tag": "",
     "asset": "", "fileName": "Eden.AppImage", "systems": (session.SWITCH_SYSTEM,), "achievements": False, "via": "appimage"},
    {"kind": "xemu", "name": "xemu", "flatpak": session.XEMU_FLATPAK, "repo": "xemu-project/xemu", "tag": "",
     "asset": "xemu-*[0-9]-x86_64.AppImage", "fileName": "xemu.AppImage", "systems": (session.XBOX_SYSTEM,),
     "achievements": False, "via": "flatpak"},
)
BY_KIND = {row["kind"]: row for row in CATALOG}
STANDALONES = tuple(row["kind"] for row in CATALOG if row["kind"] != RETROARCH)
TOOLS = {
    "srm": {"kind": "srm", "name": "Steam ROM Manager", "repo": "SteamGridDB/steam-rom-manager", "tag": "",
            "asset": "Steam-ROM-Manager-*.AppImage", "fileName": "Steam-ROM-Manager.AppImage"},
}

SYSTEM_DATABASES = {
    **session.DATABASES,
    16: ("Nintendo - GameCube",),
    19: ("Nintendo - Wii",),
    21: ("Sony - PlayStation 2",),
}
RECOMMENDED_CORES = {
    **{system: core for system, core in session.LINK_CORES.items() if not core.endswith("-standalone")},
    **session.COUCH_CORES,
    27: "fbneo",
    78: session.MELONDS_DS,
    16: "dolphin",
    19: "dolphin",
    21: "pcsx2",
}

KNOWN_REPOS = {
    "pkgforge-dev/dolphin-emu-appimage": "dolphin",
    "pkgforge-dev/melonds-appimage-enhanced": "melonds",
    "eden-emu/eden": EDEN,
    "eden-ci/nightly": EDEN,
}

_NAMES = (
    ("dolphin", re.compile(r"dolphin", re.I)),
    ("pcsx2", re.compile(r"pcsx2", re.I)),
    ("duckstation", re.compile(r"duckstation", re.I)),
    ("ppsspp", re.compile(r"ppsspp", re.I)),
    ("rmg", re.compile(r"(^|[^a-z])rmg([^a-z]|$)|rosalie|mupen", re.I)),
    ("melonds", re.compile(r"melon[ _-]?ds", re.I)),
    ("azahar", re.compile(r"azahar(?![ _-]?room)", re.I)),
    (EDEN, re.compile(r"(?<![a-z])eden(?![a-z]|[ _-]?room)", re.I)),
    ("xemu", re.compile(r"(?<![a-z])xemu(?![a-z])", re.I)),
)
_NOT_THESE = re.compile(r"primehack", re.I)
_SKIPPED = re.compile(r"\.bak|\.old$|\.zsync$", re.I)
_ASSIGN = re.compile(r"^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)=(\S.*)$", re.M)
_IMAGE = re.compile(r"[^\s\"'()|;&<>=]*\.appimage\b", re.I)
_SECTION = re.compile(r"^launch_([a-z0-9]+)\(\)\s*\{(.*?)^\}", re.S | re.M)
_FINDS_IMAGE = re.compile(r"-iname\s+[\"']?\$\{?emuName\}?\*\.appimage", re.I)
_VARIABLE = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)")
_FILE_VERSION = re.compile(r"(?<![a-z0-9])v?(\d+(?:\.\d+)+)", re.I)

SCRIPT_MAX = 512 * 1024
SEARCH_FOLDERS = ("Applications", ".local/bin", "bin", "AppImages")


def kind_by_name(name: str) -> str:
    if _NOT_THESE.search(name):
        return ""
    for kind, pattern in _NAMES:
        if pattern.search(name):
            return kind
    return ""


def is_candidate(name: str) -> bool:
    return name.lower().endswith(".appimage") and not _SKIPPED.search(name[: -len(".appimage")])


def version_from_name(name: str) -> str:
    found = _FILE_VERSION.search(name)
    return found.group(1) if found else ""


def update_info(path) -> str:
    try:
        with open(path, "rb") as handle:
            head = handle.read(64)
            if len(head) < 64 or head[:4] != b"\x7fELF" or head[4] != 2 or head[5] != 1:
                return ""
            table_at, = struct.unpack_from("<Q", head, 0x28)
            size, count, names_index = struct.unpack_from("<HHH", head, 0x3A)
            if size < 64 or not 0 < count <= 512 or names_index >= count:
                return ""
            handle.seek(table_at)
            table = handle.read(size * count)
            if len(table) < size * count:
                return ""

            def section(index):
                name, _kind, _flags, _addr, offset, length = struct.unpack_from("<IIQQQQ", table, index * size)
                return name, offset, length

            _name, offset, length = section(names_index)
            if length > 65536:
                return ""
            handle.seek(offset)
            names = handle.read(length)
            for index in range(count):
                name, offset, length = section(index)
                if names[name:names.find(b"\0", name)] != b".upd_info":
                    continue
                if length > 4096:
                    return ""
                handle.seek(offset)
                return handle.read(length).split(b"\0", 1)[0].decode("utf-8", "replace").strip()
    except (OSError, struct.error):
        return ""
    return ""


_EDEN_INFO = re.compile(r"\beden-(?:emu|emulator|ci)\b", re.I)
_EDEN_NIGHTLY = re.compile(r"v?(\d{10})\.[0-9a-f]{7,40}")
_EDEN_STABLE = re.compile(r"v?(\d{1,4})\.(\d{1,4})(?!\d)")
_EDEN_FILE = re.compile(r"-(legacy|amd64|steamdeck|rog-ally)(?:-(gcc-standard|clang-pgo))?\.appimage", re.I)
EDEN_CPUS = ("legacy", "amd64", "steamdeck", "rog-ally")
EDEN_NIGHTLY_SINCE = 1793569440
EDEN_MOTION_SINCE = 1794086134
EDEN_STABLE_SINCE = (0, 3)
CPU_INFO = Path("/proc/cpuinfo")
_V3 = frozenset("abm avx avx2 bmi1 bmi2 f16c fma movbe".split())
_ZEN2 = _V3 | frozenset("adx aes clflushopt clwb clzero fsgsbase mwaitx pclmulqdq rdpid rdseed sha_ni sse4a wbnoinvd "
                        "xsavec".split())
_ZEN4 = _ZEN2 | frozenset("avx512f avx512bw avx512cd avx512dq avx512vl avx512ifma avx512vbmi avx512_vbmi2 avx512_bf16 "
                          "avx512_bitalg avx512_vnni avx512_vpopcntdq gfni vaes vpclmulqdq".split())


def cpu_for_eden(text: str) -> str:
    found = re.search(r"^flags\s*:(.*)$", text, re.M)
    flags = set(found.group(1).split()) if found else set()
    return "rog-ally" if _ZEN4 <= flags else "steamdeck" if _ZEN2 <= flags else "amd64" if _V3 <= flags else "legacy"


@functools.lru_cache(maxsize=1)
def this_cpu() -> str:
    try:
        return cpu_for_eden(CPU_INFO.read_text(encoding="utf-8", errors="replace"))
    except OSError:
        return "legacy"


def eden_build(info: str, version: str) -> str:
    return "nightly" if "nightly" in info.lower() or _EDEN_NIGHTLY.fullmatch(version) else "stable"


def eden_file_build(path: str, read_version) -> str:
    info = update_info(path)
    answers = update_source(info).get("repo") in OWN_SERVERS
    return eden_build(info, "" if answers else read_version(path))


def eden_new_enough(build: str, version: str, since: int = EDEN_NIGHTLY_SINCE) -> bool:
    if build == "nightly":
        found = _EDEN_NIGHTLY.fullmatch(version)
        return found is None or int(found.group(1)) >= since
    found = _EDEN_STABLE.match(version)
    return found is not None and (int(found.group(1)), int(found.group(2))) >= EDEN_STABLE_SINCE


def eden_source(build: str, info: str, name: str) -> dict:
    found = _EDEN_FILE.search(info) or _EDEN_FILE.search(name)
    cpu, compiler = this_cpu(), "clang-pgo"
    if found and EDEN_CPUS.index(found.group(1).lower()) <= EDEN_CPUS.index(cpu):
        cpu, compiler = found.group(1).lower(), (found.group(2) or compiler).lower()
    return {"repo": EDEN_REPOS[build], "tag": "", "asset": f"Eden-Linux-*-{cpu}-{compiler}.AppImage"}


def update_source(info: str) -> dict:
    if _EDEN_INFO.search(info):
        return eden_source(eden_build(info, ""), info, "")
    parts = info.split("|")
    if len(parts) < 5 or parts[0] != "gh-releases-zsync" or not parts[1] or not parts[2]:
        return {}
    asset = parts[4][: -len(".zsync")] if parts[4].endswith(".zsync") else parts[4]
    return {"repo": f"{parts[1]}/{parts[2]}", "tag": parts[3] if parts[3] != "latest" else "", "asset": asset}


def kind_by_repo(repo: str) -> str:
    known = KNOWN_REPOS.get(repo.lower())
    if known:
        return known
    return kind_by_name(repo.split("/", 1)[-1])


def under_desktop(path, home) -> bool:
    desktop = os.path.join(str(home), "Desktop")
    for form in (os.path.abspath(str(path)), os.path.realpath(str(path))):
        if form == desktop or form.startswith(desktop + "/"):
            return True
    return False


def _expand(text: str, values: dict) -> str:
    return _VARIABLE.sub(lambda found: values.get(found.group(1) or found.group(2), found.group(0)), text)


def _absolute(token: str, values: dict, home: Path):
    path = _expand(token, values)
    if path.startswith("~"):
        path = str(home) + path[1:]
    return path if path.startswith("/") and "$" not in path else None


def script_images(path, home, kind: str = "") -> list:
    home = Path(home)
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            text = handle.read(SCRIPT_MAX)
    except OSError:
        return []
    values = {"HOME": str(home)}
    for name, raw in _ASSIGN.findall(text):
        value = raw.strip().replace('"', "").replace("'", "")
        if name in values or "$(" in value or "`" in value or " " in value:
            continue
        values[name] = _expand(value, values)
    sections = _SECTION.findall(text)
    if not sections:
        sections = [(kind, text)]
    found = []
    for section_kind, body in sections:
        for token in _IMAGE.findall(body):
            image = _absolute(token, values, home)
            if image is None:
                continue
            image_kind = section_kind if section_kind in STANDALONES else kind_by_name(PurePosixPath(image).name)
            if image_kind:
                found.append((image_kind, image))
    named = re.search(r"^\s*emuName=[\"']?([^\"'\s]+)", text, re.M)
    if not found and named and _FINDS_IMAGE.search(text):
        folder = Path(values.get("emusFolder") or home / "Applications")
        prefix = named.group(1).lower()
        try:
            matches = sorted(entry.name for entry in os.scandir(folder)
                             if entry.name.lower().startswith(prefix) and entry.name.lower().endswith(".appimage"))
        except OSError:
            matches = []
        if matches:
            image = str(folder / matches[-1])
            image_kind = kind if kind in STANDALONES else kind_by_name(matches[-1])
            if image_kind:
                found.append((image_kind, image))
    return found


def script_image(path, home, kind: str) -> str:
    image = next((image for found, image in script_images(path, home, kind) if found == kind), "")
    if image:
        return image
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            text = handle.read(SCRIPT_MAX)
    except OSError:
        return ""
    return str(Path(home) / "Applications" / BY_KIND[kind]["fileName"]) if _FINDS_IMAGE.search(text) else ""


def command_images(exe, launch_options, home) -> list:
    home = Path(home)
    tokens = []
    for field in (exe, launch_options):
        if field:
            try:
                tokens.extend(shlex.split(field, posix=True))
            except ValueError:
                tokens.extend(field.split())
    kind = session.emulator_kind(exe, launch_options)
    found = []
    for token in tokens[:3]:
        if token.lower().endswith(".appimage"):
            image = _absolute(token, {"HOME": str(home)}, home)
            if image is not None and kind in STANDALONES:
                found.append((kind, image))
    for token in tokens[:2]:
        if token.endswith(".sh"):
            script = _absolute(token, {"HOME": str(home)}, home)
            if script is not None:
                found.extend(script_images(script, home, kind if kind in STANDALONES else ""))
    return found


def emudeck_paths(home) -> dict:
    home = Path(home)
    paths = {"emulationPath": home / "Emulation", "toolsPath": home / "Emulation" / "tools"}
    for relative in session.EMUDECK_SETTINGS:
        try:
            text = (home / relative).read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        for key in paths:
            found = re.search(rf"^{key}=(.+)$", text, re.M)
            if found:
                value = _absolute(found.group(1).strip().replace('"', "").replace("'", ""), {"HOME": str(home)}, home)
                if value is not None:
                    paths[key] = Path(value)
        break
    return paths


MOUNTS_FILE = Path("/proc/mounts")
MEDIA_ROOT = Path("/run/media")
_MOUNT_ESCAPE = re.compile(r"\\([0-7]{3})")


def removable_mounts() -> list:
    try:
        table = MOUNTS_FILE.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return []
    points = []
    for line in table.splitlines():
        fields = line.split()
        if len(fields) < 2 or not fields[0].startswith("/dev/"):
            continue
        point = Path(_MOUNT_ESCAPE.sub(lambda m: chr(int(m.group(1), 8)), fields[1]))
        if point != MEDIA_ROOT and point.is_relative_to(MEDIA_ROOT):
            points.append(point)
    return points


def roms_folder(home):
    home = Path(home)
    try:
        candidates = [
            emudeck_paths(home)["emulationPath"] / "roms",
            home / "Emulation" / "roms",
            *(point / "Emulation" / "roms" for point in removable_mounts()),
        ]
        for folder in candidates:
            if folder.is_dir():
                return folder
    except Exception:
        return None
    return None


def core_databases(info) -> set:
    return {name.strip() for name in ((info or {}).get("database") or "").split("|") if name.strip()}


def runs_system(databases: set, system_id: int) -> bool:
    return any(name in databases for name in SYSTEM_DATABASES.get(system_id, ()))


_INFO_LINE = re.compile(r'^\s*([A-Za-z0-9_]+)\s*=\s*"?(.*?)"?\s*$')
NIGHTLY_LINE = re.compile(r"^(\d{4}-\d{2}-\d{2}) ([0-9A-Fa-f]{8}) ([A-Za-z0-9_+.-]{1,64})_libretro\.so\.zip$")
NIGHTLY_SIZE = re.compile(r'/([A-Za-z0-9_+.-]{1,64})_libretro\.so\.zip">[^<]*</a>\s*</td>\s*<td class="fb-d">[^<]*</td>\s*'
                          r'<td class="fb-s">(\d+(?:\.\d+)?) (B|KB|MB|GB)</td>', re.IGNORECASE)
SIZE_UNITS = {"B": 1, "KB": 1 << 10, "MB": 1 << 20, "GB": 1 << 30}


def parse_info(text: str) -> dict:
    info = {}
    for line in text.splitlines():
        if line.lstrip().startswith("#"):
            continue
        found = _INFO_LINE.match(line)
        if found:
            info[found.group(1)] = found.group(2)
    return info


def nightly_index(text: str) -> dict:
    cores = {}
    for line in text.splitlines():
        found = NIGHTLY_LINE.match(line.strip())
        if found:
            cores[found.group(3)] = {"crc": found.group(2).lower(), "date": found.group(1), "size": 0}
    return cores


def listing_sizes(html: str) -> dict:
    sizes = {}
    for core, number, unit in NIGHTLY_SIZE.findall(html):
        sizes[core] = int(float(number) * SIZE_UNITS[unit.upper()])
    return sizes


_PRERELEASE = re.compile(r"(?i)nightly|dev|alpha|beta|rc\d*$|preview")
_REPO = re.compile(r"^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$")
_VERSION_TOKEN = re.compile(r"\d+|[a-z]+")
_BEFORE_RELEASE = ("alpha", "beta", "rc")


def version_key(version: str):
    tokens = _VERSION_TOKEN.findall((version or "").lower().lstrip("v"))
    if not any(token.isdigit() for token in tokens):
        return None
    key = []
    for token in tokens:
        if token.isdigit():
            key.append((0, int(token), ""))
        else:
            key.append((-1 if token in _BEFORE_RELEASE else 1, 0, token))
    return (*key, (0, -1, ""))


def tag_version(tag: str) -> str:
    return tag.split("@", 1)[0].lstrip("vV")


def stable_tag(tag: str) -> bool:
    return bool(tag) and not _PRERELEASE.search(tag)


def valid_repo(repo: str) -> bool:
    return bool(_REPO.match(repo or "")) and ".." not in repo


def flatpak_size(text: str) -> int:
    found = re.match(r"^\s*([\d.]+)\s*([kKMG]?B)", text or "")
    if found is None:
        return 0
    scale = {"B": 1, "kB": 1000, "KB": 1000, "MB": 1000 ** 2, "GB": 1000 ** 3}.get(found.group(2), 1)
    return int(float(found.group(1)) * scale)


def script_runs_flatpak(path, kind: str, flatpak_id: str) -> bool:
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            text = handle.read(SCRIPT_MAX)
    except OSError:
        return False
    sections = dict(_SECTION.findall(text))
    body = sections.get(kind, "") if sections else text
    return re.search(rf"flatpak\s+run\s+(?:--\S+\s+)*{re.escape(flatpak_id)}\b", body, re.I) is not None


def shortcut_install(kind: str, exe: str, launch_options: str, home):
    flatpak_id = BY_KIND[kind]["flatpak"]
    tokens = []
    for field in (exe, launch_options):
        if field:
            try:
                tokens.extend(shlex.split(field, posix=True))
            except ValueError:
                tokens.extend(field.split())
    if any(token.lower() == flatpak_id.lower() for token in tokens):
        return "flatpak", ""
    for found_kind, image in command_images(exe, launch_options, home):
        if found_kind == kind:
            return "appimage", image
    for token in tokens[:2]:
        if token.endswith(".sh"):
            script = _absolute(token, {"HOME": str(home)}, Path(home))
            if script is not None and script_runs_flatpak(script, kind, flatpak_id):
                return "flatpak", ""
    return "", ""
