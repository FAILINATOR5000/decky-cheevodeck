import copy
import hashlib
import os
import re
import stat
import threading
import time
from pathlib import Path

import decky
import multiplayer_session as session
from cheevo_check_systems import by_console_id
from multiplayer_game_options_store import clean_shader_record
from services.emulator_login_sync_service import (
    InjectionVerifyError,
    _append_preserving_newline,
    _assert_only_allowed_lines_changed,
    _flat_key_of,
)
from services.emulator_service import running
from utils import ensure_dir, exclusive_file, write_all_or_nothing

SHADER = "video_shader_enable"
FILTER = "video_filter"
SMOOTH = "video_smooth"
KEYS = (SHADER, FILTER, SMOOTH)
RETROARCH_DEFAULTS = {SHADER: "false", FILTER: "", SMOOTH: "false"}

NORMAL4X = "<normal4x>"
NORMAL4X_FILE = "Normal4x.filt"

FOLDER_DEFAULTS = {
    "lcd": ((SHADER, "false"), (FILTER, NORMAL4X), (SMOOTH, "true")),
    "crt2d": ((SHADER, "false"), (FILTER, NORMAL4X), (SMOOTH, "true")),
    "segacd": ((SHADER, "false"),),
    "crt3d": ((SHADER, "false"),),
}

GAME_SETS = {
    "lcd": {
        "on": ((SHADER, "true"), (FILTER, ""), (SMOOTH, "false")),
        "off": ((SHADER, "false"), (FILTER, NORMAL4X), (SMOOTH, "true")),
    },
    "segacd": {"on": ((SHADER, "true"),), "off": ((SHADER, "false"),)},
    "crt3d": {"on": ((SHADER, "true"),), "off": ((SHADER, "false"),)},
}
GAME_SETS["crt2d"] = GAME_SETS["lcd"]

PRESETS = {
    "lcd": "shaders_slang/handheld/zfast-lcd.slangp",
    "crt2d": "shaders_slang/crt/crt-easymode.slangp",
    "segacd": "shaders_slang/crt/crt-easymode.slangp",
    "crt3d": "shaders_slang/crt/crt-easymode.slangp",
}

SYSTEMS = {
    4: "lcd", 6: "lcd", 5: "lcd", 15: "lcd", 14: "lcd", 13: "lcd", 53: "lcd",
    7: "crt2d", 3: "crt2d", 1: "crt2d", 11: "crt2d", 10: "crt2d", 8: "crt2d", 25: "crt2d", 27: "crt2d",
    9: "segacd",
    2: "crt3d", 12: "crt3d", 40: "crt3d", 39: "crt3d",
}


EMUDECK_PAIRS = {
    "Beetle Cygne": {"wonderswan": "lcd", "wonderswancolor": "lcd"},
    "Beetle Lynx": {"lynx": "lcd"},
    "Beetle NeoPop": {"ngp": "lcd", "ngpc": "lcd"},
    "Beetle PCE": {"pcengine": "crt2d", "tg16": "crt2d"},
    "Beetle PCE Fast": {"pcengine": "crt2d", "tg16": "crt2d"},
    "Beetle PSX": {"psx": "crt3d"},
    "Beetle PSX HW": {"psx": "crt3d"},
    "Beetle Saturn": {"saturn": "crt3d"},
    "Beetle WonderSwan": {"wonderswan": "lcd", "wonderswancolor": "lcd"},
    "FinalBurn Neo": {"fbneo": "crt2d", "neogeo": "crt2d"},
    "Flycast": {"dreamcast": "crt3d"},
    "Gambatte": {"gb": "lcd", "gbc": "lcd"},
    "Gearsystem": {"gamegear": "lcd"},
    "Genesis Plus GX": {"gamegear": "lcd", "genesis": "crt2d", "mastersystem": "crt2d", "megacd": "segacd",
                        "megadrive": "crt2d", "segacd": "segacd"},
    "Handy": {"atarilynx": "lcd"},
    "Kronos": {"saturn": "crt3d"},
    "MAME": {"mame": "crt2d"},
    "MAME 2003-Plus": {"mame": "crt2d"},
    "Mesen": {"nes": "crt2d"},
    "mGBA": {"gba": "lcd"},
    "Mupen64Plus-Next": {"n64": "crt3d"},
    "Nestopia": {"nes": "crt2d"},
    "PicoDrive": {"sega32x": "crt2d", "sega32xna": "crt2d"},
    "SameBoy": {"gb": "lcd", "gbc": "lcd"},
    "Snes9x": {"snes": "crt2d", "snesna": "crt2d"},
    "Stella": {"atari2600": "crt2d"},
    "SwanStation": {"psx": "crt3d"},
    "YabaSanshiro": {"saturn": "crt3d"},
    "Yabause": {"saturn": "crt3d"},
}
EMUDECK_MARKERS = (".config/EmuDeck/backend", ".config/EmuDeck/settings.sh", "emudeck/settings.sh")

