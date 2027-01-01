import hashlib
import json
import os
import re
import shlex
import time
import zipfile
import zlib
from pathlib import Path, PurePosixPath

from multiplayer_protocol import DOLPHIN_NETPLAY_PORT, NETPACKET_CORES

RETROARCH_CONFIGS = (
    ".var/app/org.libretro.RetroArch/config/retroarch/retroarch.cfg",
    ".config/retroarch/retroarch.cfg",
)
PPSSPP_CONFIGS = (
    ".var/app/org.ppsspp.PPSSPP/config/ppsspp/PSP/SYSTEM/ppsspp.ini",
    ".config/ppsspp/PSP/SYSTEM/ppsspp.ini",
)
EMUDECK_SETTINGS = (".config/EmuDeck/settings.sh", "emudeck/settings.sh")
PRODUCT_NAME = "/sys/devices/virtual/dmi/id/product_name"
STEAM_DECK_PRODUCTS = ("Jupiter", "Galileo")

RETROARCH_FLATPAK = "org.libretro.RetroArch"
DEFAULT_CHECK_FRAMES = 600
CHECK_FRAMES = (0, 600, 1800, 3600, 7200, 10800, 14400, 18000, 36000, 54000)
STREAM_BITRATES = (0, 3000, 6000, 10000, 15000, 20000, 30000, 40000, 50000)
PPSSPP_FLATPAK = "org.ppsspp.PPSSPP"

PPSSPP_STANDALONE = "ppsspp-standalone"
GAMBATTE = "gambatte"
SAMEBOY = "sameboy"
PPSSPP_CORE = "ppsspp"
GPSP = "gpsp"
MELONDS_DS = "melondsds"
DOLPHIN_STANDALONE = "dolphin-standalone"
DOLPHIN_FLATPAK = "org.DolphinEmu.dolphin-emu"
RMG_FLATPAK = "com.github.Rosalie241.RMG"
AZAHAR_FLATPAK = "org.azahar_emu.Azahar"
EDEN_FLATPAK = "dev.eden_emu.eden"
XEMU_FLATPAK = "app.xemu.xemu"
XEMU_STANDALONE = "xemu-standalone"
RMG_STANDALONE = "rmg-standalone"
AZAHAR_STANDALONE = "azahar-standalone"
EDEN_STANDALONE = "eden-standalone"
RMG_SERVER = "CheevoDeck"
RMG_SERVER_PORT = 45000
RMG_AUTH = "RMG"
RMG_GUI_SECTION = "Rosalie's Mupen GUI"
RMG_CONTROLLER_1_SECTION = "Rosalie's Mupen GUI - Input Plugin Profile 0"
RMG_DEVICE_AUTOMATIC = 2
RMG_USER_PROFILE = "Rosalie's Mupen GUI - Input Plugin User Profile"
RMG_GAMEPAD = {
    "A": (0, 0, 0, "a"), "B": (0, 2, 0, "x"), "Start": (0, 6, 0, "start"),
    "DpadUp": (0, 11, 0, "dpup"), "DpadDown": (0, 12, 0, "dpdown"),
    "DpadLeft": (0, 13, 0, "dpleft"), "DpadRight": (0, 14, 0, "dpright"),
    "CButtonUp": (1, 3, 0, "righty-"), "CButtonDown": (1, 3, 1, "righty+"),
    "CButtonLeft": (1, 2, 0, "rightx-"), "CButtonRight": (1, 2, 1, "rightx+"),
    "LeftTrigger": (0, 9, 0, "leftshoulder"), "RightTrigger": (0, 10, 0, "rightshoulder"),
    "ZTrigger": (1, 4, 1, "lefttrigger+"),
    "AnalogStickUp": (1, 1, 0, "lefty-"), "AnalogStickDown": (1, 1, 1, "lefty+"),
    "AnalogStickLeft": (1, 0, 0, "leftx-"), "AnalogStickRight": (1, 0, 1, "leftx+"),
}
RMG_NETPLAY_SECTION = "Rosalie's Mupen GUI Netplay"
RMG_ROM_BROWSER_SECTION = "Rosalie's Mupen GUI RomBrowser"

NES_SYSTEM = 7
N64_SYSTEM = 2
GB_SYSTEMS = (4, 6)
GBA_SYSTEM = 5
DS_SYSTEM = 18
GAMECUBE_SYSTEM = 16
N3DS_SYSTEM = 62
SWITCH_SYSTEM = 901
XBOX_SYSTEM = 22
PS1_SYSTEM = 12
BEETLE_PSX_HW = "mednafen_psx_hw"
WII_SYSTEM = 19
DOLPHIN_SYSTEMS = (GAMECUBE_SYSTEM, WII_SYSTEM)
PSP_SYSTEM = 41

LINK_CORES = {4: GAMBATTE, 6: GAMBATTE, GBA_SYSTEM: GPSP, DS_SYSTEM: MELONDS_DS, PSP_SYSTEM: PPSSPP_CORE,
              GAMECUBE_SYSTEM: DOLPHIN_STANDALONE, N3DS_SYSTEM: AZAHAR_STANDALONE,
              SWITCH_SYSTEM: EDEN_STANDALONE, XBOX_SYSTEM: XEMU_STANDALONE}

COUCH_CORES = {
    4: GAMBATTE, 6: GAMBATTE, GBA_SYSTEM: "mgba", NES_SYSTEM: "mesen", 3: "snes9x",
    1: "genesis_plus_gx", 11: "genesis_plus_gx", 15: "genesis_plus_gx", 9: "genesis_plus_gx", 10: "picodrive",
    8: "mednafen_pce", 76: "mednafen_pce", 39: "mednafen_saturn", 25: "stella", 13: "mednafen_lynx",
    14: "mednafen_ngp", 53: "mednafen_wswan", 28: "mednafen_vb", 44: "bluemsx", 56: "neocd",
    PS1_SYSTEM: BEETLE_PSX_HW,
    33: "genesis_plus_gx", 81: "mesen", 49: "mednafen_pcfx", 45: "freeintv", 46: "vecx", 23: "o2em", 57: "freechaf",
    63: "potator", 17: "virtualjaguar", 43: "opera", 69: "sameduck", 24: "pokemini", 60: "mame", 27: "mame",
    51: "prosystem", 29: "bluemsx", 2: "mupen64plus_next", 40: "flycast",
}

COUCH_RECOMMENDED = {**COUCH_CORES, 4: SAMEBOY, 6: SAMEBOY, 1: "picodrive", 11: "picodrive", 15: "picodrive"}

SAVE_PAIRS = {
    frozenset((GAMBATTE, SAMEBOY)): GB_SYSTEMS,
    frozenset(("genesis_plus_gx", "picodrive")): (1, 11, 15),
}


SAVE_FILL = {"picodrive": 0x10000}

STICK_DPAD = {
    1: 1, 9: 1, 10: 1, 11: 1, 15: 1, 33: 1, 3: 1, 7: 1, 81: 1, 4: 1, 6: 1, 5: 1, 24: 1, 28: 1, 69: 1, 8: 1,
    76: 1, 49: 1, 13: 1, 14: 1, 53: 1, 63: 1, 25: 1, 51: 1, 23: 1, 57: 1, 29: 1, 17: 1, 77: 1, 43: 1, 39: 1,
    12: 1, 80: 1, 71: 1, 47: 1,
    DS_SYSTEM: 3, 78: 3, 44: 3,
}
STICK_CHOICES = ("", "on", "off")

STEAM_PAD_NAME = "Steam Virtual Gamepad"

FACE_SWAPS = {"ab": (("b", "a"),), "xy": (("y", "x"),), "abxy": (("b", "a"), ("y", "x"))}
SWAP_CHOICES = ("", "ab", "xy", "abxy")
NO_FACE_SWAP = frozenset((25, 23, 57, 45, 46, 27, 60))
_RETROPAD_IDS = {"b": 0, "y": 1, "a": 8, "x": 9}


def shares_saves(core: str, other: str, system_id: int) -> bool:
    return core != other and system_id in SAVE_PAIRS.get(frozenset((core, other)), ())

GBA_LINK_CODES = frozenset((
    "AW2E", "AW2P", "AWRE", "AWRP", "AXPD", "AXPE", "AXPF", "AXPI", "AXPJ", "AXPS",
    "AXVD", "AXVE", "AXVF", "AXVI", "AXVJ", "AXVS", "B2WE", "B3AE", "B4UE", "B4UP",
    "B85A", "B85P", "BDGE", "BDGP", "BG3E", "BKRJ", "BMGD", "BMGE", "BMGF", "BMGI",
    "BMGJ", "BMGP", "BMGS", "BMGU", "BPED", "BPEE", "BPEF", "BPEI", "BPEJ", "BPES",
    "BPGD", "BPGE", "BPGF", "BPGI", "BPGJ", "BPGS", "BPRD", "BPRE", "BPRF", "BPRI",
    "BPRJ", "BPRS", "BR5E", "BR6E", "BRBE", "BRKE", "BTME", "BTMJ", "BTMP",
))

GEN3_POKEMON_CODES = ("AXV", "AXP", "BPR", "BPG", "BPE")

N3DS_POKEMON_CODES = (("EKJ", "EK2", "ECR", "ECL"), ("BND", "BNE", "A2A", "A2B"))