NOT_SHADED_FOLDERS = frozenset({"atomiswave", "naomi", "naomi2", "naomigd", "model2", "model3", "sneshd",
                                "genesiswide"})

WIDESCREEN_SYSTEMS = (2, 40)
WIDESCREEN_OPTIONS = {
    "mupen64plus-aspect": ("16:9", "16:9 adjusted"),
    "reicast_widescreen_hack": ("enabled",),
    "flycast_widescreen_hack": ("enabled",),
}

FLATPAK_SHADERS = Path("/app/share/libretro/shaders")
FLATPAK_FILTERS = Path("/app/lib/retroarch/filters/video")
NATIVE_SHADERS = (Path("/usr/share/libretro/shaders"),)
NATIVE_FILTERS = (Path("/usr/lib/retroarch/filters/video"), Path("/usr/lib64/retroarch/filters/video"))
SLANG_DRIVERS = ("vulkan", "glcore")
DRIVER_BACKUPS_KEPT = 3
REVERT_WAIT_SECONDS = 6 * 3600
REVERT_POLL_SECONDS = 5

_CFG_LINE = re.compile(r'^\s*([A-Za-z0-9_]+)\s*=\s*"?(.*?)"?\s*$')

LOCK = threading.Lock()

DELETE = object()


class ShaderError(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


def group_for(system_id) -> str:
    return SYSTEMS.get(system_id, "")


def emudeck_present(home) -> bool:
    return any((Path(home) / marker).exists() for marker in EMUDECK_MARKERS)


def known_folder(system_id, folder: str) -> bool:
    system = by_console_id(system_id)
    name = folder.lower()
    return system is not None and name not in NOT_SHADED_FOLDERS and name in system.folders


def menu_config_dir(ra) -> Path:
    raw = ra.cfg.get("rgui_config_directory")
    if raw is None:
        return ra.base / "config"
    if raw in ("", "default"):
        return ra.base
    return ra.config_dir


def _truthy(value) -> bool:
    return value in ("true", "1")


class Config:
    def __init__(self, ra):
        self.ra = ra

    def expand(self, value: str):
        return session._expand(value, self.ra.home, self.ra.base)

    def same(self, key: str, a, b) -> bool:
        if a is None or b is None:
            return a is b
        if key == FILTER:
            return a == b or (bool(a) and bool(b) and self.expand(a) == self.expand(b))
        return _truthy(a) == _truthy(b)

    def global_value(self, key: str) -> str:
        value = _cfg_values(self.ra.cfg_path).get(key)
        return RETROARCH_DEFAULTS[key] if value is None else value


def _cfg_values(path) -> dict:
    if path is None:
        return {}
    try:
        if not stat.S_ISREG(os.stat(path).st_mode):
            return {}
    except OSError:
        return {}
    return session.cfg_first_values(path)


class Target(Config):
    def __init__(self, ra, core: str, rom, system_id: int, emudeck: bool):
        super().__init__(ra)
        self.core = core
        self.rom = Path(rom)
        self.system_id = system_id
        self.group = group_for(system_id)
        self.config_dir = menu_config_dir(ra)
        self.core_name = ra.core_name(core)
        self.core_dir = self.config_dir / self.core_name
        folder = self.rom.parent.name
        self.folder_cfg = self.core_dir / f"{folder}.cfg"
        self.folder_preset = self.core_dir / f"{folder}.slangp"
        self.game_cfg = self.core_dir / f"{self.rom.stem}.cfg"
        self.game_preset = self.core_dir / f"{self.rom.stem}.slangp"
        self.game_is_folder = self.rom.stem == folder
        if self.game_is_folder:
            self.folder_group = ""
        elif emudeck:
            self.folder_group = EMUDECK_PAIRS.get(self.core_name, {}).get(folder, "")
        else:
            self.folder_group = self.group if known_folder(system_id, folder) else ""
        self.flatpak = ra.bundle is not None
        self.presets = {group: self._find_preset(relative) for group, relative in PRESETS.items()}
        self.preset = self.presets[self.group]
        self.normal4x = self._find_normal4x()
        self.bilinear = ""

    def _find_preset(self, relative: str):
        if self.flatpak:
            on_disk = self.ra.bundle / FLATPAK_SHADERS.relative_to("/app") / relative
            return str(FLATPAK_SHADERS / relative) if on_disk.is_file() else None
        roots = []
        shader_dir = self.expand(self.ra.cfg.get("video_shader_dir", ""))
        if shader_dir is not None:
            roots.append(shader_dir)
        roots.extend(NATIVE_SHADERS)
        for root in roots:
            if (root / relative).is_file():
                return str(root / relative)
        return None

    def _find_normal4x(self):
        if self.flatpak:
            on_disk = self.ra.bundle / FLATPAK_FILTERS.relative_to("/app") / NORMAL4X_FILE
            return str(FLATPAK_FILTERS / NORMAL4X_FILE) if on_disk.is_file() else None
        roots = []
        filter_dir = self.expand(self.ra.cfg.get("video_filter_dir", ""))
        if filter_dir is not None:
            roots.append(filter_dir)
        roots.extend(NATIVE_FILTERS)
        for root in roots:
            if (root / NORMAL4X_FILE).is_file():
                return str(root / NORMAL4X_FILE)
        return None

    def override_files(self):
        return [self.core_dir / f"{self.core_name}.cfg", self.folder_cfg, self.game_cfg]

    def loads_overrides(self) -> bool:
        return self.ra.loads_overrides()

    def effective(self, key: str, game=None, folder=None):
        value = _cfg_values(self.ra.cfg_path).get(key)
        if not self.loads_overrides():
            return value
        for path in self.override_files():
            if game is not None and path == self.game_cfg:
                values = game
            elif folder is not None and path == self.folder_cfg:
                values = folder
            else:
                values = _cfg_values(path)
            if key in values:
                value = values[key]
        return value

    def driver(self) -> str:
        return (self.effective("video_driver") or "gl").lower()

    def global_driver(self) -> str:
        return (_cfg_values(self.ra.cfg_path).get("video_driver") or "gl").lower()

    def value_for(self, value: str):
        return self.normal4x if value == NORMAL4X else value


def target(ra, core: str, rom, system_id: int, home, bilinear: str = ""):
    if not group_for(system_id) or not core or ra.cfg_path is None:
        return None
    found = Target(ra, core, rom, system_id, emudeck_present(home))
    found.bilinear = bilinear
    return found


def _read(path: Path):
    real = Path(os.path.realpath(path))
    try:
        st = os.stat(real)
    except FileNotFoundError:
        return real, None
    except OSError as exc:
        raise ShaderError("unreadable") from exc
    if not stat.S_ISREG(st.st_mode):
        raise ShaderError("unreadable")
    try:
        return real, real.read_bytes()
    except OSError as exc:
        raise ShaderError("unreadable") from exc


def _text(data) -> str:
    if data is None:
        return ""
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ShaderError("unreadable") from exc


def _first(lines, key: str):
    for index, line in enumerate(lines):
        if _flat_key_of(line) == key:
            return index
    return None


def _value_of(line: str) -> str:
    found = _CFG_LINE.match(line.rstrip("\r"))
    if found is None:
        raise ShaderError("malformed")
    return found.group(2)


def _crlf(lines) -> bool:
    return any(line.endswith("\r") for line in lines)


def _line(key: str, value: str, crlf: bool) -> str:
    return f'{key} = "{value}"' + ("\r" if crlf else "")


def _edited(text: str, changes, allowed=KEYS) -> str:
    lines = text.split("\n")
    crlf = _crlf(lines)
    for key, change in changes:
        index = _first(lines, key)
        if isinstance(change, tuple):
            original = change[1]
            if index is None:
                if original is not None:
                    _append_preserving_newline(lines, original)
            elif original is None:
                del lines[index]
            else:
                lines[index] = original
        elif index is None:
            _append_preserving_newline(lines, _line(key, change, crlf))
        else:
            _value_of(lines[index])
            lines[index] = _line(key, change, lines[index].endswith("\r"))
    after = "\n".join(lines)
    try:
        _assert_only_allowed_lines_changed(text, after, lambda line: _flat_key_of(line) in allowed or not line.strip())
    except InjectionVerifyError as exc:
        raise ShaderError("refused") from exc
    return after


def _has_content(text: str) -> bool:
    return any(line.strip() for line in text.split("\n"))


def _values(text: str) -> dict:
    values = {}
    for line in text.split("\n"):
        if line.lstrip().startswith("#"):
            continue
        found = _CFG_LINE.match(line.rstrip("\r"))
        if found:
            values.setdefault(found.group(1), found.group(2))
    return values


def _owner(home):
    try:
        st = Path(home).stat()
    except OSError:
        return None
    return (st.st_uid, st.st_gid)


_chown_warned = False


def _chowner(owner):
    def chown(target):
        global _chown_warned
        if os.geteuid() != 0:
            return
        try:
            if isinstance(target, int):
                os.fchown(target, owner[0], owner[1])
            else:
                os.chown(target, owner[0], owner[1], follow_symlinks=False)
        except OSError as exc:
            if not _chown_warned:
                _chown_warned = True
                decky.logger.warning("shaders: chown back to the user failed (%s: %s) for %s; further failures "
                                     "this session stay quiet", type(exc).__name__, exc, target)
    return chown


def _expecting(before, after):
    def change(previous):
        if previous != before:
            raise ValueError("the file changed while it was being written")
        return after
    return change


class Plan:
    def __init__(self):
        self.writes = []
        self.told = []

    def put(self, path: Path, before, after, told: str):
        if before == after:
            return
        self.writes.append((path, _expecting(before, after)))
        self.told.append(told)


def _commit(plan: Plan, home, save=None, unsave=None) -> None:
    if save is not None and not save():
        raise ShaderError("write")
    if not plan.writes:
        return
    owner = _owner(home)
    if owner is None:
        _undo_save(unsave)
        raise ShaderError("refused")
    if running("retroarch"):
        _undo_save(unsave)
        raise ShaderError("running")
    if not write_all_or_nothing(plan.writes, owner=owner, chown=_chowner(owner), tag="shaders"):
        _undo_save(unsave)
        raise ShaderError("write")
    for line in plan.told:
        decky.logger.info("shaders: %s", line)


def _undo_save(unsave) -> None:
    if unsave is not None and not unsave():
        decky.logger.warning("shaders: the game's earlier record couldn't be put back")


def _checked(record: dict) -> dict:
    if clean_shader_record(record) != record:
        raise ShaderError("refused")
    return record


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def preset_text(preset: str) -> str:
    return f'#reference "{preset}"\n'


def _reconcile(t: Target, entry, data):
    if entry is None or (not entry["keys"] and not entry.get("letGo")):
        return entry
    values = _values(_text(data))
    keys = {}
    let_go = bool(entry.get("letGo"))
    for key, recorded in entry["keys"].items():
        held = values.get(key)
        if held is None and t.same(key, recorded["written"], t.global_value(key)):
            keys[key] = recorded
        elif held is not None and t.same(key, held, recorded["written"]):
            keys[key] = recorded
        elif key == SHADER:
            let_go = True
    created = entry["created"] or (data is None and all(line["original"] is None for line in keys.values()))
    reconciled = {"created": created, "keys": keys}
    if let_go:
        reconciled["letGo"] = True
    return reconciled


def _desired(t: Target, choice: str):
    out = []
    for key, value in GAME_SETS[t.group][choice]:
        resolved = t.value_for(value)
        if resolved is None:
            raise ShaderError("missing")
        if key == SMOOTH and choice == "off":
            if not t.bilinear:
                continue
            resolved = "true" if t.bilinear == "on" else "false"
        out.append((key, resolved))
    return out


def _pressed(t: Target, choice: str, entry, data):
    entry = _reconcile(t, entry, data)
    text = _text(data)
    current = text.split("\n")
    keys = {}
    changes = []
    for key, value in _desired(t, choice):
        index = _first(current, key)
        if index is not None:
            _value_of(current[index])
        if entry is not None and key in entry["keys"]:
            original = entry["keys"][key]["original"]
        else:
            original = current[index] if index is not None else None
        keys[key] = {"original": original, "written": value}
        changes.append((key, value))
    if entry is not None:
        for key, recorded in entry["keys"].items():
            if key not in keys:
                changes.append((key, ("line", recorded["original"])))
    created = data is None or (entry is not None and entry["created"])
    return _edited(text, changes), {"created": created, "keys": keys}


def _launched(t: Target, choice: str, entry, data):
    desired = dict(_desired(t, choice))
    text = _text(data)
    values = _values(text)
    if entry is None:
        if values.get(SHADER) is not None:
            decky.logger.info("shaders: %s sets its own shader, left as it is", t.game_cfg.name)
            return None, {"created": False, "keys": {}, "letGo": True}
        keys, changes = {}, []
        lines = text.split("\n")
        for key, value in desired.items():
            if _first(lines, key) is None:
                keys[key] = {"original": None, "written": value}
                changes.append((key, value))
            else:
                decky.logger.info("shaders: %s sets its own %s, left as it is", t.game_cfg.name, key)
        return (_edited(text, changes) if changes else None), {"created": data is None, "keys": keys}
    entry = _reconcile(t, entry, data)
    if entry.get("letGo"):
        return None, entry
    keys, changes = dict(entry["keys"]), []
    for key, recorded in entry["keys"].items():
        if key not in desired:
            changes.append((key, ("line", recorded["original"])))
            del keys[key]
            continue
        held = values.get(key)
        if held is None or not t.same(key, held, desired[key]):
            changes.append((key, desired[key]))
        keys[key] = {"original": recorded["original"], "written": desired[key]}
    return (_edited(text, changes) if changes else None), {"created": entry["created"], "keys": keys}


def _reverted(t: Target, entry, data):
    entry = _reconcile(t, entry, data)
    if data is None:
        originals = [line["original"] for line in entry["keys"].values() if line["original"] is not None]
        return "\n".join(originals) + "\n" if originals else None
    text = _text(data)
    changes = [(key, ("line", recorded["original"])) for key, recorded in entry["keys"].items()]
    after = _edited(text, changes) if changes else text
    if entry["created"] and not _has_content(after):
        return DELETE
    return after if after != text else None


def _finds_preset(t: Target, planned, game=True) -> bool:
    shader_dir = t.expand(t.ra.cfg.get("video_shader_dir", ""))
    dirs = [t.config_dir, t.ra.base]
    if shader_dir is not None:
        dirs.append(shader_dir / "presets")
    stems = (t.rom.stem, t.rom.parent.name, t.core_name) if game else (t.rom.parent.name, t.core_name)
    for folder in dirs:
        for stem in stems:
            candidate = folder / t.core_name / f"{stem}.slangp"
            if candidate.is_file() or candidate in planned:
                return True
        if (folder / "global.slangp").is_file():
            return True
    return False


def blocked(t: Target) -> str:
    if not t.loads_overrides():
        return "overrides"
    if not _truthy(t.effective("auto_shaders_enable") or "true"):
        return "presets"
    return ""


def launch_check(t: Target, load, save, home, taken=frozenset()) -> None:
    tag = f"{t.core_name}/{t.rom.name}"
    if running("retroarch"):
        decky.logger.info("shaders: RetroArch is running, nothing checked for %s", tag)
        return
    why = blocked(t)
    if why:
        decky.logger.info("shaders: RetroArch's %s are off, nothing written for %s",
                          "overrides" if why == "overrides" else "shader presets", tag)
        return
    with LOCK:
        try:
            choice, record = load()
            before = copy.deepcopy(record) if isinstance(record, dict) else {}
            record = copy.deepcopy(before)
            plan = Plan()
            planned = set()
            _plan_folder(t, plan, planned)
            if choice in ("on", "off"):
                if t.game_is_folder or str(_read(t.game_cfg)[0]) in taken:
                    decky.logger.info("shaders: %s is another game's or the folder's too, the choice isn't "
                                      "written into it", t.game_cfg.name)
                else:
                    _plan_game(t, choice, record, plan, planned, pressed=False)
            if record != before:
                _commit(plan, home, lambda: save(_checked(record)), lambda: save(before))
            else:
                _commit(plan, home)
        except ShaderError as exc:
            decky.logger.warning("shaders: nothing written for %s (%s)", tag, exc.code)


def _plan_folder(t: Target, plan: Plan, planned: set) -> None:
    if not t.folder_group:
        return
    _real, cfg = _read(t.folder_cfg)
    if cfg is not None:
        return
    lines = []
    for key, value in FOLDER_DEFAULTS[t.folder_group]:
        resolved = t.value_for(value)
        if resolved is None:
            decky.logger.info("shaders: no %s in this RetroArch, %s not created", NORMAL4X_FILE, t.folder_cfg.name)
            return
        lines.append(_line(key, resolved, False))
    plan.put(t.folder_cfg, None, ("\n".join(lines) + "\n").encode("utf-8"),
             f"created {t.core_name}/{t.folder_cfg.name} with EmuDeck's default")
    _real, preset = _read(t.folder_preset)
    reference = t.presets[t.folder_group]
    if preset is None and reference is not None:
        plan.put(t.folder_preset, None, preset_text(reference).encode("utf-8"),
                 f"created {t.core_name}/{t.folder_preset.name}")
        planned.add(t.folder_preset)
    elif preset is None:
        decky.logger.info("shaders: this RetroArch has no %s, no folder preset made", PRESETS[t.folder_group])


def _plan_game(t: Target, choice: str, record: dict, plan: Plan, planned: set, pressed: bool) -> None:
    real, data = _read(t.game_cfg)
    key = str(real)
    entry = record.get(key)
    if pressed:
        after, new_entry = _pressed(t, choice, entry, data)
    else:
        after, new_entry = _launched(t, choice, entry, data)
    after = after.encode("utf-8") if after is not None else data
    plan.put(t.game_cfg, data, after, f"{choice} written into {t.core_name}/{t.game_cfg.name}")
    record[key] = new_entry
    if choice == "on" and new_entry["keys"] and not new_entry.get("letGo") and t.preset is not None \
            and not _finds_preset(t, planned):
        preset_real, preset = _read(t.game_preset)
        if preset is None:
            text = preset_text(t.preset).encode("utf-8")
            plan.put(t.game_preset, None, text, f"created {t.core_name}/{t.game_preset.name}")
            record[str(preset_real)] = {"created": True, "keys": {}, "preset": _sha(text)}


def choose(t: Target, choice: str, load, save, home, taken=frozenset()) -> dict:
    with LOCK:
        try:
            if running("retroarch"):
                raise ShaderError("running")
            was_choice, was = load()
            was = copy.deepcopy(was) if isinstance(was, dict) else {}
            record = copy.deepcopy(was)
            if choice == "":
                plan = _plan_revert(t, record)
                record = {}
            else:
                if blocked(t):
                    raise ShaderError(blocked(t))
                if t.game_is_folder or str(_read(t.game_cfg)[0]) in taken:
                    raise ShaderError("shared")
                plan = Plan()
                planned = set()
                _plan_folder(t, plan, planned)
                _plan_game(t, choice, record, plan, planned, pressed=True)
            _commit(plan, home, lambda: save(choice, _checked(record)), lambda: save(was_choice, was))
        except ShaderError as exc:
            decky.logger.warning("shaders: the game's choice wasn't changed (%s)", exc.code)
            return {"ok": False, "error": exc.code}
    return {"ok": True}


def sets_own_shader(t: Target) -> bool:
    files = t.override_files()[:1] if t.folder_group else t.override_files()[:2]
    return any(SHADER in _cfg_values(path) for path in files)


def shows_look(t: Target, look: str) -> bool:
    folder = None
    planned = set()
    try:
        if t.folder_group and _read(t.folder_cfg)[1] is None:
            made = {key: t.value_for(value) for key, value in FOLDER_DEFAULTS[t.folder_group]}
            if None not in made.values():
                folder = made
                if _read(t.folder_preset)[1] is None and t.presets[t.folder_group] is not None:
                    planned.add(t.folder_preset)
        desired = _desired(t, look)
    except ShaderError:
        return False
    for key, value in desired:
        held = t.effective(key, game={}, folder=folder)
        if not t.same(key, RETROARCH_DEFAULTS[key] if held is None else held, value):
            return False
    return look != "on" or _finds_preset(t, planned, game=False)


def forget_carried(t: Target, load, save, home) -> None:
    if running("retroarch"):
        return
    with LOCK:
        try:
            choice, record = load()
            if choice or not isinstance(record, dict):
                return
            paths = (str(_read(t.game_cfg)[0]), str(_read(t.game_preset)[0]))
            carried = {path: entry for path, entry in record.items() if path in paths}
            if not carried:
                return
            rest = {path: entry for path, entry in record.items() if path not in paths}
            _commit(_plan_revert(t, carried), home, lambda: save(_checked(rest)), lambda: save(record))
        except ShaderError as exc:
            decky.logger.warning("shaders: the lines carried into %s weren't put back (%s)", t.game_cfg.name, exc.code)


def _plan_revert(t, record: dict) -> Plan:
    plan = Plan()
    for path, entry in record.items():
        real, data = _read(Path(path))
        if path.endswith(".slangp"):
            if data is not None and _sha(data) == entry["preset"]:
                plan.put(real, data, None, f"removed {real.parent.name}/{real.name}")
            continue
        after = _reverted(t, entry, data)
        if after is DELETE:
            plan.put(real, data, None, f"removed {real.parent.name}/{real.name}")
        elif after is not None:
            plan.put(real, data, after.encode("utf-8"), f"put back {real.parent.name}/{real.name}")
    return plan


def revert_records(ra, records, home) -> list:
    t = Config(ra)
    left = []
    with LOCK:
        if running("retroarch"):
            return list(records)
        for record in records:
            try:
                _commit(_plan_revert(t, record), home)
            except ShaderError as exc:
                if exc.code == "running":
                    left.append(record)
                else:
                    decky.logger.warning("shaders: a game's shader lines weren't put back (%s)", exc.code)
            except Exception:
                decky.logger.exception("shaders: putting a game's shader lines back failed")
    return left


def info(t: Target, choice: str, record, taken=frozenset()) -> dict:
    record = record if isinstance(record, dict) else {}
    why = blocked(t)
    missing = t.preset is None or any(t.value_for(value) is None for _key, value in GAME_SETS[t.group]["off"])
    try:
        real, data = _read(t.game_cfg)
        text = _text(data)
        entry = _reconcile(t, record.get(str(real)), data)
    except ShaderError:
        real, data, text, entry = Path(os.path.realpath(t.game_cfg)), None, "", None
    shared = t.game_is_folder or str(real) in taken
    values = _values(text)
    shown = choice if choice in ("on", "off") and not shared else ""
    if shown:
        if entry is None:
            mine = values.get(SHADER)
            if mine is not None and not t.same(SHADER, mine, "true" if choice == "on" else "false"):
                shown = ""
        elif entry.get("letGo") or SHADER not in entry["keys"]:
            shown = ""
    driver = t.driver()
    if driver in SLANG_DRIVERS:
        video = "ok"
    elif t.global_driver() not in SLANG_DRIVERS:
        video = "switch"
    else:
        video = "game"
    widescreen = False
    if t.system_id in WIDESCREEN_SYSTEMS:
        aspect = t.effective("aspect_ratio_index")
        options = dict(t.ra.effective_options(t.core, t.rom))
        widescreen = aspect == "1" or any(options.get(key) in allowed for key, allowed in WIDESCREEN_OPTIONS.items())
    return {
        "current": shown,
        "group": "lcd" if t.group == "lcd" else "crt",
        "smoothing": any(key == SMOOTH for key, _value in GAME_SETS[t.group]["off"]),
        "bilinear": t.bilinear,
        "running": running("retroarch"),
        "blocked": why,
        "missing": missing,
        "shared": shared,
        "video": video,
        "widescreen": widescreen,
        "recorded": bool(record),
    }


def use_overrides(ra, home, backups: Path) -> dict:
    with LOCK:
        try:
            if running("retroarch"):
                raise ShaderError("running")
            if ra.cfg_path is None:
                raise ShaderError("missing")
            _real, data = _read(ra.cfg_path)
            after = _edited(_text(data), [("auto_overrides_enable", "true")], ("auto_overrides_enable",)).encode("utf-8")
            if after != data:
                _keep_backup(backups, data)
                plan = Plan()
                plan.put(ra.cfg_path, data, after, 'auto_overrides_enable set to "true" in retroarch.cfg')
                _commit(plan, home)
        except ShaderError as exc:
            decky.logger.warning("shaders: RetroArch's overrides weren't turned on (%s)", exc.code)
            return {"ok": False, "error": exc.code}
        except OSError as exc:
            decky.logger.warning("shaders: retroarch.cfg wasn't backed up (%s), overrides left off",
                                 type(exc).__name__)
            return {"ok": False, "error": "write"}
    return {"ok": True}


def use_vulkan(ra, home, backups: Path) -> dict:
    with LOCK:
        try:
            if running("retroarch"):
                raise ShaderError("running")
            if ra.cfg_path is None:
                raise ShaderError("missing")
            _real, data = _read(ra.cfg_path)
            after = _edited(_text(data), [("video_driver", "vulkan")], ("video_driver",)).encode("utf-8")
            if after != data:
                _keep_backup(backups, data)
                plan = Plan()
                plan.put(ra.cfg_path, data, after, 'video_driver set to "vulkan" in retroarch.cfg')
                _commit(plan, home)
        except ShaderError as exc:
            decky.logger.warning("shaders: RetroArch's video driver wasn't changed (%s)", exc.code)
            return {"ok": False, "error": exc.code}
        except OSError as exc:
            decky.logger.warning("shaders: retroarch.cfg wasn't backed up (%s), driver left as it is",
                                 type(exc).__name__)
            return {"ok": False, "error": "write"}
    return {"ok": True}


def _keep_backup(folder: Path, data: bytes) -> None:
    ensure_dir(folder)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for count in range(100):
        name = f"retroarch.cfg.{stamp}" + (f"-{count}" if count else "")
        try:
            with exclusive_file(folder / name) as out:
                out.write(data)
            break
        except FileExistsError:
            continue
    kept = sorted(path for path in folder.iterdir() if path.name.startswith("retroarch.cfg."))
    for old in kept[:-DRIVER_BACKUPS_KEPT]:
        try:
            old.unlink()
        except OSError:
            pass