GC_LAN_GAMES = {
    7693: "Mario Kart: Double Dash!!",
    6151: "Kirby Air Ride",
    28426: "1080° Avalanche",
}
GC_LAN_CODES = ("GM4", "GKY", "GTE")

DOLPHIN_BBA_BUILT_IN = 12

FAKE_HDR_SHADER = "CheevoDeck-FakeHDR"
FAKE_HDR_KEY = f"Graphics.Enhancements.PostProcessingShader={FAKE_HDR_SHADER}"

DOLPHIN_STEREO_OWN_SHADERS = (3, 5)

MELONDS_DS_MIN_VERSION = (1, 2, 0)

MELONDS_DS_WRITES = ("firmware.bin", "dsi_firmware.bin", "wfcsettings.bin")
MELONDS_DS_FOLDER = "melonDS DS"

SESSION_CFG_KEYS = (
    "config_save_on_exit",
    "remap_save_on_exit",
    "cheevos_hardcore_mode_enable",
    "netplay_public_announce",
    "netplay_nat_traversal",
    "netplay_use_mitm_server",
    "netplay_max_connections",
    "netplay_start_as_spectator",
    "netplay_share_digital",
    "netplay_share_analog",
    "game_specific_options",
    "global_core_options",
    "core_options_path",
    "system_directory",
) + tuple(f"netplay_request_device_p{n}" for n in range(1, 17))

MULTITAP_CFG_KEYS = ("input_remap_binds_enable", "input_remapping_directory")

REMAP_BLOCKERS = {
    "input_remapping_directory": None,
    "auto_remaps_enable": ("false", "0"),
    "input_remap_binds_enable": ("false", "0"),
    "input_remap_sort_by_controller_enable": ("true", "1"),
}

DATABASES = {
    1: ("Sega - Mega Drive - Genesis",),
    2: ("Nintendo - Nintendo 64",),
    3: ("Nintendo - Super Nintendo Entertainment System",),
    4: ("Nintendo - Game Boy",),
    5: ("Nintendo - Game Boy Advance",),
    6: ("Nintendo - Game Boy Color",),
    7: ("Nintendo - Nintendo Entertainment System",),
    8: ("NEC - PC Engine - TurboGrafx 16", "NEC - PC Engine SuperGrafx"),
    9: ("Sega - Mega-CD - Sega CD",),
    10: ("Sega - 32X",),
    11: ("Sega - Master System - Mark III",),
    12: ("Sony - PlayStation",),
    13: ("Atari - Lynx",),
    14: ("SNK - Neo Geo Pocket", "SNK - Neo Geo Pocket Color"),
    15: ("Sega - Game Gear",),
    17: ("Atari - Jaguar",),
    18: ("Nintendo - Nintendo DS",),
    23: ("Magnavox - Odyssey2",),
    24: ("Nintendo - Pokemon Mini",),
    25: ("Atari - 2600",),
    27: ("FBNeo - Arcade Games", "MAME", "MAME 2000", "MAME 2003", "MAME 2003-Plus", "MAME 2003 (Midway)",
         "MAME 2009", "MAME 2010", "MAME 2015", "MAME 2016"),
    28: ("Nintendo - Virtual Boy",),
    29: ("Microsoft - MSX", "Microsoft - MSX2"),
    33: ("Sega - SG-1000",),
    39: ("Sega - Saturn",),
    40: ("Sega - Dreamcast",),
    41: ("Sony - PlayStation Portable",),
    43: ("The 3DO Company - 3DO",),
    44: ("Coleco - ColecoVision",),
    45: ("Mattel - Intellivision",),
    46: ("GCE - Vectrex",),
    47: ("NEC - PC-8001 - PC-8801",),
    49: ("NEC - PC-FX",),
    51: ("Atari - 7800",),
    53: ("Bandai - WonderSwan", "Bandai - WonderSwan Color"),
    56: ("SNK - Neo Geo CD",),
    57: ("Fairchild - Channel F",),
    63: ("Watara - Supervision",),
    69: ("Welback - Mega Duck",),
    71: ("Arduboy Inc - Arduboy",),
    76: ("NEC - PC Engine CD - TurboGrafx-CD",),
    77: ("Atari - Jaguar",),
    78: ("Nintendo - Nintendo DSi",),
    80: ("Uzebox",),
    81: ("Nintendo - Family Computer Disk System",),
}

MULTITAP = {
    "snes9x": {"devices": {2: "257"}},
    "genesis_plus_gx": {"devices": {1: "1025", 2: "1025"}},
    "picodrive": {"options": {"picodrive_input1": "4way play"}},
    "mednafen_pce": {"options": {"pce_multitap": "enabled"}},
    "mednafen_psx_hw": {"options": {"beetle_psx_hw_enable_multitap_port1": "enabled",
                                    "beetle_psx_hw_enable_multitap_port2": "disabled"}},
    "mednafen_psx": {"options": {"beetle_psx_enable_multitap_port1": "enabled",
                                 "beetle_psx_enable_multitap_port2": "disabled"}},
    "pcsx_rearmed": {"options": {"pcsx_rearmed_multitap": "port 1"}},
    "mesen-s": {"devices": {2: "513"}},
    "genesis_plus_gx_wide": {"devices": {1: "1025", 2: "1025"}},
    "mednafen_supergrafx": {"options": {"sgx_multitap": "enabled"}},
    "mednafen_saturn": {"options": {"beetle_saturn_multitap_port1": "enabled"}},
    "swanstation": {"options": {"swanstation_ControllerPorts_MultitapMode": "Port1Only"}},
    "kronos": {"options": {"kronos_multitap_port1": "enabled"}},
    "yabause": {"options": {"yabause_multitap_port1": "enabled"}},
    "yabasanshiro": {"options": {"yabasanshiro_multitap_port1": "enabled"}},
    "pcsx2": {"options": {"pcsx2_multitap": "port 1"}},
}

TEAM_PLAYER = {
    "genesis_plus_gx": {"devices": {1: "1537"}},
    "genesis_plus_gx_wide": {"devices": {1: "1537"}},
    "picodrive": {"options": {"picodrive_input1": "team player"}},
}
PORT_TWO = {
    "mednafen_psx_hw": {"options": {"beetle_psx_hw_enable_multitap_port1": "disabled",
                                    "beetle_psx_hw_enable_multitap_port2": "enabled"}},
    "mednafen_psx": {"options": {"beetle_psx_enable_multitap_port1": "disabled",
                                 "beetle_psx_enable_multitap_port2": "enabled"}},
    "swanstation": {"options": {"swanstation_ControllerPorts_MultitapMode": "Port2Only"}},
    "pcsx2": {"options": {"pcsx2_multitap": "port 2"}},
}
def adapters_for(core: str) -> tuple:
    if core in TEAM_PLAYER:
        return ("team", "4way")
    if core in PORT_TWO:
        return ("port1", "port2")
    return ()


def multitap(core: str, adapter: str = "") -> dict:
    if adapter == "team" and core in TEAM_PLAYER:
        return TEAM_PLAYER[core]
    if adapter == "port2" and core in PORT_TWO:
        return PORT_TWO[core]
    return MULTITAP.get(core, {})

_STANDALONE_NAMES = (
    ("ppsspp", ("ppsspp", "ppsspp.sh", "org.ppsspp.ppsspp", "ppssppsdl", "ppssppqt")),
    ("dolphin", ("dolphin", "dolphin-flatpak", "dolphin-emu", "dolphin-emu.sh", "dolphin-emu-wrapper",
                 "org.dolphinemu.dolphin-emu")),
    ("duckstation", ("duckstation", "duckstation.sh", "org.duckstation.duckstation")),
    ("pcsx2", ("pcsx2", "pcsx2-qt", "pcsx2-qt.sh", "net.pcsx2.pcsx2")),
    ("melonds", ("melonds", "melonds.sh", "net.kuribo64.melonds")),
    ("rmg", ("rmg", "rmg.sh", "rosaliesmupengui", "rosaliesmupengui.sh", "com.github.rosalie241.rmg")),
    ("azahar", ("azahar", "azahar.sh", "org.azahar_emu.azahar")),
    ("eden", ("eden", "eden.sh", "dev.eden_emu.eden")),
    ("xemu", ("xemu", "xemu.sh", "xemu-emu.sh", "app.xemu.xemu")),
)
_CPU_FLAGS = {0: "-i", 1: "-j", 2: "-r", 3: "-J"}
_SAVE_FLAGS = {"savefiles_in_content_dir": "inContentDir", "sort_savefiles_enable": "byCore",
               "sort_savefiles_by_content_enable": "byContent"}
_CFG_LINE = re.compile(r'^\s*([A-Za-z0-9_]+)\s*=\s*"?(.*?)"?\s*$')
_INI_LINE = re.compile(r"^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$")


def read_cfg(path) -> dict:
    out = {}
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            for line in handle:
                if line.lstrip().startswith("#"):
                    continue
                found = _CFG_LINE.match(line)
                if found:
                    out[found.group(1)] = found.group(2)
    except OSError:
        pass
    return out


def read_cfg_lines(path) -> list:
    pairs = []
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            for line in handle:
                found = _CFG_LINE.match(line)
                if found and not line.lstrip().startswith("#"):
                    pairs.append((found.group(1), found.group(2)))
    except OSError:
        pass
    return pairs


def _first_values(pairs) -> dict:
    values = {}
    for key, value in pairs:
        values.setdefault(key, value)
    return values


_FIRST_VALUES = {}


def cfg_first_values(path) -> dict:
    try:
        st = os.stat(path)
    except OSError:
        return {}
    stamp = (st.st_mtime_ns, st.st_size)
    hit = _FIRST_VALUES.get(str(path))
    if hit is None or hit[0] != stamp:
        hit = (stamp, _first_values(read_cfg_lines(path)))
        _FIRST_VALUES[str(path)] = hit
    return hit[1]


def write_cfg(pairs) -> str:
    return "".join(f'{key} = "{value}"\n' for key, value in pairs)


def _expand(value: str, home: Path, base: Path):
    if not value or value == "default":
        return None
    if value.startswith("~"):
        return home / value[1:].lstrip("/")
    if value.startswith(":"):
        return base / value[1:].lstrip("/")
    return Path(value)


_retroarchs = {}
RETROARCH_KEPT_SECONDS = 60


def _stat_key(path):
    try:
        st = os.stat(path)
    except OSError:
        return None
    return (st.st_mtime_ns, st.st_size, st.st_ino)


def retroarch(home):
    key = str(home)
    configs = tuple(_stat_key(Path(home) / relative) for relative in RETROARCH_CONFIGS)
    held = _retroarchs.get(key)
    now = time.monotonic()
    if held is not None:
        stamp, made, ra = held
        if now - made < RETROARCH_KEPT_SECONDS and stamp == (configs, _stat_key(ra.info_dir), _stat_key(ra.cores_dir)):
            return ra
    ra = RetroArch(home)
    if ra.cfg_path is None or ra.cfg:
        _retroarchs[key] = ((configs, _stat_key(ra.info_dir), _stat_key(ra.cores_dir)), now, ra)
    return ra


class RetroArch:
    def __init__(self, home):
        self.home = Path(home)
        flatpak = self._flatpak_files()
        configs = RETROARCH_CONFIGS if flatpak is not None else RETROARCH_CONFIGS[1:]
        self.cfg_path = None
        for relative in configs:
            candidate = self.home / relative
            if candidate.is_file():
                self.cfg_path = candidate
                break
        self.cfg = read_cfg(self.cfg_path) if self.cfg_path else {}
        base = self.cfg_path.parent if self.cfg_path else self.home
        self.base = base
        self.bundle = flatpak if self.cfg_path == self.home / RETROARCH_CONFIGS[0] else None
        self.config_dir = self._dir("rgui_config_directory", base / "config")
        self.info_dir = self._dir("libretro_info_path", base / "info")
        self.cores_dir = self._dir("libretro_directory", base / "cores")
        self.remap_dir = self._dir("input_remapping_directory", self.config_dir / "remaps")
        self.system_dir = self._dir("system_directory", base / "system")
        self._info = {}

    def _flatpak_files(self):
        for root in (self.home / ".local/share/flatpak", Path("/var/lib/flatpak")):
            files = root / "app/org.libretro.RetroArch/current/active/files"
            if files.is_dir():
                return files
        return None

    def _dir(self, key: str, fallback):
        found = _expand(self.cfg.get(key, ""), self.home, self.base)
        if found is not None and self.bundle is not None and found.is_relative_to("/app"):
            return self.bundle / found.relative_to("/app")
        return found if found is not None else fallback

    def bundled(self, path) -> bool:
        return self.bundle is not None and Path(path).is_relative_to(self.bundle)

    @property
    def found(self) -> bool:
        return self.cfg_path is not None

    def info(self, core: str):
        if core not in self._info:
            path = self.info_dir / f"{core}_libretro.info"
            self._info[core] = read_cfg(path) if path.is_file() else None
        return self._info[core]

    def core_path(self, core: str) -> Path:
        return self.cores_dir / f"{core}_libretro.so"

    def installed(self, core: str) -> bool:
        return self.core_path(core).is_file() and self.info(core) is not None

    def installed_cores(self) -> list:
        try:
            names = sorted(os.listdir(self.cores_dir))
        except OSError:
            return []
        cores = []
        for name in names:
            if name.endswith("_libretro.so"):
                core = name[: -len("_libretro.so")]
                if self.info(core) is not None:
                    cores.append(core)
        return cores

    def core_name(self, core: str) -> str:
        info = self.info(core) or {}
        return info.get("corename") or core

    def version(self, core: str) -> str:
        version = (self.info(core) or {}).get("display_version") or ""
        return "" if version.lower() == "git" else version

    def runs_system(self, core: str, system_id: int, databases=DATABASES) -> bool:
        wanted = databases.get(system_id)
        if not wanted:
            return False
        listed = {name.strip() for name in ((self.info(core) or {}).get("database") or "").split("|")}
        return any(name in listed for name in wanted)

    def can_couch(self, core: str) -> bool:
        features = ((self.info(core) or {}).get("savestate_features") or "").strip()
        return features in ("", "deterministic")

    def sorts_saves_by_core(self, core: str, rom: Path) -> bool:
        return self.save_settings(core, rom)["byCore"]

    def save_settings(self, core: str, rom: Path) -> dict:
        found = {"folder": self.base / "saves", "inContentDir": False, "byCore": True, "byContent": False,
                 "overrideFolder": False, "overrideContentDir": False}
        if self.cfg_path is None:
            return found
        files = [cfg_first_values(self.cfg_path)]
        if self.loads_overrides():
            files += [cfg_first_values(path) for path in self.override_files(core, rom)]
        for index, values in enumerate(files):
            for key, value in values.items():
                if key == "savefile_directory":
                    found["overrideFolder"] = found["overrideFolder"] or index > 0
                    if value == "default":
                        found["folder"] = self.base / "saves"
                    else:
                        folder = _expand(value, self.home, self.base)
                        if folder is not None and folder.is_dir():
                            found["folder"] = folder
                elif key in _SAVE_FLAGS and value in ("true", "1", "false", "0"):
                    found[_SAVE_FLAGS[key]] = value in ("true", "1")
                    if key == "savefiles_in_content_dir" and index > 0 and value in ("true", "1"):
                        found["overrideContentDir"] = True
        return found

    def _core_dir(self, core: str) -> Path:
        return self.config_dir / self.core_name(core)

    def override_files(self, core: str, rom: Path) -> list:
        folder = self._core_dir(core)
        name = self.core_name(core)
        return [folder / f"{name}.cfg", folder / f"{rom.parent.name}.cfg", folder / f"{rom.stem}.cfg"]

    def loads_overrides(self) -> bool:
        if self.cfg_path is None:
            return True
        return cfg_first_values(self.cfg_path).get("auto_overrides_enable") not in ("false", "0")

    def override_pairs(self, core: str, rom: Path) -> list:
        if not self.loads_overrides():
            return []
        pairs = []
        for path in self.override_files(core, rom):
            pairs.extend(read_cfg_lines(path))
        return pairs

    def overriding_key(self, core: str, rom: Path, keys=SESSION_CFG_KEYS):
        for key, _value in self.override_pairs(core, rom):
            if key in keys:
                return key
        return None

    def remaps_on(self, core: str, rom: Path) -> bool:
        value = cfg_first_values(self.cfg_path).get("auto_remaps_enable", "") if self.cfg_path is not None else ""
        value = self._override_values(core, rom).get("auto_remaps_enable", value)
        return value not in ("false", "0")

    def remap_blocker(self, core: str, rom: Path):
        sort = cfg_first_values(self.cfg_path).get("input_remap_sort_by_controller_enable", "") \
            if self.cfg_path is not None else ""
        overrides = self._override_values(core, rom)
        for key, bad in REMAP_BLOCKERS.items():
            value = overrides.get(key, sort if key == "input_remap_sort_by_controller_enable" else None)
            if value is not None and (bad is None or value in bad):
                return key
        return None

    def _override_values(self, core: str, rom: Path) -> dict:
        values = {}
        if self.loads_overrides():
            for path in self.override_files(core, rom):
                values.update(cfg_first_values(path))
        return values

    def dpad_modes(self, core: str, rom: Path, players: int) -> list:
        values = dict(cfg_first_values(self.cfg_path)) if self.cfg_path is not None else {}
        values.update(self._override_values(core, rom))
        values.update(_first_values(_effective_remap(self, core, rom)[1]))
        return [values.get(f"input_player{number}_analog_dpad_mode", "0") for number in range(1, players + 1)]

    def face_binds(self, core: str, rom: Path, numbers: list):
        values = dict(cfg_first_values(self.cfg_path)) if self.cfg_path is not None else {}
        overrides = self._override_values(core, rom)
        keys = [f"input_player{number}_{button}_btn" for number in numbers for button in ("b", "a", "y", "x")]
        if any(key in overrides for key in keys):
            return None
        values.update(overrides)
        profile = self._pad_profile(values)
        found = {}
        for number in numbers:
            binds = {}
            for button in ("b", "a", "y", "x"):
                value = values.get(f"input_player{number}_{button}_btn", "nul")
                if value == "nul":
                    value = profile.get(f"input_{button}_btn", "")
                if not value.isdigit():
                    return None
                binds[button] = value
            found[number] = binds
        return found

    def _pad_profile(self, values: dict) -> dict:
        if values.get("input_autodetect_enable", "true") in ("false", "0"):
            return {}
        root = _expand(values.get("joypad_autoconfig_dir", ""), self.home, self.base) or self.base / "autoconfig"
        driver = values.get("input_joypad_driver", "")
        try:
            paths = sorted((root / driver).glob("*.cfg")) if driver else []
        except OSError:
            return {}
        for path in paths:
            profile = cfg_first_values(path)
            if profile.get("input_device") == STEAM_PAD_NAME:
                return profile
        return {}

    def max_users(self) -> int:
        value = cfg_first_values(self.cfg_path).get("input_max_users", "") if self.cfg_path is not None else ""
        return int(value) if value.isdigit() and 0 < int(value) <= 16 else 16

    def effective_options(self, core: str, rom: Path) -> list:
        folder = self._core_dir(core)
        for path in (folder / f"{rom.stem}.opt", folder / f"{rom.parent.name}.opt",
                     folder / f"{self.core_name(core)}.opt"):
            if path.is_file():
                return read_cfg_lines(path)
        if self.cfg_path is not None:
            return read_cfg_lines(self.cfg_path.parent / "retroarch-core-options.cfg")
        return []

    def save_paths(self, core: str, rom: Path, root=None) -> list:
        found = self.save_settings(core, rom)
        if root is not None:
            folder = root
        elif found["inContentDir"]:
            folder = rom.parent
        else:
            folder = found["folder"]
        if found["byContent"]:
            folder = folder / rom.parent.name
        if found["byCore"]:
            folder = folder / self.core_name(core)
        return [folder / f"{rom.stem}{suffix}" for suffix in (".srm", ".rtc")]


def link_pair(first: str, second: str) -> bool:
    return any(first[:3] in codes and second[:3] in codes for codes in (GEN3_POKEMON_CODES, *N3DS_POKEMON_CODES))


def same_link_family(host_system: int, own_system: int) -> bool:
    return host_system in LINK_CORES and LINK_CORES.get(own_system) == LINK_CORES[host_system]


_FLATPAK_VALUE_FLAGS = ("--arch", "--branch", "--cwd", "--runtime", "--runtime-version", "--commit", "--runtime-commit")


def _program_names(tokens) -> list:
    names = [PurePosixPath(token).name.lower() for token in tokens[:3]]
    if len(tokens) > 1 and PurePosixPath(tokens[0]).name == "flatpak" and tokens[1] == "run":
        index = 2
        while index < len(tokens):
            token = tokens[index]
            if token.startswith("--command="):
                names.append(PurePosixPath(token.split("=", 1)[1]).name.lower())
            elif token == "--command" and index + 1 < len(tokens):
                index += 1
                names.append(PurePosixPath(tokens[index]).name.lower())
            elif token in _FLATPAK_VALUE_FLAGS:
                index += 1
            elif not token.startswith("-"):
                names.append(token.lower())
                break
            index += 1
    return names


_detected = {}
_kinds = {}
_KEPT_MAX = 50000
_UNSEEN = object()


def detect(exe, launch_options):
    key = (exe, launch_options)
    found = _detected.get(key, _UNSEEN)
    if found is _UNSEEN:
        found = _detect(exe, launch_options)
        if len(_detected) >= _KEPT_MAX:
            _detected.clear()
        _detected[key] = found
    return dict(found) if found is not None else None


def _names_it(emulator: str, name: str) -> bool:
    return re.search(r"(?<![a-z])eden(?![a-z])" if emulator == "eden" else re.escape(emulator), name) is not None


def _detect(exe, launch_options):
    tokens = []
    for field in (exe, launch_options):
        if field:
            try:
                tokens.extend(shlex.split(field, posix=True))
            except ValueError:
                tokens.extend(field.split())
    core = None
    for index, token in enumerate(tokens):
        value = None
        if token in ("-L", "--libretro") and index + 1 < len(tokens):
            value = tokens[index + 1]
        elif token.startswith("--libretro="):
            value = token.split("=", 1)[1]
        if value:
            name = PurePosixPath(value).name
            if name.endswith("_libretro.so"):
                name = name[: -len("_libretro.so")]
            elif name.endswith(".so"):
                name = name[:-3]
            if name:
                core = name
    if core:
        return {"emulator": "retroarch", "core": core}
    for name in _program_names(tokens):
        for emulator, names in _STANDALONE_NAMES:
            if name in names or (name.endswith(".appimage") and _names_it(emulator, name)):
                return {"emulator": emulator, "core": f"{emulator}-standalone"}
    return None


def core_build(path) -> str:
    digest = hashlib.sha256()
    try:
        with open(path, "rb") as handle:
            while True:
                block = handle.read(1 << 20)
                if not block:
                    break
                digest.update(block)
    except OSError:
        return ""
    return digest.hexdigest()[:16]


def gpsp_has_cable(path) -> bool:
    try:
        data = Path(path).read_bytes()
    except OSError:
        return False
    return b"mul_poke" in data


def version_tuple(version: str):
    parts = version.lstrip("v").split(".")
    if not parts or not all(part.isdigit() for part in parts):
        return None
    return tuple(int(part) for part in parts)


def melonds_firmware_names(options: dict) -> set:
    names = set(MELONDS_DS_WRITES)
    chosen = options.get("melonds_firmware_nds_path", "")
    if chosen and chosen != "/":
        names.add(PurePosixPath(chosen).name)
    return names


def dolphin_install(exe, launch_options, home) -> str:
    tokens = []
    for field in (exe, launch_options):
        if field:
            try:
                tokens.extend(shlex.split(field, posix=True))
            except ValueError:
                tokens.extend(field.split())
    names = _program_names(tokens)
    if "dolphin-flatpak" in names or DOLPHIN_FLATPAK.lower() in names:
        return "flatpak"
    if any(name.endswith(".appimage") and "dolphin" in name for name in names):
        return "appimage"
    for token in tokens[:2]:
        if token.endswith(".sh"):
            return _script_install(_expand(token, Path(home), Path(home)), "dolphin", DOLPHIN_FLATPAK,
                                   "dolphin" in names)
    return ""


def rmg_install(exe, launch_options, home) -> str:
    tokens = []
    for field in (exe, launch_options):
        if field:
            try:
                tokens.extend(shlex.split(field, posix=True))
            except ValueError:
                tokens.extend(field.split())
    names = _program_names(tokens)
    if RMG_FLATPAK.lower() in names:
        return "flatpak"
    if any(name.endswith(".appimage") and "rmg" in name for name in names):
        return "appimage"
    for token in tokens[:2]:
        if token.endswith(".sh"):
            return _script_install(_expand(token, Path(home), Path(home)), "rmg", RMG_FLATPAK, "rmg" in names)
    return ""


def _script_install(path, emulator: str, flatpak_id: str, wrapper_arm: bool) -> str:
    try:
        text = Path(path).read_text(encoding="utf-8", errors="replace")
    except (OSError, TypeError):
        return ""
    if wrapper_arm:
        found = re.search(rf"^launch_{emulator}\(\)\s*\{{(.*?)^\}}", text, re.S | re.M)
        if found is None:
            return ""
        text = found.group(1)
    if re.search(rf"flatpak\s+run\s+{re.escape(flatpak_id)}", text, re.I):
        return "flatpak"
    if re.search(rf"[^\s\"']*{emulator}[^\s\"']*\.appimage", text, re.I):
        return "appimage"
    named = re.search(r"^\s*emuName=[\"']?([^\"'\s]+)", text, re.M)
    if named and emulator in named.group(1).lower() \
            and re.search(r"-iname\s+[\"']?\$\{?emuName\}?\*\.appimage", text, re.I):
        return "appimage"
    return ""


_FLATPAKS = {
    "dolphin": DOLPHIN_FLATPAK, "rmg": RMG_FLATPAK, "ppsspp": PPSSPP_FLATPAK,
    "duckstation": "org.duckstation.DuckStation", "pcsx2": "net.pcsx2.PCSX2", "melonds": "net.kuribo64.melonDS",
    "azahar": AZAHAR_FLATPAK, "eden": EDEN_FLATPAK, "xemu": XEMU_FLATPAK,
}


def install_type(kind: str, exe, launch_options, home) -> str:
    if kind == "dolphin":
        return dolphin_install(exe, launch_options, home)
    if kind == "rmg":
        return rmg_install(exe, launch_options, home)
    flatpak = _FLATPAKS.get(kind)
    if flatpak is None:
        return ""
    tokens = []
    for field in (exe, launch_options):
        if field:
            try:
                tokens.extend(shlex.split(field, posix=True))
            except ValueError:
                tokens.extend(field.split())
    names = _program_names(tokens)
    if flatpak.lower() in names:
        return "flatpak"
    if any(name.endswith(".appimage") and kind in name for name in names):
        return "appimage"
    for token in tokens[:2]:
        if token.endswith(".sh"):
            return _script_install(_expand(token, Path(home), Path(home)), kind, flatpak, kind in names)
    return ""


_RETROARCH_NAMES = ("retroarch", "retroarch.sh", "org.libretro.retroarch")


def emulator_kind(exe, launch_options) -> str:
    key = (exe, launch_options)
    kind = _kinds.get(key)
    if kind is None:
        kind = _emulator_kind(exe, launch_options)
        if len(_kinds) >= _KEPT_MAX:
            _kinds.clear()
        _kinds[key] = kind
    return kind


def _emulator_kind(exe, launch_options) -> str:
    found = detect(exe, launch_options)
    if found is not None:
        return found["emulator"]
    tokens = []
    for field in (exe, launch_options):
        if field:
            try:
                tokens.extend(shlex.split(field, posix=True))
            except ValueError:
                tokens.extend(field.split())
    for name in _program_names(tokens):
        if name in _RETROARCH_NAMES or (name.endswith(".appimage") and "retroarch" in name):
            return "retroarch"
    return ""


def dolphin_appimage(exe, launch_options, home) -> str:
    return _launcher_appimage(exe, launch_options, home, "dolphin")


def rmg_appimage(exe, launch_options, home) -> str:
    return _launcher_appimage(exe, launch_options, home, "rmg")


def _launcher_appimage(exe, launch_options, home, word: str) -> str:
    tokens = []
    for field in (exe, launch_options):
        if field:
            try:
                tokens.extend(shlex.split(field, posix=True))
            except ValueError:
                tokens.extend(field.split())
    for token in tokens[:3]:
        if token.lower().endswith(".appimage"):
            return str(_expand(token, Path(home), Path(home)))
    for token in tokens[:2]:
        if not token.endswith(".sh"):
            continue
        try:
            script = Path(_expand(token, Path(home), Path(home))).read_text(encoding="utf-8", errors="replace")
        except (OSError, TypeError):
            continue
        found = re.search(rf"[^\s\"']*{word}[^\s\"']*\.appimage", script, re.I)
        if found:
            path = re.sub(r"^\$(HOME\b|\{HOME\})", "~", found.group(0))
            return str(_expand(path, Path(home), Path(home)))
    return ""


def dolphin_config(home, install: str):
    home = Path(home)
    if install == "flatpak":
        return home / ".var/app/org.DolphinEmu.dolphin-emu/config/dolphin-emu/Dolphin.ini"
    if install == "appimage":
        if (home / ".dolphin-emu").is_dir():
            return home / ".dolphin-emu/Config/Dolphin.ini"
        return home / ".config/dolphin-emu/Dolphin.ini"
    return None


def dolphin_netplay_args(*, host_ip: str, nick: str, hardcore: bool, marker: Path, games: Path,
                         connect_port: int = DOLPHIN_NETPLAY_PORT, fake_hdr: bool = False) -> str:
    keys = [
        "Dolphin.NetPlay.TraversalChoice=direct",
        f"Dolphin.NetPlay.Address={host_ip}",
        f"Dolphin.NetPlay.ConnectPort={connect_port}",
        f"Dolphin.NetPlay.HostPort={DOLPHIN_NETPLAY_PORT}",
        f"Dolphin.NetPlay.ListenPort={DOLPHIN_NETPLAY_PORT}",
        "Dolphin.NetPlay.HostCode=00000000",
        f"Dolphin.NetPlay.Nickname={nick.replace('=', '')}",
        "Dolphin.NetPlay.UseUPNP=False",
        "Dolphin.NetPlay.UseIndex=False",
        "Dolphin.NetPlay.IndexRegion=",
        "Dolphin.NetPlay.IndexName=",
        "Dolphin.NetPlay.IndexPassword=",
        "Dolphin.NetPlay.EnableChunkedUploadLimit=False",
        "Dolphin.NetPlay.ChunkedUploadLimit=3000",
        "Dolphin.NetPlay.SyncSaves=True",
        "Dolphin.NetPlay.SyncAllWiiSaves=False",
        "Dolphin.Interface.LanguageCode=",
        "Dolphin.General.ISOPaths=1",
        f"Dolphin.General.ISOPath0={games}",
        "Dolphin.Analytics.PermissionAsked=True",
        f"Achievements.Achievements.HardcoreEnabled={'True' if hardcore else 'False'}",
        f"Dolphin.CheevoDeck.Session={marker}",
    ]
    if fake_hdr:
        keys.append(FAKE_HDR_KEY)
    return " ".join(f"-C {quote(key)}" for key in keys)


def dolphin_user_dir(home, install: str):
    home = Path(home)
    if install == "flatpak":
        return home / ".var/app/org.DolphinEmu.dolphin-emu/data/dolphin-emu"
    if install == "appimage":
        if (home / ".dolphin-emu").is_dir():
            return home / ".dolphin-emu"
        return home / ".local/share/dolphin-emu"
    return None


def dolphin_nand(user_dir, config) -> Path:
    root = dict(_ini_pairs(config)).get("NANDRootPath", "").strip() if config is not None else ""
    return Path(root) if root.startswith("/") else Path(user_dir) / "Wii"


def azahar_folders(home, install: str, start_dir: str = ""):
    return _own_folders(home, install, start_dir, AZAHAR_FLATPAK, "azahar-emu")


def eden_folders(home, install: str, start_dir: str = ""):
    return _own_folders(home, install, start_dir, EDEN_FLATPAK, "eden")


def eden_has_keys(data) -> bool:
    return any((Path(data) / "keys" / name).is_file() for name in ("prod.keys", "prod.keys_autogenerated"))


EDEN_PLAYERS = 10
EDEN_SEATS = 8
EDEN_PAD = "engine:sdl,guid:03000000de280000ff11000001000000"
EDEN_GAMEPAD = {
    "button_a": "button:1", "button_b": "button:0", "button_x": "button:3", "button_y": "button:2",
    "button_l": "button:4", "button_r": "button:5", "button_minus": "button:6", "button_plus": "button:7",
    "button_home": "button:8", "button_lstick": "button:9", "button_rstick": "button:10",
    "button_zl": "axis:2,threshold:0.500000,invert:+", "button_zr": "axis:5,threshold:0.500000,invert:+",
    "button_dup": "hat:0,direction:up", "button_ddown": "hat:0,direction:down",
    "button_dleft": "hat:0,direction:left", "button_dright": "hat:0,direction:right",
    "lstick": "axis_x:0,offset_x:-0.000000,axis_y:1,offset_y:0.000000,invert_x:+,invert_y:+,deadzone:0.150000",
    "rstick": "axis_x:3,offset_x:-0.000000,axis_y:4,offset_y:0.000000,invert_x:+,invert_y:+,deadzone:0.150000",
}
EDEN_KEYS = {
    "button_a": {67}, "button_b": {88}, "button_x": {86}, "button_y": {90}, "button_l": {81}, "button_r": {69},
    "button_minus": {78}, "button_plus": {77}, "button_home": {0}, "button_lstick": {70}, "button_rstick": {71},
    "button_zl": {82}, "button_zr": {84}, "button_dup": {16777235}, "button_ddown": {16777237},
    "button_dleft": {16777234}, "button_dright": {16777236},
    "lstick": {87, 83, 65, 68, 16777248}, "rstick": {73, 75, 74, 76, 0},
}
EDEN_MODERN = ("3", "4")


def eden_controls(files: list, players: int, swap: str, motion: bool = False) -> tuple:
    changed = {}, {}
    players = min(players, EDEN_SEATS)

    def put(at: int, section: str, key: str, value: str) -> None:
        changed[at].update({(section, key): value, (section, f"{key}\\default"): "false"})

    mode_at, mode = _eden_setting(files, "controller_applet_mode")
    if motion and mode not in EDEN_MODERN:
        put(mode_at, "LibraryApplet", "controller_applet_mode", EDEN_MODERN[0])
        put(_eden_setting(files, "console_debug_overlay")[0], "LibraryApplet", "console_debug_overlay", "false")
    if motion or mode in EDEN_MODERN:
        at, by_label = _eden_setting(files, "console_button_labels")
        if swap == "abxy":
            put(at, "LibraryApplet", "console_button_labels", "false" if by_label == "true" else "true")
        return changed
    for player in range(EDEN_PLAYERS):
        prefix = f"player_{player}_"
        at = 1 if files[1].get(("Controls", f"{prefix}profile_name"), "").strip('"') else 0
        binds = {name: _eden_bind(files[at], prefix, name) for name in EDEN_GAMEPAD}
        if player < players and not any(binds.values()):
            binds = {name: f'"{EDEN_PAD},port:{player},{bind}"' for name, bind in EDEN_GAMEPAD.items()}
            for name, bind in binds.items():
                put(at, "Controls", prefix + name, bind)
        if 0 < player < players and _eden_chosen(files[at], "Controls", f"{prefix}connected") != "true":
            put(at, "Controls", f"{prefix}connected", "true")
        for first, second in FACE_SWAPS.get(swap, ()):
            one, other = binds[f"button_{first}"], binds[f"button_{second}"]
            if _on_a_pad(one) and _on_a_pad(other):
                put(at, "Controls", f"{prefix}button_{first}", other)
                put(at, "Controls", f"{prefix}button_{second}", one)
    return changed


def eden_plays_as(values: dict, users: list) -> str:
    if not users or _eden_chosen(values, "UI", "select_user_on_boot") == "true":
        return ""
    at = _eden_chosen(values, "System", "current_user") or "0"
    return users[int(at)] if at.isdecimal() and int(at) < len(users) else users[0]


def eden_user(values: dict, at: int) -> dict:
    changed = {}
    if (_eden_chosen(values, "System", "current_user") or "0") != str(at):
        changed.update({("System", "current_user"): str(at), ("System", "current_user\\default"): "false"})
    if _eden_chosen(values, "UI", "select_user_on_boot") == "true":
        changed.update({("UI", "select_user_on_boot"): "false", ("UI", "select_user_on_boot\\default"): "true"})
    return changed


def _eden_setting(files: list, key: str) -> tuple:
    at = 1 if files[1].get(("LibraryApplet", f"{key}\\use_global")) == "false" else 0
    return at, _eden_chosen(files[at], "LibraryApplet", key)


def _eden_chosen(values: dict, section: str, key: str) -> str:
    value = values.get((section, key), "")
    return "" if values.get((section, f"{key}\\default"), "true") == "true" or value == "[empty]" else value


def _eden_bind(values: dict, prefix: str, name: str) -> str:
    bind = _eden_chosen(values, "Controls", prefix + name)
    keys = {int(code) for code in re.findall(r"code(?::|\$0)(\d+)", bind)}
    return "" if keys == EDEN_KEYS[name] else bind


def _on_a_pad(bind: str) -> bool:
    return "engine:" in bind and "engine:keyboard" not in bind and "engine:mouse" not in bind


def eden_player_two(controls: dict) -> bool:
    chosen = {key: value for key, value in controls.items() if controls.get(f"{key}\\default", "true") != "true"}
    return chosen.get("player_1_connected") == "true" and any(
        key.startswith("player_1_button_") and "engine:sdl" in value for key, value in chosen.items())


def _own_folders(home, install: str, start_dir: str, flatpak: str, name: str):
    home, own = Path(home), Path(start_dir) / "user"
    if install and start_dir.startswith("/") and own.is_dir():
        return own / "config", own
    if install == "flatpak":
        app = home / ".var/app" / flatpak
        return app / "config" / name, app / "data" / name
    if install == "appimage":
        return home / ".config" / name, home / ".local/share" / name
    return None


def azahar_save(sdmc, title: str) -> Path:
    return Path(sdmc) / "Nintendo 3DS" / ("0" * 32) / ("0" * 32) / "title" / title[:8] / title[8:] / "data"


def dolphin_game_settings(home, install: str) -> list:
    folder = dolphin_user_dir(home, install)
    return [folder / "GameSettings"] if folder is not None else []


def dolphin_sets_adapter(folders, disc_id: str) -> bool:
    names = [f"{disc_id[:1]}.ini", f"{disc_id[:3]}.ini", f"{disc_id}.ini"]
    for folder in folders:
        try:
            revisions = [entry.name for entry in folder.iterdir() if entry.name.startswith(f"{disc_id}r")]
        except OSError:
            continue
        for name in names + revisions:
            for key, _value in _ini_pairs(folder / name):
                if key == "SerialPort1":
                    return True
    return False


def dolphin_sets_shader(folders, disc_id: str) -> bool:
    names = [f"{disc_id[:1]}.ini", f"{disc_id[:3]}.ini", f"{disc_id}.ini"]
    for folder in folders:
        try:
            revisions = [entry.name for entry in folder.iterdir() if entry.name.startswith(f"{disc_id}r")]
        except OSError:
            continue
        for name in names + revisions:
            for section, key, _value in _ini_section_pairs(folder / name):
                if section in ("video_enhancements", "graphics.enhancements") and key == "postprocessingshader":
                    return True
    return False


def dolphin_stereo_mode(home, install: str) -> int:
    config = dolphin_config(home, install)
    if config is None:
        return 0
    for section, key, value in _ini_section_pairs(config.parent / "GFX.ini"):
        if section == "stereoscopy" and key == "stereomode":
            return int(value) if value.isascii() and value.isdigit() else 0
    return 0


def _ini_section_pairs(path) -> list:
    pairs = []
    section = ""
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            for line in handle:
                header = re.match(r"^\s*\[(.*)\]\s*$", line)
                if header:
                    section = header.group(1).strip().lower()
                    continue
                found = _INI_LINE.match(line)
                if found:
                    pairs.append((section, found.group(1).lower(), found.group(2)))
    except OSError:
        pass
    return pairs


def _ini_pairs(path) -> list:
    pairs = []
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            for line in handle:
                found = _INI_LINE.match(line)
                if found:
                    pairs.append((found.group(1), found.group(2)))
    except OSError:
        pass
    return pairs


def bba_mac(machine_id: str) -> str:
    digest = hashlib.sha256(f"cheevodeck-bba|{machine_id}".encode()).digest()
    return "00:09:bf:" + ":".join(f"{byte:02x}" for byte in digest[:3])


def xbox_mac(machine_id: str, seat: int) -> bytes:
    digest = hashlib.sha256(f"cheevodeck-xbox|{machine_id}".encode()).digest()
    return b"\x00\x50\xf2" + digest[:2] + bytes([seat])


def psp_mac(machine_id: str) -> str:
    digest = hashlib.sha256(f"cheevodeck-psp|{machine_id}".encode()).digest()
    return "02:" + ":".join(f"{byte:02x}" for byte in digest[:5])


def dolphin_bba_args(*, own_ip: str, mac: str, hardcore: bool, marker: Path, rom=None,
                     fake_hdr: bool = False) -> str:
    parts = [
        "-C", f"Dolphin.Core.SerialPort1={DOLPHIN_BBA_BUILT_IN}",
        "-C", f"Dolphin.Core.BBA_BUILTIN_IP={own_ip}",
        "-C", f"Dolphin.Core.BBA_MAC={mac}",
        "-C", f"Achievements.Achievements.HardcoreEnabled={'True' if hardcore else 'False'}",
        "-C", quote(f"Dolphin.CheevoDeck.Session={marker}"),
    ]
    if fake_hdr:
        parts += ["-C", FAKE_HDR_KEY]
    if rom is not None:
        parts += ["-e", quote(str(rom))]
    return " ".join(parts)


def rmg_config_dir(home, install: str) -> Path:
    if install == "flatpak":
        return Path(home) / ".var" / "app" / RMG_FLATPAK / "config" / "RMG"
    return Path(home) / ".config" / "RMG"


def rmg_controls(text: str) -> dict:
    sections, section = {}, None
    for line in text.splitlines():
        header = re.match(r"^\s*\[(.*)\]\s*$", line)
        found = re.match(r"^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$", line)
        if header:
            section = sections.setdefault(header.group(1), {})
        elif found and section is not None:
            section[found.group(1)] = found.group(2).strip('"')
    first = RMG_CONTROLLER_1_SECTION
    profile = f'{RMG_USER_PROFILE} "{sections.get(first, {}).get("UseProfile", "")}"'
    values = {}
    for name in (first, *(name for name in sections if name == profile or name.startswith(f"{first} Game "))):
        values.update({(name, "PluggedIn"): True, (name, "DeviceType"): RMG_DEVICE_AUTOMATIC, (name, "DeviceName"): "Automatic"})
        own = sections.get(name, {})
        if any(own.get(f"{button}_Name", "").strip() for button in RMG_GAMEPAD):
            continue
        values.update({(name, "Deadzone"): 9, (name, "Sensitivity"): 100})
        for button, (kind, number, direction, label) in RMG_GAMEPAD.items():
            values.update({(name, f"{button}_InputType"): str(kind), (name, f"{button}_Data"): str(number),
                           (name, f"{button}_ExtraData"): str(direction), (name, f"{button}_Name"): label})
    return values


def rmg_config(text: str, values: dict) -> str:
    seen = set()
    out = []
    section = None
    for line in text.splitlines():
        header = re.match(r"^\s*\[(.*)\]\s*$", line)
        if header:
            out.extend(_rmg_unseen(section, values, seen))
            section = header.group(1)
            out.append(line)
            continue
        found = re.match(r"^\s*([A-Za-z0-9_]+)\s*=", line)
        if found and (section, found.group(1)) in values:
            seen.add((section, found.group(1)))
            out.append(f"{found.group(1)} = {_rmg_value(values[(section, found.group(1))])}")
            continue
        out.append(line)
    out.extend(_rmg_unseen(section, values, seen))
    for name in dict.fromkeys(name for name, _key in values):
        added = _rmg_unseen(name, values, seen)
        if added:
            out.extend(["", f"[{name}]", *added])
    return "\n".join(out) + "\n"


def _rmg_unseen(section, values: dict, seen: set) -> list:
    added = []
    for (name, key), value in values.items():
        if name == section and (name, key) not in seen:
            seen.add((name, key))
            added.append(f"{key} = {_rmg_value(value)}")
    return added


def _rmg_value(value) -> str:
    if isinstance(value, bool):
        return "True" if value else "False"
    if isinstance(value, int):
        return str(value)
    return '"' + str(value).replace("\\", "\\\\").replace('"', '\\"') + '"'


def rmg_nickname(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9]", "", name)[:128] or "Player"


def rmg_servers(host: str) -> str:
    return json.dumps({RMG_SERVER: f"ws://{host}:{RMG_SERVER_PORT}"}) + "\n"


KEEP_REAPER = """run=(); for a; do run+=("$a"); case $a in AppId=*) at=1;; --) [ "$at" ] && break;; esac; done; \
[ "$at" ] || run=(); """


def in_the_reaper(command: str, inner: str) -> str:
    script = shlex.quote(f'{KEEP_REAPER}exec "${{run[@]}}" {command} "$0"')
    return f"bash -c {script} {shlex.quote(inner)} %command%"


def rmg_launch_options(original: str, install: str, config_home: Path) -> str:
    home = shlex.quote(str(config_home))
    if install == "flatpak":
        return in_the_reaper(f"flatpak run --command=sh {RMG_FLATPAK} -c", f"export XDG_CONFIG_HOME={home}; exec RMG")
    original = (original or "").strip()
    command = original if "%command%" in original else f"%command% {original}".strip()
    return f"XDG_CONFIG_HOME={home} {command}"


def _opened(folders) -> str:
    flags = []
    for folder in folders:
        escaped = folder.replace("\\", "\\\\").replace(":", "\\:")
        flags.append(f"--filesystem={escaped}")
    return " ".join(shlex.quote(flag) for flag in flags)


def xemu_flatpak_options(original: str, args: str, folders) -> str:
    before, mark, _after = (original or "").partition("%command%")
    command = f"flatpak run {_opened(folders)} {XEMU_FLATPAK} {args}"
    script = shlex.quote(f'{KEEP_REAPER}exec "${{run[@]}}" {command}')
    return f"{before if mark else ''}bash -c {script} bash %command%"


def xemu_options(options: str, folders, disc=None) -> str:
    steps = ""
    if disc is not None:
        word, argument = disc
        steps += f'[ "$a" = {shlex.quote(word)} ] && a={shlex.quote(argument)}; '
    steps += 'run+=("$a"); '
    if folders:
        steps += f'case $last:$a in *flatpak:run) run+=({_opened(folders)});; esac; last=$a; '
    if disc is None and not folders:
        return options
    before, mark, after = options.partition("%command%")
    if not mark:
        before, after = "", options
    script = shlex.quote(f'run=(); for a; do {steps}done; exec "${{run[@]}}"')
    return f"{before}bash -c {script} bash %command% {after.strip()}".strip()


def shortcut_words(exe, launch_options) -> list:
    words = []
    for field in (exe, launch_options):
        if field:
            try:
                words.extend(shlex.split(field, posix=True))
            except ValueError:
                words.extend(field.split())
    return words


def shortcut_script(exe, launch_options, home) -> str:
    for word in shortcut_words(exe, launch_options)[:2]:
        if word.endswith(".sh"):
            try:
                return Path(_expand(word, Path(home), Path(home))).read_text(encoding="utf-8", errors="replace")
            except OSError:
                return ""
    return ""


NOT_ON_THE_HOST = ("/app", "/bin", "/dev", "/etc", "/lib", "/lib32", "/lib64", "/proc", "/root", "/run", "/sbin",
                   "/sys", "/tmp", "/usr", "/var")


def flatpak_can_write(granted, folders, home) -> bool:
    if granted is None:
        return False
    places = []
    for item in granted:
        name, _colon, mode = item.lstrip("!").partition(":")
        writes = not item.startswith("!") and mode != "ro"
        if name == "host":
            places += [("/", writes), ("/run/media", writes), *((path, False) for path in NOT_ON_THE_HOST)]
        elif name in ("home", "~"):
            places.append((str(home), writes))
        elif name.startswith("~/"):
            places.append((f"{home}{name[1:]}", writes))
        elif name.startswith("/"):
            places.append((name, writes))
    places.append((f"{home}/.var/app/{XEMU_FLATPAK}", True))
    places.sort(key=lambda place: len(place[0].rstrip("/")))
    for folder in folders:
        writable = False
        for path, writes in places:
            if f"{folder}/".startswith(path.rstrip("/") + "/"):
                writable = writes
        if not writable:
            return False
    return True


def compose_launch_options(original: str, args: str) -> str:
    original = original or ""
    if "%command%" in original:
        at = original.index("%command%") + len("%command%")
        return original[:at] + " " + args + original[at:]
    return f"{original} {args}".strip()


PAD_NAMES_OFF = "SteamVirtualGamepadInfo=/nonexistent"


DOLPHIN_ENGLISH = "LC_ALL=C.UTF-8 LANGUAGE=C DISABLE_AUTO_UPDATES=1"


def hide_pad_names(options: str) -> str:
    return _with_environment(options, PAD_NAMES_OFF)


def no_self_update(options: str) -> str:
    return _with_environment(options, "DISABLE_AUTO_UPDATES=1")


def dolphin_english(options: str) -> str:
    return _with_environment(options, DOLPHIN_ENGLISH)


def _with_environment(options: str, variables: str) -> str:
    options = (options or "").strip()
    if "%command%" not in options:
        options = f"%command% {options}".strip()
    return f"{variables} {options}"


def quote(value: str) -> str:
    for special in ("\\", '"', "$", "`"):
        value = value.replace(special, "\\" + special)
    return '"' + value + '"'


def ip_digits(address: str) -> str:
    return "".join(f"{int(part):03d}" for part in address.split("."))


def rom_crc(path) -> str:
    path = Path(path)
    if path.suffix.lower() == ".zip":
        try:
            with zipfile.ZipFile(path) as archive:
                members = [info for info in archive.infolist() if not info.is_dir()]
                if len(members) == 1:
                    return f"{members[0].CRC:08x}"
        except (OSError, zipfile.BadZipFile):
            return ""
    crc = 0
    try:
        with open(path, "rb") as handle:
            while True:
                chunk = handle.read(1 << 20)
                if not chunk:
                    break
                crc = zlib.crc32(chunk, crc)
    except OSError:
        return ""
    return f"{crc & 0xFFFFFFFF:08x}"


def emudeck_automap(exe, launch_options, home) -> bool:
    tokens = []
    for field in (exe, launch_options):
        if field:
            try:
                tokens.extend(shlex.split(field, posix=True))
            except ValueError:
                tokens.extend(field.split())
    script = next((token for token in tokens[:2] if token.endswith(".sh")), None)
    if script is None:
        return False
    try:
        text = Path(_expand(script, Path(home), Path(home))).read_text(encoding="utf-8", errors="replace")
    except (OSError, TypeError):
        return False
    if not re.search(r"^\s*emulatorInit\s+[\"']?dolphin\b", text, re.M | re.I):
        return False
    value = None
    for relative in EMUDECK_SETTINGS:
        try:
            lines = (Path(home) / relative).read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        for line in lines:
            found = re.match(r"^\s*autoMapDolphin\s*=\s*[\"']?([^\"'\s]*)", line)
            if found:
                value = found.group(1)
        break
    if value == "false":
        return False
    if value:
        return True
    return not is_steam_deck()


def is_steam_deck() -> bool:
    try:
        product = Path(PRODUCT_NAME).read_text(encoding="utf-8", errors="replace").strip()
    except OSError:
        product = ""
    return product in STEAM_DECK_PRODUCTS


def ppsspp_cpu_flag(home) -> str:
    for relative in PPSSPP_CONFIGS:
        path = Path(home) / relative
        if not path.is_file():
            continue
        section = ""
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as handle:
                for line in handle:
                    stripped = line.strip()
                    if stripped.startswith("["):
                        section = stripped
                        continue
                    found = _INI_LINE.match(line)
                    if section == "[CPU]" and found and found.group(1) == "CPUCore":
                        try:
                            return _CPU_FLAGS.get(int(found.group(2)), "-j")
                        except ValueError:
                            return "-j"
        except OSError:
            pass
        break
    return "-j"


def retroarch_session(ra, *, core: str, rom: Path, mode: str, role: str, hardcore: bool, opt_path: Path,
                      guests: int, seat: int, host_ip: str, players: int, game_code: str = "", system_dir=None,
                      share_controls: bool = False, watch_only: bool = False, remap_dir=None, adapter: str = "",
                      command_port: int = 0, check_frames: int = DEFAULT_CHECK_FRAMES, save_dir=None,
                      controls=None, core_options=None):
    watch_only = watch_only and mode == "couch"
    cfg = [
        ("config_save_on_exit", "false"),
        ("remap_save_on_exit", "false"),
        ("cheevos_hardcore_mode_enable", "true" if hardcore else "false"),
        ("netplay_public_announce", "false"),
        ("netplay_nat_traversal", "false"),
        ("netplay_use_mitm_server", "false"),
        ("netplay_start_as_spectator", "true" if watch_only and role == "guest" else "false"),
        ("game_specific_options", "false"),
        ("global_core_options", "true"),
        ("core_options_path", str(opt_path)),
    ]
    if role == "host" and (mode == "couch" or core in NETPACKET_CORES):
        cfg.append(("netplay_max_connections", str(max(1, guests))))
    if system_dir is not None:
        cfg.append(("system_directory", str(system_dir)))
    if command_port:
        cfg += [("network_cmd_enable", "true"), ("network_cmd_port", str(command_port))]
    if save_dir is not None:
        cfg += [("savefile_directory", str(save_dir)), ("savefiles_in_content_dir", "false")]
    if mode == "couch" and role == "host" and check_frames != DEFAULT_CHECK_FRAMES:
        cfg.append(("netplay_check_frames", str(check_frames)))
    if mode == "couch":
        cfg.append(("netplay_share_digital", "2"))
        cfg.append(("netplay_share_analog", "2"))
        for number in range(1, 17):
            wanted = not watch_only and role == "guest" and number == (1 if share_controls else seat + 1)
            cfg.append((f"netplay_request_device_p{number}", "true" if wanted else "false"))
    if watch_only and role == "guest":
        for key in ("input_netplay_game_watch", "input_netplay_game_watch_btn", "input_netplay_game_watch_axis"):
            cfg.append((key, "nul"))
    taps = multitap(core, adapter) if mode == "couch" and players > 2 and not watch_only else {}
    controls = with_tap_binds(ra, core, rom, controls, taps.get("devices", {}))
    cfg += face_bind_lines(controls)
    remap = None
    if (taps.get("devices") or controls is not None) and remap_dir is not None:
        cfg += remap_lines(remap_dir)
        remap = session_remap(ra, core=core, rom=rom, devices=taps.get("devices", {}), controls=controls)

    options = dict(ra.effective_options(core, rom))
    options.update(core_options or {})
    if mode == "link" and core == GAMBATTE:
        options["gambatte_gb_link_mode"] = "Network Server" if role == "host" else "Network Client"
        options["gambatte_gb_link_network_port"] = "56400"
        for index, digit in enumerate(ip_digits(host_ip) if role == "guest" else "0" * 12, start=1):
            options[f"gambatte_gb_link_network_server_ip_{index}"] = digit
    if mode == "link" and core == PPSSPP_CORE:
        options["ppsspp_enable_wlan"] = "enabled"
        options["ppsspp_enable_builtin_pro_ad_hoc_server"] = "enabled" if role == "host" else "disabled"
        options["ppsspp_change_pro_ad_hoc_server_address"] = "IP address"
        for index, digit in enumerate(ip_digits(host_ip), start=1):
            options[f"ppsspp_pro_ad_hoc_server_address{index:02d}"] = digit
        options["ppsspp_port_offset"] = "10000"
    if mode == "link" and core == GPSP and game_code[:3] in GEN3_POKEMON_CODES:
        options["gpsp_serial"] = "mul_poke"
    if mode == "link" and core == MELONDS_DS:
        options["melonds_mac_address_mode"] = "from-username" if role == "guest" and players > 2 else "firmware"
        if options.get("melonds_console_mode", "auto") == "auto":
            options["melonds_console_mode"] = "ds"
    options.update(taps.get("options", {}))
    return write_cfg(cfg), write_cfg(options.items()), remap


def stream_host_session(ra, *, core: str, rom: Path, opt_path: Path, remap_dir: Path, adapter: str = "",
                        taps: bool = True, save_dir=None, controls=None, core_options=None, system_dir=None):
    taps = multitap(core, adapter) if taps else {}
    if not taps and save_dir is None and controls is None and not core_options and system_dir is None:
        return None
    cfg = [
        ("config_save_on_exit", "false"),
        ("remap_save_on_exit", "false"),
    ]
    if system_dir is not None:
        cfg.append(("system_directory", str(system_dir)))
    cfg += save_folder_lines(save_dir)
    controls = with_tap_binds(ra, core, rom, controls, taps.get("devices", {}))
    cfg += face_bind_lines(controls)
    remap = None
    if taps.get("devices") or controls is not None:
        cfg += remap_lines(remap_dir)
        remap = session_remap(ra, core=core, rom=rom, devices=taps.get("devices", {}), controls=controls)
    changes = {**taps.get("options", {}), **(core_options or {})}
    if not changes:
        return write_cfg(cfg), None, remap
    cfg += [
        ("game_specific_options", "false"),
        ("global_core_options", "true"),
        ("core_options_path", str(opt_path)),
    ]
    options = dict(ra.effective_options(core, rom))
    options.update(changes)
    return write_cfg(cfg), write_cfg(options.items()), remap


SAVE_FOLDER_KEYS = ("savefile_directory", "savefiles_in_content_dir", "sort_savefiles_enable",
                    "sort_savefiles_by_content_enable")


def save_folder_lines(save_dir) -> list:
    if save_dir is None:
        return []
    return [("savefile_directory", str(save_dir)), ("savefiles_in_content_dir", "false"),
            ("sort_savefiles_enable", "false"), ("sort_savefiles_by_content_enable", "false")]


def save_folder_session(save_dir) -> str:
    return write_cfg([("config_save_on_exit", "false"), ("remap_save_on_exit", "false"), *save_folder_lines(save_dir)])


def session_controls(system_id: int, stick: str, swap: str, players: int):
    mode = None
    if system_id in STICK_DPAD and stick in ("on", "off"):
        mode = STICK_DPAD[system_id] if stick == "on" else 0
    if swap not in FACE_SWAPS or not swaps_faces(system_id):
        swap = ""
    if (mode is None and not swap) or players < 1:
        return None
    return {"stick": mode, "swap": swap, "players": players}


def changed_controls(ra, core: str, rom: Path, controls):
    if controls is None or controls["swap"]:
        return controls
    wanted = str(controls["stick"])
    if all(mode == wanted for mode in ra.dpad_modes(core, rom, controls["players"])):
        return None
    return controls


def swaps_faces(system_id: int) -> bool:
    return system_id in DATABASES and system_id not in NO_FACE_SWAP


def tap_bind_players(devices: dict, players: int) -> list:
    return sorted(port for port in devices if 1 < port <= players)


def with_tap_binds(ra, core: str, rom: Path, controls, devices: dict):
    if controls is None or not controls["swap"]:
        return controls
    numbers = tap_bind_players(devices, controls["players"])
    binds = ra.face_binds(core, rom, numbers) if numbers else None
    return {**controls, "binds": binds} if binds else controls


def face_bind_lines(controls) -> list:
    if controls is None or not controls.get("binds"):
        return []
    lines = []
    for number, binds in controls["binds"].items():
        for first, second in FACE_SWAPS.get(controls["swap"], ()):
            lines += [(f"input_player{number}_{first}_btn", binds[second]),
                      (f"input_player{number}_{second}_btn", binds[first])]
    return lines


def remap_lines(remap_dir) -> list:
    return [("input_remap_binds_enable", "true"), ("input_remapping_directory", str(remap_dir)),
            ("auto_remaps_enable", "true")]


def session_remap(ra, *, core: str, rom: Path, devices: dict, controls=None):
    name = ra.core_name(core)
    chosen, pairs = _effective_remap(ra, core, rom)
    changed = {f"input_libretro_device_p{port}": device for port, device in devices.items()}
    if controls is not None:
        changed.update(_control_lines(_first_values(pairs), controls))
    pairs = [(key, value) for key, value in pairs if key not in changed]
    pairs += changed.items()
    return f"{name}/{chosen}", write_cfg(pairs)


def _control_lines(values: dict, controls: dict) -> dict:
    lines = {}
    for number in range(1, controls["players"] + 1):
        if controls["stick"] is not None:
            lines[f"input_player{number}_analog_dpad_mode"] = str(controls["stick"])
        if number in (controls.get("binds") or {}):
            continue
        for first, second in FACE_SWAPS.get(controls["swap"], ()):
            one, other = f"input_player{number}_btn_{first}", f"input_player{number}_btn_{second}"
            lines[one] = values.get(other, str(_RETROPAD_IDS[second]))
            lines[other] = values.get(one, str(_RETROPAD_IDS[first]))
    return lines


def _effective_remap(ra, core: str, rom: Path):
    name = ra.core_name(core)
    if not ra.remaps_on(core, rom):
        return f"{name}.rmp", []
    for candidate in (f"{rom.stem}.rmp", f"{rom.parent.name}.rmp", f"{name}.rmp"):
        path = ra.remap_dir / name / candidate
        if path.is_file():
            return candidate, read_cfg_lines(path)
    return f"{name}.rmp", []


def remap_port_conflict(ra, *, core: str, rom: Path, devices: dict) -> bool:
    _chosen, pairs = _effective_remap(ra, core, rom)
    wanted = {f"input_libretro_device_p{port}": device for port, device in devices.items()}
    return any(key in wanted and value not in ("1", wanted[key]) for key, value in pairs)


def retroarch_args(*, mode: str, role: str, host_ip: str, nick: str, cfg_path: Path, core_path, core: str,
                   rom=None) -> str:
    parts = []
    if core_path is not None:
        parts += ["-L", quote(str(core_path))]
    netplay = mode == "couch" or core in NETPACKET_CORES
    if netplay and role == "host":
        parts += ["--host", "--port", "55435", "--nick", quote(nick)]
    elif netplay:
        parts += ["--connect", host_ip, "--port", "55435", "--nick", quote(nick)]
    parts += ["--appendconfig", quote(str(cfg_path))]
    if rom is not None:
        parts.append(quote(str(rom)))
    return " ".join(parts)


def ppsspp_session(*, role: str, host_ip: str, nick: str, mac: str, hardcore: bool, relay: str = "") -> str:
    return (
        "[Network]\n"
        "EnableWlan = True\n"
        f"EnableAdhocServer = {'True' if role == 'host' and not relay else 'False'}\n"
        f"proAdhocServer = {relay or host_ip}\n"
        "PortOffset = 10000\n"
        f"AdhocServerRelayMode = {'1' if relay else '2'}\n"
        "[SystemParam]\n"
        f"NickName = {nick}\n"
        f"MacAddress = {mac}\n"
        "[Achievements]\n"
        f"AchievementsChallengeMode = {'True' if hardcore else 'False'}\n"
    )


def ppsspp_args(*, home, ini_path: Path, rom=None) -> str:
    args = f"{ppsspp_cpu_flag(home)} {quote('--appendconfig=' + str(ini_path))}"
    return args if rom is None else f"{args} {quote(str(rom))}"
